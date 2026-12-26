const tracked = ['description','date','amount','account','to','category','link','refundOf','splits','tags','savingsGoalId','reference'];
const knownSources = new Set(['iphone-alert','statement-csv','gcash-pdf']);

function details(entry) {
 return Object.fromEntries(tracked.filter(field => Object.hasOwn(entry,field)).map(field => [field,entry[field]]));
}

export function recordActivity(before,after,at = Date.now()) {
 const previous = new Map((before.entries || []).map((entry,index) => [entry.id || 'legacy-'+index,entry]));
 const current = new Map(after.entries.map((entry,index) => [entry.id || 'legacy-'+index,entry]));
 const changes = [];
 for (const [id,entry] of current) {
  const original = previous.get(id);
  const source = original?.source ?? entry.source;
  const recordedSource = knownSources.has(source) ? source : 'manual';
  if (!original) {
   changes.push({id,kind:'added',source:recordedSource,description:String(entry.description||'').slice(0,140),at});
  } else {
   const from = details(original), to = details(entry);
   const fields = tracked.filter(field => JSON.stringify(from[field]) !== JSON.stringify(to[field]));
   if (fields.length) changes.push({id,kind:'edited',source:recordedSource,description:String(entry.description||'').slice(0,140),fields,at});
  }
 }
 for (const [id,entry] of previous) {
  if (!current.has(id)) changes.push({id,kind:'removed',source:knownSources.has(entry.source)?entry.source:'manual',
   description:String(entry.description||'').slice(0,140),at});
 }
 after.activityHistory = [...changes.reverse(),...(before.activityHistory||[])].slice(0,200);
 return after.activityHistory;
}
