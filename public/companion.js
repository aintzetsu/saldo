'use strict';
(()=>{
 const model=window.saldoCompanion,html=escapeText,shift=window.saldoModel.shift;
 const owner=window.saldoAccount.owner;
 const el=(tag,id,host,content)=>{
  const n=document.createElement(tag);n.id=id;n.innerHTML=content;host.append(n);return n;
 };
 const svg=path=>'<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">'+path+'</svg>';
 const icon={
  search:svg('<circle cx="10" cy="10" r="6.8"/><path d="m15 15 6 6"/>'),
  bell:svg('<path d="M18 10a6 6 0 1 0-12 0c0 5-2.5 5-2.5 7h17C20.5 15 18 15 18 10M10 20a2.7 2.7 0 0 0 4 0"/>'),
  scan:svg('<path d="M3 8V4h4m10 0h4v4M3 16v4h4m10 0h4v-4M6 12h12M9 8h6M9 16h6"/>'),
  coins:svg('<circle cx="9" cy="9" r="6"/><path d="M8 17a7 7 0 1 0 9-9m-8-2v6m-2-4h4"/>')
 };
 const btn=(id,name,symbol)=>'<button type="button" class="light" id="'+id+'">'+icon[symbol]+name+'</button>';
 const bar=el('div','companionBar',$('overview'),btn('findAnything','Search','search')+btn('scanShortcut','Scan','scan')+btn('alertCenter','Alerts <span id="noticeCount"></span>','bell'));
 $('ledgerSyncStatus').before(bar);
 $('findAnything').setAttribute('aria-keyshortcuts','Control+k Meta+k');
 $('scanShortcut').setAttribute('aria-label','Scan a receipt or screenshot');
 const scan=$('scanShortcut'),original=scan.innerHTML;
 scan.onclick=()=>$('receiptBtn').click();
 new MutationObserver(()=>{
  scan.disabled=$('receiptBtn').disabled;
  scan.innerHTML=scan.disabled?'Reading…':original;
 }).observe($('receiptBtn'),{attributes:true,attributeFilter:['disabled']});
 const allowance=el('button','allowanceLink',$('overviewHighlights'),'');
 allowance.type='button';
 const sheet=el('dialog','companionSheet',document.body,'<div class="heading"><h3 id="companionTitle"></h3><button class="light" aria-label="Close">×</button></div><div id="companionBody"></div>');
 sheet.setAttribute('aria-labelledby','companionTitle');
 const body=$('companionBody');
 sheet.querySelector('button').onclick=()=>sheet.close();
 function show(title,content){
  $('companionTitle').textContent=title;body.innerHTML=content;
  if(!sheet.open)sheet.showModal();
  sheet.scrollTop=0;
 }
 function move(view,target){
  sheet.close();
  const focus=()=>{
   const node=$(target);
   if(!node)return;
   for(let p=node;p;p=p.parentElement)if(p.tagName==='DETAILS')p.open=true;
   node.scrollIntoView({block:'center'});
   if(node.matches('input,button,summary'))node.focus({preventScroll:true});
  };
  if(location.hash==='#'+view)focus();
  else{window.addEventListener('hashchange',focus,{once:true});location.hash=view}
 }
 const compact=el('label','compactControl',$('arrangeHome').parentElement,'<input type="checkbox" id="compactMode"> Compact mode');
 compact.className='check-control';
 const compactKey='saldo-compact-'+owner;
 try{$('compactMode').checked=localStorage.getItem(compactKey)==='yes'}catch{}
 function density(){document.documentElement.classList.toggle('saldo-compact',$('compactMode').checked)}
 density();
 $('compactMode').onchange=()=>{density();try{localStorage.setItem(compactKey,$('compactMode').checked?'yes':'no')}catch{$('arrangeHome').querySelector('p').textContent='Compact mode applies until you reload.'}};
 const matching=el('div','renewalControl',$('settingsAutomation'),'<label class="check-control"><input type="checkbox" id="matchRenewals"> Match subscription payments</label><p class="card-note">Mark a renewal paid when exactly one expense matches its name, account, date and amount. Editing or removing the expense recalculates the match.</p><p role="status"></p>');
 $('matchRenewals').onchange=async e=>{
  const box=e.target,value=box.checked;
  box.disabled=true;
  try{await update(s=>{s.matchRenewals=value});matching.lastChild.textContent=value?'Matching enabled.':'Only recorded renewals count as paid.'}
  catch(error){matching.lastChild.textContent=error.message}
  finally{box.checked=db.matchRenewals!==false;box.disabled=false}
 };
 const debtBox=el('details','debtBox',$('planningTools'),'<summary>'+icon.coins+'Debts & installments</summary><div class="workspace-fold-body"><div class="actions"><button id="addDebt">Add debt</button><button class="light" id="addInstallment">Add installment</button></div><div id="debtList"></div><p class="card-note">Track repayments here. Updating progress does not move money or add an expense. Log actual payments in Activity. Unpaid outgoing amounts are reserved through payday.</p></div>');
 debtBox.className='workspace-fold';
 el('div','planningExtra',$('planningPaydayCard'),'<div id="incomePatterns"></div><div id="runway"></div><button class="light" id="tryPurchase">Can I afford this?</button>');
 const goalDate=d=>activityDate.format(new Date(d+'T00:00:00Z'));
 function editDebt(item,kind='borrow'){
  const old=item?.id;
  popup(old?'Edit repayment plan':kind==='installment'?'New installment':'New debt',
   label('Type',select('debtKind',[['borrow','I owe'],['lend','Owed to me'],['installment','Monthly installments']]))+
   label('Name',input('debtName','maxlength="80" placeholder="Person, card or purchase"'))+
   label('Total including fees (PHP)',input('debtTotal','type="number" min=".01" step=".01" inputmode="decimal"'))+
   label('Already paid (PHP)',input('debtPaid','type="number" min="0" step=".01" inputmode="decimal"'))+
   label('Number of months',input('debtMonths','type="number" min="1" max="360" value="3" inputmode="numeric"'))+
   '<label><span id="dueLabel"></span>'+input('debtStart','type="date" min="1900-01-01" max="2199-12-31"')+'</label>'+
   '<div class="card-note" id="debtPreview" role="status"></div>'+
   (old?'<label class="check-control"><input type="checkbox" id="removeDebt"> Remove this plan</label>':''),s=>{
    s.debts??=[];
    if(old&&!sameLedgerValue(s.debts.find(x=>x.id===old),item))throw Error('The plan changed. Reopen it to review.');
    if(old&&$('removeDebt').checked){s.debts=s.debts.filter(d=>d.id!==old);return}
    const record=getRecord();
    if(!model.validDebt(record))throw Error('Check the name, dates and total. Paid cannot exceed the total.');
    if(old)s.debts[s.debts.findIndex(d=>d.id===old)]=record;
    else s.debts.push(record);
   });
  const id=old||crypto.randomUUID();
  function getRecord(){
   const kind=$('debtKind').value;
   return {id,name:$('debtName').value.trim(),kind,total:cents($('debtTotal').value),paid:cents($('debtPaid').value),
    count:kind==='installment'?Number($('debtMonths').value):1,start:$('debtStart').value};
  }
  $('debtKind').value=item?.kind||kind;
  $('debtName').value=item?.name||'';
  $('debtTotal').value=item?item.total/100:'';
  $('debtPaid').value=(item?.paid||0)/100;
  $('debtMonths').value=item?.kind==='installment'?item.count:3;
  $('debtStart').value=item?.start||today();
  function preview(){
   const multi=$('debtKind').value==='installment';
   $('debtMonths').disabled=!multi;$('debtMonths').parentElement.hidden=!multi;
   $('dueLabel').textContent=multi?'First due date':'Due date';
   const p=$('debtPreview');p.textContent='';
   try{
    const draft={...getRecord(),name:'Plan'};
    if(!model.validDebt(draft))return;
    const next=model.installments(draft)[0];
    p.textContent=next?'Next payment '+money(next.amount)+' · '+goalDate(next.date):'Paid in full';
   }catch{}
  }
  for(const input of extraFields.querySelectorAll('input,select'))input.addEventListener('input',preview);
  preview();
 }
 $('addDebt').onclick=()=>editDebt();
 $('addInstallment').onclick=()=>editDebt(null,'installment');
 function recordPayment(item){
  const next=model.installments(item)[0];if(!next)return;
  popup(item.kind==='lend'?'Record money received':'Update payment progress',
   row(item.name,'Left to pay',money(item.total-item.paid))+
   label('Payment (PHP)',input('paymentValue','type="number" inputmode="decimal" min=".01" step=".01"'))+
   hint('Updates this plan only. Record the money in Activity if it is missing.'),s=>{
    const d=s.debts?.find(x=>x.id===item.id);
    if(!d||!sameLedgerValue(d,item))throw Error('Reopen the plan to check its latest balance.');
    const value=cents($('paymentValue').value);
    if(value<=0||value>d.total-d.paid)throw Error('Enter a payment up to the remaining amount.');
    d.paid+=value;
   });
  $('paymentValue').value=next.amount/100;
 }
 function renderDebts(){
  const list=$('debtList');list.replaceChildren();
  if(!db.debts?.length){list.innerHTML=hint('Track money you owe, loans to friends and monthly payments.');return}
  for(const d of db.debts){
   const schedule=model.installments(d),next=schedule[0];
   const label={lend:'Owed to you',borrow:'You owe',installment:'Installments'}[d.kind];
   const box=document.createElement('section');box.className='debt-row';box.id='debt-'+d.id;
   box.innerHTML=row(d.name,label+' · '+(next?(next.date<today()?'Overdue ':'Due ')+goalDate(next.date):'Paid in full'),money(d.total-d.paid))+
    '<progress aria-label="Repayment progress" max="'+d.total+'" value="'+(amountsHidden()?0:d.paid)+'"></progress>'+
    '<div class="actions"><button class="light">Edit</button>'+(next?'<button>'+(d.kind==='lend'?'Record received':'Record payment')+'</button>':'')+'</div>'+
    (next&&d.kind==='installment'?'<details><summary>'+schedule.length+' remaining · Next '+html(money(next.amount))+'</summary>'+schedule.map(p=>row('Payment '+p.number,goalDate(p.date),money(p.amount))).join('')+'</details>':'');
   const [edit,pay]=box.querySelectorAll('button');edit.onclick=()=>editDebt(d);
   if(pay)pay.onclick=()=>recordPayment(d);
   list.append(box);
  }
 }
 function currentPlan(){
  const now=today(),date=db.paydayPlan?.date;
  return date&&date>now?model.spendingPlan(db,now,window.saldoPlanningTools.dueItems(db,now,date)):null;
 }
 function simulator(){
  const plan=currentPlan();
  if(!plan){
   const needDate=!db.paydayPlan||db.paydayPlan.date<=today();
   show('Can I afford this?',hint(needDate?'Set a future payday to calculate your daily allowance.':'Choose the accounts and buffer to use for spending.')+
    '<button id="setupSpending">'+(needDate?'Set payday':'Choose accounts')+'</button>');
   $('setupSpending').onclick=()=>{sheet.close();(needDate?document.querySelector('[data-plan-action="payday"]'):$('editSafeSpend')).click()};
   return;
  }
  show('Can I afford this?',row('Available until payday',plan.daysLeft+' days · After bills and buffer',money(Math.max(0,plan.estimate)))+
   label('Purchase price (PHP)',input('purchaseAmount','type="number" step=".01" min=".01" inputmode="decimal" placeholder="0.00" autofocus'))+
   '<div role="status" id="simulation"></div><p class="card-note">This estimate uses your Safe to spend accounts. It won’t create a transaction.</p>');
  const price=$('purchaseAmount');
  price.oninput=()=>{
   const result=$('simulation');
   try{
    const amount=cents(price.value);
    if(amount<=0)throw Error();
    const {after,daily,shortfall}=model.simulate(currentPlan()||plan,amount);
    result.innerHTML=amountsHidden()?hint('Show amounts to see this estimate.'):
     row(shortfall?'Short of your buffer':'Left until payday',shortfall?'Exceeds your spending plan':'Within your spending plan',money(Math.abs(after)))+
     row('New daily allowance','Previously '+money(plan.daily),money(daily));
   }catch{result.textContent=price.value?'Enter a positive price with up to two decimals.':''}
  };
 }
 allowance.onclick=$('tryPurchase').onclick=simulator;
 function renderPlanning(){
  const pace=model.runway(db,today());
  $('runway').innerHTML=pace&&!amountsHidden()?row('Cash runway','At '+money(pace.average)+'/day over '+pace.count+' days, without income',pace.days+' days'):
   hint(amountsHidden()?'Show amounts for your runway.':'Runway needs seven days of records and some net spending.');
  const sources=model.salaryPatterns(db,today());
  $('incomePatterns').replaceChildren();
  for(const p of sources.slice(0,3)){
   const n=document.createElement('div');
   n.innerHTML=row(p.tagged?'Salary · '+p.name:'Possible salary · '+p.name,p.label+' · Expected around '+goalDate(p.next),money(p.amount))+
    '<button class="light">Review payday</button>';
   n.querySelector('button').onclick=()=>{
    document.querySelector('[data-plan-action="payday"]').click();
    $('planPayday').value=p.next<today()?today():p.next;$('planPaydayIncome').value=p.amount/100;
   };
   $('incomePatterns').append(n);
  }
  renderDebts();
 }

 const buttonRow=(name,detail,click)=>{
  const b=document.createElement('button');b.type='button';b.className='light companion-row';
  b.innerHTML='<span>'+html(name)+'<small>'+html(detail)+'</small></span><span aria-hidden="true">›</span>';
  b.onclick=click;return b;
 };
 function notifications(){
  const list=[],now=today();
  const add=(name,detail,go)=>list.push({name,detail,go});
  const inbox=db.trackingInbox||{},pending=(inbox.items||[]).filter(i=>i.status==='pending');
  if(pending.length)add('Review '+pending.length+' incoming alert'+(pending.length===1?'':'s'),'Check payments before saving',()=>move('activity','inboxPanel'));
  for(const source of inbox.sources||(inbox.source?[inbox.source]:[])){
   const issue=model.captureNotice(source,Date.now());
   if(issue)add(source.label||'iPhone capture',issue,()=>{sheet.close();$('inboxSettings').click()});
  }
  for(const a of db.accounts){
   const check=db.checks[a.id];
   if(!a.archived&&check&&check.expected!==check.actual){
    const gap=check.actual-check.expected;
    const clue=pending.find(i=>i.accountId===a.id&&i.amount===gap);
    add(a.name+' · Balance difference',check.date+' · '+money(Math.abs(gap))+(clue?' · A pending alert matches':' · Recheck your balance'),()=>{
     sheet.close();$('checkBtn').click();$('checkupAccount').value=a.id;$('checkupAccount').dispatchEvent(new Event('change'));
    });
   }
  }
  const items=window.saldoPlanningTools.dueItems(db,now,shift(now,7));
  for(const i of items)add(i.name,(i.overdue?'Overdue · ':i.scheduled?'Scheduled · ':'Due ')+goalDate(i.date)+' · '+money(i.amount),()=>move('planning',i.debt?'debt-'+i.id:i.renewal?model.renewalRowId(i):'bill-'+i.id));
  for(const d of db.debts||[])if(d.kind==='lend'&&d.paid<d.total&&d.start<=shift(now,7))add(d.name,'Owed to you · '+goalDate(d.start)+' · '+money(d.total-d.paid),()=>move('planning','debt-'+d.id));
  const plan=currentPlan();
  if(plan?.estimate<0)add('Spending plan shortfall',money(-plan.estimate)+' below your buffer',()=>move('planning','safeSpend'));
  const spikes=window.saldoModel.analyze(db,now,window.saldoEnhancements.merchant,spendingChanges).alerts;
  if(spikes.length)add('Unusual spending',spikes.length+' flagged in the past week',()=>{sheet.close();$('patterns').click()});
  return list;
 }
 function notices(){
  const items=notifications();
  const queue=$('queueReview');
  if(queue&&!queue.hidden)items.unshift({name:queue.textContent,detail:'Pending on this device',go:()=>{sheet.close();queue.click()}});
  show('Notifications','<p class="card-note">In Saldo · Upcoming bills, capture checks and items needing review</p>');
  if(!items.length)body.insertAdjacentHTML('beforeend',hint('You’re all caught up. No bills due in the next seven days.'));
  for(const x of items)body.append(buttonRow(x.name,x.detail,x.go));
  body.append(buttonRow('Check iPhone capture','Review last activity and test a Shortcut',()=>{sheet.close();$('inboxSettings').click()}));
 }
 $('alertCenter').onclick=notices;
 function search(){
  show('Search Saldo','<input id="globalQuery" aria-label="Search Saldo" type="search" placeholder="Merchant, category, account or note" autocomplete="off" autofocus><p id="resultCount" class="card-note" role="status"></p><div id="globalResults"></div>');
  const input=$('globalQuery'),results=$('globalResults');
  const records=[];
  const add=(title,detail,go,extra='')=>records.push({title,detail,go,text:[title,detail,extra].join(' ').toLowerCase()});
  const names=new Map(db.accounts.map(a=>[a.id,a.name]));
  function activityLink(query,account='',date='',category=''){
   $('clearActivity').click();
   $('activityRange').value=date?'custom':'all';
   if(date)$('activityFrom').value=$('activityTo').value=date;
   $('activityAccount').value=account;
   activity.category=category;
   activity.globalCategory=Boolean(category);
   $('activitySearch').value=query;
   $('activityRange').dispatchEvent(new Event('change'));
   $('activitySearch').dispatchEvent(new Event('input'));
   move('activity','activityWorkspace');
  }
  for(const a of db.accounts)add(a.name,'Account · '+a.type,()=>activityLink('',a.id));
  const categories=new Set(),merchants=new Set();
  for(const e of db.entries){
   categories.add(transactionType(e)==='transfer'?'Transfer':e.category);
   for(const part of e.splits||[])categories.add(part.category);
   const name=window.saldoEnhancements.merchant(e.description);
   if(name)merchants.add(name);
  }
  for(const name of categories)if(name)add(name,'Category',()=>activityLink('','','',name));
  for(const name of merchants)add(name,'Merchant or description',()=>activityLink(name));
  for(const e of [...db.entries].sort((a,b)=>b.date.localeCompare(a.date))){
   add(e.description,e.date+' · '+names.get(e.account)+' · '+money(e.amount),()=>activityLink(e.description,e.account,e.date),
    [e.category,e.reference,names.get(e.to),...(e.tags||[]),...(e.splits||[]).map(p=>p.category)].join(' '));
  }
  for(const [items,label,target] of [[db.debts,'Debt or installment',d=>'debt-'+d.id],[db.subs,'Subscription',()=>'calendar'],[db.savingsGoals,'Savings goal',()=>'planningGoals'],[db.plannedBills,'Bill',d=>'bill-'+d.id]]){
   for(const d of items||[])add(d.name,label,()=>move('planning',target(d)));
  }
  function draw(limit=18){
   const query=input.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
   const matches=query.length?records.filter(x=>query.every(t=>x.text.includes(t))):records.filter(x=>x.detail.startsWith('Account ·'));
   results.replaceChildren();
   $('resultCount').textContent=query.length?matches.length+' results':'Your accounts';
   for(const x of matches.slice(0,limit))results.append(buttonRow(x.title,x.detail,x.go));
   if(matches.length>limit)results.append(buttonRow('Show more',matches.length-limit+' remaining',()=>draw(limit+30)));
  }
  input.oninput=()=>draw();draw();
 }
 $('findAnything').onclick=search;
 document.addEventListener('keydown',e=>{
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'&&!document.querySelector('dialog[open]')){
   e.preventDefault();search();
  }
 });
 function refresh(){
  const plan=currentPlan();
  allowance.innerHTML='<span>'+(plan?'Daily allowance':'Plan your spending')+'</span><strong>'+html(plan?money(plan.daily):'Set up')+' <span aria-hidden="true">›</span></strong>';
  allowance.hidden=$('overview').dataset.currentView!=='overview'||!db.accounts.length;
  $('matchRenewals').checked=db.matchRenewals!==false;
  $('scanShortcut').hidden=!db.accounts.some(a=>!a.archived);
  const count=notifications().length+($('queueReview')&&!$('queueReview').hidden?1:0);
  $('noticeCount').textContent=count?String(count):'';
  $('noticeCount').hidden=!count;
  if($('overview').dataset.currentView==='planning')renderPlanning();
  if(sheet.open&&$('globalQuery'))sheet.close();
  if(sheet.open&&$('companionTitle').textContent==='Notifications')notices();
  if(sheet.open&&$('purchaseAmount'))sheet.close();
 }
 const base=render;
 render=()=>{base();refresh()};
 window.addEventListener('hashchange',refresh);
 refresh();
})();
