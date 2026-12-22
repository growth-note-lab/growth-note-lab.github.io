import {exportArchive, importArchive} from './archive.js';
import {getState, writePairSnapshot, discardPairSnapshot} from './storage.js';
import {openFoundation} from './foundation/database.js';
import {restoreFoundation} from './foundation/backup.js';
import {exportVolumes, holdScratch, volumeParts} from './foundation/volumes.js';
import {startPair, pairLock, assertPair, growthName, activatePair} from './backup-route.js';

const magic='TTTEST01', splitMagic='TTTEST02';
const enc=new TextEncoder(), dec=new TextDecoder('utf-8',{fatal:true});
const MiB=1024**2, maxSize=128*MiB, volumeSize=48*MiB, maxVolumes=10000;
const check=signal=>signal?.throwIfAborted();
const sameGrowth=(a,b)=>a.set===b.set&&a.revision===b.revision;
const hex=buffer=>[...new Uint8Array(buffer)].map(b=>b.toString(16).padStart(2,'0')).join('');
async function rootBinding(files,signal) {
  const digests=[];
  for(const file of files){
    check(signal);
    digests.push(hex(await crypto.subtle.digest('SHA-256',await file.arrayBuffer())));
  }
  return hex(await crypto.subtle.digest('SHA-256',enc.encode('taitai-paired-check-fictional-20261222:'+digests.join(':'))));
}
function legacyPack(base,growth) {
  const files=[...base,...growth];
  const meta=enc.encode(JSON.stringify({base:base.map(f=>f.size),growth:growth.map(f=>f.size)}));
  const len=new Uint8Array(4);new DataView(len.buffer).setUint32(0,meta.length);
  const bundle=new File([enc.encode(magic),len,meta,...files],'taitai-complete-'+new Date().toISOString().slice(0,10)+'.taitaiset',{type:'application/octet-stream'});
  if(bundle.size>maxSize)throw Error('この試作では128 MiBまでです。記録は変更していません。');
  return bundle;
}
// Large archives retain the underlying encrypted parts; never load all photos in RAM.
function pack(base,growth) {
  const size=[...base,...growth].reduce((n,f)=>n+f.size,0);
  // Always split this small fictional iPhone demonstration into two files.
  const id=crypto.randomUUID();
  const groups=[{base,growth:[]},...growth.map(file=>({base:[],growth:[file]}))];
  if(groups.length>maxVolumes)throw Error('分割数が上限を超えました。');
  return groups.map((g,index)=>{
    const meta=enc.encode(JSON.stringify({id,index,total:groups.length,base:g.base.map(f=>f.size),growth:g.growth.map(f=>f.size)}));
    const len=new Uint8Array(4);new DataView(len.buffer).setUint32(0,meta.length);
    const file=new File([enc.encode(splitMagic),len,meta,...g.base,...g.growth],
      'taitai-demo-'+id.slice(0,8)+'-'+(index+1)+'of'+groups.length+'.taitaiset',{type:'application/octet-stream'});
    if(file.size>volumeSize+4096)throw Error('分割ファイルが大きすぎます。');
    return file;
  });
}
export async function readSplit(file) {
  const invalid=()=>Error('まとめバックアップの分割ファイルの形式が違います。');
  if(!(file instanceof Blob)||file.size<16||file.size>volumeSize+4096)throw invalid();
  const head=await file.slice(0,12).arrayBuffer();
  if(dec.decode(head.slice(0,8))!==splitMagic)throw invalid();
  const count=new DataView(head).getUint32(8);
  if(count<2||count>4096||12+count>=file.size)throw invalid();
  let meta;
  try{meta=JSON.parse(dec.decode(await file.slice(12,12+count).arrayBuffer()));}catch{throw invalid();}
  if(!meta||typeof meta.id!=='string'||!/^[-0-9a-f]{36}$/.test(meta.id)||
     !Number.isSafeInteger(meta.index)||!Number.isSafeInteger(meta.total)||meta.total<2||meta.total>maxVolumes||
     meta.index<0||meta.index>=meta.total||!Array.isArray(meta.base)||!Array.isArray(meta.growth))throw invalid();
  if(meta.index===0?(meta.base.length<1||meta.base.length>16||meta.growth.length!==0):(meta.base.length!==0||meta.growth.length!==1))throw invalid();
  let offset=12+count;
  const slices=(sizes,max)=>sizes.map(size=>{
    if(!Number.isSafeInteger(size)||size<20||size>max||offset+size>file.size)throw invalid();
    return file.slice(offset,offset+=size);
  });
  const base=slices(meta.base,20*MiB),growth=slices(meta.growth,volumeSize);
  if(offset!==file.size)throw invalid();
  return {id:meta.id,index:meta.index,total:meta.total,base,growth};
}
async function unpackSet(files,signal) {
  if(!Array.isArray(files))files=[files];
  if(files.length<1||files.length>maxVolumes||!(files[0] instanceof Blob))throw Error('保存したファイルをすべて選んでください。');
  if(files.length===1&&dec.decode(await files[0].slice(0,8).arrayBuffer())===magic)return unpack(files[0]);
  const parts=[];
  for(const f of files){check(signal);parts.push(await readSplit(f));}
  parts.sort((a,b)=>a.index-b.index);
  const first=parts[0];
  if(parts.length!==first.total||parts.some((part,i)=>part.index!==i||part.total!==first.total||part.id!==first.id))
    throw Error('分割ファイルの不足・重複、または別のバックアップの混在があります。すべて選び直してください。');
  return {base:first.base,growth:parts.flatMap(part=>part.growth)};
}

async function unpack(bundle) {
  const invalid=()=>Error('まとめバックアップが未完成か、形式が違います。');
  if (!(bundle instanceof Blob)||bundle.size<16||bundle.size>maxSize)throw invalid();
  const header=await bundle.slice(0,12).arrayBuffer();
  if(dec.decode(header.slice(0,8))!==magic)throw invalid();
  const count=new DataView(header).getUint32(8);
  if(count<2||count>4096||12+count>=bundle.size)throw invalid();
  let meta;
  try{meta=JSON.parse(dec.decode(await bundle.slice(12,12+count).arrayBuffer()));}catch{throw invalid();}
  if(!meta||!Array.isArray(meta.base)||!Array.isArray(meta.growth)||meta.base.length<1||meta.base.length>16||meta.growth.length<1||meta.growth.length>128)throw invalid();
  let offset=12+count;
  const slices=(sizes,max)=>sizes.map(size=>{
    if(!Number.isSafeInteger(size)||size<20||size>max||offset+size>bundle.size)throw invalid();
    return bundle.slice(offset,offset+=size);
  });
  const base=slices(meta.base,20*MiB),growth=slices(meta.growth,maxSize);
  if(offset!==bundle.size)throw invalid();
  return {base,growth};
}

export async function makePairedBackup(password,{signal}={}) {
  return pairLock(async()=>{
    assertPair(startPair);check(signal);
    const root=await getState();
    if(!root)throw Error('記録一覧を開いてからやり直してください。');
    const growth=await openFoundation(growthName(startPair));
    let lease,output;
    const clean=async()=>{
      if(lease){
        try{await Promise.allSettled((output?.names??[]).map(n=>lease.directory.removeEntry(n)));}
        finally{lease.release();lease=undefined;}
      }
    };
    try{
      const active=await growth.describe();
      const area=(await growth.capacityReport()).find(row=>row.type==='active');
      if(area.bytes>16*MiB){
        lease=await holdScratch();
        if(!lease)throw Error('この端末では大容量バックアップを書き出せません。');
      }
      const base=await exportArchive(root.snapshot,password,{signal});
      output=await exportVolumes(growth,password,{signal,directory:lease?.directory,limit:volumeSize,binding:await rootBinding(base,signal)});
      if((await getState())?.revision!==root.revision||!sameGrowth(active,await growth.describe()))throw Error('作成中に記録が変わりました。もう一度お試しください。');
      return {files:pack(base,output.files),clean};
    }catch(e){await clean();throw e;}finally{growth.close();}
  },signal);
}
function deleteTrialDb(name) {
  return new Promise((resolve,reject)=>{
    const req=indexedDB.deleteDatabase(name);
    req.onsuccess=()=>resolve();req.onerror=()=>reject(req.error);req.onblocked=()=>reject(Error('試験データは後で片付けます。'));
  });
}
export async function restorePairedBackup(file,password,{signal,onProgress,beforeActivate}={}) {
  return pairLock(async()=>{
    assertPair(startPair);check(signal);
    const baseBefore=await getState();
    const prior=await openFoundation(growthName(startPair));
    let staged,pair;
    try{
      const growthBefore=await prior.describe();
      const {base,growth}=await unpackSet(file,signal);
      const snapshot=await importArchive(base,password,{signal});
      const binding=await rootBinding(base,signal);
      pair=crypto.randomUUID();
      staged=await openFoundation(growthName(pair));
      const {counts}=await restoreFoundation(staged,growth,password,{signal,unpack:volumeParts,onProgress,expectedBinding:binding});
      const revision=(await writePairSnapshot(snapshot,undefined,signal,pair)).revision;
      staged.close();staged=await openFoundation(growthName(pair));
      const saved=await getState(pair), actual=(await staged.describe()).counts;
      if(saved?.revision!==revision||Object.keys(counts).some(k=>actual[k]!==counts[k]))throw Error('保存後の確認が一致しません。');
      await beforeActivate?.({base:snapshot.records.length,growth:counts.records,photos:counts.photos});
      if((await getState())?.revision!==baseBefore?.revision||!sameGrowth(growthBefore,await prior.describe()))throw Error('復元中に別の画面が更新されました。');
      check(signal);
      activatePair(pair,startPair);
      return {base:snapshot.records.length,growth:counts.records,photos:counts.photos};
    }catch(e){
      if(staged) {staged.close();staged=undefined;}
      if(pair) await Promise.allSettled([deleteTrialDb(growthName(pair)),discardPairSnapshot(pair)]);
      throw e;
    }finally{prior.close();staged?.close();}
  },signal);
}
