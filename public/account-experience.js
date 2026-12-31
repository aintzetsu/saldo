'use strict';

(() => {
 const activeAccounts=(state=db)=>state.accounts.filter(account=>account.archived!==true);
 const accountTypes=[['Bank','Bank'],['E-wallet','E-wallet'],['Cash','Cash wallet']];
 const posting=(entry,id)=>(entry.account===id?entry.amount:0)-(entry.to===id?entry.amount:0);
 const belongsTo=(entry,id)=>entry.account===id||entry.to===id;
 const make=(name,attrs={})=>Object.assign(document.createElement(name),attrs);
 const addOnboarding=make('article',{id:'saldoOnboarding',className:'tools'});
 addOnboarding.dataset.view='overview';
 $('overview').querySelector('.intro').after(addOnboarding);
 viewPanels.push(addOnboarding);

 const saveNotice=make('div',{id:'saldoSaveNotice',className:'actions tools'});
 const saveMessage=make('p',{id:'saldoSaveMessage'});
 saveMessage.setAttribute('role','status');
 saveMessage.setAttribute('aria-live','polite');
 const undoSave=make('button',{type:'button',className:'light',textContent:'Undo transaction'});
 undoSave.hidden=true;
 saveNotice.append(saveMessage,undoSave);
 addOnboarding.before(saveNotice);
 const activityContext=make('div',{id:'accountActivityContext',className:'tools'});
 $('entries').before(activityContext);
 const baseRender=render;
 const baseRenderActivity=renderActivity;
 const baseOpenForm=openForm;
 const submitLedger=saveLedger;
 const showEditedEntry=$('entries').onclick;
 const scanReceipt=$('receiptBtn').onclick;
 let editing=null;
 let latestSave=null;

 function accountRecord(account,condensed,openAccount,balances){
  const id=escapeText(account.id), name=escapeText(account.name), amount=escapeText(money(balances.get(account.id)));
  const archived=account.archived===true;
  const type=escapeText(account.type)+(archived?' · Archived':'');
  const accountType=account.type==='Bank'?'bank':account.type==='E-wallet'?'wallet':account.type==='Cash'?'cash':'other';
  const icon=accountType==='bank'?'bank':accountType==='cash'?'cash':'accounts';
  const controls=condensed?'':'<details class="account-controls" name="account-actions" data-account-controls="'+id+'"'+
   (openAccount===account.id?' open':'')+'><summary aria-label="'+escapeText('Manage '+account.name)+'">Manage</summary>'+
   '<div class="actions account-record-actions"><button type="button" class="light" data-account-edit="'+id+'" aria-label="'+escapeText('Edit '+account.name)+'">Edit account</button>'+
   (archived
    ?'<button type="button" class="light" data-account-restore="'+id+'" aria-label="'+escapeText('Restore '+account.name)+'">Restore</button>'
    :'<button type="button" class="light" data-account-reconcile="'+id+'" aria-label="'+escapeText('Reconcile '+account.name)+'">Reconcile statement</button>')+
   '</div></details>';
  return '<div class="account-record row" data-wallet="'+window.saldoModel.wallet(account.name)+'" data-account-type="'+accountType+'">'+
   '<a class="account-record-main" href="#activity" data-account-activity="'+id+'"><svg class="ui-icon account-glyph" aria-hidden="true"><use href="#i-'+icon+'"/></svg><span>'+name+'<em>'+type+'</em></span>'+
   '<b class="account-record-amount">'+amount+'</b></a>'+controls+'</div>';
 }

 function accountListState(){
  return {
   archivedOpen:$('archivedAccounts')?.open,
   openAccount:$('accountList').querySelector('.account-controls[open]')?.dataset.accountControls
  };
 }
 function renderAccountList({archivedOpen,openAccount}=accountListState()){
  const active=activeAccounts();
  const archived=db.accounts.filter(account=>account.archived===true);
  const onAccounts=$('overview').dataset.currentView==='accounts', condensed=!onAccounts;
  const balances=window.saldoModel.postedBalances(db,today());
  const previous=new Map([...$('accountList').querySelectorAll('[data-account-activity]')].map(a=>[a.dataset.accountActivity,a.querySelector('b')?.textContent]));
  const rows=accounts=>accounts.map(account=>accountRecord(account,condensed,openAccount,balances)).join('');
  $('accountList').innerHTML=(rows(active)||hint(archived.length
   ?'No active accounts. Restore an archived account or add one.'
   :'Add a bank account, e-wallet, or cash wallet.'))+
   (archived.length?'<details id="archivedAccounts"'+(archivedOpen?' open':'')+'><summary>Archived accounts ('+archived.length+')</summary>'+
    '<p class="empty">Archived balances are included in the combined balance.</p>'+rows(archived)+'</details>':'');
  $('accountList').classList.toggle('compact-account-list',condensed);
  if(onAccounts&&!amountsHidden()&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
   for(const a of $('accountList').querySelectorAll('[data-account-activity]')){
    const field=a.querySelector('b'),old=previous.get(a.dataset.accountActivity);
    if(old&&old!==field.textContent)field.animate?.([{opacity:.45,transform:'translateY(4px)'},{opacity:1,transform:'none'}],{duration:280,easing:'ease-out'});
   }
  }
  $('startLedger').hidden=onAccounts||active.length>0;
  $('startLedger').textContent=db.accounts.length?'Add account':'Add your first account';
  $('quick').hidden=$('newEntry').hidden=!active.length;
  $('newAccount').hidden=!onAccounts&&!active.length;
  $('cashBtn').hidden=onAccounts||active.some(account=>account.type==='Cash');
 }

 function dismissKey(){return 'saldo-checklist-dismissed-'+window.saldoAccount.owner}
 function checklistDismissed(){
  try{return localStorage.getItem(dismissKey())==='1'}catch{return false}
 }
 function renderChecklist(){
  const hasBudget=db.budget!=null||Boolean(db.categoryBudgets&&Object.keys(db.categoryBudgets).length);
  const steps=[
   {label:'Add an account',done:db.accounts.length>0,action:'account'},
   {label:'Record a transaction',done:db.entries.length>0,action:'transaction'},
   {label:'Set a budget',done:hasBudget,action:'budget'}
  ];
  const remaining=steps.filter(step=>!step.done);
  addOnboarding.hidden=($('overview').dataset.currentView||'overview')!=='overview'||!remaining.length||checklistDismissed();
  if(addOnboarding.hidden)return;
  const open=$('saldoSetup')?.open??!db.accounts.length;
  const count=remaining.length+' '+(remaining.length===1?'step':'steps')+' left';
  addOnboarding.innerHTML='<details id="saldoSetup"'+(open?' open':'')+'><summary>Finish setting up <span class="checklist-status">'+count+'</span></summary>'+
   '<div class="actions">'+remaining.map(step=>'<button type="button" class="light" data-checklist="'+step.action+'">'+step.label+'</button>').join('')+
   '<button type="button" class="light" data-checklist="dismiss">Dismiss setup</button></div></details>';
 }
 addOnboarding.onclick=event=>{
  const action=event.target.closest('[data-checklist]')?.dataset.checklist;
  if(action==='dismiss'){
   try{localStorage.setItem(dismissKey(),'1')}catch{}
   addOnboarding.hidden=true;
  }
  if(action==='account')openForm('account');
  if(action==='transaction')openForm('entry');
  if(action==='budget')$('budgetBtn').click();
 };

 function editAccount(id){
  const account=db.accounts.find(item=>item.id===id);
  if(!account)return;
  const types=accountTypes.some(([type])=>type===account.type)?accountTypes:[...accountTypes,[account.type,account.type]];
  popup('Edit account',label('Account name',input('editAccountName','maxlength="70"'))+
   label('Account type',select('editAccountType',types))+
   label('Opening balance (PHP)',input('editAccountOpening','type="number" step=".01"'))+
   '<p id="openingPreview" role="status"></p>'+
   '<p class="empty">Changing the opening balance also changes the running balance for earlier transactions.</p>'+
   (account.archived===true?'':'<label class="check-control"><input id="archiveAccount" type="checkbox">Archive this account</label>'+
   '<p class="empty">Archived accounts are unavailable for new transactions. Their balances and history remain available.</p>'),
   state=>{
    const current=state.accounts.find(item=>item.id===id);
    if(!current)throw Error('This account no longer exists.');
    const name=$('editAccountName').value.trim();
    if(!name)throw Error('Enter an account name.');
    current.name=name;
    current.type=$('editAccountType').value;
    current.opening=cents($('editAccountOpening').value);
    if($('archiveAccount')?.checked)current.archived=true;
   });
  $('editAccountName').value=account.name;
  $('editAccountType').value=account.type;
  const opening=$('editAccountOpening'), currentBalance=balance(db,id);
  opening.value=(account.opening/100).toFixed(2);
  opening.oninput=()=>{
   try{
    const updated=currentBalance+cents(opening.value)-account.opening;
    $('openingPreview').textContent=updated===currentBalance
     ?'Current balance: '+money(currentBalance)
     :'Current balance: '+money(currentBalance)+' → '+money(updated);
   }catch{$('openingPreview').textContent='Enter a valid opening balance to see the updated balance.'}
  };
  opening.oninput();
 }

 function runningBalances(state,id){
  const account=state.accounts.find(item=>item.id===id);
  if(!account)return new Map();
  // The activity list is newest-first and preserves saved order for ties.
  const chronological=state.entries.filter(entry=>belongsTo(entry,id)).reverse().sort((a,b)=>a.date.localeCompare(b.date));
  let value=account.opening;
  return new Map(chronological.map(entry=>{
   value+=posting(entry,id);
   return [entry.id,{value,date:entry.date,delta:posting(entry,id),incoming:entry.to===id}];
  }));
 }

 function renderRunningBalances(){
  const id=$('activityAccount').value, account=db.accounts.find(item=>item.id===id);
  activityContext.hidden=!account;
  if(!account)return;
  activityContext.textContent=account.name+' · Current balance '+money(balance(db,id));
  const balances=runningBalances(db,id),cutoff=today();
  for(const button of $('entries').querySelectorAll('[data-edit]')){
   const record=balances.get(button.dataset.edit);
   const line=button.closest('.transaction');
   if(!record||!line)continue;
   const detail=line.querySelector('em');
   if(record.incoming){
    const amount=line.querySelector('.transaction-value');
    if(amount)amount.textContent=(record.delta>0?'+':'')+money(record.delta);
    const transaction=db.entries.find(entry=>entry.id===button.dataset.edit);
    const source=db.accounts.find(item=>item.id===transaction?.account);
    if(detail&&source)detail.textContent='From '+source.name;
   }
   const running=make('span',{className:'running-balance',textContent:(record.date>cutoff?'Projected balance ':'Running balance ')+money(record.value)});
   detail?.append(running);
  }
 }

 function showAccountActivity(id){
  $('clearActivity').click();
  window.saldoTransactionTools?.resetDates();
  $('activityRange').value='all';
  $('activityAccount').value=id;
  resetActivityPage();
  if(location.hash!=='#activity')location.hash='activity';
 }

 $('accountList').onclick=async event=>{
  const node=event.target.closest('[data-account-activity],[data-account-edit],[data-account-restore],[data-account-reconcile]');
  if(!node)return;
  const {accountActivity,accountEdit,accountRestore,accountReconcile}=node.dataset;
  if(accountActivity){
   event.preventDefault();
   showAccountActivity(accountActivity);
  }
  if(accountEdit)editAccount(accountEdit);
  if(accountReconcile)openStatement(accountReconcile);
  if(accountRestore){
   try{
    await update(state=>{
     const current=state.accounts.find(item=>item.id===accountRestore);
     if(!current)throw Error('This account no longer exists.');
     delete current.archived;
    });
   }catch(error){alert(error.message)}
  }
 };

 function openStatement(id){
  const account=db.accounts.find(item=>item.id===id);
  if(!account)return;
  const saved=db.reconciliations?.[id];
  const selected=new Set(saved?.ids||[]);
  const accountEntries=db.entries.filter(entry=>belongsTo(entry,id)).sort((a,b)=>b.date.localeCompare(a.date));
  let page=0;
  const pageSize=20;
  popup('Reconcile '+account.name,
   label('Statement ending date',input('statementDate','type="date"'))+
   label('Statement ending balance (PHP)',input('statementBalance','type="number" step=".01"'))+
   '<p class="empty">Check transactions that appear on the statement. The cleared balance starts with this account’s opening balance.</p>'+
   '<div id="statementDifference" role="status"></div><div id="statementEntries" class="reconcile-list"></div>'+
   '<div class="actions"><button type="button" class="light" id="statementPrevious">Previous</button>'+
   '<span id="statementPage"></span><button type="button" class="light" id="statementNext">Next</button></div>',
   state=>{
    const closingDate=$('statementDate').value;
    const current=state.accounts.find(item=>item.id===id);
    if(!current)throw Error('This account no longer exists.');
    const ending=cents($('statementBalance').value);
    const ids=state.entries.filter(entry=>entry.date<=closingDate&&belongsTo(entry,id)&&selected.has(entry.id)).map(entry=>entry.id);
    state.reconciliations??={};
    Object.defineProperty(state.reconciliations,id,{value:{date:closingDate,actual:ending,ids},enumerable:true,configurable:true,writable:true});
   });
  const date=$('statementDate'), amount=$('statementBalance'), list=$('statementEntries');
  date.value=saved?.date||today();
  if(saved&&Number.isSafeInteger(saved.actual))amount.value=(saved.actual/100).toFixed(2);
  const eligible=()=>accountEntries.filter(entry=>entry.date<=date.value);
  function showDifference(){
   const cleared=eligible().reduce((sum,entry)=>sum+(selected.has(entry.id)?posting(entry,id):0),account.opening);
   const expected=$('statementDifference');
   let difference='Enter the ending balance to calculate the difference.';
   if(amount.value){
    try{difference='Remaining difference '+money(cents(amount.value)-cleared)}catch{}
   }
   expected.textContent='Cleared balance '+money(cleared)+' · '+difference;
  }
  function showStatementPage(){
   const items=eligible(), last=Math.max(0,Math.ceil(items.length/pageSize)-1);
   page=Math.min(last,page);
   list.innerHTML=items.slice(page*pageSize,(page+1)*pageSize).map(entry=>
    '<label class="reconcile-line"><input type="checkbox" data-statement-id="'+escapeText(entry.id)+'"'+(selected.has(entry.id)?' checked':'')+'>'+
    '<span>'+escapeText(entry.description)+' <small>'+escapeText(entry.date)+'</small></span><b>'+escapeText(money(posting(entry,id)))+'</b></label>'
   ).join('')||hint('No transactions through this date.');
   $('statementPrevious').disabled=page===0;
   $('statementNext').disabled=page===last;
   $('statementPage').textContent=(page+1)+' / '+(last+1);
   showDifference();
  }
  list.onchange=event=>{
   const field=event.target;
   if(!field.dataset.statementId)return;
   if(field.checked)selected.add(field.dataset.statementId);
   else selected.delete(field.dataset.statementId);
   showDifference();
  };
  date.onchange=()=>{page=0;showStatementPage()};
  amount.oninput=showDifference;
  $('statementPrevious').onclick=()=>{page=Math.max(0,page-1);showStatementPage()};
  $('statementNext').onclick=()=>{page++;showStatementPage()};
  showStatementPage();
 }

 function restrictAccounts(selectField,retainedIds){
  for(const option of Array.from(selectField.options)){
   if(!retainedIds.includes(option.value))option.remove();
  }
 }
 openForm=function(kind){
  const active=activeAccounts();
  if((kind==='entry'||kind==='csv')&&!active.length&&!editing){
   baseOpenForm('account');
   $('error').textContent='Add or restore an account before recording transactions.';
   return;
  }
  baseOpenForm(kind);
  if(mode!=='entry'&&mode!=='csv')return;
  const editAccounts=[editing?.account,editing?.to];
  const retained=[...active.map(account=>account.id),...editAccounts];
  restrictAccounts($('acct'),retained);
  if(kind==='entry'&&!editing&&active.some(a=>a.id===balanceAccount))$('acct').value=balanceAccount;
  if($('to'))restrictAccounts($('to'),['',...retained]);
 };
 $('entries').onclick=event=>{
  const id=event.target.closest('[data-edit]')?.dataset.edit;
  editing=id?db.entries.find(entry=>entry.id===id):null;
  try{return showEditedEntry(event)}finally{editing=null}
 };
 $('receiptBtn').onclick=async event=>{
  if(!activeAccounts().length){openForm('entry');return}
  await scanReceipt(event);
  if(dialog.open&&mode==='entry'&&$('acct')&&!$('acct').value)$('acct').selectedIndex=0;
 };

 quickExpense=function(){
  const accounts=activeAccounts();
  if(!accounts.length){openForm('entry');return}
  const expenses=db.entries.filter(entry=>entry.amount<0&&!entry.to&&!entry.link).sort((a,b)=>b.date.localeCompare(a.date));
  const recentCategories=[...new Set(expenses.slice(0,70).map(entry=>entry.category).filter(Boolean))].slice(0,12);
  const lastAccount=accounts.find(account=>account.id===db.quickExpenseAccount)
   ||accounts.find(account=>account.id===expenses.find(entry=>accounts.some(account=>account.id===entry.account))?.account)
   ||accounts[0];
  popup('Quick expense',
   label('Amount (PHP)',input('qAmount','type="number" inputmode="decimal" min=".01" step=".01" autofocus'))+
   label('Account',select('qAccount',accounts.map(account=>[account.id,account.name])))+
   label('Category',input('qCat','maxlength="60"'))+
   label('Note (optional)','<input id="qNote" maxlength="140">'),
   state=>{
    const account=$('qAccount').value,category=$('qCat').value.trim()||'Other';
    if(cents($('qAmount').value)<=0)throw Error('Enter a positive expense amount.');
    if(!activeAccounts(state).some(item=>item.id===account))throw Error('Choose an active account.');
    state.quickExpenseAccount=account;
    state.entries.unshift({id:crypto.randomUUID(),description:$('qNote').value.trim()||category,account,category,date:today(),amount:-cents($('qAmount').value)});
    $('month').value=today().slice(0,7);
   });
  $('qAmount').placeholder='0.00';
  amountPresets($('qAmount'));
  $('qAccount').value=accounts.some(a=>a.id===balanceAccount)?balanceAccount:lastAccount.id;
  $('qCat').value=recentCategories[0]||'Food';
  window.saldoTracking?.categoryDropdown($('qCat'));
  window.saldoTracking?.watchDraft($('qNote'),$('qCat'));
 };
 $('quick').onclick=()=>quickExpense();
 if(extra.open&&$('qAmount')){
  const amount=$('qAmount').value;
  extra.close();
  quickExpense();
  if($('qAmount'))$('qAmount').value=amount;
 }

 function refreshSaveNotice(){
  undoSave.hidden=!latestSave||latestSave.version!==window.saldoAccount.version;
  saveNotice.hidden=undoSave.hidden&&!saveMessage.textContent;
 }
 saveLedger=async function(data){
  const before=read();
  let added=null;
  if(manualEntryForm()&&data.entries.length===before.entries.length+1){
   const {entries:priorEntries,quickExpenseAccount:priorQuick,...priorFields}=before;
   const {entries:newEntries,quickExpenseAccount:nextQuick,...nextFields}=data;
   if(JSON.stringify(priorFields)===JSON.stringify(nextFields)){
    const oldIds=new Set(priorEntries.map(entry=>entry.id));
    const additions=newEntries.filter(entry=>!oldIds.has(entry.id));
    if(additions.length===1&&additions[0].id&&JSON.stringify(newEntries.filter(entry=>oldIds.has(entry.id)))===JSON.stringify(priorEntries)){
     added={id:additions[0].id,priorQuick,nextQuick};
    }
   }
  }
  const result=await submitLedger(data);
  if(result?.queued){
   latestSave=null;saveMessage.textContent='Saved on this device. Balances update after sync.';
   refreshSaveNotice();return result;
  }
  latestSave=added?{...added,version:window.saldoAccount.version}:null;
  saveMessage.textContent=added?'Transaction saved.':'';
  refreshSaveNotice();
  return result;
 };
 undoSave.onclick=async()=>{
  const target=latestSave;
  if(!target)return;
  undoSave.disabled=true;
  try{
   await update(state=>{
    if(target.version!==window.saldoAccount.version)throw Error('The ledger changed after that transaction.');
    if(!state.entries.some(entry=>entry.id===target.id))throw Error('This transaction no longer exists.');
    state.entries=state.entries.filter(entry=>entry.id!==target.id);
    if(state.quickExpenseAccount===target.nextQuick){
     if(target.priorQuick==null)delete state.quickExpenseAccount;
     else state.quickExpenseAccount=target.priorQuick;
    }
   });
   saveMessage.textContent='Transaction undone.';
  }catch(error){saveMessage.textContent=error.message}
  finally{undoSave.disabled=false;refreshSaveNotice()}
 };

 renderActivity=function(){baseRenderActivity();renderRunningBalances()};
 render=function(){
  const accountsState=accountListState();
  baseRender();
  renderAccountList(accountsState);
  renderChecklist();
  refreshSaveNotice();
 };
 window.addEventListener('hashchange',()=>{renderAccountList();renderChecklist()});
 window.saldoAccountExperience={activeAccounts,showAccountActivity,runningBalances};
 render();
})();
