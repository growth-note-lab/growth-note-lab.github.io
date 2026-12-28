import {photoKeeper} from './photo-keeper.js';
import {createPaperPreview} from './paper-preview.js';
import {appearanceEditor,printArtwork} from './appearance.js';
const targetName='taitai-unified-device-fictional-v1';
import {openFoundation} from './foundation/database.js';
import {formatOccurrence,occurrence,dateBounds,ageAt} from './foundation/dates.js';
import {prepareUnifiedPrint} from './unified-print.js';
import {makeRecordPdf} from './private-growth/print.js';
import {exportVolumes,holdScratch,volumeParts,discardScratch} from './foundation/volumes.js';
import {restoreFoundation} from './foundation/backup.js';
import {axes,chart} from './private-growth/growth-series.js';
import {categoryFields} from './category-fields.js';
import {timelineEditor} from './illness-timeline.js';
const $=id=>document.getElementById(id);
if(!['127.0.0.1','localhost','[::1]','growth-note-lab.github.io'].includes(location.hostname)||!location.pathname.startsWith('/unified-check/'))throw Error('架空データの実機試験専用です。');
const db=await openFoundation(targetName);
const labels={measurement:'身長・体重',growth:'旧測定記録',illness:'病気・体調',photos:'写真・日常',letter:'娘への手紙',size:'服・足サイズ',teeth:'歯の成長',vaccination:'予防接種',checkup:'健診',allergy:'アレルギー',history:'既往歴'};
const printLabels={printed:'印刷済み',unprinted:'未印刷',reprint:'要再印刷'};
const option=(k,v)=>new Option(v,k);
$('kind').append(...Object.entries(labels).filter(([k])=>k!=='growth').map(([k,v])=>option(k,v)));
$('filter').append(option('','すべて'),...Object.entries(labels).map(([k,v])=>option(k,v)));
const timeline=timelineEditor();
const details=categoryFields($('category-details'));
let profileBirth=null,profileSnapshot,editing,viewSet,viewRevision,formSet,formRevision,rows=[],page=0,busy=false,prepared,pdfUrl,urls=[],currentKind='photos';
const keeper=photoKeeper({db,container:$('photo-keeper'),summary:$('keeper-summary'),grid:$('keeper-grid'),prev:$('keeper-prev'),next:$('keeper-next'),pageLabel:$('keeper-page'),showError:t=>msg('edit-status',t)});
const paperPreview=createPaperPreview({canvas:$('preview-canvas'),previous:$('preview-prev'),next:$('preview-next'),status:$('preview-position'),container:$('paper-preview')});
const msg=(id,s)=>{$(id).textContent=s};
const el=(tag,s)=>{const e=document.createElement(tag);if(s!==undefined)e.textContent=s;return e;};
const dateNow=()=>{const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')};
const ageFor=r=>profileBirth?ageAt(profileBirth,r.occurred):{kind:'unknown'};
const ageLabel=r=>{const a=ageFor(r);return a.kind==='exact'?a.years+'歳'+a.months+'か月':a.kind==='approximate'?'月齢 '+a.minMonths+'〜'+a.maxMonths+'か月（概算）':'年齢・月齢不明';};
const values=r=>[r.heightCm!==undefined?'身長 '+r.heightCm+' cm':'',r.weightKg!==undefined?'体重 '+r.weightKg+' kg':''].filter(Boolean).join('　');
function dateFields(){for(const k of ['day','month','year'])$(k).hidden=$('precision').value!==k;}
function kindFields(){$('measure').hidden=$('kind').value!=='measurement';const k=$('kind').value;timeline.setCategory(k);timeline.setVisible(['illness','teeth'].includes(k));currentKind=k;}
function startNew(kind='photos'){keeper.close();editing=undefined;formSet=viewSet;formRevision=viewRevision;$('events').replaceChildren();$('form').reset();$('kind').disabled=false;$('kind').value=kind;$('day').value=dateNow();$('month').value=dateNow().slice(0,7);$('year').value=dateNow().slice(0,4);timeline.reset([],dateNow());details.reset(kind);msg('existing','');msg('preserved','');msg('edit-status','');msg('editor-title','記録を追加');$('editor').hidden=false;dateFields();kindFields();$('editor').scrollIntoView();}
async function startEdit(r){const fresh=await db.getRecord(r.id);if(!fresh||fresh.dataset!==r.dataset||fresh.version!==r.version)throw Error('記録が更新されました。検索し直してください。');startNew();editing=r;msg('editor-title','記録を編集');if(![...$('kind').options].some(o=>o.value===r.kind))$('kind').append(option(r.kind,labels[r.kind]??r.kind));$('kind').value=r.kind;$('kind').disabled=true;$('title').value=r.title;$('body').value=details.reset(r.kind,r.body);$('height').value=r.heightCm??'';$('weight').value=r.weightKg??'';$('precision').value=r.occurred.precision;
if(r.occurred.date)$(r.occurred.precision).value=r.occurred.date;
timeline.reset(fresh.events,r.occurred.precision==='day'?r.occurred.date:undefined);
for(const event of fresh.events){$('events').append(el('li',formatOccurrence(event.occurred)+'　'+event.kind+' '+(event.value??'')+(event.unit??'')+' '+event.text));}
msg('existing','追加する写真と使用中の写真は合計5枚までです。保管写真はバックアップにも残ります。');try{await keeper.open(r);}catch(e){keeper.close();editing=undefined;$('editor').hidden=true;throw e;}
msg('preserved','既存の日付の注記・時刻・経過記録は保持します。経過の編集は明示的な変更だけ保存します。');dateFields();kindFields();}
async function run(id,fn){if(busy)return;busy=true;const controls=[...document.querySelectorAll('button,input,select,textarea')].filter(c=>!c.disabled&&c.id!=='backup-cancel');controls.forEach(c=>c.disabled=true);try{msg(id,'');await fn();}catch(e){msg(id,e.name==='QuotaExceededError'?'空き容量が足りません。記録は変更されていません。':e.message);}finally{busy=false;controls.forEach(c=>c.disabled=false);$('prev').disabled=page===0;$('next').disabled=(page+1)*20>=rows.length;if(editing)$('kind').disabled=true;paperPreview.sync();keeper.sync();syncRetained();}}
function clearUrls(){for(const u of urls)URL.revokeObjectURL(u);urls=[];}
function resetPrint(){paperPreview.close();prepared=undefined;if(pdfUrl)URL.revokeObjectURL(pdfUrl);pdfUrl=undefined;$('pdf').replaceChildren();$('printed').hidden=true;$('print-area').hidden=true;}
async function render(){const before=await db.describe();if(before.set!==viewSet)throw Error('保存領域が切り替わりました。検索し直してください。');const fragment=document.createDocumentFragment(),newUrls=[];
if(!rows.length)fragment.append(el('li','該当する記録はありません。'));
for(const r of rows.slice(page*20,page*20+20)){const li=el('li');li.className='record';li.dataset.id=r.id;li.append(el('h3',r.title),el('p',(labels[r.kind]??r.kind)+'・'+formatOccurrence(r.occurred)),el('p',ageLabel(r)));const badge=el('p',printLabels[await db.printStatus(r.id)]);badge.className='badge';li.append(badge);
if(values(r))li.append(el('p',values(r)));if(r.body)li.append(el('p',r.body.length>180?r.body.slice(0,180)+'…':r.body));
for(const id of r.photoIds){const blob=await db.getImage('photos',id,{thumbnail:true});if(!blob)continue;const img=el('img');img.alt='試験用の写真';img.src=URL.createObjectURL(blob);newUrls.push(img.src);li.append(img);}
const actions=el('div');actions.className='actions wrap';const detail=el('button','詳細・編集');detail.onclick=()=>run('status',()=>startEdit(r));const print=el('button','PDFを作る');print.onclick=()=>run('status',()=>printRecords([r.id]));actions.append(detail,print);li.append(actions);fragment.append(li);}
const after=await db.describe();if(after.set!==before.set||after.revision!==before.revision){newUrls.forEach(u=>URL.revokeObjectURL(u));throw Error('記録が更新されました。検索し直してください。');}clearUrls();urls=newUrls;$('list').replaceChildren(fragment);msg('counts','該当 '+rows.length+' 件');msg('page',Math.min(page+1,Math.max(1,Math.ceil(rows.length/20)))+' / '+Math.max(1,Math.ceil(rows.length/20)));
$('prev').disabled=page===0;$('next').disabled=(page+1)*20>=rows.length;}
async function search(){msg('verify-status','');const before=await db.describe();const kind=$('filter').value||undefined;rows=await db.listRecords({kind,query:$('query').value,from:$('from').value||undefined,to:$('to').value||undefined});
const pref=await db.getPreferences();profileBirth=pref.profile?.birthDate??null;
const unit=$('age-unit').value;
if(unit){
 const read=id=>{const v=$(id).value;if(v==='')return null;const n=Number(v);if(!Number.isInteger(n)||n<0||n>1200)throw Error('年齢の範囲を整数で入力してください。');return n;};
 const low=read('age-from'),high=read('age-to');if(unit!=='unknown'&&low!==null&&high!==null&&low>high)throw Error('年齢の範囲が逆です。');
 rows=rows.filter(r=>{const a=ageFor(r);if(unit==='unknown')return a.kind==='unknown';if(a.kind==='unknown')return false;
  const lo=a.kind==='exact'?a.totalMonths:a.minMonths,hi=a.kind==='exact'?a.totalMonths:a.maxMonths;const d=unit==='year'?12:1;
  return (low===null||Math.floor(hi/d)>=low)&&(high===null||Math.floor(lo/d)<=high);
 });
}
const after=await db.describe();if(before.set!==after.set||before.revision!==after.revision)throw Error('記録が更新されました。検索し直してください。');viewSet=after.set;viewRevision=after.revision;rows.sort((a,b)=>(b.occurred.date||'').localeCompare(a.occurred.date||'')||b.enteredAt.localeCompare(a.enteredAt)||b.id.localeCompare(a.id));page=0;await render();await backupState();}
function newRecord(kind){if(busy)return;if(!$('editor').hidden&&!confirm('入力中の記録を取り消して新しく追加しますか？'))return;startNew(kind);}
$('new').onclick=()=>newRecord('photos');document.querySelectorAll('[data-new-kind]').forEach(b=>b.onclick=()=>newRecord(b.dataset.newKind));$('cancel').onclick=()=>{keeper.close();editing=undefined;$('editor').hidden=true};$('precision').onchange=dateFields;$('kind').onchange=()=>{if($('kind').value!==currentKind){if((['illness','teeth'].includes(currentKind)&&timeline.hasDraft())||details.hasValues()){if(!confirm('保存していない経過や記録項目を取り消して記録の種類を変更しますか？')){$('kind').value=currentKind;return;}timeline.reset([],dateNow());}details.reset($('kind').value);}kindFields();};
$('form').onsubmit=e=>{e.preventDefault();void run('edit-status',async()=>{const prior=editing;const p=$('precision').value;const date=p==='unknown'?undefined:$(p).value.padStart(p==='year'?4:0,'0');
const priorDate=prior?.occurred;
if(priorDate?.time&&(p!==priorDate.precision||date!==priorDate.date))throw Error('時刻を含む既存記録の日付変更はこの試作ではできません。');
const occurred=occurrence({precision:p,...(date===undefined?{}:{date}),...(priorDate?.note===undefined?{}:{note:priorDate.note}),...(priorDate?.time===undefined?{}:{time:priorDate.time})});
const kind=$('kind').value,input={kind,title:$('title').value.trim(),body:details.body($('body').value),occurred};
if(kind==='measurement'){for(const [id,k] of [['height','heightCm'],['weight','weightKg']])if($(id).value!=='')input[k]=Number($(id).value);if(input.heightCm===undefined&&input.weightKg===undefined)throw Error('身長か体重を入力してください。');}else if(prior){for(const k of ['heightCm','weightKg'])if(prior[k]!==undefined)input[k]=prior[k];}
if(prior){input.id=prior.id;input.photoIds=keeper.selected();}
const expected=prior?{dataset:prior.dataset,expectedVersion:prior.version,expectedRevision:formRevision}:{dataset:formSet,expectedRevision:formRevision};await db.saveRecord(input,{...expected,photos:$('sample-photo').checked?[new File([await (await fetch('./assets/sample-1.jpg')).blob()],'fictional-sample.jpg',{type:'image/jpeg'})]:[],...(['illness','teeth'].includes(kind)?{events:timeline.values()}:{})});
keeper.close();editing=undefined;$('editor').hidden=true;resetPrint();await search();msg('status','保存しました。');});};
const appearance=appearanceEditor(db,run,async()=>{resetPrint();await search();});
async function refreshProfile(){await appearance.refresh();const p=await db.getPreferences();profileSnapshot=JSON.stringify(p.profile??null);$('birth').value=p.profile?.birthDate??'';$('nickname').value=p.profile?.name??'';}
$('save-profile').onclick=()=>run('profile-status',async()=>{
 const old=await db.getPreferences();if((await db.describe()).set!==viewSet||old.revision!==viewRevision)throw Error('保存領域や記録が更新されました。検索し直してください。');if(!$('editor').hidden&&!confirm('編集途中の記録を閉じてプロフィールを保存しますか？'))return;if(profileSnapshot!==JSON.stringify(old.profile??null)){await refreshProfile();throw Error('記録が更新されました。プロフィールを確認して、もう一度入力してください。');}
 const birthDate=$('birth').value||null;
 if(birthDate&&birthDate>dateNow())throw Error('生年月日は未来の日付にできません。');
 if((old.profile?.birthDate??null)!==birthDate&&!confirm('生年月日を変更します。年齢の表示とPDFが変わるため、印刷済みの記録は要再印刷になります。よろしいですか？'))return;
 await db.saveProfile({id:'child',birthDate,name:$('nickname').value.trim()},{expectedRevision:old.revision});
 resetPrint();keeper.close();editing=undefined;$('editor').hidden=true;await refreshProfile();await search();msg('profile-status','プロフィールを保存しました。');
});
$('age-unit').onchange=()=>{$('age-range').hidden=!['year','month'].includes($('age-unit').value);};
$('search').onclick=()=>run('status',search);$('clear').onclick=()=>run('status',async()=>{for(const k of ['filter','query','from','to','age-unit','age-from','age-to'])$(k).value='';$('age-unit').onchange();await search()});
$('prev').onclick=()=>run('status',async()=>{if(page>0){page--;await render()}});$('next').onclick=()=>run('status',async()=>{if((page+1)*20<rows.length){page++;await render()}});
function displayPdf(file,canMark){resetPrint();pdfUrl=URL.createObjectURL(file);const a=el('a','A4 PDFを保存');a.className='button';a.href=pdfUrl;a.download=file.name;const b=el('a','PDFを開く');b.className='button';b.href=pdfUrl;b.target='_blank';b.rel='noopener';$('pdf').append(a,b);
if(navigator.canShare?.({files:[file]})){const share=el('button','共有・印刷');share.onclick=()=>navigator.share({files:[file]}).catch(e=>{if(e.name!=='AbortError')msg('print-status','共有できません。PDFを保存してください。')});$('pdf').append(share);}
$('printed').hidden=!canMark;$('print-area').hidden=false;msg('print-status',canMark?'PDFを作りました。紙面確認後だけ印刷済みを記録します。':'全期間のグラフ1枚です。個々の記録の印刷状態は変わりません。');$('print-area').scrollIntoView();void paperPreview.open(file);}
async function printRecords(ids){resetPrint();if((await db.describe()).set!==viewSet)throw Error('保存領域が切り替わりました。検索し直してください。');if(!ids.length)throw Error('対象がありません。');if(ids.length>100)throw Error('100件以下になるよう期間を絞ってください。');const print=await prepareUnifiedPrint(db,ids,{mono:$('mono').checked});displayPdf(print.file,true);prepared=print;}
$('print-list').onclick=()=>run('status',()=>printRecords(rows.map(r=>r.id)));
$('overview').onclick=()=>run('status',async()=>{const measurements=await db.listRecords({kind:'measurement'});const graphs=axes.map(([k,title,unit])=>({title,unit,model:chart(measurements,k)}));if(!graphs.some(g=>g.model))throw Error('測った日が分かる記録がありません。');const file=await makeRecordPdf([],{period:'全期間のグラフ',graphOnly:true,mono:$('mono').checked,graphs,artwork:await printArtwork(await db.appearanceSnapshot(),$('mono').checked)});displayPdf(file,false);});
$('growth-year').value=dateNow().slice(0,4);
$('growth-period').onchange=()=>{$('growth-year').hidden=$('growth-period').value!=='year';};
$('growth-details').onclick=()=>run('status',async()=>{
 resetPrint();const d=await db.describe();if(d.set!==viewSet)throw Error('保存領域が切り替わりました。検索し直してください。');
 let from=$('from').value,to=$('to').value,label=(from||'はじめから')+' 〜 '+(to||'最後まで');
 const mode=$('growth-period').value;
 if(mode==='year'){
  const year=Number($('growth-year').value);
  if(!Number.isInteger(year)||year<1||year>9999)throw Error('明細の年を入力してください。');
  const y=String(year).padStart(4,'0');from=y+'-01-01';to=y+'-12-31';label=y+'年';
 }else if(mode==='unknown'){from=to='';label='日付不明の記録';}
 else if(!from&&!to)label='全期間';
 if(from&&to&&from>to)throw Error('期間のはじめとおわりを確認してください。');
 let r=await db.listRecords({kind:'measurement'});
 r=r.filter(row=>{const span=dateBounds(row.occurred);if(mode==='unknown')return !span;if(!span)return !from&&!to;return (!from||span[1]>=from)&&(!to||span[0]<=to);});
 if(!r.length)throw Error('この期間に測定記録がありません。');
 if(r.length>100)throw Error('100件以下になるよう期間を絞ってください。');
 const before=await db.describe();if(d.set!==before.set||d.revision!==before.revision)throw Error('測定記録が変更されました。もう一度実行してください。');
 const print=await prepareUnifiedPrint(db,r.map(row=>row.id),{mono:$('mono').checked,periodLabel:label});displayPdf(print.file,true);prepared=print;
});
$('printed').onclick=()=>run('print-status',async()=>{if(!prepared||!confirm('紙面を確認しましたか？'))return;try{await prepared.confirmPrinted({confirmed:true});}catch(e){if(e.message.includes('紙面作成後に記録が変更')){prepared=undefined;$('printed').hidden=true;}throw e;}prepared=undefined;$('printed').hidden=true;await search();msg('print-status','印刷済みを記録しました。')});
$('close-print').onclick=resetPrint;
const binding='unified-device-fictional-v1';
let backup,controller;
async function backupState(){const b=await db.backupStatus();msg('backup-state',b.last?'保存確認：'+new Date(b.last.confirmedAt).toLocaleString('ja-JP')+(!b.sameSet?' / 別の保存領域を確認済み。現在の記録は未確認':b.changed?' / 確認後に変更あり':' / 変更なし'):'保存確認：まだありません');}
function password(){return 'fictional-device-trial-only';}
async function discardBackup(){if(!backup)return;const old=backup;backup=undefined;old.urls.forEach(u=>URL.revokeObjectURL(u));$('backup-files').replaceChildren();$('backup-confirm').hidden=true;try{if(old.lease)for(const name of old.names)await old.lease.directory.removeEntry(name);}finally{old.lease?.release();}}
$('backup').onclick=()=>run('backup-status',async()=>{
 if(backup&&!confirm('前のバックアップの保存ボタンを閉じて作り直しますか？'))return;
 await discardBackup();const phrase=password();const active=(await db.capacityReport()).find(a=>a.type==='active');
 let lease;let output;controller=new AbortController();$('backup-cancel').hidden=false;
 try{if(active.bytes>16*1024**2){lease=await holdScratch();if(!lease)throw Error('大容量の逐次書き出しに対応していません。');}
 output=await exportVolumes(db,phrase,{directory:lease?.directory,limit:48*1024**2,binding,signal:controller.signal,onProgress:b=>msg('backup-status','暗号化中 '+Math.round(b/1024**2)+' MB')});
 backup={...output,lease,urls:[]};
 output.files.forEach((file,i)=>{const a=el('a','保存 '+(i+1)+' / '+output.files.length+'（'+Math.ceil(file.size/1024)+' KB）');a.className='button';a.href=URL.createObjectURL(file);backup.urls.push(a.href);a.download='taitai-unified-'+(i+1)+'of'+output.files.length+'-'+file.name.slice(7);$('backup-files').append(a);});
 $('backup-confirm').hidden=false;msg('backup-status','全 '+output.files.length+' 個を保存してください。試験専用の合言葉は自動使用します。');
 }catch(e){lease?.release();if(controller.signal.aborted)msg('backup-status','書き出しを中止しました。記録はそのままです。');else throw e;}
 finally{controller=undefined;$('backup-cancel').hidden=true;}
});
$('backup-confirm').onclick=()=>run('backup-status',async()=>{if(!backup||!confirm('保存先で全ファイルを確認しましたか？'))return;await db.confirmBackup(backup.snapshot,{confirmed:true});await discardBackup();await backupState();msg('backup-status','保存確認を記録しました。');});
$('restore-files').onchange=()=>{
 const selected=[...$('restore-files').files];msg('verify-status','');
 if(!selected.length){msg('selection-status','ファイル未選択');return;}
 const named=selected.map(f=>/^taitai-unified-(\d+)of(\d+)-([0-9a-f-]{36})-(\d+)\.taitai$/i.exec(f.name));
 if(named.every(Boolean)){
  const [_,part,total,set]=named[0],n=Number(total);
  if(!Number.isSafeInteger(n)||n<1||n>10000){msg('selection-status','ファイル名の分割数を確認できません。内容を検証します。');return;}
  const same=named.every(m=>m[2]===total&&m[3]===set&&Number(m[1])>=1&&Number(m[1])<=n&&m[1]===m[4]);
  const unique=new Set(named.map(m=>Number(m[1])));
  if(!same){msg('selection-status','異なる組・不正な番号のファイル名があります。内容の検証が必要です。');return;}
  if(unique.size!==selected.length){msg('selection-status','同じ番号が複数選ばれています。');return;}
  const missing=Array.from({length:n},(_,i)=>i+1).filter(x=>!unique.has(x));
  msg('selection-status',unique.size+' / '+n+' 個を選択'+(missing.length?'。未選択：'+missing.slice(0,20).join('、')+(missing.length>20?' ほか':''):'。復元時に内容を検証します。'));
 }else msg('selection-status',selected.length+' 個を選択。保存した同じ組のファイルをすべて選び、内容を検証します。');
};
let retainedOverview;
function syncRetained(){
 const chosen=retainedOverview?.areas.find(a=>a.id===$('retained-choice').value);
 $('retained-switch').disabled=!chosen||retainedOverview.pending;
 if(!chosen){msg('retained-summary',retainedOverview?.pending?'復元作業が残っています。終了・片付け後に確認してください。':'');return;}
 const active=retainedOverview.current;
 msg('retained-summary','現在：記録 '+active.records+'件・写真 '+active.photos+'枚 → 選択：記録 '+chosen.records+'件・写真 '+chosen.photos+'枚。');
}
$('retained-choice').onchange=syncRetained;
$('retained-switch').onclick=()=>run('capacity-status',async()=>{
 const chosen=retainedOverview?.areas.find(a=>a.id===$('retained-choice').value);
 if(!chosen||retainedOverview.pending)throw Error('容量を確認し直してください。');
 if(backup)throw Error('先にバックアップの保存確認を終えるか、画面を開き直してください。');
 if(!$('editor').hidden)throw Error('編集中の記録を保存するか、編集を取り消してください。');
 const active=retainedOverview.current;
 if(!confirm('現在の記録 '+active.records+'件・写真 '+active.photos+'枚を保管し、選んだ記録 '+chosen.records+'件・写真 '+chosen.photos+'枚に切り替えます。どちらも削除しません。よろしいですか？'))return;
 try{await db.activateRetained(chosen.id,{expected:{set:active.id,revision:active.revision},retainedAt:chosen.at,confirmed:true});}
 catch(e){await showCapacity();throw e;}
 resetPrint();keeper.close();editing=undefined;$('editor').hidden=true;for(const k of ['filter','query','from','to','age-unit','age-from','age-to'])$(k).value='';$('age-unit').onchange();
 await refreshProfile();await search();await showCapacity();msg('capacity-status','選んだ記録に切り替えました。切替前の記録も保管されています。新しいバックアップを保存してください。');
});
async function showCapacity(){
 const areas=await db.capacityReport();const list=$('capacity-list');list.replaceChildren();
 const kept=areas.filter(a=>a.type==='retained').sort((a,b)=>String(b.at).localeCompare(String(a.at)));
 retainedOverview={areas:kept,current:areas.find(a=>a.type==='active'),pending:areas.some(a=>['abandoned','pending'].includes(a.type))};
 $('retained-control').hidden=!kept.length;
 $('retained-choice').replaceChildren(new Option('選択してください',''),...kept.map((a,i)=>new Option((i+1)+'：'+new Date(a.at).toLocaleString('ja-JP',{timeZone:'Asia/Tokyo'})+'／記録 '+a.records+'件・写真 '+a.photos+'枚',a.id)));syncRetained();
 const mb=n=>(n/1024**2).toFixed(1)+' MB';
 const labels={active:'現在の記録',retained:'復元前の保管記録',abandoned:'中断された復元作業',pending:'処理中または確認できない作業'};
 for(const a of areas)list.append(el('li',labels[a.type]+'：記録 '+a.records+' 件、写真 '+a.photos+' 枚、推定 '+mb(a.bytes)));
 try{const e=await navigator.storage?.estimate?.();if(Number.isFinite(e?.usage)&&Number.isFinite(e?.quota))list.append(el('li','ブラウザー全体の利用領域（概算）：'+mb(e.usage)+' / '+mb(e.quota)));}catch{}
}
$('capacity').onclick=()=>run('capacity-status',showCapacity);
$('cleanup').onclick=()=>run('capacity-status',async()=>{
 if(!confirm('中断した書き出し用一時ファイルと未確定の復元作業だけを片付けますか？ 現在・保管中の記録は残します。'))return;
 if(backup)throw Error('保存確認を終えるか、先に書き出しを閉じてください。');
 const areas=await db.capacityReport();let count=0;
 for(const area of areas)if(area.type==='abandoned'&&await db.discardArea(area,true))count++;
 let scratch='';try{scratch='書き出し一時ファイル '+await discardScratch()+' 個。';}catch(e){scratch='書き出し一時ファイルは確認できませんでした。';}
 await showCapacity();msg('capacity-status','未確定の復元作業 '+count+' 件を片付けました。'+scratch+'現在・保管中の記録は変更していません。');
});
// Compare selected disk copies with the just-generated archive, ignoring names and order.
async function exactFile(a,b,signal){
 if(a.size!==b.size)return false;
 for(let offset=0;offset<a.size;offset+=1024*1024){
  signal.throwIfAborted();
  const ab=new Uint8Array(await a.slice(offset,offset+1024*1024).arrayBuffer()),bb=new Uint8Array(await b.slice(offset,offset+1024*1024).arrayBuffer());
  if(!ab.every((v,i)=>v===bb[i]))return false;
 }
 return true;
}
async function exactSet(selected,expected,signal){
 if(selected.length!==expected.length)return false;
 const remaining=expected.slice();
 for(const f of selected){
  let found=-1;for(let i=0;i<remaining.length;i++)if(await exactFile(f,remaining[i],signal)){found=i;break;}
  if(found<0)return false;
  remaining.splice(found,1);
 }
 return true;
}
$('verify-backup').onclick=()=>run('verify-status',async()=>{
 const files=[...$('restore-files').files];if(!files.length)throw Error('保存した試験ファイルをすべて選択してください。');
 const phrase=password();controller=new AbortController();$('backup-cancel').hidden=false;
 try{
  const result=await restoreFoundation(db,files,phrase,{unpack:volumeParts,expectedBinding:binding,verifyOnly:true,signal:controller.signal,onProgress:(n,total)=>msg('verify-status','検証中 '+n+' / '+total)});
  let same='';
  if(backup){
   const match=await exactSet(files,backup.files,controller.signal),active=await db.describe();
   same=match?' 今回書き出したファイルと一致。'+(active.set===backup.snapshot.set&&active.revision===backup.snapshot.revision?'現在の記録の版です。':'書き出し後に記録が変更されています。'):' 今回書き出した組とは異なります。';
  }
  msg('verify-status','検証成功：記録 '+result.counts.records+' 件、写真 '+result.counts.photos+' 枚、絵 '+result.counts.illustrations+' 枚。現在の記録はそのままです。'+same);
 }catch(e){if(controller.signal.aborted)msg('verify-status','検証を中止しました。記録はそのままです。');else throw e;}
 finally{controller=undefined;$('backup-cancel').hidden=true;}
});
$('restore').onclick=()=>run('backup-status',async()=>{
 const files=[...$('restore-files').files];if(!files.length)throw Error('試験用ファイルを選択してください。');
 if(!confirm('現在の記録を保管し、ファイルの検証に成功した場合だけ切り替えます。試験ファイルですか？'))return;
 const phrase=password();controller=new AbortController();$('backup-cancel').hidden=false;
 try{await restoreFoundation(db,files,phrase,{unpack:volumeParts,expectedBinding:binding,signal:controller.signal,onProgress:(n,total)=>msg('backup-status','検証中 '+n+' / '+total)});
 keeper.close();editing=undefined;$('editor').hidden=true;$('restore-files').value='';msg('selection-status','');resetPrint();await refreshProfile();await search();const info=await db.describe();await showCapacity();$('trial-capacity').open=true;msg('backup-status','復元後 記録 '+info.counts.records+' 件、写真 '+info.counts.photos+' 枚。');
 }catch(e){if(controller.signal.aborted)msg('backup-status','復元を中止しました。記録はそのままです。');else throw e;}
 finally{controller=undefined;$('backup-cancel').hidden=true;}
});
$('backup-cancel').onclick=()=>controller?.abort();
await refreshProfile();await search();

// Device checklist helpers, only in this isolated synthetic trial.
async function addFixture(which){
 await run('trial-status', async()=>{
  if(!$('editor').hidden)throw Error('編集中の記録を保存するか、取り消してください。');
  const title=which==='A'?'架空見本A：身長・体重':'架空見本B：日常の記録';
  if((await db.listRecords({})).some(r=>r.title===title))throw Error('この見本は追加済みです。記録一覧を確認してください。');
  const before=await db.describe();
  if(before.set!==viewSet||before.revision!==viewRevision)throw Error('記録一覧を検索し直してください。');
  startNew(which==='A'?'measurement':'photos');
  $('title').value=title;$('day').value=which==='A'?'2026-05-06':'2026-05-07';
  if(which==='A'){$('height').value='91.5';$('weight').value='13.2';$('sample-photo').checked=true;}
  $('body').value='実機試験だけの架空記録です。';
  msg('trial-status','見本を入力しました。保存するを押してください。');
 });
}
$('trial-a').onclick=()=>addFixture('A');
$('trial-b').onclick=()=>addFixture('B');
