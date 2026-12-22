import {seedSnapshot} from './records.js';
import {getState,writePairSnapshot} from './storage.js';
import {openFoundation} from './foundation/database.js';
import {trialMode,pairLock,currentPair,growthName} from './backup-route.js';
export async function prepareTrial(){
 const $=id=>document.getElementById(id);
 $('source-panel').hidden=trialMode!=='source';
 $('target-panel').hidden=trialMode!=='target';
 $('trial-heading').textContent=trialMode==='source'?'① 保存元':'② 別の保存領域で復元';
 return pairLock(async()=>{
  const current=currentPair();
  let state=await getState(current);
  const db=await openFoundation(growthName(current));
  try{
   if(trialMode==='source'&&!state){
    const snapshot=await seedSnapshot();snapshot.printed.timeline='2026-12-22T00:00:00.000Z';
    state=await writePairSnapshot(snapshot,undefined,undefined,current);
   }
   if(trialMode==='source'&&!(await db.listRecords()).length){
    const photo=await (await fetch('./assets/sample-1.jpg')).blob();
    await db.saveRecord({kind:'measurement',title:'架空の身長記録',heightCm:91.5,body:'試験用の見本',occurred:{precision:'day',date:'2025-05-06'}},{photos:[photo]});
   }
   const records=await db.listRecords(), photos=(await db.describe()).counts.photos, base=state?.snapshot.records||[];
   if(records[0]?.photoIds?.length){
     const picture=$('trial-photo');if(picture.src.startsWith('blob:'))URL.revokeObjectURL(picture.src);
     picture.src=URL.createObjectURL(await db.getImage('photos',records[0].photoIds[0],{thumbnail:true}));picture.hidden=false;
   }
   $('trial-summary').textContent='既存 '+base.length+'件（写真 '+base.reduce((n,r)=>n+r.photos.length,0)+'枚）、成長 '+records.length+'件（写真 '+photos+'枚）'+(records.length?'・身長 '+records[0].heightCm+' cm':'')+(state?.snapshot.printed.timeline?'・印刷済みの状態あり':'');
  }finally{db.close();}
 });
}

// Read only the selected test containers' framing; the restore button verifies encrypted contents.
let selectionRevision=0;
document.getElementById('pair-file').addEventListener('change',async event=>{
 const revision=++selectionRevision, files=[...event.target.files], status=document.getElementById('selection-status');
 if(!files.length){status.textContent='まだ試験ファイルは選択されていません。';return;}
 status.textContent='選んだ試験ファイルを確認しています…';
 let message;
 try{
  const {readSplit}=await import('./paired-backup.js');
  const parts=await Promise.all(files.map(file=>readSplit(file)));
  const set=parts[0].id;
  const indices=new Set(parts.map(part=>part.index));
  if(parts.some(part=>part.id!==set||part.total!==2)||indices.size!==parts.length||parts.length>2)
    message='違う見本セットまたは重複したファイルです。同じセットの1/2と2/2を選び直してください。';
  else if(parts.length===1)
    message='2個のうち '+(parts[0].index+1)+'/2 を選択済み。残り：'+(parts[0].index===0?'2/2':'1/2')+'。';
  else message='見本セット '+set.slice(0,8)+'：1/2と2/2を選択済み。復元ボタンで内容を検証します。';
 }catch{message='今回の試験ファイルではありません。見本の1/2と2/2を選び直してください。';}
 if(revision===selectionRevision&&event.target.files.length===files.length)status.textContent=message;
});
