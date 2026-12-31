'use strict';
const element=id=>document.getElementById(id);
const gate=element('gate'),statusLine=element('authMsg');
async function accountRequest(body){
 const res=await fetch('/api/account',body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),cache:'no-store',signal:AbortSignal.timeout(20000)}:{cache:'no-store',signal:AbortSignal.timeout(15000)});
 const data=await res.json().catch(()=>null);
 if(!res.ok){const err=new Error(data?.error||'Saldo could not connect to your ledger.');err.status=res.status;throw err}
 if(!data)throw Error('Saldo received an unexpected response. Try reloading.');
 return data;
}
const inboxRequest=body=>accountRequest(body);
function setLedgerSync(state){
 const status=element('ledgerSyncStatus');
 if(window.saldoOutbox?.status(state))return;
 if(state==='synced'&&window.saldoSyncRecovery?.pending()){
  status.dataset.state='pending';
  status.textContent='Unsaved changes are waiting for review.';
  return;
 }
 status.dataset.state=state;
 const time=new Intl.DateTimeFormat('en-PH',{hour:'numeric',minute:'2-digit',timeZone:'Asia/Manila'}).format(Date.now());
 status.textContent=state==='saving'?'Saving changes…':state==='failed'?'Changes need attention. Check the error and try again.':
  'Ledger synced at '+time+' PHT';
}
let ledgerQueue=Promise.resolve();
function withLedgerLock(task){
 if(navigator.locks?.request)return navigator.locks.request(dbKey,task);
 const result=ledgerQueue.then(task);
 ledgerQueue=result.catch(()=>{});
 return result;
}
function acceptInboxSnapshot(snapshot){
 if(snapshot.owner!==window.saldoAccount?.owner||typeof snapshot.version!=='string'||
  !Array.isArray(snapshot.data?.accounts)||!Array.isArray(snapshot.data?.entries)){
  throw Error('The signed-in account changed. Reload Saldo.');
 }
 window.saldoAccount={owner:snapshot.owner,version:snapshot.version,data:snapshot.data};
 setLedgerSync('synced');
 db=read();
 render();
}

async function saveLedger(data){
 const inEntryForm=document.querySelector('#entryEditor[open] #form[aria-busy="true"]');
 const reviewMessage=inEntryForm?
  'Choose Review unsaved changes below to finish syncing.':
  'A change is waiting to sync. Open Review unsaved changes to finish saving it.';
 if(window.saldoSyncRecovery?.pending())throw Error(reviewMessage);
 const before=read();
 const addition=manualEntryForm()?freshManualEntry(before,data):null;
 if(addition&&window.saldoOutbox&&!navigator.onLine)return window.saldoOutbox.queue(addition.entry,before,data);
 setLedgerSync('saving');
 try{
  await writeLedger(data,before);
  setLedgerSync('synced');
 }catch(error){
  if(addition&&window.saldoOutbox&&(!navigator.onLine||['TypeError','AbortError','TimeoutError'].includes(error.name))&&!error.status){
   return window.saldoOutbox.queue(addition.entry,before,data);
  }
  setLedgerSync('failed');
  if(window.saldoSyncRecovery?.capture(before,data,error)){
   throw Error(reviewMessage);
  }
  throw error;
 }
}
async function writeLedger(data,base){
 const {owner,version,data:before}=window.saldoAccount;
 const addition=freshManualEntry(base,data);
 let requestVersion=version, candidate=data;
 let saved;
 for(let attempt=0;attempt<3;attempt++){
  try{
   saved=await accountRequest({action:'save',owner,version:requestVersion,data:candidate});
   break;
  }catch(error){
   const transient=error.status===408||error.status>=500||
    error.name==='TypeError'||error.name==='TimeoutError'||error.name==='AbortError';
   if(attempt===2||error.status!==409&&!(addition&&transient))throw error;
   const latest=await accountRequest();
   if(latest.owner!==owner)throw Object.assign(Error('The signed-in account changed. Reload Saldo.'),{status:401});
   if(addition){
    const current=read(latest.data);
    const alreadySaved=current.entries.find(entry=>entry.id===addition.entry.id);
    if(alreadySaved&&sameLedgerValue(alreadySaved,addition.entry)){
     candidate=current;
     saved={version:latest.version};
     break;
    }
    if(alreadySaved)throw ledgerSaveConflict();
    const warning=additionProblem(before,current,addition.entry);
    if(warning){
     acceptInboxSnapshot(latest);
     throw Object.assign(Error(warning),{status:422});
    }
    current.entries.unshift(addition.entry);
    if(addition.quick!==addition.previousQuick&&current.quickExpenseAccount===addition.previousQuick){
     current.quickExpenseAccount=addition.quick;
    }
    candidate=current;
   }else{
    if(!sameLedgerValue(ledgerWithoutInbox(before),ledgerWithoutInbox(latest.data)))throw ledgerSaveConflict();
    candidate={...data};
    if(latest.data.trackingInbox===undefined)delete candidate.trackingInbox;
    else candidate.trackingInbox=latest.data.trackingInbox;
   }
   requestVersion=latest.version;
  }
 }
 if(candidate!==data){
  for(const key of Object.keys(data))if(!Object.hasOwn(candidate,key))delete data[key];
  Object.defineProperties(data,Object.getOwnPropertyDescriptors(candidate));
 }
 if(Array.isArray(saved.activityHistory))data.activityHistory=saved.activityHistory;
 window.saldoAccount={owner,version:saved.version,data};
}

function sameLedgerValue(a,b){return JSON.stringify(a)===JSON.stringify(b)}
function manualEntryForm(){
 return Boolean(document.querySelector('#entryEditor[open] #form[aria-busy="true"] #amount,dialog[open] form[aria-busy="true"] #qAmount'));
}
function ledgerWithoutInbox({trackingInbox,activityHistory,...data}){return data}
function ledgerSaveConflict(){
 return Object.assign(Error('Your ledger changed. Review the latest transactions before saving again.'),{status:409});
}
function freshManualEntry(before,next){
 const {entries:previous,quickExpenseAccount:previousQuick,...oldFields}=ledgerWithoutInbox(before);
 const {entries,quickExpenseAccount:quick,...newFields}=ledgerWithoutInbox(next);
 if(entries.length!==previous.length+1||!sameLedgerValue(oldFields,newFields))return null;
 const [entry,...remaining]=entries;
 if(!entry?.id||entry.source||entry.key||entry.subscriptionId||entry.refundOf||entry.link||
  previous.some(item=>item.id===entry.id)||!sameLedgerValue(previous,remaining))return null;
 return {entry,quick,previousQuick};
}
function accountProblem(latest,entry){
 const available=id=>latest.accounts.some(account=>account.id===id&&!account.archived);
 if(!available(entry.account)||(entry.to&&!available(entry.to)))return 'This account is no longer active. Reopen the editor and choose an active account.';
 if(entry.savingsGoalId&&!latest.savingsGoals?.some(goal=>goal.id===entry.savingsGoalId))return 'The savings goal changed. Reopen the editor and choose a goal.';
 return '';
}
function additionProblem(before,latest,entry){
 const problem=accountProblem(latest,entry);
 if(problem)return problem;
 const old=new Map(before.entries.filter(item=>item.id).map(item=>[item.id,item]));
 const legacy=new Set(before.entries.filter(item=>!item.id).map(item=>JSON.stringify(item)));
 const matching=latest.entries.some(other=>{
  if(sameLedgerValue(other,old.get(other.id)))return false;
  if(legacy.size&&other.id?.startsWith('legacy-')){
   const {id,...details}=other;
   if(legacy.has(JSON.stringify(details)))return false;
  }
  return matchesNewEntry(entry,other);
 });
 return matching?'A similar transaction just synced. Check Activity before adding another copy.':'';
}
function matchesNewEntry(entry,other){
 const normalize=value=>String(value||'').normalize('NFKC').trim().toLowerCase().replace(/\s+/g,' ');
 const sameReferenceValue=typeof other.reference==='string'&&typeof entry.reference==='string'&&sameReference(other.reference,entry.reference);
 return sameReferenceValue||(other.account===entry.account&&(other.to??null)===(entry.to??null)&&other.date===entry.date&&
  other.amount===entry.amount&&normalize(other.description)===normalize(entry.description));
}
const startup=element('startup'),startupStatus=element('startupStatus'),retryStartup=element('retryStartup');
retryStartup.onclick=()=>location.reload();
function showPage(page){
 startup.hidden=page!=='startup';
 gate.hidden=page!=='sign-in';
 element('overview').hidden=element('logout').hidden=page!=='ledger';
}
function loadLedgerScript(name){
 return new Promise((resolve,reject)=>{
  const script=document.createElement('script');
  script.src='/'+name+'.js';
  const fail=()=>{
   window.removeEventListener('error',onError);
   reject(Error('Saldo could not load completely. Try again.'));
  };
  const onError=event=>{if(event.filename===script.src)fail()};
  window.addEventListener('error',onError);
  script.onload=()=>{window.removeEventListener('error',onError);resolve()};
  script.onerror=fail;
  document.head.append(script);
 });
}
async function start(){
 try{
  window.saldoAccount=await accountRequest();
  window.saldoModel=await import('/money-model.js');
  window.saldoCompanion=await import('/companion-model.js');
  for(const name of ['app','features','upgrades','account-experience','transaction-experience','planning-experience','tracking-experience','inbox-experience','gcash-import','ledger-enhancements','sync-recovery','insights','personalize','outbox','companion']){
   await loadLedgerScript(name);
  }
  showPage('ledger');
  setLedgerSync('synced');
 }catch(err){
  if(err.status===401){
   try{localStorage.removeItem('saldo-offline-accounts')}catch{}
   showPage('sign-in');return;
  }
  startupStatus.textContent='Saldo couldn’t load your ledger. Try again in a moment.';
  retryStartup.hidden=false;
 }
}
let channel;
try{
 channel=new BroadcastChannel('saldo-sign-in');
 channel.onmessage=()=>location.reload();
}catch{}
function reloadAfterAccountChange(){
 channel?.postMessage('changed');
 location.reload();
}
window.addEventListener('pagehide',event=>{if(event.persisted)showPage('startup')});
window.addEventListener('pageshow',event=>{if(event.persisted)location.reload()});
async function authenticate(action,key){
 const buttons=gate.querySelectorAll('button:enabled');buttons.forEach(b=>b.disabled=true);
 try{await accountRequest({action,key});reloadAfterAccountChange()}
 catch(e){statusLine.textContent=e.message;buttons.forEach(b=>b.disabled=false)}
}
element('loginForm').onsubmit=e=>{e.preventDefault();authenticate('login',element('accountKey').value.trim())};
element('register').onclick=()=>{
 const bytes=crypto.getRandomValues(new Uint8Array(32));
 element('newKey').value=btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
 element('loginForm').hidden=true;element('enroll').hidden=false;statusLine.textContent='';
 element('newKey').focus();
};
element('copyKey').onclick=async()=>{try{await navigator.clipboard.writeText(element('newKey').value);statusLine.textContent='Key copied.'}catch{element('newKey').select();statusLine.textContent='Copy the selected key.'}};
element('cancelKey').onclick=()=>{element('newKey').value='';element('enroll').hidden=true;element('loginForm').hidden=false;statusLine.textContent='';element('register').focus()};
element('confirmKey').onclick=()=>authenticate('create',element('newKey').value);
element('logout').onclick=async()=>{try{await accountRequest({action:'logout'});window.saldoOutbox?.forget();reloadAfterAccountChange()}catch(e){alert(e.message)}};

async function usePasskey(register){
 const feedback=register?element('toolStatus'):statusLine;
 const btn=element(register?'passRegister':'passLogin');
 btn.disabled=true;
 try{
  const lib=window.SimpleWebAuthnBrowser;
  if(!lib?.browserSupportsWebAuthn())throw Error('Passkeys are unavailable here. Use your account key.');
  const prefix=register?'register':'authenticate';
  const optionsJSON=await accountRequest({action:prefix+'Options'});
  const response=await lib[register?'startRegistration':'startAuthentication']({optionsJSON});
  await accountRequest({action:prefix+'Finish',response});
  if(register)feedback.textContent='Passkey added. Keep your account key for recovery.';
  else reloadAfterAccountChange();
 }catch(e){feedback.textContent=e.name==='NotAllowedError'?'Passkey request canceled or timed out.':e.message}
 finally{btn.disabled=false}
}
element('passLogin').onclick=()=>usePasskey(false);
element('passRegister').onclick=()=>usePasskey(true);


let descopeComponent;
function setupEmailFlow(prefix, linking) {
 const button=element(prefix+'Start');
 const container=element(prefix+'Flow');
 const feedback=linking?element('toolStatus'):statusLine;
 const back=linking?null:element('emailBack');
 const reset=()=>{
  container.replaceChildren();
  button.disabled=false;
  if(back){
   element('signinMethods').hidden=false;
   back.hidden=true;
  }
 };
 if(back)back.onclick=()=>{
  reset();
  feedback.textContent='';
  button.focus();
 };
 button.onclick=async()=>{
  button.disabled=true;
  feedback.textContent='Loading sign-in…';
  try{
   descopeComponent ??= new Promise((resolve,reject)=>{
    const script=document.createElement('script');
    script.src='/assets/descope.js';
    script.onload=resolve;
    script.onerror=()=>{descopeComponent=undefined;script.remove();reject(Error('Could not load email sign-in. Try again.'))};
    document.head.append(script);
   });
   await descopeComponent;
   const flow=document.createElement('descope-wc');
   flow.setAttribute('project-id','P3MNeHmHFobNYGhOyAwMzq1cbtKO');
   flow.setAttribute('flow-id','sign-up-or-in');
   flow.addEventListener('ready',()=>{
    feedback.textContent='';
    if(back){
     const focusWasInOptions=element('signinMethods').contains(document.activeElement)||document.activeElement===document.body;
     element('signinMethods').hidden=true;
     back.hidden=false;
     if(focusWasInOptions)container.focus();
    }
   });
   flow.addEventListener('error',()=>{
    const started=back&&!back.hidden;
    if(!started)reset();
    feedback.textContent='Email sign-in could not finish. Try again.';
    if(back&&!started)button.focus();
   });
   flow.addEventListener('success',async event=>{
    try{
     const sessionToken=event.detail?.sessionJwt;
     if(!sessionToken)throw Error('Email sign-in returned no session. Try again.');
     await accountRequest({action:linking?'emailLink':'emailLogin',sessionToken,owner:linking?window.saldoAccount.owner:undefined});
     if(linking){
      container.replaceChildren();
      button.disabled=false;
      feedback.textContent='Email linked. You can use it to sign in to this ledger.';
     }else{
      reloadAfterAccountChange();
     }
    }catch(error){
     if(!back)reset();
     feedback.textContent=error.message;
    }
   });
   container.replaceChildren(flow);
  }catch(error){feedback.textContent=error.message;button.disabled=false}
 };
}
setupEmailFlow('email',false);
setupEmailFlow('linkEmail',true);
start();
