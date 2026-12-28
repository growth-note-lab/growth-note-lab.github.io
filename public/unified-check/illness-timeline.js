import {occurrence,formatOccurrence,compareOccurrence} from './foundation/dates.js';
const $=id=>document.getElementById(id);
const fields=['kind','tooth','precision','day','month','year','time-kind','time','approx','note','temp','text'];
const control=k=>$('event-'+k);
const categories={illness:['発熱','嘔吐','排泄','食事','水分','服薬','受診','回復','その他'],teeth:['乳歯の萌出','永久歯の萌出','乳歯の脱落','永久歯の脱落','歯の治療','歯の外傷','その他']};
const toothOptions=['右上','左上','右下','左下'].flatMap(q=>[...Array.from('ABCDE',n=>q+' 乳歯 '+n),...Array.from('12345678',n=>q+' 永久歯 '+n)]);
const toothSet=new Set(toothOptions);
const toothPrefix='歯の位置：';
function splitTooth(text){const i=text.indexOf('\n');const first=i<0?text:text.slice(0,i);if(first.startsWith(toothPrefix)&&toothSet.has(first.slice(toothPrefix.length)))return {tooth:first.slice(toothPrefix.length),text:i<0?'':text.slice(i+1)};return {tooth:'',text};}
function composeTooth(tooth,text){if(!tooth)return text;if(!toothSet.has(tooth))throw Error('歯の位置が不正です。');return toothPrefix+tooth+'\n'+text;}

const nowDate=()=>{const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')};
export const formatEntered=(t)=>new Intl.DateTimeFormat('ja-JP',{timeZone:'Asia/Tokyo',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(t));
export function timelineEditor(){
 let rows=[],editing=-1,dirty=false,defaultDate,category='illness';
 control('tooth').append(new Option('位置不明・未記録',''),...toothOptions.map(x=>new Option(x,x)));
 const val=k=>control(k).value;
 const set=(k,v)=>control(k).value=v??'';
 const message=s=>$('event-status').textContent=s;
 function visibility(){
  const p=val('precision');
  for(const k of ['day','month','year'])control(k).hidden=p!==k;
  control('time-kind').disabled=p!=='day';
  control('time').hidden=p!=='day'||val('time-kind')!=='exact';
  control('approx').hidden=p!=='day'||val('time-kind')!=='approximate';
  $('event-temperature').hidden=category!=='illness'||val('kind')!=='発熱';
  $('event-tooth-box').hidden=category!=='teeth';
 }
 function clear(){
  editing=-1;dirty=false;for(const k of fields)set(k,'');
  set('precision','day');set('day',defaultDate??nowDate());set('month',(defaultDate??nowDate()).slice(0,7));set('year',(defaultDate??nowDate()).slice(0,4));set('time-kind','unknown');
  $('event-add').textContent='この経過を追加する';message('');visibility();
 }
 function render(){
  const ordered=rows.map((v,i)=>({v,i,id:v.id??'draft-'+i,enteredAt:v.enteredAt??'',occurred:v.occurred})).sort(compareOccurrence);
  const parent=$('timeline-list');parent.replaceChildren();
  if(!ordered.length){const p=document.createElement('p');p.textContent='経過はまだありません。';parent.append(p);}
  for(const {v,i} of ordered){const item=document.createElement('div');item.className='timeline-event';
   const h=document.createElement('strong');h.textContent=formatOccurrence(v.occurred)+'　'+v.kind;
   const body=document.createElement('p');body.textContent=[v.value===undefined?'':v.value+(v.unit??''),v.text].filter(Boolean).join('　');
   const meta=document.createElement('small');meta.textContent=v.enteredAt?'入力日時（日本時間） '+formatEntered(v.enteredAt):'新規・保存時に入力日時を記録';
   const b=document.createElement('button');b.type='button';b.textContent='この経過を編集';b.onclick=()=>{
    if(dirty&&!confirm('未追加の経過入力を取り消しますか？'))return;
    clear();editing=i;dirty=true;
    if(![...control('kind').options].some(o=>o.value===v.kind))control('kind').add(new Option(v.kind,v.kind));
    set('kind',v.kind);set('precision',v.occurred.precision);if(v.occurred.date)set(v.occurred.precision,v.occurred.date);
    set('time-kind',v.occurred.time?.kind??'unknown');set('time',v.occurred.time?.value);set('approx',v.occurred.time?.label);set('note',v.occurred.note);set('temp',v.value);const parsed=category==='teeth'?splitTooth(v.text):{tooth:'',text:v.text};set('tooth',parsed.tooth);set('text',parsed.text);
    $('event-add').textContent='この経過の変更を追加';visibility();message('編集後に経過の変更を追加し、記録全体を保存してください。');
   };item.append(h,body,meta,b);parent.append(item);
  }
 }
 for(const k of fields){control(k).addEventListener('input',()=>{dirty=true;visibility()});control(k).addEventListener('change',()=>{dirty=true;visibility()});}
 $('event-cancel').onclick=()=>{if(dirty&&!confirm('未追加の経過入力を取り消しますか？'))return;clear();};
 $('event-add').onclick=()=>{try{
  const kind=val('kind');if(!kind||(!categories[category].includes(kind)&&editing<0))throw Error('経過の種類を選択してください。');
  const precision=val('precision'), old=editing>=0?rows[editing]:undefined;
  const date=precision==='unknown'?undefined:val(precision).padStart(precision==='year'?4:0,'0');
  const timeKind=val('time-kind');
  let time;
  if(precision==='day'&&timeKind==='exact')time={kind:'exact',value:val('time'),...(old?.occurred.time?.offset&&old.occurred.time.value===val('time')?{offset:old.occurred.time.offset}:{})};
  if(precision==='day'&&timeKind==='approximate')time={kind:'approximate',label:val('approx')};
  const occurred=occurrence({precision,...(date===undefined?{}:{date}),...(time?{time}:{}),...(val('note')?{note:val('note')}:{})});
  const text=category==='teeth'?composeTooth(val('tooth'),val('text')):val('text');
  if(text.length>4000)throw Error('経過の説明を4000文字以内にしてください。');
  const next={...(old??{}),kind,text,occurred};
  if(category==='illness'&&kind==='発熱'){if(val('temp')===''){delete next.value;delete next.unit;}else{const t=Number(val('temp'));if(!Number.isFinite(t))throw Error('体温を確認してください。');next.value=t;next.unit='℃';}}
  else if(old?.kind!==kind&&(old?.value!==undefined||old?.unit!==undefined))throw Error('数値のある既存経過は種類を変更せず、別の経過を追加してください。');
  if(editing>=0)rows[editing]=next;else rows.push(next);clear();render();message('経過を追加しました。記録全体を保存すると確定します。');
 }catch(e){message(e.message);}};
 return {setCategory(k){if(!categories[k]||category===k)return;category=k;control('kind').replaceChildren(new Option('選択してください',''),...categories[k].map(x=>new Option(x,x)));$('timeline-heading').textContent=k==='teeth'?'歯の成長・治療の記録':'病気・体調の経過';clear();render();},hasDraft(){return dirty||rows.length>0;},reset(events=[],date){defaultDate=date;rows=events.map(e=>structuredClone(e));clear();render();},setVisible(on){$('illness-timeline').hidden=!on;$('events').hidden=on;},values(){if(dirty)throw Error('追加していない経過があります。経過を追加するか、入力を取り消してください。');return rows.map(e=>structuredClone(e));}};
}
