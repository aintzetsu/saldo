'use strict';
const $=id=>document.getElementById(id);
const dbKey='saldo-ledger-v1', dialog=document.querySelector('dialog');
const moneyFormat=new Intl.NumberFormat('en-PH',{style:'currency',currency:'PHP'});
const amountsHidden=()=>document.documentElement.dataset.privacy==='on';
const money=c=>amountsHidden()?'••••':moneyFormat.format(c/100);
const today=()=>new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Manila'});
const empty=()=>({accounts:[],entries:[]});
function read(source=window.saldoAccount.data){const state=structuredClone(source);state.entries.forEach((e,i)=>e.id??='legacy-'+i);state.checks??={};state.subs??=[];state.dismissed??=[];state.ignored??=[];return state}
let db=read(),mode='',editId=null,undo=null;
const escapeText=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function row(title,detail,value,rowId=''){return '<div class="row"'+(rowId?' id="'+escapeText(rowId)+'"':'')+'><span>'+escapeText(title)+'<em>'+escapeText(detail)+'</em></span><b>'+escapeText(value)+'</b></div>'}
const hint=s=>'<div class="empty">'+s+'</div>';
const transactionsPerPage=25;
const activityDate=new Intl.DateTimeFormat('en-PH',{dateStyle:'medium',timeZone:'UTC'});
const activity={page:0,month:'',category:''};
const accountFilter=$('activityAccount');

function transactionType(entry){
 if(entry.to||entry.link)return 'transfer';
 if(entry.refundOf)return 'refund';
 return entry.amount>0?'income':'expense';
}

function spendingChanges(entry,entriesById){
 const calculate=window.saldoTransactionTools?.transactionCategoryChanges;
 if(calculate)return calculate(entry,entriesById);
 if(typeof transactionCategoryChanges==='function')return transactionCategoryChanges(entry,entriesById);
 return transactionType(entry)==='expense'?[[entry.category,-entry.amount]]:[];
}

function filterActivity(entries,{month,account,type,search,from,to,category,globalCategory},accounts){
 const accountNames=new Map(accounts.map(({id,name})=>[id,name]));
 const entriesById=category||search.trim()?new Map(entries.map(entry=>[entry.id,entry])):null;
 const terms=search.trim().toLowerCase().split(/\s+/).filter(Boolean);
 return entries.filter(entry=>{
  if(month&&!entry.date.startsWith(month))return false;
  if((from&&entry.date<from)||(to&&entry.date>to))return false;
  if(account&&entry.account!==account&&entry.to!==account)return false;
  if(type&&transactionType(entry)!==type)return false;
  const categories=entriesById?spendingChanges(entry,entriesById).map(([name])=>name):[];
  if(category&&!categories.includes(category)){
   if(!globalCategory||!['income','transfer'].includes(transactionType(entry)))return false;
   if((transactionType(entry)==='transfer'?'Transfer':entry.category)!==category)return false;
  }
  if(!terms.length)return true;
 const text=[entry.description,entry.category,...categories,entry.reference,entry.date,...(entry.tags||[]),window.saldoEnhancements?.merchant(entry.description),accountNames.get(entry.account),accountNames.get(entry.to)].join(' ').toLowerCase();
  return terms.every(term=>text.includes(term));
 }).sort((a,b)=>b.date.localeCompare(a.date));
}

function getActivityEntries(){
 const range=$('activityRange').value;
 return filterActivity(db.entries,{
  month:range==='month'?$('month').value:null,
  account:accountFilter.value,
  type:$('activityType').value,
  search:$('activitySearch').value,
  category:activity.category,
  globalCategory:activity.globalCategory,
  ...window.saldoTransactionTools?.dateFilters()
 },db.accounts);
}

const categoryIcons=new Map(Object.entries({
 food:'food',groceries:'groceries',transport:'transport',shopping:'shopping',housing:'overview',
 bills:'receipt',health:'health',entertainment:'entertainment'
}));
const merchantSymbols={
 Spotify:'<circle cx="12" cy="12" r="11" fill="#fff"/><path d="M5 9Q12 6 19 10M6 12Q12 10 18 13M7 15Q12 13.5 17 16" stroke="#087046" stroke-width="1.8" stroke-linecap="round" fill="none"/>',
 Netflix:'<path fill="#fff" d="M5 2h4v20H5zm10 0h4v20h-4z"/><path fill="#ffb5b5" d="M5 2h4l10 20h-4z"/>',
 'YouTube Premium':'<rect x="1" y="4" width="22" height="16" rx="5" fill="white"/><path fill="#c21e25" d="M10 8v8l7-4z"/>',
 Shopee:'<path d="M4 7h16l1 14H3zM8 8V6a4 4 0 0 1 8 0v2" fill="none" stroke="white" stroke-width="1.8"/><path d="M15 11c-5-3-8 2-3 3s2 6-3 3" stroke="white" stroke-width="1.6" fill="none"/>',
 'McDonald’s':'<path d="M2 21C2 1 12-6 12 19C12-6 22 1 22 21" stroke="#ffdc59" fill="none" stroke-width="2.8"/>'
};
function transactionIcon(entry,kind,css){
 const brand=kind!=='transfer'&&window.saldoModel.brand(entry.description);
 if(brand){
  const symbol=merchantSymbols[brand.name];
  const mark=symbol?'<svg viewBox="0 0 24 24" width="22" height="22">'+symbol+'</svg>':brand.mark;
  return '<span class="'+css+' merchant-mark" aria-hidden="true" style="--brand:'+brand.color+'">'+mark+'</span>';
 }
 const name=kind==='transfer'?'activity':kind==='expense'?
  (entry.splits?.length?'receipt':categoryIcons.get(entry.category?.toLowerCase())||'expense'):kind;
 return '<span class="'+css+'" data-icon="'+name+'" aria-hidden="true"><svg class="ui-icon"><use href="#i-'+name+'"/></svg></span>';
}

function renderActivity(){
 const {accounts}=db;
 const month=$('month').value;
 if(activity.month!==month){
  activity.month=month;
  activity.page=0;
 }
 const selected=accountFilter.value;
 if(accountFilter.options.length!==accounts.length+1||accounts.some(({id,name},index)=>{
  const option=accountFilter.options[index+1];
  return option?.value!==id||option.text!==name;
 })){
  accountFilter.replaceChildren(new Option('All accounts',''),...accounts.map(a=>new Option(a.name,a.id)));
  if(accounts.some(a=>a.id===selected))accountFilter.value=selected;
 }
 const range=$('activityRange').value;
 const allDates=range==='all';
 const filtersApplied=Boolean(accountFilter.value||$('activityType').value||$('activitySearch').value.trim()||activity.category||range==='custom');
 const type=$('activityType').value;
 for(const shortcut of $('activityTypeShortcuts').querySelectorAll('[data-activity-type]')){
  shortcut.setAttribute('aria-pressed',String(shortcut.dataset.activityType===type));
 }
 const advancedCount=Number(range!=='month')+Number(Boolean(accountFilter.value));
 $('activityFiltersToggle').textContent=advancedCount?'Filters ('+advancedCount+')':'Filters';
 $('categoryFilterStatus').hidden=!activity.category;
 $('categoryFilterStatus').textContent=activity.category;
 const matches=getActivityEntries();
 const lastPage=Math.max(0,Math.ceil(matches.length/transactionsPerPage)-1);
 activity.page=Math.min(activity.page,lastPage);
 const offset=activity.page*transactionsPerPage;
 const visible=matches.slice(offset,offset+transactionsPerPage);
 const accountNames=new Map(accounts.map(a=>[a.id,a.name]));
 const displayCount=matches.length===1?'1 transaction':matches.length+' transactions';
 const selectedDate=range==='custom'&&$('activityFrom').value&&$('activityFrom').value===$('activityTo').value
  ?activityDate.format(new Date($('activityFrom').value+'T00:00:00Z')):'';
 $('activityCount').textContent=(lastPage?(offset+1)+'–'+(offset+visible.length)+' of ': '')+displayCount+
  (selectedDate?' · '+selectedDate:'');
 $('clearActivity').hidden=!filtersApplied&&!allDates;
 $('activityPages').hidden=!lastPage;
 $('previousActivity').disabled=activity.page===0;
 $('nextActivity').disabled=activity.page===lastPage;
 const currentDate=today();
 let previousDate='';
 $('entries').innerHTML=visible.map(entry=>{
  const kind=transactionType(entry);
  const detail=[accountNames.get(entry.account),entry.link?'Matched transfer':entry.to?'To '+(accountNames.get(entry.to)||'another account'):entry.refundOf?'Linked refund':entry.splits?.length?'Split · '+entry.splits.map(split=>split.category).join(', '):entry.category===entry.description?'':entry.category].filter(Boolean).join(' · ');
  const value=(!amountsHidden()&&(kind==='income'||kind==='refund')?'+':'')+money(entry.amount);
  const date=entry.date;
  const newGroup=date!==previousDate;
  previousDate=date;
  const timestamp=Date.parse(date+'T00:00:00Z');
  const dateLabel=date===currentDate?'Today':Number.isNaN(timestamp)?date:(date>currentDate?'Scheduled · ':'')+activityDate.format(timestamp);
  const dayHeading=newGroup?'<h3 class="transaction-date"><time datetime="'+escapeText(date)+'">'+escapeText(dateLabel)+'</time></h3>':'';
  const tags=(entry.tags||[]).join(' · ');
  const title=window.saldoEnhancements?.merchant(entry.description)||entry.description;
  return dayHeading+'<div class="row transaction" data-kind="'+kind+'">'+transactionIcon(entry,kind,'activity-row-icon')+'<span>'+escapeText(title)+'<em>'+escapeText([detail,tags].filter(Boolean).join(' · '))+'</em></span><b class="transaction-value '+kind+'">'+escapeText(value)+'</b><button type="button" class="light" data-edit="'+escapeText(entry.id)+'" aria-label="'+escapeText('Edit '+title)+'">Edit</button></div>';
 }).join('')||hint(filtersApplied?'No transactions match these filters.':allDates?'Add a transaction to start your history.':'No transactions for the reporting month.');
 $('undoEdit').hidden=!undo||undo.version!==window.saldoAccount.version;
}

function summarizeMonth(entries,month){
 let income=0,spent=0;
 const cutoff=today();
 const categories=new Map();
 const entriesById=new Map(entries.map(entry=>[entry.id,entry]));
 for(const entry of entries){
  if(entry.date>cutoff||!entry.date.startsWith(month))continue;
  if(transactionType(entry)==='income')income+=entry.amount;
  for(const [category,change] of spendingChanges(entry,entriesById)){
   spent+=change;
   categories.set(category,(categories.get(category)||0)+change);
  }
 }
 return {income,spent,categories};
}

const views={
 overview:'Money overview',
 accounts:'Accounts',
 activity:'Activity',
 planning:'Planning',
 settings:'Settings'
};
const menu=[...document.querySelectorAll('.ledger-nav a')];
const viewPanels=[...document.querySelectorAll('#overview [data-view]')];

function showView(moveFocus=false){
 const section=location.hash.slice(1);
 const view=Object.hasOwn(views,section)?section:'overview';
 $('overview').dataset.currentView=view;
 $('viewTitle').textContent=views[view];
 for(const panel of viewPanels)panel.hidden=!panel.dataset.view.split(' ').includes(view);
 for(const link of menu){
  if(link.hash==='#'+view)link.setAttribute('aria-current','page');
  else link.removeAttribute('aria-current');
 }
 if(moveFocus){
  $('viewTitle').focus({preventScroll:true});
  window.scrollTo(0,0);
 }
}
window.addEventListener('hashchange',()=>showView(true));
showView();

const monthLabel=new Intl.DateTimeFormat('en-PH',{month:'short',timeZone:'UTC'});
const fullMonthLabel=new Intl.DateTimeFormat('en-PH',{month:'long',year:'numeric',timeZone:'UTC'});

function renderTrend(entries,month){
 const container=$('spendingTrend');
 if(amountsHidden()){container.innerHTML=hint('Amounts are hidden.');return}
 const [year,monthNumber]=month.split('-').map(Number);
 const periods=Array.from({length:6},(_,index)=>{
  const date=new Date(0);
  date.setUTCFullYear(year,monthNumber-6+index,1);
  return {date,key:date.toISOString().slice(0,7),amount:0};
 });
 const byMonth=new Map(periods.map(period=>[period.key,period]));
 const cutoff=today();
 const entriesById=new Map(entries.map(entry=>[entry.id,entry]));
 for(const entry of entries){
  if(entry.date>cutoff)continue;
  const period=byMonth.get(entry.date.slice(0,7));
  if(period)for(const [,change] of spendingChanges(entry,entriesById))period.amount+=change;
 }
 const maximum=Math.max(...periods.map(period=>Math.abs(period.amount)));
 if(!maximum){
  container.innerHTML=hint('Your expenses for this period will appear here.');
  return;
 }
 const bars=periods.map(period=>{
  const label=fullMonthLabel.format(period.date);
  const value=money(period.amount);
  return '<button type="button" class="trend-month" data-chart-month="'+period.key+'" aria-label="'+escapeText('View transactions for '+label+' · Net spending '+value)+'">'+
   '<span class="trend-track" aria-hidden="true"><span class="'+(period.amount<0?'refund-month':period.key===month?'is-selected':'')+'" style="height:'+(100*Math.abs(period.amount)/maximum)+'%"></span></span>'+
   '<span aria-hidden="true">'+escapeText(monthLabel.format(period.date))+'</span></button>';
 }).join('');
 const rows=periods.map(period=>row(fullMonthLabel.format(period.date),'',money(period.amount))).join('');
 container.innerHTML='<div class="trend-chart" aria-label="Net spending by month">'+bars+'</div>'+
  '<details class="trend-values"><summary>View monthly totals</summary>'+rows+'</details>';
}

function renderRecent(entries,accounts){
 const accountNames=new Map(accounts.map(a=>[a.id,a.name]));
 const cutoff=today();
 const recent=entries.filter(entry=>entry.date<=cutoff).sort((a,b)=>b.date.localeCompare(a.date)).slice(0,3);
 $('recentEntries').innerHTML=recent.map(entry=>{
  const kind=transactionType(entry);
  const description=accountNames.get(entry.account)||'';
  const stamp=Date.parse(entry.date+'T00:00:00Z');
  const date=entry.date===cutoff||!Number.isFinite(stamp)?'':activityDate.format(stamp);
  const transferDetail=entry.to?'To '+(accountNames.get(entry.to)||'another account'):'Matched transfer';
  const detail=[date,description,kind==='transfer'?transferDetail:kind==='refund'?'Linked refund':entry.splits?.length?'Split expense':entry.category===entry.description?'':entry.category].filter(Boolean).join(' · ');
  const amount=(!amountsHidden()&&(kind==='income'||kind==='refund')?'+':'')+money(entry.amount);
  return '<div class="row recent-row '+kind+'">'+transactionIcon(entry,kind,'recent-icon')+
   '<span>'+escapeText(window.saldoEnhancements?.merchant(entry.description)||entry.description)+'<em>'+escapeText(detail)+'</em></span>'+
   '<b>'+escapeText(amount)+'</b></div>';
 }).join('')||hint('Your latest transactions will appear here.');
}

function openFilteredActivity(month,category=''){
 $('month').value=month;
 $('activityRange').value='month';
 $('activityRange').dispatchEvent(new Event('change'));
 $('activitySearch').value='';
 accountFilter.value='';
 $('activityType').value='';
 activity.category=category;
 activity.globalCategory=false;
 activity.page=0;
 render();
 location.hash='activity';
}
$('spendingTrend').onclick=event=>{
 const button=event.target.closest('[data-chart-month]');
 if(button)openFilteredActivity(button.dataset.chartMonth);
};
$('categories').onclick=event=>{
 const button=event.target.closest('[data-chart-category]');
 if(button)openFilteredActivity($('month').value,button.dataset.chartCategory);
};

function renderMonthComparison(current,month){
 const out=$('monthComparison');
 out.textContent='';
 if(amountsHidden())return;
 const [year,number]=month.split('-').map(Number);
 const date=new Date(0);
 date.setUTCFullYear(year,number-2,1);
 const previous=summarizeMonth(db.entries,date.toISOString().slice(0,7));
 if(!previous.categories.size&&!current.categories.size)return;
 const names=new Set([...previous.categories.keys(),...current.categories.keys()]);
 let largest=null;
 for(const name of names){
  const change=(current.categories.get(name)||0)-(previous.categories.get(name)||0);
  if(change&&(!largest||Math.abs(change)>Math.abs(largest.change)))largest={name,change};
 }
 const delta=current.spent-previous.spent;
 const compared=' vs '+fullMonthLabel.format(date)+'.';
 const overview=delta?'Net spending '+(delta>0?'rose ':'fell ')+money(Math.abs(delta))+compared:'Net spending is unchanged'+compared;
 out.textContent=overview+(largest?' Biggest change: '+largest.name+' '+(largest.change>0?'up ':'down ')+money(Math.abs(largest.change))+'.':'');
}

// Browsing balance cards is independent of transaction and report filters.
let balanceAccount=null;
function displayBalance(balances){
 const onHome=$('overview').dataset.currentView==='overview';
 const account=onHome&&db.accounts.find(a=>a.id===balanceAccount&&!a.archived);
 if(!account)balanceAccount=null;
 const total=account?balances.get(account.id):[...balances.values()].reduce((sum,value)=>sum+value,0);
 $('balance-label').textContent=account?account.name:'Combined balance';
 const field=$('total'),previous=field.textContent;
 field.textContent=money(total);
 if(previous&&previous!==field.textContent&&!amountsHidden()&&field.animate&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
  field.animate([{opacity:.55,transform:'translateY(5px)'},{opacity:1,transform:'translateY(0)'}],{duration:260,easing:'ease-out'});
 }
 $('balance-label').closest('.balance').dataset.wallet=account?window.saldoModel.wallet(account.name):'all';
 $('total').style.setProperty('--digits',Math.max(10,$('total').textContent.length));
 $('count').textContent=account?account.type:db.accounts.length+' tracked account'+(db.accounts.length===1?'':'s');
 $('balanceControls').hidden=!onHome||!db.accounts.some(a=>!a.archived);
 $('balance-label').closest('.balance').dataset.card=account?account.type:'all';
}
function changeBalance(step){
 const cards=[null,...db.accounts.filter(a=>!a.archived).map(a=>a.id)];
 if(cards.length===1||$('balanceControls').hidden)return;
 balanceAccount=cards[(cards.indexOf(balanceAccount)+step+cards.length)%cards.length];
 renderBalances();
 const content=$('total').parentElement;
 if(content.animate&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
  content.animate([{opacity:.45,transform:'translateX('+(step*14)+'px)'},{opacity:1,transform:'translateX(0)'}],{duration:210,easing:'ease-out'});
 }
}
$('previousBalance').onclick=()=>changeBalance(-1);
$('nextBalance').onclick=()=>changeBalance(1);
const balancePanel=$('balance-label').closest('section');
let touchStart;
balancePanel.addEventListener('touchstart',event=>{
 touchStart=event.touches.length===1&&!event.target.closest('button')?event.touches[0]:null;
},{passive:true});
balancePanel.addEventListener('touchcancel',()=>{touchStart=null});
balancePanel.addEventListener('touchend',event=>{
 const origin=touchStart;
 touchStart=null;
 if(!origin||!event.changedTouches.length)return;
 const dx=event.changedTouches[0].clientX-origin.clientX,dy=event.changedTouches[0].clientY-origin.clientY;
 if(Math.abs(dx)>48&&Math.abs(dx)>Math.abs(dy)*1.7)changeBalance(dx<0?1:-1);
},{passive:true});
window.addEventListener('hashchange',renderBalances);
function renderBalances(){
 const balances=window.saldoModel.postedBalances(db,today());
 displayBalance(balances);
 return balances;
}

function render(){
 const hasAccounts=db.accounts.length>0;
 $('startLedger').hidden=hasAccounts;
 $('newEntry').hidden=$('quick').hidden=!hasAccounts;
 $('newAccount').hidden=!hasAccounts;
 const balances=renderBalances();
 $('accountList').innerHTML=db.accounts.map(a=>row(a.name,a.type,money(balances.get(a.id)))).join('')||hint('Add a bank account, e-wallet, or cash wallet with its opening balance.');
 const month=$('month').value;
 const summary=summarizeMonth(db.entries,month);
 const {income,spent,categories}=summary;
 $('income').textContent=money(income);
 $('spent').textContent=money(spent);
 $('netFlow').textContent=money(income-spent);
 $('netFlow').dataset.direction=income<spent?'negative':income>spent?'positive':'neutral';
 const positiveTotal=[...categories.values()].reduce((sum,value)=>sum+Math.max(0,value),0);
 $('categories').innerHTML=[...categories].sort((a,b)=>b[1]-a[1]).map(([category,value])=>{
  const label='<button type="button" class="category-link" data-chart-category="'+escapeText(category)+'">'+escapeText(category)+'</button>';
  const pg=value>0&&!amountsHidden()?'<progress aria-label="'+escapeText(category+' share of positive spending')+'" value="'+value+'" max="'+positiveTotal+'"></progress>':'';
  const share=pg?Math.round(100*value/positiveTotal)+'%':'';
  return '<div class="category"><div>'+label+'<strong>'+escapeText(money(value))+'</strong><small>'+share+'</small></div>'+pg+'</div>';
 }).join('')||hint('Expense categories will appear here for the reporting month.');
 renderMonthComparison(summary,month);
 renderActivity();
 renderTrend(db.entries,$('month').value);
 renderRecent(db.entries,db.accounts);
 if(typeof renderFeatures==='function')renderFeatures();
}

$('month').value=today().slice(0,7);
$('month').onchange=()=>{
 if(!$('month').value)$('month').value=today().slice(0,7);
 render();
};
function resetActivityPage(){
 activity.page=0;
 renderActivity();
}
$('activitySearch').oninput=resetActivityPage;
for(const id of ['activityRange','activityAccount','activityType'])$(id).onchange=resetActivityPage;
$('clearActivity').onclick=()=>{
 $('activitySearch').value='';
 $('activityRange').value='month';
 $('activityRange').dispatchEvent(new Event('change'));
 accountFilter.value='';
 $('activityType').value='';
 activity.category='';
 activity.globalCategory=false;
 resetActivityPage();
 $('activitySearch').focus();
};
$('previousActivity').onclick=()=>{activity.page=Math.max(0,activity.page-1);renderActivity()};
$('nextActivity').onclick=()=>{activity.page++;renderActivity()};
$('activityToolsToggle').onclick=event=>{
 const toggle=event.currentTarget;
 toggle.setAttribute('aria-expanded',String(toggle.getAttribute('aria-expanded')!=='true'));
};
$('activityFiltersToggle').onclick=event=>{
 const toggle=event.currentTarget;
 toggle.setAttribute('aria-expanded',String(toggle.getAttribute('aria-expanded')!=='true'));
};
$('activityTypeShortcuts').onclick=event=>{
 const shortcut=event.target.closest('[data-activity-type]');
 if(!shortcut)return;
 const type=$('activityType');
 type.value=shortcut.dataset.activityType;
 type.dispatchEvent(new Event('change'));
};

const label=(name,field)=>'<label>'+name+field+'</label>';
const input=(id,attrs='')=>'<input required id="'+id+'" '+attrs+'>';
const options=items=>items.map(([value,title])=>'<option value="'+escapeText(value)+'">'+escapeText(title)+'</option>').join('');
function select(id,items){return '<select id="'+id+'">'+options(items)+'</select>'}
function amountPresets(field){
 const choices=document.createElement('div');
 choices.className='amount-presets';
 choices.setAttribute('role','group');
 choices.setAttribute('aria-label','Set amount in pesos');
 for(const amount of [50,100,200,500]){
  const button=document.createElement('button');
  button.type='button';
  button.textContent='₱'+amount;
  button.onclick=()=>{
   field.value=String(amount);
   field.dispatchEvent(new Event('input',{bubbles:true}));
   field.dispatchEvent(new Event('change',{bubbles:true}));
  };
  choices.append(button);
 }
 field.closest('label').after(choices);
}
function setupEntryType(){
 const type=$('kind'), group=$('entryTypes');
 const source=$('acct'),destination=$('to');
 function syncDestination(){
  const transfer=type.value==='Transfer';
  destination.disabled=!transfer;
  destination.required=transfer;
  if(!transfer)return;
  for(const option of destination.options)option.disabled=!option.value||option.value===source.value;
  if(destination.value===source.value)destination.value='';
  destination.options[0].textContent=destination.options.length<3?'Add another account to transfer':'Choose destination';
 }
 source.addEventListener('change',syncDestination);
 function syncType(){
  const transfer=type.value==='Transfer';
  syncDestination();
  $('dest').hidden=!transfer;
  if($('transferCost')){
   $('transferCost').disabled=!transfer||Boolean(editId);
   $('transferCost').closest('label').hidden=Boolean(editId);
  }
  $('catField').hidden=transfer;
  for(const button of group.children)button.setAttribute('aria-pressed',String(button.dataset.kind===type.value));
  window.saldoTracking?.updateCategoryVisibility($('cat'));
 }
 type.onchange=syncType;
 group.onclick=event=>{
  const button=event.target.closest('button[data-kind]');
  if(!button||type.value===button.dataset.kind)return;
  type.value=button.dataset.kind;
  type.dispatchEvent(new Event('change',{bubbles:true}));
 };
 syncType();
}
function openForm(kind){
 editId=null;mode=kind;$('error').textContent='';const accounts=db.accounts.map(a=>[a.id,a.name]);
 if(kind!=='account'&&!accounts.length){openForm('account');$('error').textContent='Add your first account to continue.';return}
 $('title').textContent={account:'Add account',entry:'Add transaction',csv:'Import transactions'}[kind];
 let fields=label('Account',select('acct',accounts));
 if(kind==='account')fields=label('Account name',input('name','maxlength="70" placeholder="e.g. GCash or BPI savings"'))+label('Account type',select('type',[['Bank','Bank'],['E-wallet','E-wallet'],['Cash','Cash wallet']]))+label('Opening balance (PHP)',input('opening','type="number" step=".01" value="0"'))+hint('Use the balance immediately before your first recorded transaction.');
 if(kind==='entry'){
  const types=['Expense','Income','Transfer'];
  fields='<div id="entryTypes" role="group" aria-label="Transaction type">'+
   types.map(type=>'<button type="button" data-kind="'+type+'">'+type+'</button>').join('')+'</div>'+
   '<div hidden>'+select('kind',types.map(k=>[k,k]))+'</div>'+
   label('Amount (PHP)',input('amount','type="number" inputmode="decimal" step=".01" min=".01" placeholder="0.00"'))+
   fields+label('Date',input('date','type="date" value="'+today()+'"'))+
   '<div id="dest" hidden>'+label('Destination account',select('to',[['','Choose destination'],...accounts]))+
   label('Separate transfer fee (optional, PHP)','<input id="transferCost" type="number" min="0" step=".01" inputmode="decimal" placeholder="Recorded as a separate expense">')+'</div>'+
   label('Description (optional)','<input id="desc" maxlength="140" placeholder="e.g. Lunch at work">')+
   '<div id="catField">'+label('Category',input('cat','value="Other" maxlength="60"'))+'</div>';
 }
 if(kind==='csv')fields+=hint('Choose a UTF-8 CSV with columns date,description,amount,category. Use YYYY-MM-DD dates and negative amounts for expenses. Review possible transfers and duplicates after import. Matching imported rows are skipped.')+label('CSV file',input('file','type="file" accept=".csv,text/csv"'));
 $('fields').innerHTML=fields;$('save').textContent=kind==='csv'?'Import transactions':'Save';
 if(kind==='entry')setupEntryType();
 window.saldoEnhancements?.showEditor(kind,dialog)??dialog.showModal();
 if(kind==='entry'){
  window.saldoTracking?.categoryDropdown($('cat'),{eligible:()=>$('kind').value!=='Transfer'});
  window.saldoTracking?.watchDraft($('desc'),$('cat'),()=>!editId&&$('kind').value==='Expense',$('kind'));
 }
}
function manualDescription(kind,category,description){
 return description?.trim()||(kind!=='Transfer'&&category&&category!=='Other'?category:kind);
}
function cents(raw){if(!/^-?(?:\d+(?:\.\d{1,2})?|\.\d{1,2})$/.test(raw.trim()))throw Error('Enter an amount with up to two decimal places.');const n=Math.round(Number(raw)*100);if(!Number.isSafeInteger(n)||Math.abs(n)>1e13)throw Error('Amount exceeds the supported range.');return n}
function lockEditor(form,fields,submit,close){
 const caption=submit.textContent;
 form.setAttribute('aria-busy','true');
 fields.inert=true;
 close.disabled=submit.disabled=true;
 submit.textContent='Saving…';
 return ()=>{
  close.disabled=submit.disabled=fields.inert=false;
  submit.textContent=caption;
  form.removeAttribute('aria-busy');
 };
}
function parseCSV(text){
 const rows=[];let row=[],cell='',quoted=false;
 for(let i=0;i<text.length;i++){const c=text[i];if(c==='"'){if(quoted&&text[i+1]==='"'){cell+='"';i++}else quoted=!quoted}
 else if(c===','&&!quoted){row.push(cell.trim());cell=''}else if(c==='\n'&&!quoted){row.push(cell.trim());rows.push(row);row=[];cell=''}else cell+=c}
 if(quoted)throw Error('Unclosed quote in CSV.');row.push(cell.trim());rows.push(row);return rows.filter(r=>r.some(Boolean))
}
function imported(text,account){
 const [headers,...rows]=parseCSV(text.replace(/^\uFEFF/,''));if(headers?.join(',').toLowerCase()!=='date,description,amount,category'||!rows.length)throw Error('Check the column headers and include at least one transaction.');
 const occurrences=new Map();
 return rows.map((r,i)=>{const [date,description,raw,category]=r;
 if(r.length!==4||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date||!description)throw Error('Check date and columns on row '+(i+2)+'.');
 const amount=cents(raw);if(!amount)throw Error('Zero amount on row '+(i+2)+'.');
 const signature=JSON.stringify([account,date,description,amount,category]);const n=occurrences.get(signature)||0;occurrences.set(signature,n+1);return {account,date,description,amount,category:category||'Other',key:JSON.stringify([signature,n])}})
}
dialog.addEventListener('cancel',event=>{if($('save').disabled)event.preventDefault()});
$('form').onsubmit=async ev=>{ev.preventDefault();if($('save').disabled)return;
 const unlock=lockEditor($('form'),$('fields'),$('save'),$('close'));
 try{let batch,oldEntries;if(mode==='csv')batch=imported(await $('file').files[0].text(),$('acct').value);
 await withLedgerLock(async()=>{const next=read();
 if(mode==='account'){const name=$('name').value.trim();if(!name)throw Error('Enter an account name.');next.accounts.push({id:crypto.randomUUID(),name,type:$('type').value,opening:cents($('opening').value)})}
 if(mode==='entry'){const account=$('acct').value,kind=$('kind').value,to=kind==='Transfer'?$('to').value:null;
 if(kind==='Transfer'&&(!to||to===account))throw Error('Choose a different destination account.');
 const category=$('cat').value.trim()||'Other',description=$('desc').value.trim();const record={account,to,description:manualDescription(kind,category,description),date:$('date').value,category,amount:cents($('amount').value)*(kind==='Income'?1:-1)};
 const ref=$('receiptRef');if(ref){record.reference=ref.value.trim();if(record.reference&&next.entries.some(e=>e.id!==editId&&sameReference(e.reference,record.reference))&&!$('allowDuplicate').checked)throw Error('This reference already exists. Check Keep separate to save it anyway.')}
 const original=next.entries.find(entry=>entry.id===editId);
 if(original?.subscriptionId&&kind!=='Expense')throw Error('A recorded subscription renewal must stay an expense.');
 window.saldoTransactionTools?.applyDraft(record,next,editId);
 if(!editId&&to&&$('transferCost')?.value){
  const fee=cents($('transferCost').value);
  if(fee<0)throw Error('Enter a positive fee.');
  if(fee){
   record.id=crypto.randomUUID();
   next.entries.unshift({id:crypto.randomUUID(),feeFor:record.id,description:'Transfer fee',category:'Fees',account,amount:-fee,date:record.date});
  }
 }
 if(description&&$('rememberMerchant')?.checked&&window.saldoTracking?.canLearn(original,record))window.saldoTracking.rememberCategory(next,record);
 if(editId){oldEntries=structuredClone(next.entries);const existing=next.entries.find(e=>e.id===editId);if(!existing)throw Error('Entry no longer exists.');if(existing.link&&(record.account!==existing.account||record.amount!==existing.amount||record.to||record.date!==existing.date)){const other=next.entries.find(e=>e.id===existing.link);if(other)delete other.link;delete existing.link}Object.assign(existing,record)}else next.entries.unshift(record)}
 if(batch){const known=new Set([...next.ignored,...next.entries.map(e=>e.key)]);const fresh=batch.filter(e=>!known.has(e.key));if(!fresh.length)throw Error('All rows have already been imported.');next.entries.push(...fresh)}
 for(const e of next.entries)e.id??=crypto.randomUUID();await saveLedger(next);db=next;if(oldEntries)undo={version:window.saldoAccount.version,entries:oldEntries}});
 if(mode==='entry'){$('month').value=$('date').value.slice(0,7);if(!editId)window.saldoEnhancements?.clearDraft()}
 if(batch)$('month').value=batch.map(e=>e.date).sort().at(-1).slice(0,7);dialog.close();render()
 }catch(err){$('error').textContent=err.message}finally{unlock()}};
$('startLedger').onclick=$('newAccount').onclick=()=>openForm('account');$('newEntry').onclick=()=>openForm('entry');$('importBtn').onclick=()=>openForm('csv');$('close').onclick=()=>dialog.close();render();
