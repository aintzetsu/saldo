// Private, bounded restore points. Capture data and keys never enter downloads.
export function checkpoint(previous,next,now=Date.now()){
 const date=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Manila'}).format(now);
 const deleted=['entries','accounts','subs','debts'].some(field=>{
  const retained=new Set((next[field]||[]).map(item=>item.id));
  return (previous[field]||[]).some(item=>!retained.has(item.id));
 });
 const slots=[];
 if(previous.lastCheckpoint!==date)slots.push(Math.floor(Date.parse(date)/86400000)%3);
 if(deleted)slots.push(3);
 const {trackingInbox,lastCheckpoint,...ledger}=previous;
 return {slots,date,document:{at:now,format:'saldo-backup-v1',ledger}};
}
export async function loadPoints(owner,slot,fetchDoc){
 if(slot!==undefined){
  if(!Number.isInteger(slot)||slot<0||slot>3)return null;
  return (await fetchDoc('restore-points/'+owner+'/'+slot))?.data||null;
 }
 const list=await Promise.all([0,1,2,3].map(async index=>{
  const point=(await fetchDoc('restore-points/'+owner+'/'+index))?.data;
  return point&&{slot:index,at:point.at,count:point.ledger.entries.length};
 }));
 return {points:list.filter(Boolean).sort((a,b)=>b.at-a.at)};
}
