import {shift,monthAt,postedBalances,reservedOutflows,brand} from './money-model.js';

const clean=s=>String(s||'').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const days=(a,b)=>Math.round((Date.parse(b)-Date.parse(a))/86400000);
const sum=(arr,get)=>arr.reduce((s,e)=>s+get(e),0);
const dateOK=d=>typeof d==='string'&&/^(?:19|20|21)\d\d-\d\d-\d\d$/.test(d)&&Number.isFinite(Date.parse(d))&&shift(d,0)===d;
const nonPayroll=/\b(?:loans?|advances?|refunds?|reversals?|reimbursements?|cashback|transfers?)\b/;

// Only use matching postings as evidence. Never synthesize an income entry.
export function salarySource(entries,entry){
 if(!(entry.amount>0)||entry.to||entry.refundOf||entry.link)return false;
 const name=clean(entry.description);
 if(nonPayroll.test(name))return false;
 if(/\b(?:payroll|salary|sweldo|sahod)\b/.test(name))return true;
 if(!name||/^(?:income|incoming payment alert|transfer|other|deposit|transaction alert)$/.test(name))return false;
 const history=entries.filter(e=>e.account===entry.account&&e.date<entry.date&&e.amount>0&&
  !e.link&&!e.to&&!e.refundOf&&clean(e.description)===name&&Math.abs(e.amount-entry.amount)<=entry.amount*.15)
  .sort((a,b)=>b.date.localeCompare(a.date));
 if(!history.length)return false;
 const gap=days(history[0].date,entry.date);
 if(history[0].category==='Salary'&&gap>=5&&gap<=40)return true;
 return history.length>=2&&[[12,17],[26,33]].some(([lo,hi])=>[gap,days(history[1].date,history[0].date)].every(n=>n>=lo&&n<=hi))
  &&history.slice(0,2).some(e=>e.category==='Salary');
}

export function salaryPatterns(state,now){
 const groups=new Map();
 const archived=new Set((state.accounts||[]).filter(a=>a.archived).map(a=>a.id));
 for(const e of state.entries){
  if(e.amount<=0||e.link||e.to||e.refundOf||e.date>now||days(e.date,now)>110||archived.has(e.account))continue;
  const name=clean(e.description);
  if(!name||nonPayroll.test(name)||/^(?:income|incoming payment alert|transfer|other|deposit|transaction alert)$/.test(name))continue;
  const key=JSON.stringify([e.account,name]);
  if(!groups.has(key))groups.set(key,[]);
  groups.get(key).push(e);
 }
 const results=[];
 for(const list of groups.values()){
  list.sort((a,b)=>b.date.localeCompare(a.date));
  const [a,b,c]=list;
  const tagged=a.category==='Salary'||salarySource(list,a);
  if(!b||(!tagged&&!c))continue;
  const gap=days(b.date,a.date);
  const frequency=[[5,9,'Weekly'],[12,17,'Twice monthly'],[26,33,'Monthly']].find(([lo,hi])=>gap>=lo&&gap<=hi&&
   (tagged||(days(c.date,b.date)>=lo&&days(c.date,b.date)<=hi)));
  if(!frequency||(!tagged&&[b,c].some(e=>Math.abs(a.amount-e.amount)>a.amount*.15)))continue;
  const monthEnd=[a,b].every(e=>shift(e.date,1).slice(-2)==='01');
  const next=frequency[0]===26?(monthEnd?shift(monthAt(a.date.slice(0,7),2)+'-01',-1):monthlyDate(a.date,1)):shift(a.date,frequency[0]===5?7:gap);
  if(next>=shift(now,-7))results.push({name:a.description,amount:a.amount,next,label:frequency[2],tagged});
 }
 return results.sort((a,b)=>a.next.localeCompare(b.next));
}

// Scheduled matches reserve cash through the ledger without marking a renewal paid.
export function renewalMatches(state,now,dueDates){
 const keys=new Set(),debits=new Map(),subscriptions=new Map();
 const key=(account,amount,name)=>JSON.stringify([account,amount,clean(name)]);
 for(const s of state.subs||[]){
  if(!clean(s.name))continue;
  const k=key(s.account,s.amount,s.name);
  if(!subscriptions.has(k))subscriptions.set(k,[]);
  subscriptions.get(k).push(s);
 }
 for(const e of state.entries){
  if(e.subscriptionId){keys.add(JSON.stringify([e.subscriptionId,e.renewalDate]));continue}
  if(state.matchRenewals===false||e.amount>=0||e.link||e.to||e.refundOf||e.splits?.length)continue;
  const k=key(e.account,-e.amount,e.description);
  if(!subscriptions.has(k))continue;
  const id=JSON.stringify([k,e.date]);
  if(!debits.has(id))debits.set(id,{k,date:e.date,count:0});
  debits.get(id).count++;
 }
 const auto=new Set(),scheduled=new Set();
 for(const {k,date,count} of debits.values()){
  if(count!==1)continue;
  const eligible=subscriptions.get(k).filter(s=>dueDates(s,date.slice(0,7)).includes(date));
  if(eligible.length!==1)continue;
  const id=JSON.stringify([eligible[0].id,date]);
  if(keys.has(id))continue;
  if(date>now)scheduled.add(id);
  else{keys.add(id);auto.add(id)}
 }
 return {keys,auto,scheduled};
}

export const renewalRowId=item=>'renewal-'+item.id+'-'+item.date;

export function upcomingItems(state,start,end,renewals){
 const bills=(state.plannedBills||[]).filter(i=>!i.paid&&i.date<=end)
  .map(i=>({...i,overdue:i.date<start}));
 return renewals.filter(i=>!i.paid&&i.date>=start&&i.date<=end)
  .concat(bills,dueDebts(state,start,end))
  .sort((a,b)=>a.date.localeCompare(b.date)||a.name.localeCompare(b.name));
}

export function monthlyDate(start,n){
 const month=monthAt(start.slice(0,7),n);
 const last=shift(monthAt(month,1)+'-01',-1).slice(8);
 return month+'-'+(start.slice(8)>last?last:start.slice(8));
}
export function validDebt(item){
 return item&&typeof item.id==='string'&&/^[a-zA-Z0-9-]{1,80}$/.test(item.id)&&
  typeof item.name==='string'&&item.name.trim()&&item.name.length<=80&&['borrow','lend','installment'].includes(item.kind)&&
  Number.isSafeInteger(item.total)&&item.total>0&&item.total<=1e13&&Number.isSafeInteger(item.paid)&&
  item.paid>=0&&item.paid<=item.total&&Number.isInteger(item.count)&&item.count>=1&&item.count<=Math.min(360,item.total)&&
  (item.kind==='installment'||item.count===1)&&dateOK(item.start);
}
export function installments(item){
 if(!validDebt(item))return [];
 const list=[];
 for(let i=0;i<item.count;i++){
  const before=Math.floor(item.total*i/item.count),after=Math.floor(item.total*(i+1)/item.count);
  if(after<=item.paid)continue;
  list.push({date:monthlyDate(item.start,i),amount:after-Math.max(before,item.paid),number:i+1,
   name:item.name,kind:item.kind,id:item.id,debt:true});
 }
 return list;
}
export function dueDebts(state,start,end){
 return (state.debts||[]).filter(d=>d.kind!=='lend').flatMap(installments).filter(p=>p.date<=end)
  .map(p=>({...p,overdue:p.date<start}));
}
export function spendingPlan(state,now,due){
 const date=state.paydayPlan?.date;
 if(!date||date<=now)return null;
 const active=new Set(state.accounts.filter(a=>!a.archived).map(a=>a.id));
 const ids=new Set((state.safeSpend?.accountIds||[]).filter(id=>active.has(id)));
 if(!ids.size)return null;
 const balances=postedBalances(state,now),available=sum([...ids],id=>balances.get(id));
 const scheduled=reservedOutflows(state.entries,ids,now,date);
 const bills=sum(due.filter(i=>!i.scheduled&&(ids.has(i.account)||!active.has(i.account))),i=>i.amount);
 const estimate=available-bills-scheduled-(state.safeSpend.buffer||0),daysLeft=days(now,date);
 return {available,bills,scheduled,estimate,daysLeft,daily:Math.floor(Math.max(0,estimate)/daysLeft)};
}
export function simulate(plan,amount){
 const after=plan.estimate-amount;
 return {after,daily:Math.floor(Math.max(0,after)/plan.daysLeft),shortfall:Math.max(0,-after)};
}
export function runway(state,now){
 const balances=postedBalances(state,now);
 const active=new Set(state.accounts.filter(a=>!a.archived).map(a=>a.id));
 const funds=sum([...active],id=>balances.get(id));
 const posted=state.entries.filter(e=>active.has(e.account)&&e.date<=now&&!e.to&&!e.link);
 const start=posted.reduce((d,e)=>e.date<d?e.date:d,now);
 const count=Math.min(30,days(start,now)+1);
 const spent=sum(posted.filter(e=>days(e.date,now)<count&&(e.amount<0||e.refundOf)),e=>-e.amount);
 if(spent<=0||count<7)return null;
 return {count,funds,average:Math.round(spent/count),days:Math.floor(Math.max(0,funds)/(spent/count))};
}
export function goalPace(state,goal,now){
 const linked=state.entries.filter(e=>e.savingsGoalId===goal.id&&e.to&&e.amount<0&&e.date<=now);
 const remaining=Math.max(0,goal.target-goal.saved+sum(linked,e=>e.amount));
 const pace=goal.monthly||sum(linked.filter(e=>days(e.date,now)<30),e=>-e.amount);
 const months=pace?Math.ceil(remaining/pace):null;
 return {remaining,pace,months,date:months&&months<=1200?monthlyDate(now,months):null};
}
export function gapPairs(drafts,delta,now){
 const seen=new Map(),pairs=[];
 if(delta)for(const d of drafts){
  if(!Number.isSafeInteger(d.amount)||!d.amount||d.date>now||d.possibleDuplicate||d.duplicateOf)continue;
  const other=seen.get(delta-d.amount);
  if(other&&(!d.reference||d.reference!==other.reference))pairs.push([other,d]);
  seen.set(d.amount,d);
  if(pairs.length===3)break;
 }
 return pairs;
}
export function captureNotice(source,at){
 if(source.health?.status==='rejected')return 'Capture rejected. Check the linked account.';
 if(!source.health?.at)return 'No alerts received yet. Test your Shortcut.';
 const quiet=Math.floor((at-source.health.at)/86400000);
 return quiet>=7?'No alerts for '+quiet+' days. If you used this account, check your Shortcut.':'';
}
export function receiptInfo(text){
 const lines=text.normalize('NFKC').split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
 const ignore=/\b(?:fees?|balance|reference|ref|change|sub[\s-]*total|tax|vat|discount|tendered|cash paid|cash received)\b/i;
 const price=/(?:PHP|₱|\bP)\s*(\d+(?:,\d{3})*(?:\.\d{1,2})?)\b(?![.,]\d)|\b(\d+(?:,\d{3})*\.\d{2})\b/i;
 const ranks=[/\b(?:grand total|total due|amount due|total payable)\b/i,/\b(?:total|amount sent|amount paid|amount received)\b/i];
 const amounts=[new Set(),new Set(),new Set()];
 for(const [i,line] of lines.entries()){
  if(ignore.test(line))continue;
  const rank=ranks.findIndex(pattern=>pattern.test(line));
  const next=lines[i+1]||'';
  const value=line.match(price)||(rank>=0&&!ignore.test(next)&&next.match(price));
  if(value)amounts[rank<0?2:rank].add((value[1]||value[2]).replaceAll(',',''));
 }
 const choices=amounts.find(set=>set.size);
 const amount=choices?.size===1?[...choices][0]:'';
 const reference=text.match(/\b(?:ref(?:erence)?\.?\s*(?:no\.?|number|#)?)[ :#\t]*\s*([a-z0-9][a-z0-9-]{5,79})\b/i)?.[1]||
  text.match(/\bref(?:erence)?[. :#]*(?:no\.?)?\s*([\d][\d -]{5,}\d)/i)?.[1]||'';
 const stamp=text.match(/\b(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?\s+\d{1,2},?\s+20\d{2}\b/i)?.[0];
 let date=text.match(/\b20\d{2}-\d{2}-\d{2}\b/)?.[0]||'';
 if(!date&&stamp){
  const month='jan feb mar apr may jun jul aug sep oct nov dec'.split(' ').indexOf(stamp.slice(0,3).toLowerCase())+1;
  const [day,year]=stamp.match(/\d+/g);
  date=year+'-'+String(month).padStart(2,'0')+'-'+day.padStart(2,'0');
 }
 const description=(text.match(/(?:paid to|sent to|received from|merchant|store)[:\s]+([^\n\r]+)/i)?.[1]||lines.find(l=>brand(l))||'').trim().slice(0,140);
 const incoming=/\b(?:received from|amount received|credited)\b/i.test(text)&&!/\b(?:sent|paid|debited)\b/i.test(text);
 return {amount,reference:reference.trim().slice(0,80),date:dateOK(date)?date:'',description,incoming};
}
