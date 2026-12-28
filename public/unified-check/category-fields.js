/* Human-readable fields are stored inside the existing body format so that old
 * recovery readers and printable files keep the information without a migration. */
const schemas={
 vaccination:[['vaccine','ワクチン名'],['dose','接種回数'],['product','製品名・ロット'],['clinic','接種した医療機関'],['reaction','接種後の様子']],
 checkup:[['checkup','健診の種類'],['clinic','健診した医療機関'],['height','身長（cm）'],['weight','体重（kg）'],['result','結果・指摘事項'],['next','次回の予定']],
 allergy:[['allergen','原因・疑われるもの'],['status','確認状況',['不明','疑い','医療機関で確認','確認済み（その他）']],['symptoms','症状'],['clinic','確認した医療機関'],['care','医療機関からの説明・対応']],
 history:[['condition','病気・けが・処置など'],['clinic','医療機関'],['course','経過'],['status','現在の状況（分かる範囲）']],
 size:[['foot','足のサイズ（cm）'],['shoes','靴のサイズ'],['clothing','服のサイズ'],['brand','ブランド・製品'],['fit','着用した様子']],
 letter:[['author','差出人',['トト','ママ','その他']],['occasion','書いたきっかけ']],
 photos:[['daily','日常の種類',['できるようになったこと','好きなもの','食べ物','遊び・興味','日常の出来事','その他']]]
};
const heading='【記録項目】',separator='【本文】';
const fieldLine=(label,value)=>label+'：'+value;
export function parseBody(kind,body){
 const specs=schemas[kind]||[];
 if(!specs.length||!body.startsWith(heading+'\n'))return {body,values:{}};
 const end=body.indexOf('\n'+separator+'\n',heading.length);
 if(end<0)return {body,values:{}};
 const lines=body.slice(heading.length+1,end).split('\n'),values={};
 for(const line of lines){
  const spec=specs.find(([,label])=>line.startsWith(label+'：'));
  if(!spec||Object.hasOwn(values,spec[0]))return {body,values:{}};
  const value=line.slice(spec[1].length+1);
  if(!value||value.length>250||(spec[2]&&!spec[2].includes(value)))return {body,values:{}};
  values[spec[0]]=value;
 }
 return {body:body.slice(end+separator.length+2),values};
}
export function composeBody(kind,values,body){
 const lines=(schemas[kind]||[]).filter(([id])=>values[id]).map(([id,label])=>fieldLine(label,values[id]));
 const result=lines.length?[heading,...lines,separator,body].join('\n'):body;
 if(result.length>30000)throw Error('記録内容と記録項目を合わせて30,000文字以内にしてください。');
 return result;
}
export function categoryFields(container){
 let kind,controls=new Map();
 return {
  reset(next,body=''){
   kind=next;const parsed=parseBody(kind,body);
   container.replaceChildren();controls=new Map();container.hidden=!(schemas[kind]?.length);
   for(const [id,label,choices] of schemas[kind]||[]){
    const l=document.createElement('label');l.htmlFor='detail-'+id;l.textContent=label+'（任意）';
    const input=document.createElement(choices?'select':'input');input.id=l.htmlFor;
    if(choices)input.append(new Option('未入力',''),...choices.map(x=>new Option(x,x)));
    else{input.type='text';input.maxLength=250;if(['foot','height','weight'].includes(id))input.inputMode='decimal';}
    input.value=parsed.values[id]||'';controls.set(id,input);container.append(l,input);
   }
   return parsed.body;
  },
  values(){return Object.fromEntries([...controls].map(([id,input])=>[id,input.value.trim()]).filter(([,v])=>v));},
  hasValues(){return [...controls.values()].some(input=>input.value.trim());},
  body(text){return composeBody(kind,this.values(),text);}
 };
}
