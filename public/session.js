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
 if(window.saldoSyncRecovery?.pending())throw Error('Review your unsaved changes before making another save.');
 const before=window.saldoSyncRecovery?read():null;
 setLedgerSync('saving');
 try{
  await writeLedger(data);
  setLedgerSync('synced');
 }catch(error){
  setLedgerSync('failed');
  if(before&&window.saldoSyncRecovery.capture(before,data,error)){
   throw Error('Your changes are saved for review in this tab. Close the editor and choose Review unsaved changes.');
  }
  throw error;
 }
}
async function writeLedger(data){
 const {owner,version,data:before}=window.saldoAccount;
 let requestVersion=version, candidate=data;
 let saved;
 for(let attempt=0;attempt<3;attempt++){
  try{
   saved=await accountRequest({action:'save',owner,version:requestVersion,data:candidate});
   break;
  }catch(error){
   if(error.status!==409||attempt===2)throw error;
   const latest=await accountRequest();
   if(latest.owner!==owner)throw Error('The signed-in account changed. Reload Saldo.');
   const entries=rebaseCaptureEntries(before,latest.data,data);
   if(entries===null){
    throw Object.assign(Error('Your ledger changed. Review the latest transactions before saving again.'),{status:409});
   }
   if(entries===false){
    acceptInboxSnapshot(latest);
    throw Object.assign(Error('A similar iPhone transaction just arrived. Check Activity before adding another copy.'),{status:422});
   }
   candidate={...data,entries};
   if(latest.data.trackingInbox===undefined)delete candidate.trackingInbox;
   else candidate.trackingInbox=latest.data.trackingInbox;
   requestVersion=latest.version;
  }
 }
 if(candidate.trackingInbox===undefined)delete data.trackingInbox;
 else data.trackingInbox=candidate.trackingInbox;
 data.entries=candidate.entries;
 if(Array.isArray(saved.activityHistory))data.activityHistory=saved.activityHistory;
 window.saldoAccount={owner,version:saved.version,data};
}

function rebaseCaptureEntries(before,latest,data){
 const {entries:previousEntries,trackingInbox:previousInbox,activityHistory:previousHistory,...previousSettings}=before;
 const {entries:latestEntries,trackingInbox:latestInbox,activityHistory:latestHistory,...latestSettings}=latest||{};
 const equal=(left,right)=>JSON.stringify(left)===JSON.stringify(right);
 if(!Array.isArray(latestEntries)||!equal(previousSettings,latestSettings))return null;
 // Inbox-only changes leave the existing save safe to retry.
 if(equal(previousEntries,latestEntries))return data.entries;
 // A posted iPhone alert adds a transaction. Only merge it with a local
 // addition if all existing transactions still match on both sides.
 if(previousEntries.some(entry=>!entry.id))return null;
 const ids=new Set(previousEntries.map(entry=>entry.id));
 const local=data.entries.filter(entry=>!ids.has(entry.id));
 if(local.length!==1||!equal(previousEntries,data.entries.filter(entry=>ids.has(entry.id)))||
  !equal(previousEntries,latestEntries.filter(entry=>ids.has(entry.id))))return null;
 const incoming=latestEntries.filter(entry=>!ids.has(entry.id));
 if(!incoming.length||incoming.some(entry=>!entry.id||entry.id===local[0].id||entry.source!=='iphone-alert'))return null;
 const newEntry=local[0];
 if(!data.accounts.some(account=>account.id===newEntry.account&&!account.archived))return null;
 const affected=new Set(incoming.map(entry=>entry.account));
 if(data.accounts.some(account=>affected.has(account.id)&&account.archived)||
  [...affected].some(id=>!data.accounts.some(account=>account.id===id)))return null;
 const merchant=value=>String(value||'').normalize('NFKC').trim().toLowerCase().replace(/\s+/g,' ');
 if(incoming.some(entry=>entry.account===newEntry.account&&(
  sameReference(entry.reference,newEntry.reference)||
  entry.date===newEntry.date&&entry.amount===newEntry.amount&&merchant(entry.description)===merchant(newEntry.description)
 )))return false;
 return [...incoming,...data.entries];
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
  for(const name of ['app','features','upgrades','account-experience','transaction-experience','planning-experience','tracking-experience','inbox-experience','gcash-import','ledger-enhancements','sync-recovery']){
   await loadLedgerScript(name);
  }
  showPage('ledger');
  setLedgerSync('synced');
 }catch(err){
  if(err.status===401){showPage('sign-in');return}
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
element('logout').onclick=async()=>{try{await accountRequest({action:'logout'});reloadAfterAccountChange()}catch(e){alert(e.message)}};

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
