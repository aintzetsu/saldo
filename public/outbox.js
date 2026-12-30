'use strict';
(()=>{
 const owner=window.saldoAccount.owner,prefix='saldo-outbox-'+owner+'-',profile='saldo-offline-accounts';
 const statusLine=$('ledgerSyncStatus');
 const button=document.createElement('button');
 button.className='light';button.id='queueReview';button.hidden=true;
 statusLine.after(button);
 const panel=document.createElement('dialog');
 panel.innerHTML='<div class="heading"><h3>On this device</h3><button class="light" aria-label="Close">×</button></div><p>Queued entries are excluded from balances until saved online. A possible duplicate stays here for review.</p><div id="queueList"></div><button id="retryQueue">Sync now</button>';
 panel.querySelector('button').onclick=()=>panel.close();
 document.body.append(panel);
 let busy=false,lastIssue='',retryTimer;
 function pending(){
  try{return Object.keys(localStorage).filter(k=>k.startsWith(prefix)).map(k=>{
   try{
    const item=JSON.parse(localStorage.getItem(k)),entry=item?.entry;
    if(entry?.id&&prefix+entry.id===k&&Number.isSafeInteger(entry.amount)&&entry.amount&&
     typeof entry.description==='string'&&typeof entry.category==='string'&&typeof entry.account==='string'&&
     /^\d{4}-\d{2}-\d{2}$/.test(entry.date)&&new Date(entry.date).toISOString().slice(0,10)===entry.date)return item;
   }catch{}
   return {unreadable:true,issue:'An entry on this device is unreadable. It has been kept aside without affecting other entries.'};
  }).sort((a,b)=>(a.at||0)-(b.at||0))}
  catch{return []}
 }
 function status(state){
  const count=pending().length;
  button.hidden=!count;
  button.textContent='Review queue ('+count+')';
  if(state==='saving'||state==='failed'||window.saldoSyncRecovery?.pending())return false;
  if(!count&&navigator.onLine)return false;
  statusLine.dataset.state=count?'pending':'offline';
  statusLine.textContent=(!navigator.onLine?'Offline. ':'')+(count?(busy?'Syncing… ':lastIssue||'Waiting to sync. ')+count+' on this device.':'New transactions will queue on this device.');
  return true;
 }
 function report(){
  if(!status('synced')&&['offline','pending'].includes(statusLine.dataset.state)&&!window.saldoSyncRecovery?.pending()){
   statusLine.dataset.state='synced';statusLine.textContent='Online · Queue empty';
  }
  if(panel.open)draw();
 }
 function queue(entry,before,data){
  try{
   const key=prefix+entry.id;
   localStorage.setItem(key,JSON.stringify({entry,at:Date.now()}));
   if(!localStorage.getItem(key))throw Error();
  }catch{
   setLedgerSync('failed');throw Error('Device storage is unavailable. Keep this form open and reconnect to save.');
  }
  // Only server-confirmed entries belong in the snapshot used by later saves.
  for(const name of Object.keys(data))delete data[name];
  Object.assign(data,before);lastIssue='';report();schedule();
  return {queued:true};
 }
 function schedule(){
  clearTimeout(retryTimer);
  if(pending().length&&navigator.onLine)retryTimer=setTimeout(flush,30000);
 }
 function draw(){
  const list=$('queueList');list.replaceChildren();
  for(const {entry,issue,unreadable,duplicateVersion} of pending()){
   const div=document.createElement('div');
   if(unreadable){div.textContent=issue;list.append(div);continue}
   div.innerHTML=row(entry.description,entry.date+' · '+(db.accounts.find(a=>a.id===entry.account)?.name||'Unavailable account'),money(entry.amount));
   if(issue){const p=document.createElement('p');p.textContent=issue;div.append(p)}
   if(duplicateVersion){
    const reviewed=db.entries.filter(e=>matchesNewEntry(entry,e));
    const separate=document.createElement('button');
    separate.textContent='Save separately';separate.disabled=busy||!navigator.onLine;
    separate.onclick=()=>{
     if(separate.textContent==='Save separately'){separate.textContent='Confirm separate payment';return}
     flush(false,{id:entry.id,entry,reviewed,version:duplicateVersion});
    };
    div.append(separate);
   }
   const remove=document.createElement('button');remove.className='light';remove.textContent='Remove from queue';remove.disabled=busy;
   remove.onclick=()=>{
    if(remove.textContent==='Remove from queue'){remove.textContent='Confirm removal';return}
    if(busy)return;
    localStorage.removeItem(prefix+entry.id);lastIssue='';
    if(!pending().length&&$('saldoSaveMessage').textContent.startsWith('Saved on this device'))$('saldoSaveMessage').textContent='Removed from this device.';
    report();
   };
   div.append(remove);list.append(div);
  }
  if(!list.childElementCount)list.textContent='No entries left to sync.';
  $('retryQueue').disabled=busy||!navigator.onLine||!pending().length;
 }
 button.onclick=()=>{draw();panel.showModal()};
 $('retryQueue').onclick=()=>flush(true);
 async function flush(force=false,confirmed=null){
  if(busy||!navigator.onLine||!pending().length||window.saldoSyncRecovery?.pending()){report();schedule();return}
  if(document.querySelector('dialog[open]')&&!panel.open){schedule();return}
  busy=true;lastIssue='';report();
  try{
   await withLedgerLock(async()=>{
    for(const item of pending()){
     if(item.unreadable){lastIssue='Review queued entries. ';continue}
     if(confirmed&&item.entry.id!==confirmed.id)continue;
     if(item.issue&&!force&&!confirmed){lastIssue='Review queued entries. ';continue}
     const {entry}=item,key=prefix+entry.id;
     const snapshot=await accountRequest();
     if(snapshot.owner!==owner)throw Error('Sign in to the original account.');
     const current=read(snapshot.data),existing=current.entries.find(e=>e.id===entry.id);
     const stored=localStorage.getItem(key);
     if(!stored||!sameLedgerValue(JSON.parse(stored),item))continue;
     const unavailable=accountProblem(current,entry);
     const matches=existing||unavailable?[]:current.entries.filter(e=>matchesNewEntry(entry,e));
     const duplicate=matches.length>0;
     // An unrelated queued payment can change the ledger version during the same sync.
     const approved=confirmed&&confirmed.version===item.duplicateVersion&&sameLedgerValue(confirmed.entry,entry)&&
      sameLedgerValue(confirmed.reviewed,matches);
     const issue=existing?(sameLedgerValue(existing,entry)?'':'A saved entry with the same ID changed. Check Activity before removing this copy.'):
      unavailable||(duplicate&&!approved?(confirmed?'Matching transactions changed. Check Activity before confirming again.':'A similar transaction exists in Activity. Save separately only if this is a different payment.'):'');
     if(issue){
      localStorage.setItem(key,JSON.stringify({...item,issue,duplicateVersion:duplicate?snapshot.version:undefined}));
      lastIssue='Check queued entries. ';acceptInboxSnapshot(snapshot);continue;
     }
     if(!existing){
      current.entries.unshift(entry);
      window.saldoTransactionTools.validateEntries(current.entries);
      const saved=await accountRequest({action:'save',owner,version:snapshot.version,data:current});
      snapshot.version=saved.version;snapshot.data=current;
      if(saved.activityHistory)current.activityHistory=saved.activityHistory;
     }
     localStorage.removeItem(key);
     acceptInboxSnapshot(snapshot);
    }
   });
   if(!pending().length&&$('saldoSaveMessage').textContent.startsWith('Saved on this device')){
    $('saldoSaveMessage').textContent='Queued transactions synced.';
   }
  }catch(error){
   lastIssue=error.status===401?'Sign in again to sync. ':error.status===413?'Ledger full. ':error.status===409?'Retrying after another update. ':'Waiting for connection. ';
  }finally{
   busy=false;report();
   if(pending().some(item=>!item.issue))schedule();
  }
 }
 const option=document.createElement('div');
 option.innerHTML='<label class="check-control"><input id="coldStart" type="checkbox">Allow offline entry after closing Saldo</label><p class="card-note">For personal devices only. Keeps your account names and pending entries in this browser. Balances and login details are never cached for offline use. Sign out to remove offline access. Queued entries remain until synced or removed.</p><p role="status"></p>';
 $('returnPrivate').closest('div').after(option);
 const cold=$('coldStart'),feedback=option.querySelector('[role=status]');
 function forget(){try{localStorage.removeItem(profile)}catch{}cold.checked=false}
 function remember(){
  if(!cold.checked)return;
  const accounts=db.accounts.filter(a=>!a.archived).map(({name,id})=>({name,id}));
  localStorage.setItem(profile,JSON.stringify({owner,accounts,expires:Date.now()+7*86400000}));
 }
 async function enable(){
  try{
   cold.disabled=true;
   if(!('serviceWorker' in navigator))throw Error();
   await navigator.serviceWorker.register('/offline-worker.js');
   await Promise.race([navigator.serviceWorker.ready,new Promise((_,reject)=>setTimeout(reject,9000))]);
   remember();feedback.textContent='Offline entry ready for seven days after your last visit.';
  }catch{forget();feedback.textContent='Could not enable offline launch. Reconnect and try again.'}
  finally{cold.disabled=false}
 }
 cold.onchange=()=>{if(cold.checked)enable();else{forget();feedback.textContent='Offline launch is off.'}};
 try{
  const local=JSON.parse(localStorage.getItem(profile));
  if(local?.owner===owner&&local.expires>Date.now()){cold.checked=true;enable()}else if(local)forget();
 }catch{}
 window.saldoOutbox={queue,status,forget};
 const renderBefore=render;
 render=()=>{renderBefore();if(cold.checked&&!cold.disabled)try{remember()}catch{forget()}};
 window.addEventListener('offline',report);
 window.addEventListener('online',()=>flush());
 window.addEventListener('storage',e=>{
  if(e.key?.startsWith(prefix)){report();if(e.newValue)schedule()}
  if(e.key===profile&&(!e.newValue||JSON.parse(e.newValue)?.owner!==owner))cold.checked=false;
 });
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)flush()});
 for(const d of [dialog,extra])d.addEventListener('close',()=>{if(pending().length)schedule()});
 report();if(pending().length)flush();
})();
