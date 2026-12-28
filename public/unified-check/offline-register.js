// Private preview only; cache the verified bundled assets, never user records.
import {appVersion} from './app-version.js';
const out=document.getElementById('offline-status');
if (!('serviceWorker' in navigator))out.textContent='このブラウザーではオフライン起動を確認できません。';
else try {
 const candidate=await navigator.serviceWorker.getRegistration('./');
 const existing=candidate?.scope===new URL('./',location.href).href?candidate:undefined;
 const registration=existing||await navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'});
 if(existing&&navigator.onLine)void registration.update().catch(()=>{});
 await navigator.serviceWorker.ready;
 const check=()=>{
  const controller=navigator.serviceWorker.controller;
  if(!controller){out.textContent='準備中。再読み込み後に確認してください。';return;}
  const channel=new MessageChannel();
  let timer=setTimeout(()=>{channel.port1.close();out.textContent='オフラインの版を照合できません。';},2000);
  channel.port1.onmessage=({data})=>{
   clearTimeout(timer);channel.port1.close();
   if(controller!==navigator.serviceWorker.controller)return;
   out.textContent=data===appVersion?'オフラインで開ける状態です。':'更新準備中。すべての試験画面を閉じて開き直してください。';
  };
  controller.postMessage('taitai-version',[channel.port2]);
 };
 navigator.serviceWorker.addEventListener('controllerchange',check);
 check();
} catch {out.textContent='オフラインの準備ができませんでした。記録は変更されていません。';}
