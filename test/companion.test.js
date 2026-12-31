import test from 'node:test';
import assert from 'node:assert/strict';
import {captureNotice,dueDebts,gapPairs,goalPace,installments,monthlyDate,receiptInfo,renewalMatches,runway,salaryPatterns,salarySource,simulate,spendingPlan,validDebt,upcomingItems} from '../public/companion-model.js';
const now='2026-12-30';
test('an unpaid one-time bill remains reserved across New Year until marked paid',()=>{
 const bill={name:'Rent',date:'2026-12-31',amount:20000,account:'a',paid:false};
 const s={accounts:[{id:'a',opening:100000}],entries:[],plannedBills:[bill],
  paydayPlan:{date:'2027-01-07'},safeSpend:{accountIds:['a']}};
 const due=()=>upcomingItems(s,'2027-01-01',s.paydayPlan.date,[]);
 assert.equal(due()[0].overdue,true);
 assert.equal(spendingPlan(s,'2027-01-01',due()).estimate,80000);
 bill.paid=true;assert.equal(due().length,0);
});
test('a scheduled debit reserves one renewal and becomes paid on its posting date',()=>{
 const date='2027-01-02',sub={id:'one',name:'Music',account:'a',amount:25000};
 const charge={account:'a',description:'Music',amount:-25000,date};
 const s={accounts:[{id:'a',opening:100000}],entries:[charge],subs:[sub],paydayPlan:{date:'2027-01-07'},safeSpend:{accountIds:['a']}};
 const key=JSON.stringify([sub.id,date]);
 const match=day=>renewalMatches(s,day,()=>[date]);
 assert.ok(match(now).scheduled.has(key));
 assert.equal(match(now).keys.size,0);
 assert.equal(spendingPlan(s,now,[{...sub,scheduled:match(now).scheduled.has(key)}]).estimate,75000);
 assert.ok(match(date).auto.has(key));assert.equal(match(date).scheduled.size,0);
 s.entries.push({...charge});assert.equal(match(now).scheduled.size,0);
});
test('salary patterns skip loan deposits, reimbursements and archived accounts and preserve month end',()=>{
 const deposits=description=>['2027-01-31','2027-02-28','2027-03-31'].map(date=>({date,account:'a',description,amount:100000}));
 for(const name of ['Salary loan','Reimbursement','Refund','Transfer'])assert.deepEqual(salaryPatterns({entries:deposits(name)},'2027-03-31'),[]);
 const entries=deposits('Acme payroll').slice(0,2);
 assert.equal(salaryPatterns({entries},'2027-02-28')[0].next,'2027-03-31');
 assert.deepEqual(salaryPatterns({entries,accounts:[{id:'a',archived:true}]},'2027-02-28'),[]);
});
test('receipt totals take precedence over subtotals and cash tendered, invalid dates stay blank',()=>{
 assert.equal(receiptInfo('Sub Total PHP 55.00\nGrand Total PHP 60.00').amount,'60.00');
 assert.equal(receiptInfo('Cash paid PHP 500.00\nAmount due PHP 405.00\nChange PHP 95.00').amount,'405.00');
 assert.equal(receiptInfo('Item 20.00\nItem 30.00').amount,'');
 assert.equal(receiptInfo('February 30, 2026').date,'');
 assert.equal(receiptInfo('FEB. 29, 2028').date,'2028-02-29');
});
const debt={id:'d',name:'New phone',total:10000,paid:0,start:'2026-01-31',count:3,kind:'installment'};
test('installments preserve cents, clamp February and account for partial repayments',()=>{
 assert.equal(validDebt(debt),true);
 assert.deepEqual(installments(debt).map(p=>[p.date,p.amount]),[['2026-01-31',3333],['2026-02-28',3333],['2026-03-31',3334]]);
 assert.deepEqual(installments({...debt,paid:4000}).map(p=>p.amount),[2666,3334]);
 assert.equal(monthlyDate('2027-12-31',2),'2028-02-29');
 for(const bad of [{count:0},{count:361},{paid:10001},{kind:'lend'},{start:'2026-02-29'}])assert.equal(Boolean(validDebt({...debt,...bad})),false);
});
test('unpaid debts reserved through payday exclude receivables and completed loans',()=>{
 const s={debts:[debt,{...debt,kind:'lend',count:1},{...debt,paid:10000}]};
 const dues=dueDebts(s,'2026-02-05','2026-02-28');
 assert.deepEqual(dues.map(p=>p.overdue),[true,false]);
});
test('simulated spending is read-only and keeps the exact buffer and schedule',()=>{
 const s={accounts:[{id:'a',opening:130000},{id:'b',opening:8000}],entries:[{date:'2027-01-01',amount:-4000,account:'a'}],paydayPlan:{date:'2027-01-04'},safeSpend:{buffer:10000,accountIds:['a']}};
 const copy=structuredClone(s);
 const plan=spendingPlan(s,now,[{amount:16000},{account:'b',amount:5000}]);
 assert.equal(plan.daily,20000);
 assert.deepEqual(simulate(plan,60000),{daily:8000,after:40000,shortfall:0});
 assert.deepEqual(simulate(plan,111000),{daily:0,after:-11000,shortfall:11000});
 assert.deepEqual(s,copy);
});
test('salary suggestions require recurring evidence and skip refunds and transfers',()=>{
 const e={date:now,amount:100000,description:'Sample employer',account:'bank'};
 const list=[e,{...e,date:'2026-11-30'},{...e,date:'2026-10-30'}];
 assert.equal(salaryPatterns({entries:list},now)[0].next,'2027-01-30');
 assert.equal(salaryPatterns({entries:list.slice(0,2)},now).length,0);
 assert.equal(salarySource(list,e),false);
 assert.ok(salarySource([{...list[1],category:'Salary'}],e));
 assert.ok(salarySource([],{...e,description:'December payroll'}));
 for(const key of ['refundOf','link','to'])assert.equal(salarySource([],{...e,description:'Salary',[key]:'x'}),false);
});
test('renewals use unique posted debits, respect opt-out and leave original rows intact',()=>{
 const s={account:'a',id:'1',name:'Netflix',amount:10000};
 const e={account:'a',amount:-10000,date:now,description:'NETFLIX'};
 const run=(entries,subs=[s],matchRenewals=true)=>renewalMatches({entries,subs,matchRenewals},now,()=>[now]);
 assert.equal(run([e]).auto.size,1);assert.equal(e.subscriptionId,undefined);
 assert.equal(run([e,e]).keys.size,0);assert.equal(run([e],[s,s]).keys.size,0);
 assert.equal(run([e],[s],false).keys.size,0);
 assert.equal(run([{...e,subscriptionId:'1',renewalDate:now}],[s],false).keys.size,1);
 for(const change of [{date:'2026-12-31'},{account:'b'},{link:'other'},{amount:-9999},{description:'Other'}])assert.equal(run([{...e,...change}]).keys.size,0);
});
test('cash runway and goal projections exclude transfers from spending and future contributions from progress',()=>{
 const entries=[{account:'a',amount:-10000,date:'2026-12-01'},{account:'a',amount:1000,refundOf:'old',date:now},
  ...[now,'2026-12-31'].map(date=>({account:'a',amount:-5000,to:'b',date,savingsGoalId:'g'}))];
 const state={accounts:[{id:'a',opening:30000},{id:'b',opening:0}],entries};
 assert.deepEqual(runway(state,now),{count:30,funds:21000,average:300,days:70});
 assert.equal(goalPace(state,{id:'g',target:15000,saved:0},now).date,'2027-02-28');
 assert.equal(goalPace(state,{id:'g',target:15000,saved:0,monthly:10000},now).date,'2027-01-30');
});
test('receipt extraction prioritizes the total and ignores balances and fees',()=>{
 assert.deepEqual(receiptInfo('GCash\nBalance PHP 9,500.10\nItem 22.00\nMerchant: Sample cafe\nTOTAL PHP 1,025.90\nTransfer fee PHP 5\nRef No. ABC1234567\n2026-12-30'),{amount:'1025.90',description:'Sample cafe',reference:'ABC1234567',date:now,incoming:false});
 assert.equal(receiptInfo('Received from Jo\nAmount received ₱200').incoming,true);
 assert.equal(receiptInfo('Balance PHP 5.00').amount,'');
 assert.equal(receiptInfo('Line item 40.00\nTotal\nPHP 200.90').amount,'200.90');
 assert.equal(salarySource([],{amount:10000,description:'Salary loan'}),false);
});
test('missing transaction clues and shortcut warnings do not treat silence as failure',()=>{
 const a={amount:-3000,date:now},b={amount:-5000,date:now};
 assert.equal(gapPairs([a,b],-8000,now).length,1);
 assert.equal(gapPairs([a,{...b,possibleDuplicate:true}],-8000,now).length,0);
 const time=Date.now();
 assert.match(captureNotice({health:{at:time,status:'rejected'}},time),/rejected/);
 assert.equal(captureNotice({health:{at:time,status:'saved'}},time),'');
 assert.match(captureNotice({health:{at:time-86400000*8,status:'saved'}},time),/No alerts for 8 days/);
});
