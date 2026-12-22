import {makePairedBackup,restorePairedBackup} from './paired-backup.js';
import {prepareTrial} from './trial-init.js';
import {assertPair,startPair,trialMode} from './backup-route.js';
const $=id=>document.getElementById('pair-'+id);
let controller,download,done=false;
const status=msg=>{$('status').textContent=msg;};
const controls=['pass','again','file','restore','make'];
async function action(fn) {
  if(controller||done)return;
  controller=new AbortController();
  controls.forEach(id=>{$(id).disabled=true;});
  $('cancel').hidden=false;
  try{assertPair(startPair);await fn(controller.signal);}
  catch(e){status(e.name==='AbortError'?'中止しました。表示中の記録はそのままです。':e.name==='QuotaExceededError'?'空き容量が不足しています。表示中の記録はそのままです。':e.message);}
  finally{controls.forEach(id=>{$(id).disabled=done||(id==='make'&&trialMode!=='source')||(id==='restore'&&trialMode!=='target');});$('cancel').hidden=true;controller=undefined;}
}
function password(){return {p:'taitai-split-test-2026',again:'taitai-split-test-2026'};}
$('cancel').onclick=()=>controller?.abort();
$('make').onclick=()=>action(async signal=>{
  const {p,again}=password();
  if(p!==again)throw Error('合言葉が一致しません。');
  if(p.length<12||p.length>256)throw Error('合言葉は12〜256文字です。');
  if(download&&!confirm('前のファイルは保存済みですか？ 保存ボタンが置き換わります。'))return;
  if(download){download.urls.forEach(url=>URL.revokeObjectURL(url));await download.clean();download=undefined;$('result').replaceChildren();}
  status('まとめバックアップを作成しています…');
  const {files,clean}=await makePairedBackup(p,{signal});
  const urls=[];$('result').replaceChildren();
  for(const [i,file] of files.entries()){
    const row=document.createElement('p');
    const a=document.createElement('a');a.className='button';a.href=URL.createObjectURL(file);a.download=file.name;
    a.textContent=files.length===1?'まとめバックアップを保存する':'分割ファイル '+(i+1)+' / '+files.length+' を保存';
    urls.push(a.href);row.append(a);
    if(navigator.canShare?.({files:[file]})){
      const share=document.createElement('button');share.textContent='共有・ファイルに保存';share.onclick=()=>navigator.share({files:[file]}).catch(e=>{if(e.name!=='AbortError')status('共有できませんでした。保存リンクをお試しください。');});row.append(share);
    }
    $('result').append(row);
  }
  if(files.length>1&&files.length<=4&&files.reduce((sum,f)=>sum+f.size,0)<=128*1024**2&&navigator.canShare?.({files})){
    const shareAll=document.createElement('button');shareAll.className='primary';shareAll.textContent='全部をまとめて共有・保存';
    shareAll.onclick=()=>navigator.share({files}).catch(e=>{if(e.name!=='AbortError')status('まとめて共有できませんでした。各ファイルの保存リンクをお試しください。');});
    $('result').prepend(shareAll);
  }
  download={urls,clean};
  status('ファイルができました。'+(files.length===1?'保存先にあることを確認してください。':files.length+' 個すべてを同じ場所に保存してください。'));

});
$('restore').onclick=()=>action(async signal=>{
  const file=[...$('file').files];
  if(!file.length)throw Error('まとめバックアップを選んでください。');
  const {p}=password();
  if(p.length<12||p.length>256)throw Error('合言葉は12〜256文字です。');
  status('復元するファイルを確認しています…');
  const result=await restorePairedBackup(file,p,{signal,onProgress:(n,total)=>status('復元を確認中：'+n+' / '+total),
    beforeActivate:info=>{
      if(!confirm('既存の記録 '+info.base+'件、成長記録 '+info.growth+'件、成長記録の写真 '+info.photos+'枚に切り替えます。今のデータは消去しません。'))throw new DOMException('中止','AbortError');
    }});
  done=true;$('file').value='';document.getElementById('selection-status').textContent='2つのファイルの内容を検証しました。';await prepareTrial();
  status('復元しました。既存の記録 '+result.base+'件、成長記録 '+result.growth+'件、成長記録の写真 '+result.photos+'枚。');
});
try{await prepareTrial();$('make').disabled=trialMode!=='source';$('restore').disabled=trialMode!=='target';}catch(e){status('試験準備に失敗しました。'+e.message);}
