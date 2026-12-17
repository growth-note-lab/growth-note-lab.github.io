import {openFoundation} from './foundation/database.js';
import {occurrence,formatOccurrence,dateBounds} from './foundation/dates.js';
import {normalizeJpeg} from './foundation/jpeg.js';
import {exportVolumes,holdScratch,volumeParts} from './foundation/volumes.js';
import {restoreFoundation} from './foundation/backup.js';
import {makeRecordPdf} from './print.js';
import {axes,chart} from './growth-series.js';

const $=id=>document.getElementById(id);
const kind='measurement';
if (!['127.0.0.1','localhost','[::1]','growth-note-lab.github.io'].includes(location.hostname) || !location.pathname.startsWith('/growth-check/')) {
 document.querySelector('main').textContent='この試作は開発機の中だけで動きます。';
 throw new Error('試験用URL以外では開けません。');
}
const db=await openFoundation('taitai-iphone-print-check-v1');
const jpStatus={unprinted:'未印刷',printed:'印刷済み',reprint:'要再印刷'};
const today=()=>{const n=new Date();return [n.getFullYear(),String(n.getMonth()+1).padStart(2,'0'),String(n.getDate()).padStart(2,'0')].join('-');};
const svgNS='http://www.w3.org/2000/svg';
let records=[], editing, activePrint, pendingBackup, busy=false;
const urls=new Map();
const status=(id,text)=>{$(id).textContent=text;};
function element(tag,text){const el=document.createElement(tag);if(text!==undefined)el.textContent=text;return el;}
function svg(tag,attrs={},text){const el=document.createElementNS(svgNS,tag);for(const [a,v] of Object.entries(attrs))el.setAttribute(a,v);if(text!==undefined)el.textContent=text;return el;}
function clear(id){for(const url of urls.get(id)||[])URL.revokeObjectURL(url);urls.set(id,[]);$(id).replaceChildren();}
function objectUrl(id,file){const url=URL.createObjectURL(file);urls.get(id).push(url);return url;}
function links(id,file,name){
 const save=element('a',name);save.className='button';save.href=objectUrl(id,file);save.download=file.name;$(id).append(save);
 if(navigator.canShare?.({files:[file]})){
  const share=element('button','共有・印刷');share.addEventListener('click',()=>navigator.share({files:[file]}).catch(e=>{if(e.name!=='AbortError')status(id==='pdf'?'print-status':'backup-status','共有できませんでした。保存ボタンをお試しください。');}));$(id).append(share);
 }
}
function resetPrint(){activePrint=undefined;clear('pdf');$('print-done').hidden=true;status('print-status','');}
function setupDateFields(){
 const mode=$('precision').value;
 for(const [id,precision] of [['date','day'],['month','month'],['year','year']])$(id).hidden=mode!==precision;
 $('date-label').hidden=mode==='unknown';
 if(mode!=='unknown')$('date-label').htmlFor={day:'date',month:'month',year:'year'}[mode];
}
function resetForm(){
 editing=undefined;$('form').reset();$('extras').open=false;$('date-options').open=false;$('date').value=today();$('month').value=today().slice(0,7);$('year').value=today().slice(0,4);
 $('form-title').textContent='測った値を記録';$('cancel-edit').hidden=true;status('attached','');setupDateFields();
}
function setEdit(record){
 editing=record;status('entry-status','');$('form-title').textContent='記録を編集';$('cancel-edit').hidden=false;
 $('height').value=record.heightCm??'';$('weight').value=record.weightKg??'';$('memo').value=record.body;$('photos').value='';
 $('precision').value=record.occurred.precision;
 const field={day:'date',month:'month',year:'year'}[record.occurred.precision];
 if(field)$(field).value=record.occurred.date;
 status('attached',record.photoIds.length?'保存済みの写真 '+record.photoIds.length+'枚はそのまま残ります。':'');
 $('extras').open=Boolean(record.body||record.photoIds.length);$('date-options').open=record.occurred.precision!=='day';
 setupDateFields();$('entry').scrollIntoView();
}
function measuredValue(id,label,max){
 const raw=$(id).value.normalize('NFKC').trim();
 if(!raw)return undefined;
 const value=Number(raw);
 if(!/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(raw)||!Number.isFinite(value)||value<=0||value>max)throw new Error(label+'は0より大きく、'+max+'以下の数字で入力してください。');
 return value;
}
function period(){
 const shortcut=$('print-year').value;
 if(shortcut==='unknown')return {unknown:true,label:'年が分からない記録'};
 const from=$('from').value,to=$('to').value;
 if(from)occurrence({precision:'day',date:from});if(to)occurrence({precision:'day',date:to});
 if(from&&to&&from>to)throw new Error('期間の終わりを、はじめ以降の日にしてください。');
 return {from,to, label:shortcut?shortcut+'年':!from&&!to?'全期間':(from||'はじめから')+' 〜 '+(to||'最後まで')};
}
function selected(rows,{from,to,unknown}){
 if(unknown)return rows.filter(r=>r.occurred.precision==='unknown');
 return rows.filter(r=>{
  const d=dateBounds(r.occurred);
  return d?(!from||d[1]>=from)&&(!to||d[0]<=to):(!from&&!to);
 });
}
const stamp=r=>formatOccurrence(r.occurred);
const values=r=>axes.filter(([key])=>r[key]!==undefined).map(([key,label,unit])=>label+' '+r[key]+' '+unit).join('　');
function renderGraphs(){
 $('graphs').replaceChildren();
 let visible;
 try{visible=selected(records,period());}catch(e){$('graphs').textContent=e.message;return;}
 for(const [key,label,unit] of axes){
  const panel=element('div');panel.className='chart';panel.append(element('h3',label+'（'+unit+'）'));$('graphs').append(panel);
  const m=chart(visible,key);
  if(!m){panel.append(element('p','測った日が分かる記録はまだありません。'));continue;}
  const g=svg('svg',{viewBox:'0 0 340 150',role:'img','aria-label':label+'の実測グラフ'});
  const x0=47,x1=315,base=115,h=96;
  const pt=p=>[x0+(x1-x0)*p.x,base-h*p.y];
  for(const tick of m.yTicks){const y=base-tick.y*h;g.append(svg('line',{x1:x0,x2:x1,y1:y,y2:y,stroke:'#a4b7aa'}),svg('text',{x:0,y:y+3,'font-size':10,fill:'#314c40'},tick.label));}
  for(const [a,b] of m.segments){const [u,v]=pt(a),[x,y]=pt(b);g.append(svg('line',{x1:u,y1:v,x2:x,y2:y,stroke:'#245944','stroke-width':2}));}
  for(const p of m.points){const [x,y]=pt(p);const dot=svg('circle',{cx:x,cy:y,r:3.5,fill:'#245944','data-date':p.date,'data-value':p.value});dot.append(svg('title',{},p.date+' '+p.value+' '+unit));g.append(dot);}
  for(const tick of m.xTicks){const x=pt(tick)[0];g.append(svg('text',{x:Math.min(x1-20,Math.max(x0+20,x)),y:136,'font-size':10,'text-anchor':'middle',fill:'#314c40'},tick.label));}
  panel.append(g);
 }
}
function renderPrintYears(){
 const field=$('print-year'),previous=field.value;
 const years=[...new Set(records.filter(r=>r.occurred.date).map(r=>r.occurred.date.slice(0,4)))].sort().reverse();
 field.replaceChildren(new Option('日付で期間を指定',''),...years.map(y=>new Option(y+'年',y)));
 if(records.some(r=>r.occurred.precision==='unknown'))field.add(new Option('年が分からない記録','unknown'));
 field.value=[...field.options].some(o=>o.value===previous)?previous:'';
 if(previous && !field.value){$('from').value='';$('to').value='';}
 $('print-dates').hidden=field.value==='unknown';
}
async function redraw(){
 records=await db.listRecords({kind});renderPrintYears();
 renderGraphs();clear('records');
 if(!records.length){$('records').append(element('li','まだ記録はありません。'));return;}
 const sorted=[...records].sort((a,b)=>{const ta=dateBounds(a.occurred)?.[0],tb=dateBounds(b.occurred)?.[0];return (tb||'').localeCompare(ta||'')||b.enteredAt.localeCompare(a.enteredAt)||b.id.localeCompare(a.id);});
 for(const r of sorted){
  const li=element('li');li.append(element('strong',stamp(r)),element('p',values(r)),element('p',jpStatus[await db.printStatus(r.id)]));
  if(r.body)li.append(element('p',r.body));
  for(const id of r.photoIds){const file=await db.getImage('photos',id,{thumbnail:true});if(file){const img=element('img');img.src=objectUrl('records',file);img.alt='保存した試験写真';li.append(img);}}
  const edit=element('button','編集');edit.addEventListener('click',()=>{if(!busy)setEdit(r);});$('records').append(li);
 }
}
async function run(id,fn){
 if(busy)return;busy=true;
 const controls=[...document.querySelectorAll('button, input, select, textarea')].filter(e=>!e.disabled);for(const c of controls)c.disabled=true;
 status(id,'');
 try{await fn();}catch(e){status(id,e.name==='QuotaExceededError'?'空き容量が足りません。既存の記録はそのままです。':e.message);}
 finally{busy=false;for(const c of controls)c.disabled=false;}
}
$('form').addEventListener('submit',event=>{event.preventDefault();});
/* Input is disabled in this fixed-fictional-data iPhone build.
$('form').addEventListener('submit',event=>{event.preventDefault();void run('entry-status',async()=>{
 const heightCm=measuredValue('height','身長',300),weightKg=measuredValue('weight','体重',500);
 if(heightCm===undefined&&weightKg===undefined)throw new Error('身長か体重を少なくとも1つ入力してください。');
 const precision=$('precision').value;
 const occurred=occurrence(precision==='unknown'?{precision}:{precision,date:$({day:'date',month:'month',year:'year'}[precision]).value});
 const prior=editing;
 const input={...(prior?{id:prior.id,photoIds:prior.photoIds}:{}),kind,title:'身長・体重の記録',heightCm,weightKg,occurred,body:$('memo').value};
 await db.saveRecord(input,{photos:[...$('photos').files],...(prior?{dataset:prior.dataset,expectedVersion:prior.version}:{})});
 resetForm();resetPrint();await redraw();status('entry-status','保存しました。');
});});
*/
$('precision').addEventListener('change',setupDateFields);
$('cancel-edit').addEventListener('click',()=>{resetForm();status('entry-status','');});
$('print-year').addEventListener('change',()=>{
 const year=$('print-year').value;
 $('print-dates').hidden=year==='unknown';
 $('from').value=/^\d{4}$/.test(year)?year+'-01-01':'';
 $('to').value=/^\d{4}$/.test(year)?year+'-12-31':'';
 resetPrint();renderGraphs();
});
for(const id of ['from','to','mono'])$(id).addEventListener('change',()=>{
 if(id!=='mono')$('print-year').value='';
 resetPrint();renderGraphs();
});

async function grayJpeg(bytes) {
 const image=await createImageBitmap(new Blob([bytes],{type:'image/jpeg'}));
 const canvas=element('canvas');
 const scale=Math.min(1,1600/Math.max(image.width,image.height));
 canvas.width=Math.max(1,Math.round(image.width*scale));canvas.height=Math.max(1,Math.round(image.height*scale));
 const ctx=canvas.getContext('2d');
 try{ctx.drawImage(image,0,0,canvas.width,canvas.height);}finally{image.close();}
 const pixels=ctx.getImageData(0,0,canvas.width,canvas.height);
 for(let i=0;i<pixels.data.length;i+=4){
  const y=Math.round(.2126*pixels.data[i]+.7152*pixels.data[i+1]+.0722*pixels.data[i+2]);
  pixels.data[i]=pixels.data[i+1]=pixels.data[i+2]=y;
 }
 ctx.putImageData(pixels,0,0);
 const blob=await new Promise((resolve,reject)=>canvas.toBlob(value=>value?resolve(value):reject(new Error('白黒写真を作成できません。')),'image/jpeg',.92));
 return new Uint8Array(await blob.arrayBuffer());
}

function growthGraphs(rows){
 return axes.map(([key,title,unit])=>({title,unit,model:chart(rows,key)}));
}
async function createOverviewPdf(){
 resetPrint();
 const graphs=growthGraphs(await db.listRecords({kind}));
 if(!graphs.some(g=>g.model))throw new Error('測った日が分かる記録がまだありません。明細では日付が分からない記録も印刷できます。');
 const file=await makeRecordPdf([],{period:'全期間のグラフ',graphOnly:true,mono:$('mono').checked,graphs});
 links('pdf',file,'A4 PDFを保存');
 status('print-status','全期間のグラフをA4縦1枚にまとめました。個々の明細は印刷済みになりません。');
}
async function createPdf(){
 resetPrint();
 const range=period(), r=selected(await db.listRecords({kind}),range);
 if(!r.length)throw new Error('この期間に印刷する記録がありません。');
 if(r.length>100)throw new Error('記録が100件を超えています。明細は年や短い期間に分けてください。グラフだけなら全期間をA4縦1枚にできます。');
 const capture=await db.capturePrint(r.map(x=>x.id));
 const overview={period:range.label,mono:$('mono').checked,graphs:growthGraphs(capture.entries)};
 const entries=[];
 let pending=[];
 function flush(){
  if(pending.length){entries.push({title:'測定記録一覧',dateLabel:'',text:pending.join('\n\n'),photos:[]});pending=[];}
 }
 for(const entry of capture.entries){
  const text=values(entry)+(entry.body?'\n'+entry.body:'');
  if(!entry.photos.length){pending.push(stamp(entry)+'　'+text);continue;}
  flush();
  const photos=[];
  for(const [i,photo] of entry.photos.entries()){
   try{const bytes=(await normalizeJpeg(photo)).bytes;photos.push(overview.mono?await grayJpeg(bytes):bytes);}catch{throw new Error(stamp(entry)+'の写真 '+(i+1)+' を確認できません。');}
  }
  entries.push({title:'測定記録と写真',dateLabel:stamp(entry),text,photos});
 }
 flush();
 const file=await makeRecordPdf(entries,overview);
 activePrint=capture;links('pdf',file,'A4 PDFを保存');$('print-done').hidden=true;
 status('print-status','PDFを作成しました。この試験では印刷済みを記録しません。');
}
$('print-overview').addEventListener('click',()=>run('print-status',createOverviewPdf));
$('print').addEventListener('click',()=>run('print-status',createPdf));
$('print-done').addEventListener('click',()=>run('print-status',async()=>{
 if(!activePrint||!confirm('紙への印刷を確認しましたか？'))return;
 await db.confirmPrint(activePrint,{confirmed:true});activePrint=undefined;$('print-done').hidden=true;
 await redraw();status('print-status','印刷を記録しました。');
}));
const consumePass=()=>{const value=$('pass').value;$('pass').value='';return value;};
async function releaseBackup(){
 clear('backups');$('release-backup').hidden=true;
 const prior=pendingBackup;pendingBackup=undefined;
 if(prior?.lease){
  try{await Promise.all(prior.names.map(name=>prior.lease.directory.removeEntry(name)));}
  finally{prior.lease.release();}
 }
}
$('backup').addEventListener('click',()=>run('backup-status',async()=>{
 await releaseBackup();
 const password=consumePass();
 const active=(await db.capacityReport()).find(entry=>entry.type==='active');
 const lease=active.bytes>16*1024**2?await holdScratch():undefined;
 if(active.bytes>16*1024**2&&!lease)throw new Error('この環境では大容量バックアップを書き出せません。試験記録は変更していません。');
 let output;
 try{output=await exportVolumes(db,password,{directory:lease?.directory});}
 catch(error){lease?.release();throw error;}
 pendingBackup={names:output.names,lease};
 for(const [index,file] of output.files.entries())links('backups',file,'バックアップ '+(index+1)+'/'+output.files.length+' を保存');
 $('release-backup').hidden=!lease;
 status('backup-status','試験バックアップを作りました。すべてのファイルを保存し、保存先で確認してください。');
}));
$('release-backup').addEventListener('click',()=>run('backup-status',async()=>{
 if(!confirm('保存先にすべてのファイルがありますか？ この画面の一時ファイルだけを片付けます。'))return;
 await releaseBackup();
 status('backup-status','一時ファイルを片付けました。');
}));
$('restore').addEventListener('click',()=>run('backup-status',async()=>{
 const files=[...$('backup-input').files];if(!files.length)throw new Error('試験用のファイルを選んでください。');
 if(!confirm('この試験画面だけを切り替えます。復元前の試験記録は保管します。続けますか？'))return;
 await restoreFoundation(db,files,consumePass(),{unpack:volumeParts});
 resetForm();resetPrint();$('backup-input').value='';await redraw();
 const d=await db.describe();status('backup-status','復元後 記録 '+d.counts.records+'件、写真 '+d.counts.photos+'枚。');
}));
async function seedSample(){
 const fixed=[['2023-08-02',83.2,11.1],['2024-02-01',87,12.1],['2024-08-01',91.5,13.2],['2025-02-01',95.1,14.1],['2025-08-01',98.7,15.2]];
 const prior=new Set((await db.listRecords({kind})).map(r=>r.occurred.date));
 for(const [i,[date,heightCm,weightKg]] of fixed.entries()){
  const id=date;
  if(prior.has(id))continue;
  const photos=i===fixed.length-1?[await (await fetch('./assets/sample-1.jpg')).blob()]:[];
  await db.saveRecord({kind,title:'架空の測定',heightCm,weightKg,occurred:{precision:'day',date},body:'試験用の架空記録'}, {photos});
 }
}
try{
 await seedSample();resetForm();await redraw();
 for(const id of ['print-year','print-overview','print'])$(id).disabled=false;
 status('sample-status','');
}catch(error){status('sample-status','見本を開けませんでした。');throw error;}

if (navigator.serviceWorker) navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'}).catch(()=>{});
