'use strict';

(() => {
 const get = id => $(id);
 const html = escapeText;
 const accountLabel = id => db.accounts.find(account => account.id===id)?.name || 'Unknown account';
 const scopedKey = name => 'saldo-'+window.saldoAccount.owner+'-'+name;
 const getLocal = name => { try { return JSON.parse(localStorage.getItem(scopedKey(name))); } catch { return null; } };
 const putLocal = (name,value) => { try { localStorage.setItem(scopedKey(name),JSON.stringify(value)); } catch {} };
 const merchantKey = name => String(name||'').trim().toLowerCase().replace(/\s+/g,' ');
 const merchant = name => db.merchantAliases?.find(item => item.key===merchantKey(name))?.name || window.saldoModel.brand(name)?.name || name;
 const article = (id,title) => '<article id="'+id+'" class="tools"><div class="heading"><h2>'+title+'</h2></div>';
 const action = (id,text) => '<button type="button" class="light" id="'+id+'">'+text+'</button>';
 const panels = (id,view,markup) => {
  const section=document.createElement('section');
  section.id=id;
  section.dataset.view=view;
  section.innerHTML=markup;
  get('overview').append(section);
  return section;
 };
 const overview = panels('ledgerInsights','overview',
  article('dailySnapshot','Today')+'<div id="dailySnapshotRows"></div>'+action('overviewCheckup','Balance checkup')+'</article>'+
  article('weeklyRecap','Weekly recap')+'<div id="weeklyRecapRows"></div></article>');
 const workspace=get('overview');
 const balanceCard=workspace.querySelector('.balance');
 const snapshot=get('overviewSnapshot');
 const overviewReports=get('overviewReports');
 overviewReports.append(overview);
 const phoneLayout=matchMedia('(max-width: 730px)');
 const intro=workspace.querySelector('.intro');
 const header=document.querySelector('.site-header-inner');
 const actions=get('ledgerActions');
 const privacy=get('privacyToggle');
 const monthToolbar=workspace.querySelector('.report-toolbar');
 const highlights=panels('overviewHighlights','overview',
  '<div class="pulse-board"><div><h2>Spent today</h2><strong id="phoneDailySpend"></strong></div>'+
  '<div><h2><button type="button" id="spendPeriod" aria-label="Switch spending period" aria-pressed="false">Spent this week</button></h2>'+
  '<strong id="phoneWeeklySpend"></strong></div></div>'+
  '<div id="phoneWeekBars" role="group" aria-label="Explore daily net spending" hidden></div>'+
  '<div id="dayDetail" hidden><span role="status"></span><button type="button" class="light">View activity</button></div>'+
  '<a id="phoneInboxLink" href="#activity" hidden></a>');
 snapshot.append(highlights);
 get('phoneInboxLink').onclick=()=>{const inbox=get('inboxPanel');if(inbox)inbox.open=true};
 get('phoneLogout').onclick=()=>get('logout').click();
 const shortDate=new Intl.DateTimeFormat('en-PH',{weekday:'short',month:'short',day:'numeric',timeZone:'UTC'});
 function updateToday(stamp){
  get('phoneToday').dateTime=stamp;
  get('phoneToday').textContent=shortDate.format(new Date(stamp+'T00:00:00Z'));
 }
 function placeOverview(){
  const phone=phoneLayout.matches;
  const home=workspace.dataset.currentView==='overview';
  if(phone)header.querySelector('.brand').after(privacy);
  else get('startLedger').after(privacy);
  if(home){
   snapshot.prepend(balanceCard);
   overviewReports.querySelector('summary').after(monthToolbar);
  }else{
   snapshot.before(balanceCard);
   get('activityFilterOptions').append(monthToolbar);
  }
  if(phone&&home)balanceCard.after(actions);
  else intro.append(actions);
  overviewReports.after(get('saldoOnboarding'));
  get('phoneToday').hidden=!home;
 }
 phoneLayout.addEventListener('change',placeOverview);
 window.addEventListener('hashchange',placeOverview);
 placeOverview();
 const reports = panels('ledgerReports','activity',
  article('activityReport','Reports and history')+'<div class="actions">'+action('exportFiltered','Export filtered CSV')+
  action('showTransferPairs','Transfer pairs')+'</div>'+
  '<details><summary>Transaction change history</summary><div id="activityHistoryRows"></div></details></article>');
 get('activityWorkspace').closest('article').after(reports);
 const planningFold=(title,body)=>'<details class="workspace-fold"><summary>'+(title==='Month-end close'?'<svg class="ui-icon check" aria-hidden="true"><use href="#i-check"/></svg>':'<svg class="ui-icon activity" aria-hidden="true"><use href="#i-activity"/></svg>')+title+'</summary>'+body+'</details>';
 panels('ledgerPlanningMore','planning',
  article('safeSpend','<svg class="ui-icon shield" aria-hidden="true"><use href="#i-shield"/></svg>Safe to spend')+'<div id="safeSpendRows"></div>'+action('editSafeSpend','Choose accounts and buffer')+'</article>'+
  planningFold('Subscription price changes','<div id="renewalChangesRows"></div>')+
  planningFold('Month-end close',label('Month',input('closeMonth','type="month"'))+
   '<div id="monthCloseRows"></div>'+action('editMonthClose','Review month-end checklist')));
 get('planningPaydayCard')?.after(get('safeSpend'));
 const settingsMore=panels('ledgerSettingsMore','settings',
  article('merchantAliases','Merchant aliases')+'<p class="card-note">Group alternate merchant names in spending summaries and search.</p>'+
  '<div id="merchantAliasesRows"></div>'+action('addMerchantAlias','Add merchant alias')+'</article>');
 get('settingsAutomation')?.append(settingsMore);
 const entryEditor=get('entryEditor');
 const nav=document.querySelector('.ledger-nav');
 nav.setAttribute('aria-label','Saldo sections');
 const resumeDraft=document.createElement('button');
 resumeDraft.type='button';
 resumeDraft.className='light';
 resumeDraft.textContent='Resume transaction draft';
 get('newEntry').after(resumeDraft);
 get('mobileQuickExpense').onclick=()=>get('quick').click();
 let selectedInline=false;

 function dateShift(value,days){
  const stamp=new Date(value+'T00:00:00Z');
  stamp.setUTCDate(stamp.getUTCDate()+days);
  return stamp.toISOString().slice(0,10);
 }
 function spendingFor(from,to){
  const indexed=new Map(db.entries.map(entry=>[entry.id,entry]));
  const categories=new Map(),merchants=new Map(),days=new Map();
  let amount=0;
  for(const entry of db.entries.filter(item=>item.date>=from&&item.date<=to)){
   const changes=spendingChanges(entry,indexed);
   const net=changes.reduce((total,[,value])=>total+value,0);
   for(const [name,value] of changes)categories.set(name,(categories.get(name)||0)+value);
   if(net)merchants.set(merchant(entry.description),(merchants.get(merchant(entry.description))||0)+net);
   days.set(entry.date,(days.get(entry.date)||0)+net);
   amount+=net;
  }
  return {amount,categories,merchants,days};
 }
 const topChanges = map => [...map].filter(([,amount])=>amount>0).sort((a,b)=>b[1]-a[1]);
 function balanceThroughToday(state,id){
  const account=state.accounts.find(item=>item.id===id&&!item.archived);
  if(!account)throw Error('Choose an active account.');
  const cutoff=today();
  return state.entries.reduce((total,entry)=>entry.date>cutoff?total:
   total+(entry.account===id?entry.amount:0)-(entry.to===id?entry.amount:0),account.opening);
 }
 function openBalanceCheckup(){
  const accounts=window.saldoAccountExperience.activeAccounts();
  if(!accounts.length){openForm('account');return}
  popup('Balance checkup',label('Account',select('checkupAccount',accounts.map(account=>[account.id,account.name])))+
   label('Balance shown by your bank or wallet (PHP)',input('checkupActual','type="number" inputmode="decimal" step=".01"'))+
   '<div id="checkupResults" role="status"></div><div id="checkupClues"></div>'+
   '<div class="actions">'+action('checkupActivity','Open account activity')+action('checkupInbox','Open Activity Inbox')+'</div>',
   state=>{
    const id=get('checkupAccount').value;
    const actual=cents(get('checkupActual').value);
    Object.defineProperty(state.checks,id,{value:{date:today(),actual,expected:balanceThroughToday(state,id)},
     enumerable:true,configurable:true,writable:true});
   });
  const selected=get('checkupAccount'), actual=get('checkupActual');
  function renderCheckup(){
   const id=selected.value, expected=balanceThroughToday(db,id), cutoff=today();
   let difference='',gap=null;
   if(actual.value){
    try{
     const delta=cents(actual.value)-expected;
     gap=delta;
     difference=row('Difference',delta>0?'Bank balance is higher':delta<0?'Saldo balance is higher':'Balances match',money(Math.abs(delta)));
    }catch{}
   }
   get('checkupResults').innerHTML=row('Recorded balance','Transactions through '+cutoff,money(expected))+difference;
   const drafts=(db.trackingInbox?.items||[]).filter(item=>item.status==='pending'&&item.accountId===id);
   const clues=drafts.filter(d=>gap&&d.amount===gap&&(!d.date||d.date<=cutoff));
   if(clues.length)get('checkupResults').insertAdjacentHTML('beforeend',
    '<h4>Possible missing transaction</h4>'+clues.slice(0,3).map(d=>row(d.description,'This pending alert matches the balance difference. Review it in Activity Inbox.',money(d.amount))).join(''));
   const pairs=window.saldoCompanion.gapPairs(drafts,gap,cutoff);
   if(pairs.length)get('checkupResults').insertAdjacentHTML('beforeend','<h4>Two alerts could explain this gap</h4>'+pairs.map(([a,b])=>row(a.description+' + '+b.description,'Review both in Activity Inbox',money(gap))).join(''));
   const matches=[];
   for(const pair of candidates(db)){
    if(pair.dup||![pair.a.account,pair.b.account].includes(id))continue;
    const local=pair.a.account===id?pair.a:pair.b;
    if(local.date>cutoff)continue;
    matches.push(local);
    if(matches.length===3)break;
   }
   const recent=db.entries.filter(item=>item.date<=cutoff&&(item.account===id||item.to===id))
    .sort((a,b)=>b.date.localeCompare(a.date)).slice(0,5);
   get('checkupClues').innerHTML='<h4>Pending alerts ('+drafts.length+')</h4>'+
    (drafts.slice(0,3).map(item=>row(item.description,item.date||'Date needs review',
     Number.isSafeInteger(item.amount)?money(item.amount):'Amount needs review')).join('')||hint('No pending alerts for this account.'))+
    '<h4>Possible unmatched transfers</h4>'+
    (matches.map(item=>row(item.description,item.date,money(item.amount))).join('')||hint('No possible transfer pairs found.'))+
    '<h4>Recent transactions</h4>'+
    (recent.map(item=>row(item.description,item.date,money(item.to===id?-item.amount:item.amount))).join('')||hint('No transactions recorded yet.'));
  }
  actual.oninput=renderCheckup;
  selected.onchange=()=>{actual.value='';renderCheckup()};
  const openActivity=()=>{extra.close();window.saldoAccountExperience.showAccountActivity(selected.value)};
  get('checkupActivity').onclick=openActivity;
  get('checkupInbox').onclick=()=>{
   openActivity();
   const inbox=get('inboxPanel');
   if(inbox)inbox.open=true;
   requestAnimationFrame(()=>get('activityInbox')?.scrollIntoView({block:'start'}));
  };
  renderCheckup();
 }
 get('checkBtn').onclick=get('overviewCheckup').onclick=openBalanceCheckup;
 let rollingWeek=false,selectedDay=null;
 const dayDetail=get('dayDetail');
 const weekday=new Intl.DateTimeFormat('en-PH',{weekday:'short',timeZone:'UTC'});
 function showSpendingChart(now,start,thisWeek){
  const first=rollingWeek?dateShift(now,-6):start;
  const period=rollingWeek?spendingFor(first,now):thisWeek;
  const selector=get('spendPeriod');
  selector.textContent=rollingWeek?'Last 7 days':'Spent this week';
  selector.setAttribute('aria-label',selector.textContent+'. Switch to '+(rollingWeek?'this week':'the last 7 days'));
  selector.setAttribute('aria-pressed',String(rollingWeek));
  get('phoneWeeklySpend').textContent=money(period.amount);
  const bars=get('phoneWeekBars');
  const days=Array.from({length:7},(_,i)=>dateShift(first,i));
  const peak=Math.max(...days.map(date=>Math.abs(period.days.get(date)||0)));
  bars.hidden=amountsHidden()||!db.accounts.length;
  selectedDay=null;
  dayDetail.hidden=true;
  dayDetail.firstElementChild.textContent='';
  bars.replaceChildren();
  if(bars.hidden)return;
  for(const date of days){
   const amount=period.days.get(date)||0;
   const stamp=new Date(date+'T00:00:00Z');
   const description=shortDate.format(stamp)+(date>now?' · Upcoming':' · '+money(amount));
   const button=document.createElement('button');
   button.type='button';
   button.disabled=date>now;
   button.title=description;
   button.setAttribute('aria-label',description);
   button.setAttribute('aria-pressed','false');
   button.classList.toggle('refund-bar',amount<0);
   button.classList.toggle('today',date===now);
   button.style.setProperty('--bar-size',(amount?Math.max(5,Math.round(100*Math.abs(amount)/peak)):0)+'%');
   button.append(document.createElement('i'),weekday.format(stamp));
   button.onclick=()=>{
    selectedDay=selectedDay===date?null:date;
    for(const bar of bars.children)bar.setAttribute('aria-pressed',String(bar===button&&selectedDay===date));
    dayDetail.hidden=!selectedDay;
    dayDetail.firstElementChild.textContent=selectedDay?description:'';
   };
   bars.append(button);
  }
 }
 get('spendPeriod').onclick=()=>{
  rollingWeek=!rollingWeek;
  renderOverviewTools();
 };
 dayDetail.querySelector('button').onclick=()=>{
  if(!selectedDay)return;
  get('activityRange').value='custom';
  get('activityFrom').value=get('activityTo').value=selectedDay;
  get('activitySearch').value=get('activityAccount').value=get('activityType').value='';
  activity.category='';
  activity.page=0;
  get('activityRange').dispatchEvent(new Event('change'));
  keepFilters();
  location.hash='activity';
 };
 function renderOverviewTools(){
  const now=today(), daily=spendingFor(now,now);
  const pending=(db.trackingInbox?.items||[]).filter(item=>item.status==='pending');
  get('dailySnapshotRows').innerHTML=row('Net spending','Posted today',money(daily.amount))+
   topChanges(daily.merchants).slice(0,3).map(([name,amount])=>row(name,'Merchant',money(amount))).join('')+
   row('Inbox drafts',pending.length+' waiting for review','');
  const [start]=week(now),lastStart=dateShift(start,-7),lastEnd=dateShift(now,-7);
  const thisWeek=spendingFor(start,now),lastWeek=spendingFor(lastStart,lastEnd);
  get('phoneDailySpend').textContent=money(daily.amount);
  showSpendingChart(now,start,thisWeek);
  const inboxLink=get('phoneInboxLink');
  inboxLink.hidden=!pending.length;
  inboxLink.textContent=pending.length===1?'1 alert to review':pending.length+' alerts to review';
  const changes=[...new Set([...thisWeek.categories.keys(),...lastWeek.categories.keys()])].map(name=>
   [name,(thisWeek.categories.get(name)||0)-(lastWeek.categories.get(name)||0)]).filter(([,delta])=>delta)
   .sort((a,b)=>Math.abs(b[1])-Math.abs(a[1])).slice(0,3);
  get('weeklyRecapRows').innerHTML=row('This week',start+' to '+now,money(thisWeek.amount))+
   row('Same days last week',lastStart+' to '+lastEnd,money(lastWeek.amount))+
   changes.map(([name,delta])=>row(name,delta>0?'Spent more':'Spent less',money(Math.abs(delta)))).join('');
 }
 function renderSafeSpend(){
  const now=today(),plan=db.paydayPlan,config=db.safeSpend;
  if(!plan||plan.date<=now){
   get('safeSpendRows').innerHTML=hint('Set a future payday in Planning to see what’s due before you get paid.');
   return;
  }
  const due=window.saldoPlanningTools.dueItems(db,now,plan.date);
  const active=new Set(db.accounts.filter(account=>!account.archived).map(account=>account.id));
  const dueMarkup=due.length?'<details class="payday-due"><summary>Due through payday ('+due.length+')</summary>'+(
   due.map(item=>row(item.name,item.date+' · '+(item.debt?'Debt repayment':active.has(item.account)?accountLabel(item.account):'Choose a payment account')+
    (item.overdue?' · Overdue':item.scheduled?' · Scheduled in Activity':item.renewal?' · Subscription':''),money(item.amount))).join(''))+'</details>':'';
  if(!config?.accountIds?.length){
   get('safeSpendRows').innerHTML=hint('Choose which accounts to include in Safe to Spend.')+dueMarkup;
   return;
  }
  const ids=new Set(db.accounts.filter(account=>!account.archived&&config.accountIds.includes(account.id)).map(account=>account.id));
  if(!ids.size){get('safeSpendRows').innerHTML=hint('Choose at least one active account.')+dueMarkup;return}
  const {available,scheduled,bills,estimate,daysLeft,daily}=window.saldoCompanion.spendingPlan(db,now,due);
  get('safeSpendRows').innerHTML=row('Available until payday','Before income expected on '+plan.date,money(Math.max(0,estimate)))+
   row('Daily allowance','Across '+daysLeft+' day'+(daysLeft===1?'':'s')+' before payday',money(daily))+
   row('Projected before payday','After planned bills and outflows, before your buffer and everyday spending',money(available-scheduled-bills))+
   row('Set aside','Unpaid bills, scheduled outflows and buffer',money(bills+scheduled+config.buffer))+
   (due.some(item=>!active.has(item.account))?hint('Bills without an active payment account are included in the amount set aside.'):'')+
   (estimate<0?row('Shortfall','Based on the selected accounts',money(-estimate)):'')+dueMarkup;
 }
 get('editSafeSpend').onclick=()=>{
  const accounts=db.accounts.filter(account=>!account.archived);
  if(!accounts.length)return openForm('account');
  popup('Safe-to-spend settings',accounts.map(account=>'<label class="check-control"><input type="checkbox" name="spendAccount" value="'+html(account.id)+'"'+
   ((db.safeSpend?.accountIds||[]).includes(account.id)?' checked':'')+'>'+html(account.name)+'</label>').join('')+
   label('Cash buffer (PHP)',input('spendBuffer','type="number" min="0" step=".01" value="'+(db.safeSpend?.buffer||0)/100+'"')),
   state=>{
    const accountIds=[...extra.querySelectorAll('[name=spendAccount]:checked')].map(field=>field.value)
     .filter(id=>state.accounts.some(account=>account.id===id&&!account.archived));
    if(!accountIds.length)throw Error('Choose at least one active account.');
    const buffer=cents(get('spendBuffer').value);
    if(buffer<0)throw Error('Enter a zero or positive buffer.');
    state.safeSpend={accountIds,buffer};
   });
 };
 function renderRenewalChanges(){
  const changes=[];
  for(const sub of db.subs){
   const history=db.entries.filter(entry=>entry.subscriptionId===sub.id&&entry.amount<0)
    .sort((a,b)=>(a.renewalDate||a.date).localeCompare(b.renewalDate||b.date));
   const current=history.at(-1),previous=history.at(-2);
   if(previous&&current.amount!==previous.amount)changes.push([sub.name,current.renewalDate||current.date,-previous.amount,-current.amount]);
  }
  get('renewalChangesRows').innerHTML=changes.map(([name,date,previous,current])=>
   row(name,date+' · '+money(previous)+' to '+money(current),money(current-previous))).join('')||
   hint('Changes appear after two renewals have been recorded for a subscription.');
 }
 get('closeMonth').value=today().slice(0,7);
 get('closeMonth').onchange=renderMonthClose;
 function renderMonthClose(){
  const month=get('closeMonth').value||today().slice(0,7);
  const close=db.monthClose?.find(item=>item.month===month);
  const pending=(db.trackingInbox?.items||[]).filter(item=>item.status==='pending'&&item.date?.startsWith(month)).length;
  const unreviewed=[...candidates(db)].filter(pair=>pair.a.date.startsWith(month)||pair.b.date.startsWith(month)).length;
  const unmatched=db.accounts.filter(account=>!account.archived&&!db.checks[account.id]?.date?.startsWith(month)).length;
  get('monthCloseRows').innerHTML=row(month,close?'Checklist completed on '+close.date:'Checklist open','')+
   row('Inbox drafts for this month','Review any pending alerts',String(pending))+
   row('Possible matches','Review duplicates and transfers',String(unreviewed))+
   row('Accounts without a balance check','Check against bank or wallet balances',String(unmatched));
 }
 get('editMonthClose').onclick=()=>{
  const month=get('closeMonth').value||today().slice(0,7);
  const closed=db.monthClose?.some(item=>item.month===month);
  if(closed){
   popup('Reopen '+month,hint('You can review and complete the checklist again.'),state=>{state.monthClose=(state.monthClose||[]).filter(item=>item.month!==month)});
   return;
  }
  const steps=['Reviewed Inbox drafts','Reviewed duplicates and transfers','Compared ledger balances to statements'];
  popup('Close '+month,steps.map(step=>'<label class="check-control"><input type="checkbox" required>'+step+'</label>').join('')+
   hint('Closing records your checklist. You can still correct transactions.'),state=>{
    state.monthClose=[...(state.monthClose||[]).filter(item=>item.month!==month),{month,date:today()}].slice(-36);
   });
 };
 function renderAliases(){
  get('merchantAliasesRows').innerHTML=(db.merchantAliases||[]).map((item,index)=>
   '<div class="row"><span>'+html(item.original)+'<em>'+html(item.name)+'</em></span>'+
   '<button class="light" type="button" data-edit-alias="'+index+'">Edit</button></div>').join('')||
   hint('Add an alias to group a merchant’s alternate names.');
 }
 function editAlias(item){
  popup(item?'Edit merchant alias':'Add merchant alias',
   label('Name on transaction',input('aliasOriginal','maxlength="140"'))+
   label('Display name',input('aliasName','maxlength="80"'))+
   (item?'<label class="check-control"><input type="checkbox" id="aliasRemove">Remove alias</label>':''),state=>{
    const original=get('aliasOriginal').value.trim(),name=get('aliasName').value.trim(),key=merchantKey(original);
    const aliases=(state.merchantAliases||[]).filter(alias=>alias.key!==item?.key);
    if(!get('aliasRemove')?.checked){
     if(!key||!name)throw Error('Enter both merchant names.');
     if(aliases.some(alias=>alias.key===key))throw Error('A rule already exists for this merchant name.');
     if(aliases.length>=100)throw Error('Remove an alias before adding another.');
     aliases.push({key,original,name});
    }
    state.merchantAliases=aliases;
   });
  get('aliasOriginal').value=item?.original||'';
  get('aliasName').value=item?.name||'';
 }
 get('addMerchantAlias').onclick=()=>editAlias(null);
 get('merchantAliasesRows').onclick=event=>{
  const button=event.target.closest('[data-edit-alias]');
  if(button)editAlias(db.merchantAliases?.[Number(button.dataset.editAlias)]);
 };

 const sourceNames={'iphone-alert':'Shortcut','statement-csv':'CSV import','gcash-pdf':'GCash PDF','manual':'Manual entry'};
 function renderHistory(){
  get('activityHistoryRows').innerHTML=(db.activityHistory||[]).map(item=>
   row(item.description||'Transaction',
    [sourceNames[item.source]||'Manual entry',item.kind,item.fields?.join(', '),new Date(item.at).toLocaleString('en-PH',{timeZone:'Asia/Manila'})].filter(Boolean).join(' · '),'')).join('')||
   hint('New edits and imports will appear here.');
 }
 get('showTransferPairs').onclick=()=>{
  const byId=new Map(db.entries.map(item=>[item.id,item])),rows=[];
  for(const entry of db.entries){
   if(entry.to)rows.push(row(entry.description,accountLabel(entry.account)+' → '+accountLabel(entry.to)+' · '+entry.date,money(Math.abs(entry.amount))));
   else if(entry.link&&entry.amount<0&&byId.has(entry.link)){
    const other=byId.get(entry.link);
    rows.push('<div class="pair-record">'+row(entry.description,accountLabel(entry.account)+' → '+accountLabel(other.account)+' · '+entry.date+' / '+other.date,money(-entry.amount))+
     '<button class="light" type="button" data-unpair="'+html(entry.id)+'">Unlink pair</button></div>');
   }
  }
  const suggested=[];
  for(const pair of candidates(db)){
   if(pair.dup)continue;
   suggested.push(pair);
   if(suggested.length===15)break;
  }
  const optionsMarkup=suggested.map(({a,b},index)=>{
   const [outgoing,incoming]=a.amount<0?[a,b]:[b,a];
   return '<div class="row"><span>'+html(accountLabel(outgoing.account)+' → '+accountLabel(incoming.account))+
    '<em>'+html(outgoing.date+' / '+incoming.date+' · '+money(-outgoing.amount))+'</em></span>'+
    '<button class="light" type="button" data-link-pair="'+index+'">Link</button></div>';
  }).join('');
  popup('Transfer pairs','<h4>Possible matches</h4>'+(optionsMarkup||hint('No matches waiting for review.'))+
   '<h4>Recorded transfers</h4>'+(rows.slice(0,100).join('')||hint('No transfers recorded.')),()=>{});
  extra.querySelectorAll('[data-unpair]').forEach(button=>{
   button.onclick=async()=>{
    if(button.textContent==='Unlink pair'){button.textContent='Confirm unlink';return}
    button.disabled=true;
    try{
     await update(state=>{
      const a=state.entries.find(e=>e.id===button.dataset.unpair);
      const b=state.entries.find(e=>e.id===a?.link);
      if(!a||!b||b.link!==a.id)throw Error('The transfer changed. Open Transfer pairs again.');
      delete a.link;delete b.link;
      if(a.category==='Transfer')a.category='Other';
      if(b.category==='Transfer')b.category='Other';
     });
     extra.close();
    }catch(error){extra.querySelector('[role=alert]').textContent=error.message;button.disabled=false}
   };
  });
  extra.querySelectorAll('[data-link-pair]').forEach(button=>{
   button.onclick=async()=>{
    button.disabled=true;
    try{
     await update(state=>resolvePair(state,suggested[Number(button.dataset.linkPair)].key,'link'));
     extra.close();
    }catch(error){extra.querySelector('[role=alert]').textContent=error.message;button.disabled=false}
   };
  });
  extra.querySelector('form>button').hidden=true;
  extra.addEventListener('close',()=>{extra.querySelector('form>button').hidden=false},{once:true});
 };
 function csvCell(value){
  const prefix=typeof value==='string'&&/^[\s]*[=+\-@]/.test(value)?"'":"";
  return '"'+(prefix+String(value??'')).replaceAll('"','""')+'"';
 }
 get('exportFiltered').onclick=()=>{
  if(amountsHidden()){
   get('activityCount').textContent='Show amounts before exporting transactions.';
   return;
  }
  const data=getActivityEntries();
  const rows=[['Date','Account','Destination','Description','Type','Category','Amount (PHP)','Tags','Source']];
  for(const entry of data)rows.push([entry.date,accountLabel(entry.account),entry.to?accountLabel(entry.to):'',entry.description,
   transactionType(entry),entry.category,entry.amount/100,(entry.tags||[]).join(', '),sourceNames[entry.source]||'Manual entry']);
  const url=URL.createObjectURL(new Blob([rows.map(item=>item.map(csvCell).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}));
  const download=document.createElement('a');
  download.href=url;
  download.download='saldo-filtered-'+today()+'.csv';
  download.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
 };

 const filterIds=['month','activityRange','activityAccount','activityType','activitySearch','activityFrom','activityTo'];
 function keepFilters(){
  const values=Object.fromEntries(filterIds.filter(id=>get(id)).map(id=>[id,get(id).value]));
  putLocal('activity-filters',{values,category:activity.category,globalCategory:activity.globalCategory,followMonth:values.month===today().slice(0,7)});
 }
 const savedFilters=getLocal('activity-filters');
 if(savedFilters?.values){
  for(const id of filterIds){
   if(id==='month'&&savedFilters.followMonth)continue;
   const field=get(id),value=savedFilters.values[id];
   if(!field||typeof value!=='string'||field.options&&![...field.options].some(option=>option.value===value))continue;
   field.value=value;
  }
  activity.category=typeof savedFilters.category==='string'?savedFilters.category:'';
  activity.globalCategory=savedFilters.globalCategory===true;
  get('activityRange').dispatchEvent(new Event('change'));
 }
 for(const id of filterIds){
  get(id)?.addEventListener('change',keepFilters);
  if(id==='activitySearch')get(id)?.addEventListener('input',keepFilters);
 }
 get('clearActivity').addEventListener('click',keepFilters);
 window.addEventListener('hashchange',keepFilters);
 get('spendingTrend').addEventListener('click',keepFilters);
 get('categories').addEventListener('click',keepFilters);

 const draftIds=['acct','kind','date','amount','desc','to','cat','receiptRef','entryTags','entrySavingsGoal','transferCost'];
 const draftAvailable=()=>getLocal('entry-draft');
 // A blank editor or a delayed save must not clear a newer draft in another tab.
 let editorDraft=null;
 function resetDraft(){putLocal('entry-draft',null);editorDraft=null;resumeDraft.hidden=true}
 function clearEditorDraft(){
  if(editorDraft&&editorDraft===JSON.stringify(draftAvailable()))resetDraft();
 }
 window.addEventListener('storage',event=>{
  if(event.key===scopedKey('entry-draft'))resumeDraft.hidden=!draftAvailable();
 });
 function clearMatchingDraft(entry){
  const draft=draftAvailable();
  if(!draft||manualDescription(draft.kind,draft.cat?.trim(),draft.desc)!==entry.description||draft.acct!==entry.account||draft.date!==entry.date||
   (entry.to&&draft.to!==entry.to)||draft.kind!==(entry.to?'Transfer':entry.amount>0?'Income':'Expense'))return false;
  if((draft.receiptRef||'').trim()!==(entry.reference||'')||
    (entry.to&&(draft.entrySavingsGoal||'')!==(entry.savingsGoalId||'')))return false;
  const tags=[...new Set((draft.entryTags||'').split(',').map(tag=>tag.trim()).filter(Boolean))].slice(0,8).map(tag=>tag.slice(0,30));
  if(JSON.stringify(tags)!==JSON.stringify(entry.tags||[]))return false;
  try{
   if(cents(draft.amount)!==Math.abs(entry.amount))return false;
   const parts=draft.kind==='Expense'&&draft.parts||[];
   if(parts.length!==(entry.splits?.length||0)||parts.some(([category,amount],i)=>
    category.trim()!==entry.splits[i].category||cents(amount)!==entry.splits[i].amount))return false;
   if(!parts.length&&(draft.cat?.trim()||'Other')!==entry.category)return false;
  }catch{return false}
  resetDraft();
  return true;
 }
 function saveDraft(){
  if(mode!=='entry'||editId||!entryEditor.open)return;
  const values=Object.fromEntries(draftIds.filter(id=>get(id)).map(id=>[id,get(id).value]));
  values.categoryPicked=get('cat').dataset.picked==='true';
  if(values.kind==='Expense'&&get('splitToggle')?.checked)values.parts=[...get('splitParts').children].map(part=>
   [part.querySelector('.split-category').value,part.querySelector('.split-amount').value]);
  if(!values.amount&&!values.desc&&!values.receiptRef&&!values.entryTags&&!values.parts?.some(([cat,amount])=>cat||amount))return clearEditorDraft();
  putLocal('entry-draft',values);
  editorDraft=JSON.stringify(values);
  resumeDraft.hidden=false;
 }
 entryEditor.addEventListener('input',saveDraft);
 entryEditor.addEventListener('change',saveDraft);
 resumeDraft.onclick=()=>{
  const values=draftAvailable();
  if(!values)return resetDraft();
  openForm('entry');
  if(mode!=='entry')return;
  editorDraft=JSON.stringify(values);
  if(typeof values.receiptRef==='string'&&!get('receiptRef'))receiptFields(values.receiptRef);
  for(const id of draftIds){
   const field=get(id);
   if(!field||typeof values[id]!=='string'||field.options&&![...field.options].some(option=>option.value===values[id]))continue;
   field.value=values[id];
  }
  if(get('acct').value!==values.acct){
   get('acct').value='';
   get('acct').required=true;
   get('error').textContent='The saved account is unavailable. Choose an active account.';
  }
  // Preserve the saved category before the type change runs merchant suggestions.
  if(values.cat&&values.categoryPicked!==false)get('cat').dispatchEvent(new Event('input'));
  get('kind').dispatchEvent(new Event('change'));
  window.saldoTracking?.refreshCategory(get('cat'));
  window.saldoTransactionTools?.restoreDraftParts(values.parts);
  offerDraftDiscard();
 };
 function offerDraftDiscard(){
  if(get('discardEntryDraft')||editId||mode!=='entry'||!editorDraft)return;
  const button=document.createElement('button');
  button.type='button';
  button.className='light';
  button.id='discardEntryDraft';
  button.textContent='Discard saved draft';
  button.onclick=()=>{clearEditorDraft();entryEditor.close()};
  get('fields').append(button);
 }
 entryEditor.addEventListener('input',offerDraftDiscard);
 get('entries').addEventListener('click',event=>{selectedInline=Boolean(event.target.closest('[data-edit]'))},true);
 window.saldoEnhancements={merchant,clearDraft:clearEditorDraft,clearMatchingDraft,showEditor(kind,dialog){
  editorDraft=null;
  const inline=selectedInline&&kind==='entry'&&matchMedia('(min-width: 1080px)').matches;
  selectedInline=false;
  // An open, non-modal desktop editor cannot be promoted with showModal().
  if(dialog.open&&!inline)dialog.close();
  dialog.classList.toggle('inline-editor',inline);
  (inline?get('activityEditor'):document.body).append(dialog);
  if(inline)dialog.show();
  else dialog.showModal();
  return true;
 }};
 window.addEventListener('hashchange',()=>{
  if(entryEditor.open&&entryEditor.classList.contains('inline-editor'))entryEditor.close();
 });
 function renderEnhancements(){
  const view=get('overview').dataset.currentView;
  for(const panel of [overview,reports,get('ledgerPlanningMore'),get('ledgerSettingsMore')]){
   panel.hidden=panel.dataset.view!==view;
  }
  resumeDraft.hidden=!draftAvailable();
  get('mobileQuickExpense').hidden=get('quick').hidden;
  if(view==='overview')renderOverviewTools();
  else if(amountsHidden()){
   get('phoneWeekBars').replaceChildren();
   dayDetail.firstElementChild.textContent='';
   dayDetail.hidden=true;
  }
  if(view==='planning'){
   renderSafeSpend();
   renderRenewalChanges();
   renderMonthClose();
  }
  if(view==='settings')renderAliases();
  if(view==='activity')renderHistory();
 }
 const before=render;
 render=()=>{before();renderEnhancements()};
 window.addEventListener('hashchange',renderEnhancements);
 // A phone may suspend this page overnight. Refresh the day without replacing a draft.
 let currentDay=today(),midnightTimer;
 function scheduleDayChange(){
  clearTimeout(midnightTimer);
  const next=Date.parse(dateShift(currentDay,1)+'T00:00:00+08:00');
  midnightTimer=setTimeout(refreshDay,Math.max(1000,next-Date.now()+100));
 }
 function refreshDay(){
  const stamp=today();
  if(stamp!==currentDay){
   for(const id of ['month','calMonth','planningBudgetMonth','closeMonth']){
    if(get(id)?.value===currentDay.slice(0,7))get(id).value=stamp.slice(0,7);
   }
   if(get('weekDate').value===currentDay)get('weekDate').value=stamp;
   currentDay=stamp;
   updateToday(stamp);
   render();
  }
  scheduleDayChange();
 }
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)refreshDay()});
 window.addEventListener('pageshow',refreshDay);
 updateToday(currentDay);
 scheduleDayChange();
 if(savedFilters?.values)render();
 else renderEnhancements();
})();
