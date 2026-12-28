import {printArtwork} from './appearance.js';
import {ageAt,formatOccurrence} from './foundation/dates.js';
import {normalizeJpeg} from './foundation/jpeg.js';
import {makeRecordPdf} from './print.js';
import {makeRecordPdf as growthPdf} from './private-growth/print.js';
import {axes,chart} from './private-growth/growth-series.js';

async function grayJpeg(bytes){
 const image=await createImageBitmap(new Blob([bytes],{type:'image/jpeg'}));
 const canvas=document.createElement('canvas');canvas.width=image.width;canvas.height=image.height;
 const ctx=canvas.getContext('2d');
 try{ctx.drawImage(image,0,0);}finally{image.close();}
 try{
  const pixels=ctx.getImageData(0,0,canvas.width,canvas.height);
  for(let i=0;i<pixels.data.length;i+=4){const y=Math.round(.2126*pixels.data[i]+.7152*pixels.data[i+1]+.0722*pixels.data[i+2]);pixels.data[i]=pixels.data[i+1]=pixels.data[i+2]=y;}
  ctx.putImageData(pixels,0,0);
  const blob=await new Promise((ok,no)=>canvas.toBlob(b=>b?ok(b):no(Error('白黒写真を作成できません。')),'image/jpeg',.92));
  return new Uint8Array(await blob.arrayBuffer());
 }finally{canvas.width=canvas.height=1;}
}
export async function prepareUnifiedPrint(database,ids,{mono=false,periodLabel}={}){
 const capture=await database.capturePrint(ids),entries=[];
 const eventStamp=e=>new Intl.DateTimeFormat('ja-JP',{timeZone:'Asia/Tokyo',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(e.enteredAt));
 for(const [i,r] of capture.entries.entries()){
  const age=capture.birthDate?ageAt(capture.birthDate,r.occurred):{kind:'unknown'};
  const ageText=age.kind==='exact'?age.years+'歳'+age.months+'か月':age.kind==='approximate'?'月齢 '+age.minMonths+'〜'+age.maxMonths+'か月（概算）':'年齢・月齢不明';
  const measures=[r.heightCm===undefined?'':'身長 '+r.heightCm+' cm',r.weightKg===undefined?'':'体重 '+r.weightKg+' kg'].filter(Boolean).join('　');
  const events=r.events.map(e=>formatOccurrence(e.occurred)+'　'+e.kind+' '+(e.value??'')+(e.unit??'')+' '+e.text+(['illness','teeth'].includes(r.kind)?'\n入力日時（日本時間） '+eventStamp(e):''));
  const photos=[];
  for(const [j,photo] of r.photos.entries()){
   try{const {bytes}=await normalizeJpeg(photo);photos.push(mono?await grayJpeg(bytes):bytes);}
   catch(err){throw Error('記録 '+(i+1)+' の写真 '+(j+1)+' の印刷用JPEGを確認できません。 '+err.message);}
  }
  entries.push({title:r.title,dateLabel:formatOccurrence(r.occurred),text:[ageText,measures,r.body,...events].filter(Boolean).join('\n'),photos});
 }
 const artwork=await printArtwork(capture.artwork,mono);
 let file;
 if(periodLabel!==undefined){
  const grouped=[];let pending=[];
  const flush=()=>{if(pending.length){grouped.push({title:'測定記録一覧',dateLabel:'',text:pending.join('\n\n'),photos:[]});pending=[];}};
  for(const e of entries){if(e.photos.length){flush();grouped.push(e);}else pending.push(e.dateLabel+'　'+e.title+'\n'+e.text);}
  flush();
  file=await growthPdf(grouped,{period:periodLabel,mono,artwork,graphs:axes.map(([k,title,unit])=>({title,unit,model:chart(capture.entries,k)}))});
 }else file=await makeRecordPdf(entries,artwork);
 return {file,confirmPrinted:options=>database.confirmPrint(capture,{...options,requireCurrent:true})};
}
