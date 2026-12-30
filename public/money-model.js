// Amounts stay in centavos. Dates here are Manila calendar dates.
const catalog=[
 [/grab\s*food/i,'GrabFood','Food','GF','#007949'],[/food\s*panda/i,'foodpanda','Food','fp','#c40860'],
 [/jollibee/i,'Jollibee','Food','J','#c82038'],[/mcdo(?:nald)?/i,'McDonald’s','Food','M','#b71b27'],
 [/starbucks/i,'Starbucks','Food','S','#006342'],[/\bgrab\b/i,'Grab','Transport','G','#007949'],
 [/\bangkas\b/i,'Angkas','Transport','A','#0466b6'],[/\bmove\s*it\b/i,'Move It','Transport','MI','#b82626'],
 [/\bjoyride\b/i,'JoyRide','Transport','JR','#175db3'],[/shopee/i,'Shopee','Shopping','S','#cd4116'],
 [/lazada/i,'Lazada','Shopping','L','#6732b1'],[/\bsm (?:supermarket|hypermarket|markets)\b/i,'SM Markets','Groceries','SM','#1e4cac'],
 [/puregold/i,'Puregold','Groceries','P','#06744c'],[/\b7[- ]?eleven\b/i,'7-Eleven','Groceries','7','#06755c'],
 [/meralco/i,'Meralco','Bills','M','#c14c0d'],[/\bpldt\b/i,'PLDT','Bills','P','#bf2432'],
 [/globe telecom/i,'Globe','Bills','G','#1c59ba'],[/netflix/i,'Netflix','Entertainment','N','#a71527'],
 [/spotify/i,'Spotify','Entertainment','S','#087046'],[/youtube premium/i,'YouTube Premium','Entertainment','▶','#c21e25'],
 [/disney\+|disney plus/i,'Disney+','Entertainment','D+','#253593'],[/apple\.com\/bill/i,'Apple','Entertainment','A','#303942'],
 [/mercury drug/i,'Mercury Drug','Health','MD','#aa1b30'],[/watsons/i,'Watsons','Health','W','#00757a']
];
export function brand(text){
 const match=catalog.find(([pattern])=>pattern.test(text));
 if(match){const [,name,category,mark,color]=match;return {name,category,mark,color}}
}
export function wallet(name){
 return /g[\s-]?cash/i.test(name)?'gcash':/mari\s*bank|seabank/i.test(name)?'mari':/union\s*bank|\bubp\b/i.test(name)?'union':/maya/i.test(name)?'maya':/\bbpi\b/i.test(name)?'bpi':'other';
}
const day=86400000;
// Future posts stay visible in Activity and forecasts, never in actual balances.
export function postedBalances(state,through){
 const balances=new Map(state.accounts.map(a=>[a.id,a.opening]));
 for(const entry of state.entries){
  if(entry.date>through)continue;
  if(balances.has(entry.account))balances.set(entry.account,balances.get(entry.account)+entry.amount);
  if(balances.has(entry.to))balances.set(entry.to,balances.get(entry.to)-entry.amount);
 }
 return balances;
}
export function reservedOutflows(entries,ids,now,through){
 const byId=new Map(entries.map(e=>[e.id,e]));
 let reserved=0;
 for(const e of entries){
  if(e.date<=now||e.date>through||e.amount>=0||!ids.has(e.account)||ids.has(e.to))continue;
  const other=e.link&&byId.get(e.link);
  if(other&&other.link===e.id&&other.amount===-e.amount&&ids.has(other.account)&&
   other.date>now&&other.date<=through)continue;
  reserved-=e.amount;
 }
 return reserved;
}
export const shift=(date,n)=>new Date(Date.parse(date)+n*day).toISOString().slice(0,10);
export function monthAt(month,n){
 const d=new Date(month+'-01T00:00:00Z');d.setUTCMonth(d.getUTCMonth()+n);return d.toISOString().slice(0,7);
}
function nextCharge(date,weekly,anchor){
 if(weekly)return shift(date,7);
 const month=monthAt(date.slice(0,7),1);
 return month+'-'+String(Math.min(anchor,+shift(monthAt(month,1)+'-01',-1).slice(-2))).padStart(2,'0');
}
const median=list=>list.slice().sort((a,b)=>a-b)[Math.floor(list.length/2)];
export function analyze(state,now,merchant,changes){
 const byId=new Map(state.entries.map(e=>[e.id,e]));
 const groups=new Map(),months=new Map(),days=new Map(),history=new Map(),alerts=[];
 const active=new Set(state.accounts.filter(a=>!a.archived).map(a=>a.id));
 const eligible=state.entries.filter(e=>e.date<=now&&!e.to&&!e.link).sort((a,b)=>a.date.localeCompare(b.date));
 for(const e of eligible){
  const key=e.date.slice(0,7);
  if(!months.has(key))months.set(key,{spent:0,income:0,categories:new Map()});
  const m=months.get(key);
  if(e.amount>0&&!e.refundOf){m.income+=e.amount;continue}
  for(const [cat,n] of changes(e,byId)){
   m.spent+=n;
   m.categories.set(cat,(m.categories.get(cat)||0)+n);
   days.set(e.date,(days.get(e.date)||0)+n);
   if(n<=0)continue;
   const prev=history.get(cat)||[];
   if(e.date>=shift(now,-6)&&prev.length>=5){
    const usual=median(prev);
    if(n>=usual*2.5&&n-usual>=10000)alerts.push({name:e.description,date:e.date,cat,n,usual});
   }
   prev.push(n);if(prev.length>30)prev.shift();history.set(cat,prev);
  }
  if(e.amount>=0||e.subscriptionId||!active.has(e.account)||e.description===e.category||/^(expense|other|transaction alert)$/i.test(e.description))continue;
  const name=merchant(e.description),id=JSON.stringify([e.account,name.toLowerCase()]);
  if(!groups.has(id))groups.set(id,{name,account:e.account,items:[]});
  groups.get(id).items.push(e);
 }
 const repeats=[];
 for(const {name,account,items} of groups.values()){
  if(items.length<3||state.subs?.some(s=>s.account===account&&merchant(s.name).toLowerCase()===name.toLowerCase()))continue;
  const recent=items.slice(-3),last=recent[2],amount=-last.amount;
  if(!recent.every(e=>Math.abs(e.amount+amount)<=amount*.12))continue;
  const intervals=recent.slice(1).map((e,i)=>(Date.parse(e.date)-Date.parse(recent[i].date))/day);
  const weekly=intervals.every(n=>n>=6&&n<=8);
  if(!weekly&&!intervals.every(n=>n>=26&&n<=33))continue;
  const next=nextCharge(last.date,weekly,Math.max(...recent.map(e=>+e.date.slice(-2))));
  if(next<shift(now,-(weekly?5:15)))continue;
  repeats.push({name,account,amount,next,freq:weekly?'Weekly':'Monthly'});
 }
 const keys=[-3,-2,-1].map(n=>monthAt(now.slice(0,7),n)),prior=keys.map(k=>months.get(k));
 const rising=[];
 if(prior.every(Boolean))for(const [name,end] of prior[2].categories){
  const a=prior[0].categories.get(name),b=prior[1].categories.get(name);
  if(a>0&&a<b&&b<end&&end>=a*1.15)rising.push({name,start:a,end});
 }
 const start=shift(now,-29),netRange=(a,b)=>[...days].reduce((sum,[d,n])=>d>=a&&d<=b?sum+n:sum,0);
 const income=eligible.reduce((sum,e)=>e.date>=start&&e.amount>0&&!e.refundOf?sum+e.amount:sum,0);
 const spent=netRange(start,now);
 const weekly=[0,1,2,3].map(n=>Math.max(0,netRange(shift(now,-7*n-6),shift(now,-7*n))));
 let health=null;
 if(income>0&&eligible[0]?.date<=shift(now,-27)&&weekly.some(n=>n>0)){
  const avg=weekly.reduce((s,n)=>s+n,0)/4;
  const steady=Math.max(0,1-weekly.reduce((s,n)=>s+Math.abs(n-avg),0)/(4*avg));
  const retained=Math.max(0,Math.min(1,(income-spent)/income));
  const budget=state.budget??income*7/30;
  const within=weekly.filter(n=>n<=budget).length;
  health={score:Math.round(40*Math.min(1,retained/.2)+35*within/4+25*steady),retained,within,steady};
 }
 return {months,days,repeats,alerts:alerts.sort((a,b)=>b.n-a.n),rising,health,netRange};
}
