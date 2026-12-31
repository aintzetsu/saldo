'use strict';
(()=>{
 const owner=window.saldoAccount.owner,html=escapeText;
 const key='saldo-layout-'+owner;
 const groups={pulse:'Spending insights',overviewRecent:'Recent transactions',overviewReports:'Spending reports'};
 const defaultOrder=Object.keys(groups);
 let layout={};
 try{layout=JSON.parse(localStorage.getItem(key))||{}}catch{}
 const order=[...new Set([...(Array.isArray(layout.order)?layout.order:[]),...defaultOrder])].filter(id=>Object.hasOwn(groups,id));
 const hidden=new Set(Array.isArray(layout.hidden)?layout.hidden:[]);
 function arrange(){
  let last=$('overviewSnapshot');
  for(const id of order){
   const item=$(id);last.after(item);last=item;
   item.classList.toggle('home-hidden',hidden.has(id));
  }
 }
 const custom=document.createElement('details');
 custom.className='workspace-fold';
 custom.innerHTML='<summary><svg class="ui-icon settings" aria-hidden="true"><use href="#i-settings"/></svg>Customize overview</summary><div class="workspace-fold-body" id="arrangeHome"></div>';
 document.querySelector('.settings-appearance').after(custom);
 const edit=$('arrangeHome');
 function drawOrder(){
  edit.innerHTML=order.map((id,i)=>'<div class="order-line"><label class="check-control"><input type="checkbox" data-block="'+id+'" '+(hidden.has(id)?'':'checked')+'>'+groups[id]+'</label>'+
   [-1,1].map(n=>'<button class="light" data-move="'+n+'" data-index="'+i+'" aria-label="Move '+groups[id]+(n===-1?' up':' down')+'" '+(!order[i+n]?'disabled':'')+'>'+(n===-1?'↑':'↓')+'</button>').join('')+'</div>').join('')+'<p class="card-note" role="status">Saved on this device. Your balance and entry buttons stay at the top.</p>';
 }
 function store(){
  arrange();
  try{localStorage.setItem(key,JSON.stringify({order,hidden:[...hidden]}))}catch{edit.querySelector('p').textContent='Storage unavailable. These changes last until you reload.'}
 }
 edit.onchange=e=>{
  const id=e.target.dataset.block;if(!id)return;
  if(e.target.checked)hidden.delete(id);else hidden.add(id);store();
 };
 edit.onclick=e=>{
  const b=e.target.closest('[data-move]');if(!b)return;
  const i=+b.dataset.index,j=i+Number(b.dataset.move);
  if(!order[j])return;
  [order[i],order[j]]=[order[j],order[i]];drawOrder();store();
  edit.querySelector('[data-index="'+j+'"]:enabled')?.focus();
 };
 drawOrder();arrange();
 const device=document.createElement('div');
 device.innerHTML='<label class="check-control"><input type="checkbox" id="returnPrivate">Hide amounts when I leave Saldo</label><p class="card-note">Applies on this device. Reveal values again with Show amounts.</p>';
 $('passRegister').parentElement.before(device);
 $('lockNow').onclick=()=>$('logout').click();
 const mask=$('returnPrivate');
 try{mask.checked=localStorage.getItem('saldo-mask-'+owner)==='yes'}catch{}
 mask.onchange=()=>{try{localStorage.setItem('saldo-mask-'+owner,mask.checked?'yes':'no')}catch{mask.checked=false}};
 const privacyShield=document.createElement('dialog');
 privacyShield.id='privacyShield';
 privacyShield.innerHTML='<h3>Saldo is hidden</h3><p>Your editor is still open. Continue to see its details.</p><button>Continue</button>';
 privacyShield.querySelector('button').onclick=()=>privacyShield.close();
 privacyShield.oncancel=e=>e.preventDefault();
 document.body.append(privacyShield);
 document.addEventListener('visibilitychange',()=>{
  if(!document.hidden||!mask.checked)return;
  if(!amountsHidden())$('privacyToggle').click();
  if(!privacyShield.open&&document.querySelector('dialog[open]'))privacyShield.showModal();
 });
 const automation=document.createElement('div');
 automation.innerHTML='<h2>Trusted alerts</h2><label class="check-control"><input id="autoPair" type="checkbox">Automatically match transfer alerts</label>'+
  '<p class="card-note">Both accounts need auto-save and exact senders. Saldo pairs only same-day transfers with the same reference and opposite amounts. Other alerts stay in Activity Inbox.</p>'+
  '<button class="light" id="manageCapture">Manage iPhone capture</button><p id="pairStatus" role="status"></p>';
 $('settingsAutomation').prepend(automation);
 $('manageCapture').onclick=()=>$('inboxSettings').click();
 const pair=$('autoPair');
 pair.onchange=async()=>{
  const value=pair.checked;
  pair.disabled=true;
  try{await update(state=>{state.autoPairTransfers=value});$('pairStatus').textContent=value?'Automatic pairing enabled.':'Automatic pairing disabled.'}
  catch(error){$('pairStatus').textContent=error.message}
  finally{pair.disabled=false;pair.checked=db.autoPairTransfers===true}
 };
 const before=render;
 render=()=>{before();pair.checked=db.autoPairTransfers===true};
 render();
 const restore=document.createElement('dialog');
 restore.innerHTML='<div class="heading"><h3>Automatic backups</h3><button class="light" aria-label="Close">×</button></div><p class="card-note">Three rotating daily slots before the first ledger save, plus one before the latest removal. Restore adds missing records and keeps current edits. Capture settings stay unchanged.</p><div id="checkpointList"></div><p role="status"></p>';
 document.body.append(restore);
 restore.querySelector('button').onclick=()=>restore.close();
 const list=$('checkpointList'),status=restore.querySelector('[role=status]');
 $('restorePoints').onclick=async()=>{
  list.replaceChildren();status.textContent='Finding backups…';restore.showModal();
  try{
   const {points}=await accountRequest({action:'restorePoints',owner});
   status.textContent=points.length?'':'Your first backup will appear after a ledger save.';
   for(const p of points){
    const div=document.createElement('div');
    div.className='checkpoint';
    const date=new Date(p.at).toLocaleString('en-PH',{timeZone:'Asia/Manila',dateStyle:'medium',timeStyle:'short'});
    div.innerHTML='<strong>'+html(date)+' PHT</strong><p>'+(p.slot===3?'Before removal':'Daily')+' · '+p.count+' transactions</p><div class="actions"><button>Review restore</button><button class="light">Download</button></div>';
    list.append(div);
    for(const [index,b] of [...div.querySelectorAll('button')].entries())b.onclick=async()=>{
     b.disabled=true;
     try{
      const file=await accountRequest({action:'restorePoints',owner,slot:p.slot});
      if(file.at!==p.at)throw Error('This backup changed. Reopen Automatic backups.');
      if(index){
       const link=document.createElement('a');link.href=URL.createObjectURL(new Blob([JSON.stringify(file)],{type:'application/json'}));
       link.download='saldo-'+p.at+'.json';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),10000);
       status.textContent='Store your downloaded ledger somewhere private.';return;
      }
      const source=validateBackup(file),counts=mergeBackup(read(),source);
      restore.close();
      popup('Restore missing records',row('Accounts','To add',counts[0])+row('Transactions','To add',counts[1])+row('Subscriptions','To add',counts[2])+hint('Existing records stay unchanged. Missing plans and preferences may also be restored.'),state=>mergeBackup(state,source));
     }catch(error){status.textContent=error.message}finally{b.disabled=false}
    };
   }
  }catch(error){status.textContent=error.message}
 };
 // Swipes offer actions. A separate confirmation protects the original record.
 const actions=document.createElement('dialog');
 actions.id='rowActions';
 actions.innerHTML='<div class="heading"><h3></h3><button class="light" aria-label="Close">×</button></div><p></p><div class="actions"><button id="rowEdit">Edit</button><button class="light" id="rowCopy">Duplicate</button><button class="light danger" id="rowDelete">Delete</button></div><p role="alert"></p>';
 document.body.append(actions);actions.querySelector('button').onclick=()=>actions.close();
 let lastDeleted;
 const notice=document.createElement('div');
 notice.className='actions';notice.hidden=true;notice.innerHTML='<span role="status">Transaction deleted.</span><button class="light">Undo delete</button>';
 $('entries').before(notice);
 notice.querySelector('button').onclick=async e=>{
  if(!lastDeleted)return;
  const {record,knownMatches,index}=lastDeleted;
  e.currentTarget.disabled=true;
  try{
   await update(state=>{
    if(state.entries.some(item=>item.id===record.id||(!knownMatches.has(item.id)&&matchesNewEntry(record,item))))throw Error('A new matching transaction appeared. Check Activity before restoring.');
    if(!state.accounts.some(a=>a.id===record.account)||record.to&&!state.accounts.some(a=>a.id===record.to))throw Error('The original account is missing.');
    state.entries.splice(Math.min(index,state.entries.length),0,record);
    if(record.key)state.ignored=state.ignored.filter(k=>k!==record.key);
    window.saldoTransactionTools.validateEntries(state.entries);
   });
   notice.hidden=true;lastDeleted=null;
  }catch(error){notice.querySelector('span').textContent=error.message}
  finally{notice.querySelector('button').disabled=false}
 };
 function rowActions(id){
  const record=db.entries.find(e=>e.id===id);if(!record)return;
  const warning=actions.querySelector('[role=alert]'),del=$('rowDelete'),copy=$('rowCopy');
  const protectedRow=Boolean(record.link||record.refundOf||record.subscriptionId||db.entries.some(e=>e.refundOf===id)||
   Object.values(db.reconciliations||{}).some(check=>check.ids?.includes(id)));
  actions.querySelector('h3').textContent=record.description;
  actions.querySelector('p').textContent=record.date+' · '+money(record.amount);
  warning.textContent=protectedRow?'Linked, reconciled, subscription and refund records are protected from deletion.':'';
  del.disabled=protectedRow;del.textContent='Delete';
  const active=id=>db.accounts.some(a=>a.id===id&&!a.archived);
  copy.disabled=Boolean(record.link||record.refundOf||!active(record.account)||record.to&&!active(record.to));
  $('rowEdit').onclick=()=>{actions.close();[...$('entries').querySelectorAll('[data-edit]')].find(b=>b.dataset.edit===id)?.click()};
  copy.onclick=()=>{
   actions.close();openForm('entry');
   $('acct').value=record.account;$('kind').value=record.to?'Transfer':record.amount>0?'Income':'Expense';
   $('kind').dispatchEvent(new Event('change'));if(record.to)$('to').value=record.to;
   $('amount').value=Math.abs(record.amount)/100;$('desc').value=record.description;
   $('entryTags').value=(record.tags||[]).join(', ');$('cat').value=record.category;
   window.saldoTracking.refreshCategory($('cat'));
   window.saldoTransactionTools.restoreDraftParts(record.splits?.map(s=>[s.category,s.amount/100]));
   $('cat').dispatchEvent(new Event('input',{bubbles:true}));
   $('title').textContent='Duplicate transaction';
  };
  const version=window.saldoAccount.version;
  del.onclick=async()=>{
   if(del.textContent==='Delete'){del.textContent='Confirm delete';warning.textContent='Remove this transaction from the ledger?';return}
   del.disabled=true;
   try{
    const index=db.entries.findIndex(e=>e.id===id);
    const knownMatches=new Set(db.entries.filter(e=>matchesNewEntry(record,e)).map(e=>e.id));
    await update(state=>{
     if(protectedRow||version!==window.saldoAccount.version)throw Error('Reopen this transaction to check the latest version.');
     state.entries=state.entries.filter(e=>e.id!==id);
     if(record.key)state.ignored.push(record.key);
    });
    lastDeleted={record,knownMatches,index};notice.hidden=false;notice.querySelector('span').textContent='Transaction deleted.';actions.close();
   }catch(error){warning.textContent=error.message;del.disabled=false}
  };
  actions.showModal();
 }
 const rows=$('entries');
 let gesture;
 rows.addEventListener('touchstart',e=>{
  const line=e.target.closest('.transaction');
  gesture=line&&e.touches.length===1?{line,start:e.touches[0]}:null;
 },{passive:true});
 rows.addEventListener('touchmove',e=>{
  if(!gesture)return;
  const {line,start}=gesture;
  const x=e.touches[0].clientX-start.clientX,y=e.touches[0].clientY-start.clientY;
  line.classList.toggle('swipe-ready',Math.abs(x)>54&&Math.abs(x)>Math.abs(y)*1.8);
 },{passive:true});
 rows.addEventListener('touchcancel',()=>{gesture?.line.classList.remove('swipe-ready');gesture=null});
 rows.addEventListener('touchend',e=>{
  if(!gesture)return;
  const {line,start}=gesture;gesture=null;line.classList.remove('swipe-ready');
  const dx=e.changedTouches[0].clientX-start.clientX,dy=e.changedTouches[0].clientY-start.clientY;
  const edit=line.querySelector('[data-edit]');
  if(edit&&Math.abs(dx)>54&&Math.abs(dx)>Math.abs(dy)*1.8)rowActions(edit.dataset.edit);
 },{passive:true});
 rows.addEventListener('click',e=>{
  const more=e.target.closest('[data-actions]');
  if(more){e.stopImmediatePropagation();rowActions(more.dataset.actions)}
 },true);
 // Keep the editor reachable for keyboard users and without a swipe.
 const baseActivity=renderActivity;
 renderActivity=()=>{
  baseActivity();
  if(lastDeleted&&db.entries.some(e=>e.id===lastDeleted.record.id)){lastDeleted=null;notice.hidden=true}
  for(const b of rows.querySelectorAll('[data-edit]')){
   const more=document.createElement('button');
   more.className='light row-more';more.type='button';more.dataset.actions=b.dataset.edit;
   more.setAttribute('aria-label','More actions for '+b.getAttribute('aria-label').slice(5));more.textContent='•••';
   const group=document.createElement('div');group.className='row-buttons';b.before(group);group.append(b,more);
  }
 };
 renderActivity();
 // Quick expense keeps native decimal input and offers a larger tap keypad.
 function attachPad(){
  if(!extra.open||!$('qAmount')||extra.querySelector('.tap-pad'))return;
  const field=$('qAmount');
  const toggle=document.createElement('button'),pad=document.createElement('div');
  toggle.className='light pad-toggle';toggle.type='button';toggle.textContent='Use large keypad';
  pad.className='tap-pad';pad.hidden=true;field.closest('label').after(toggle,pad);
  let raw=field.value;
  toggle.onclick=()=>{
   pad.hidden=!pad.hidden;field.inputMode=pad.hidden?'decimal':'none';raw=field.value;
   toggle.textContent=pad.hidden?'Use large keypad':'Use keyboard';
   if(pad.hidden)field.focus();else pad.scrollIntoView({block:'nearest'});
  };
  field.addEventListener('input',event=>{if(event.isTrusted)raw=field.value});
  for(const digit of '123456789.0⌫'){
   const button=document.createElement('button');button.type='button';button.className='light';button.textContent=digit;
   if(digit==='⌫')button.setAttribute('aria-label','Backspace');
   button.onclick=()=>{
    if(raw.replace(/\.$/,'')!==field.value)raw=field.value;
    const next=digit==='⌫'?raw.slice(0,-1):!raw&&digit==='.'?'0.':raw+digit;
    if(!/^\d{0,10}(\.\d{0,2})?$/.test(next))return;
    raw=next;field.value=raw.replace(/\.$/,'');field.dispatchEvent(new Event('input',{bubbles:true}));
   };
   pad.append(button);
  }
 }
 const quick=quickExpense;
 quickExpense=()=>{quick();attachPad()};
 attachPad();
})();
