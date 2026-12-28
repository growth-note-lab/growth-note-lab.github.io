const $=id=>document.getElementById(id);
const defaultSettings={id:'appearance',theme:'natural',opacity:.08,headingId:null,watermarkId:null,showHeading:false,showWatermark:false};
export function appearanceEditor(db,run,afterSave){
 let snapshot,urls=[],libraryUrl;
 function dispose(){if(libraryUrl)URL.revokeObjectURL(libraryUrl);libraryUrl=undefined;urls.forEach(u=>URL.revokeObjectURL(u));urls=[];}
 async function refresh(){
  dispose();
  const before=await db.describe(),pref=await db.getPreferences();
  const s={...defaultSettings,...pref.settings};
  $('theme').value=s.theme;$('watermark-opacity').value=Math.round(Math.min(.15,s.opacity)*100);
  document.documentElement.dataset.theme=s.theme;
  for(const [kind,ref,flag] of [['heading','headingId','showHeading'],['watermark','watermarkId','showWatermark']]){
   $(kind+'-file').value='';$('show-'+kind).checked=s[flag];const target=$(kind+'-preview');target.replaceChildren();
   if(s[ref]){
    const blob=await db.getImage('illustrations',s[ref]);if(!blob)throw Error('保存した絵が見つかりません。');
    const url=URL.createObjectURL(blob);urls.push(url);
    const image=document.createElement('img');image.src=url;image.alt='保存した見本絵';
    const a=document.createElement('a');a.href=url;a.download='taitai-'+kind+'.png';a.className='button';a.textContent='保存した絵を取り出す';
    target.append(image,a);
   }
  }
  $('art-library-preview').replaceChildren();
  const saved=await db.listIllustrations(),picker=$('art-library');picker.replaceChildren(new Option('絵を選ぶ',''),...saved.map((id,i)=>new Option('保存した絵 '+(i+1)+(id===s.headingId?'（現在の見出し）':'')+(id===s.watermarkId?'（現在の透かし）':''),id)));
  const after=await db.describe();if(before.set!==after.set||before.revision!==after.revision)throw Error('別の画面で記録が変わりました。開き直してください。');
  snapshot={settings:s,set:before.set,revision:pref.revision};
 }
 $('art-library').onchange=()=>run('appearance-status',async()=>{
  if(libraryUrl)URL.revokeObjectURL(libraryUrl);libraryUrl=undefined;
  const target=$('art-library-preview');target.replaceChildren();
  const id=$('art-library').value;if(!id)return;
  const old=await db.describe();if(old.set!==snapshot.set)throw Error('保存領域が変わりました。開き直してください。');
  const image=await db.getImage('illustrations',id);
  if(!image||(await db.describe()).set!==old.set)throw Error('保存した絵を確認できません。');
  libraryUrl=URL.createObjectURL(image);const preview=document.createElement('img');preview.src=libraryUrl;preview.alt='以前に保存した絵';
  const save=document.createElement('a');save.className='button';save.href=libraryUrl;save.download='taitai-art.png';save.textContent='絵を取り出す';target.append(preview,save);
 });
 for(const kind of ['heading','watermark'])$(kind+'-file').onchange=()=>{if($(kind+'-file').files.length) $('show-'+kind).checked=true;};
 $('save-appearance').onclick=()=>run('appearance-status',async()=>{
  // Record changes may have advanced revision; verify the displayed settings and generation instead of overwriting unseen changes.
  const before=await db.describe(),pref=await db.getPreferences();
  if(before.set!==snapshot.set||before.revision!==pref.revision||JSON.stringify({...defaultSettings,...pref.settings})!==JSON.stringify(snapshot.settings))throw Error('別の画面で設定が変わりました。開き直してください。');
  const headingFile=$('heading-file').files[0],watermarkFile=$('watermark-file').files[0];
  const s={...snapshot.settings,theme:$('theme').value,opacity:Number($('watermark-opacity').value)/100,showHeading:$('show-heading').checked,showWatermark:$('show-watermark').checked};
  if(!Number.isFinite(s.opacity)||s.opacity<0||s.opacity>.15)throw Error('透かしの濃さは0〜15％です。');
  if(s.showHeading&&!s.headingId&&!headingFile||s.showWatermark&&!s.watermarkId&&!watermarkFile)throw Error('表示する絵を選んでください。');
  await db.saveAppearance(s,{headingFile,watermarkFile,expectedRevision:pref.revision,expectedSet:before.set});
  await refresh();await afterSave();$('appearance-status').textContent='設定を保存しました。元の絵と記録は残っています。';
 });
 return {refresh};
}
async function grayPng(blob){
 const bitmap=await createImageBitmap(blob),canvas=document.createElement('canvas');canvas.width=bitmap.width;canvas.height=bitmap.height;
 const ctx=canvas.getContext('2d');
 try{ctx.drawImage(bitmap,0,0);const pixels=ctx.getImageData(0,0,canvas.width,canvas.height);
 for(let i=0;i<pixels.data.length;i+=4){const y=Math.round(.2126*pixels.data[i]+.7152*pixels.data[i+1]+.0722*pixels.data[i+2]);pixels.data[i]=pixels.data[i+1]=pixels.data[i+2]=y;}
 ctx.putImageData(pixels,0,0);return await new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('白黒の絵を作れません。')),'image/png'));
 }finally{bitmap.close();canvas.width=canvas.height=1;}
}
export async function printArtwork(artwork,mono){
 if(!artwork)return {};
 return {...artwork,...(mono&&artwork.heading?{heading:await grayPng(artwork.heading)}:{}),...(mono&&artwork.watermark?{watermark:await grayPng(artwork.watermark)}:{})};
}
