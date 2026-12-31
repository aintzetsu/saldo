import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {analyze,brand,wallet,monthAt,shift,postedBalances,reservedOutflows} from '../public/money-model.js';
import {captureInbox,publicInboxLedger} from '../lib/inbox.js';
import {checkpoint,loadPoints} from '../lib/restore-points.js';

const owner='a'.repeat(64),keys=['b','c'].map(c=>owner+'.'+c.repeat(43));
const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Manila'}).format(new Date());
function ledger(enabled=true){
 const accounts=[{id:'wallet',name:'GCash'},{id:'bank',name:'MariBank'}];
 const sources=accounts.map((a,i)=>({id:'source-'+i,keyHash:createHash('sha256').update(keys[i]).digest('hex'),label:a.name,accountId:a.id,provider:a.name.toLowerCase(),autoSave:true,sender:a.name,configRevision:'revision-1'}));
 return {accounts,entries:[],autoPairTransfers:enabled,trackingInbox:{sources,events:[],items:[]}};
}
async function alert(state,i,options={}){
 const source=state.trackingInbox.sources[i];
 const text=options.text||['InstaPay transfer successful',i?'Received PHP 250.00':'Sent PHP 250.00','Date: '+(options.date||today),'Ref No: '+(options.ref||'123456789123')].join('\n');
 const req={method:'POST',headers:{authorization:'Bearer '+keys[i],'content-type':'application/json'},body:{text,sender:options.sender||source.sender}};
 return captureInbox({req,res:{json:data=>data.status},fetchDoc:async()=>({version:'1',data:structuredClone(state)}),put:async(path,json)=>{Object.assign(state,JSON.parse(json));return {etag:'2'}},privateBlob:{},fail:(code,msg)=>{throw Error(code+' '+msg)}});
}
test('trusted transfers link only once and in either order',async()=>{
 for(const i of [0,1]){
  const s=ledger();
  assert.equal(await alert(s,i),'pending');
  assert.equal(await alert(s,1-i),'matched');
  assert.equal(await alert(s,1-i),'duplicate');
  assert.equal(s.entries.length,2);
  const [a,b]=s.entries;
  assert.equal(a.link,b.id);assert.equal(b.link,a.id);assert.equal(a.amount+b.amount,0);
  assert.equal(s.trackingInbox.items.filter(d=>d.status==='pending').length,0);
 }
});
test('trusted transfers split explicit fees exactly once in either order',async()=>{
 for(const reverse of [true,false]){
  const s=ledger();
  const sent={text:'InstaPay transfer successful\nSent PHP 250.00\nTransfer fee: PHP 15.00\nDate: '+today+'\nRef No: 123456789123'};
  if(reverse)await alert(s,1);
  await alert(s,0,sent);
  if(!reverse)await alert(s,1);
  assert.equal(await alert(s,0,sent),'duplicate');
  const fees=s.entries.filter(e=>e.feeFor);
  assert.equal(fees.length,1);
  assert.equal(fees[0].account,'wallet');
  assert.equal(s.entries.reduce((sum,e)=>sum+e.amount,0),-1500);
 }
});
test('distinct same-day transfers can have the same fee',async()=>{
 const s=ledger();
 for(const [ref,value] of [['111123456789',250],['222223456789',350]]){
  const send='InstaPay transfer successful\nSent PHP '+value+'.00\nTransfer fee: PHP 15.00\nDate: '+today+'\nRef No: '+ref;
  const receive='InstaPay transfer successful\nReceived PHP '+value+'.00\nDate: '+today+'\nRef No: '+ref;
  assert.equal(await alert(s,0,{text:send}),'pending');
  assert.equal(await alert(s,1,{text:receive}),'matched');
 }
 assert.equal(s.entries.filter(e=>e.feeFor).length,2);
 assert.equal(s.entries.reduce((sum,e)=>sum+e.amount,0),-3000);
});
test('disabled, mismatched, untrusted or changed sources remain for review',async()=>{
 for(const mode of ['disabled','ref','date','sender','rotate','disabled-source','failed']){
  const s=ledger(mode!=='disabled');
  await alert(s,0);
  if(mode==='rotate')s.trackingInbox.sources[0].configRevision='revision-2';
  if(mode==='disabled-source')s.trackingInbox.sources[0].autoSave=false;
  const options={ref:{ref:'55555555555'},date:{date:shift(today,-1)},sender:{sender:'Untrusted'},failed:{text:'Failed transfer received PHP 250.00 Date: '+today+' Ref No: 123456789123'}};
  assert.equal(await alert(s,1,options[mode]),'pending',mode);
  assert.equal(s.entries.length,0,mode);
 }
});
test('capture learns local merchants with user rules taking priority',async()=>{
 const s=ledger(),text='Paid PHP 125.00 at Jollibee\nDate: '+today+'\nReference: 9988776655';
 assert.equal(await alert(s,0,{text}),'saved');assert.equal(s.entries[0].category,'Food');
 s.trackingRules=[{match:'jollibee',category:'Lunch'}];
 await alert(s,0,{text:text.replace('125','150').replace('9988776655','1111111122')});
 assert.equal(s.entries[0].category,'Lunch');
 assert.equal(brand('GRAB FOOD PH').name,'GrabFood');assert.equal(wallet('Test UnionBank'),'union');
});
test('calendar, recurring pattern, spike, rising costs and health use posted data',()=>{
 const s=ledger(),now='2026-04-30';
 const add=(date,description,amount,category='Bills',extra={})=>s.entries.push({id:String(s.entries.length),account:'wallet',date,amount,description,category,...extra});
 for(const [i,n] of [10000,12000,14000].entries())add(monthAt('2026-04',i-3)+'-05','Electric',-n);
 for(const n of [1,8,15,22,29])add(shift(now,-n),'Spotify PH',-10000,'Entertainment');
 add(now,'Salary',200000);add(now,'Large expense',-60000,'Entertainment');
 add(now,'Refund',5000,'Entertainment',{refundOf:'9'});add(now,'Transfer',-100000,'Other',{to:'bank'});
 add(now,'Paired',-20000,'Other',{link:'paired'});add(shift(now,1),'Future',-20000);
 const result=analyze(s,now,v=>brand(v)?.name||v,e=>[[e.category,-e.amount]]);
 assert.equal(result.days.get(now),55000);assert.equal(result.months.get('2026-04').spent,105000);
 assert.equal(result.repeats[0].next,'2026-05-06');assert.equal(result.alerts.length,1);
 assert.equal(result.rising[0].end,14000);assert.ok(result.health.score>=0&&result.health.score<=100);
 assert.equal(monthAt('2026-12',1),'2027-01');
});
test('balances post only on the scheduled Manila date across year-end',()=>{
 const s=ledger();
 for(const account of s.accounts)account.opening=100000;
 const now='2026-12-31',next=shift(now,1);
 s.entries=[
  {account:'wallet',date:now,amount:-1000},
  {account:'wallet',date:next,amount:-700,to:'bank'},
  {account:'wallet',date:next,amount:-5000},
  {account:'bank',date:next,amount:15000}
 ];
 assert.deepEqual(Object.fromEntries(postedBalances(s,now)),{wallet:99000,bank:100000});
 assert.deepEqual(Object.fromEntries(postedBalances(s,next)),{wallet:93300,bank:115700});
});
test('safe spending reserves bills and only transfers leaving the selected accounts by payday',()=>{
 const now='2026-12-31',date=shift(now,1),payday=shift(now,6);
 const entries=[
  {id:'old',account:'wallet',date:now,amount:-1000},
  {id:'manual',account:'wallet',date,amount:-700,to:'bank'},
  {id:'sent',account:'wallet',date,amount:-2000,link:'received'},
  {id:'received',account:'bank',date,amount:2000,link:'sent'},
  {id:'bill',account:'wallet',date:payday,amount:-5000},
  {id:'later',account:'wallet',date:shift(payday,1),amount:-4000},
  {id:'salary',account:'bank',date,amount:15000}
 ];
 const reserve=(...ids)=>reservedOutflows(entries,new Set(ids),now,payday);
 assert.equal(reserve('wallet','bank'),5000);
 assert.equal(reserve('wallet'),7700);
 assert.equal(reserve('bank'),0);
 entries[3].date=shift(payday,1);
 assert.equal(reserve('wallet','bank'),7000);
 entries[3].date=date;delete entries[3].link;
 assert.equal(reserve('wallet','bank'),7000);
});
test('a zero weekly limit is respected when calculating health',()=>{
 const s=ledger(),now='2026-12-30';
 s.budget=0;
 s.entries=[{account:'bank',date:now,amount:100000},...[0,7,14,27].map(n=>({account:'wallet',date:shift(now,-n),amount:-100}))];
 assert.equal(analyze(s,now,()=>'',e=>[['Food',-e.amount]]).health.within,0);
});
test('private recovery snapshots rotate, retain deletions and exclude capture credentials',async()=>{
 const s=ledger();s.entries=[{id:'sample'}];
 const t=Date.parse('2026-12-31T15:59:00Z');
 const first=checkpoint(s,s,t);
 assert.equal(first.slots.length,1);s.lastCheckpoint=first.date;
 assert.equal(checkpoint(s,s,t).slots.length,0);
 const removed=checkpoint(s,{...s,entries:[]},t+120000);
 assert.ok(removed.slots.includes(3));assert.equal(removed.document.ledger.entries.length,1);
 assert.equal(removed.document.ledger.trackingInbox,undefined);assert.equal(publicInboxLedger(s).lastCheckpoint,undefined);
 const fetchDoc=async path=>path==='restore-points/'+owner+'/3'?{data:removed.document}:null;
 assert.equal((await loadPoints(owner,undefined,fetchDoc)).points.length,1);
 assert.equal(await loadPoints(owner,'../',fetchDoc),null);assert.equal(await loadPoints('other',3,fetchDoc),null);
});
