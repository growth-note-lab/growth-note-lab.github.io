const marker=new TextEncoder().encode('TAITAI-IPHONE-FICTIONAL-FLOW-1\n');
export const trialCapacity=2*1024*1024;
export function markTrialVolume(blob){
 if(blob.size>trialCapacity)throw new Error('試験ファイルとして大きすぎます。');
 return new File([marker,blob],'taitai-iphone-trial.taitai',{type:'application/octet-stream'});
}
export async function readTrialVolume(file){
 const help='この画面で作った「taitai-iphone-trial.taitai」だけを選んでください。';
 if(!/^taitai-iphone-trial(?:[ -]\d+| \(\d+\))?\.taitai$/i.test(file.name)||file.size<=marker.length||file.size-marker.length>trialCapacity)throw new Error(help);
 const bytes=new Uint8Array(await file.slice(0,marker.length).arrayBuffer());
 if(!marker.every((v,i)=>v===bytes[i]))throw new Error(help);
 return file.slice(marker.length);
}
