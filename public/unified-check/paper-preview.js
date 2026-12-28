// Read only locally generated PDF bytes. No external PDF URL, script, annotations or network fonts.
export function createPaperPreview({canvas,previous,next,status,container}){
 let generation=0,active,doc,task,page=0,total=0,rendering=false;
 const say=text=>status.textContent=text;
 const sync=()=>{
  previous.disabled=rendering||!doc||page<=1;
  next.disabled=rendering||!doc||page>=total;
 };
 const empty=()=>{canvas.width=canvas.height=1;canvas.hidden=true;};
 function close(){
  generation++;const old=active;
  task?.cancel();task=undefined;active=undefined;doc=undefined;page=total=0;rendering=false;
  empty();sync();say('');container.hidden=true;
  if(old)void old.destroy().catch(()=>{});
 }
 async function show(n,token,viewer){
  if(token!==generation||!doc||rendering||n<1||n>total)return;
  rendering=true;sync();say('紙面を表示中…');empty();
  let localPage;
  try{
   localPage=await doc.getPage(n);
   if(token!==generation)return;
   const base=localPage.getViewport({scale:1});
   const scale=Math.min(2,1800/base.width,2600/base.height,Math.sqrt(4000000/(base.width*base.height)));
   const viewport=localPage.getViewport({scale});
   // Render in a separate canvas; an interrupted worker never draws on the next preview.
   const temp=document.createElement('canvas');temp.width=Math.ceil(viewport.width);temp.height=Math.ceil(viewport.height);
   const render=viewer.renderPreviewPage(localPage,temp,viewport);task=render;
   await render.promise;
   if(token!==generation){temp.width=temp.height=1;return;}
   canvas.width=temp.width;canvas.height=temp.height;canvas.getContext('2d').drawImage(temp,0,0);
   temp.width=temp.height=1;canvas.hidden=false;page=n;say(page+' / '+total+' ページ');
  }catch(e){if(token===generation){empty();say('プレビューを表示できません。PDFを開くか保存して紙面を確認してください。');}}
  finally{try{localPage?.cleanup();}catch{}if(token===generation){rendering=false;task=undefined;sync();}}
 }
 let module;
 async function open(file){
  close();const token=generation;container.hidden=false;say('紙面プレビューを準備中…');rendering=true;sync();
  try{
   const [viewer,data]=await Promise.all([import('./viewer.js'),file.arrayBuffer()]);
   if(token!==generation)return;
   module=viewer;active=viewer.openPreview(new Uint8Array(data));const loaded=await active.promise;
   if(token!==generation)return;
   doc=loaded;total=doc.numPages;rendering=false;await show(1,token,viewer);
  }catch(e){if(token===generation){rendering=false;empty();say('プレビューを表示できません。PDFを開くか保存して紙面を確認してください。');sync();}}
 }
 previous.onclick=()=>void show(page-1,generation,module);
 next.onclick=()=>void show(page+1,generation,module);
 close();
 return {open,close,sync};
}
