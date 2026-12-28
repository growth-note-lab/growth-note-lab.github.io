// Only changes which existing photo IDs are included in the current record.
// Stored images remain associated with that record and are included in backups.
export function photoKeeper({db,container,summary,grid,prev,next,pageLabel,showError}){
 let active,ids=[],chosen=new Set(),page=0,urls=[],serial=0,drawing=false;
 const clear=()=>{urls.forEach(u=>URL.revokeObjectURL(u));urls=[];grid.replaceChildren();};
 const sync=()=>{prev.disabled=drawing||page===0;next.disabled=drawing||(page+1)*10>=ids.length;};
 function close(){serial++;drawing=false;active=undefined;ids=[];chosen=new Set();page=0;clear();container.hidden=true;summary.textContent='';pageLabel.textContent='';sync();}
 async function render(){
  if(!active)return;
  const ticket=++serial,context=active;drawing=true;sync();clear();const fragment=document.createDocumentFragment(),local=[];
  try{
   for(const id of ids.slice(page*10,page*10+10)){
    const blob=await db.getImage('photos',id,{thumbnail:true,dataset:context.dataset});
    if(ticket!==serial)return;
    const label=document.createElement('label');label.className='keeper-item';const img=document.createElement('img');img.alt='保存写真 '+(ids.indexOf(id)+1);
    if(blob){img.src=URL.createObjectURL(blob);local.push(img.src);}
    const input=document.createElement('input');input.type='checkbox';input.checked=chosen.has(id);input.dataset.photoId=id;
    const text=document.createElement('span');const update=()=>text.textContent=input.checked?'記録・PDFに使う':'保管のみ';
    input.onchange=()=>{if(input.checked&&chosen.size>=5){input.checked=false;showError('記録に使う写真は5枚までです。先に保管する写真を選んでください。');return;}if(input.checked)chosen.add(id);else chosen.delete(id);update();updateSummary();};
    update();label.append(img,input,text);fragment.append(label);
   }
   const current=await db.getRecord(context.id);
   if(ticket!==serial)return;
   if(!current||current.dataset!==context.dataset||current.version!==context.version)throw Error('記録が他の画面で更新されました。編集を開き直してください。');
   urls=local.splice(0);grid.append(fragment);pageLabel.textContent=(page+1)+' / '+Math.max(1,Math.ceil(ids.length/10));
   updateSummary();
  }catch(e){if(ticket===serial)showError(e.message);}
  finally{local.forEach(u=>URL.revokeObjectURL(u));if(ticket===serial){drawing=false;sync();}}
 }
 function updateSummary(){summary.textContent='記録に使う '+chosen.size+' 枚／保管のみ '+(ids.length-chosen.size)+' 枚。チェックを外しても写真は消えません。';}
 async function open(record){
  close();active=record;const ticket=serial;
  const album=await db.photoAlbum(record.id,{dataset:record.dataset,expectedVersion:record.version});
  if(ticket!==serial)return;
  chosen=new Set(record.photoIds);ids=[...record.photoIds,...album.filter(id=>!chosen.has(id))];container.hidden=!ids.length;
  if(ids.length)await render();
 }
 prev.onclick=()=>{if(page>0&&!drawing){page--;void render();}};
 next.onclick=()=>{if((page+1)*10<ids.length&&!drawing){page++;void render();}};
 close();
 return {open,close,sync,selected:()=>[...chosen]};
}
