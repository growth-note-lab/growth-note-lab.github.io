const DAY = 86400000;
export const axes = [['heightCm','身長','cm'], ['weightKg','体重','kg']];
export function chart(records, key) {
  const samples = records.filter(r => r.occurred.precision === 'day' && Number.isFinite(r[key]))
    .map(r => ({time:Date.parse(r.occurred.date+'T00:00:00Z'), value:r[key], id:r.id, date:r.occurred.date}))
    .sort((a,b) => a.time-b.time || a.id.localeCompare(b.id));
  if (!samples.length) return null;
  const values=samples.map(p=>p.value), min=Math.min(...values), max=Math.max(...values);
  const pad=Math.max(key==='heightCm'?1:.2,(max-min)*.1);
  const lo=Math.max(0,Math.floor((min-pad)*10)/10), hi=Math.ceil((max+pad)*10)/10;
  const first=samples[0].time, last=samples.at(-1).time, span=last-first;
  const groups = [];
  for (const s of samples) {
    const p={...s,x:span ? (s.time-first)/span : .5,y:(s.value-lo)/(hi-lo)};
    if (groups.at(-1)?.[0].time===p.time) groups.at(-1).push(p); else groups.push([p]);
  }
  // Never connect differently timed values within the same civil day, or pick one arbitrarily.
  const segments=groups.slice(1).flatMap((g,i)=>groups[i].length===1&&g.length===1?[[groups[i][0],g[0]]]:[]);
  const unique = [...new Set([first, first+Math.floor(span/DAY/2)*DAY,last])];
  const xTicks=unique.map(time=>({x:span?(time-first)/span:.5,label:new Date(time).toISOString().slice(0,10)}));
  const yTicks=[0,.5,1].map(y=>({y,label:String(Number((lo+(hi-lo)*y).toFixed(2)))}));
  return {points:groups.flat(),segments,xTicks,yTicks};
}
