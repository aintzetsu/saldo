'use strict';

(() => {
 const owner=window.saldoAccount.owner;
 const key='saldo-sync-recovery-'+owner;
 const trigger=$('reviewUnsaved');
 const editorTrigger=$('reviewEditorUnsaved');
 const excluded=new Set(['entries','trackingInbox','activityHistory']);
 const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 const byId=entries=>new Map(entries.map((entry,index)=>[entry.id??'legacy-'+index,entry]));
 const defaults={checks:{},subs:[],ignored:[],dismissed:[]};
 const fieldValue=(data,name)=>Object.hasOwn(data,name)?data[name]:Object.hasOwn(defaults,name)?defaults[name]:undefined;
 const recovery=document.createElement('dialog');
 recovery.setAttribute('aria-labelledby','recoveryTitle');
 document.body.append(recovery);

 let pending;
 try{pending=JSON.parse(sessionStorage.getItem(key))}catch{}
 if(!Array.isArray(pending?.transactions)||!Array.isArray(pending?.fields))pending=null;

 function remember(value){
  pending=value;
  try{
   if(value)sessionStorage.setItem(key,JSON.stringify(value));
   else sessionStorage.removeItem(key);
  }catch{}
  trigger.hidden=editorTrigger.hidden=!value;
 }

 function capture(before,next,error){
  if(error.status&&error.status!==409&&error.status<500)return false;
  const oldEntries=byId(before.entries), newEntries=byId(next.entries);
  const transactions=[...new Set([...newEntries.keys(),...oldEntries.keys()])].flatMap(id=>{
   const old=oldEntries.get(id)??null, updated=newEntries.get(id)??null;
   return equal(old,updated)?[]:[{id,old,updated}];
  });
  const fields=[...new Set([...Object.keys(before),...Object.keys(next)])].filter(name=>!excluded.has(name)).flatMap(name=>{
   return equal(before[name],next[name])?[]:[{name,old:before[name],updated:next[name]}];
  });
  if(!transactions.length&&!fields.length)return false;
  remember({transactions,fields});
  return true;
 }

 function describe(entry){
  if(!entry)return '<p class="card-note">No transaction</p>';
  const account=id=>db.accounts.find(item=>item.id===id)?.name||'Unknown account';
  const accountText=account(entry.account)+(entry.to?' → '+account(entry.to):'');
  const details=[accountText,entry.date,entry.category,money(entry.amount),entry.reference,
   entry.tags?.join(', '),entry.splits?.map(split=>split.category+' '+money(split.amount)).join(', '),
   entry.link?'Matched transfer':'',entry.refundOf?'Refund':''].filter(Boolean);
  return '<strong>'+escapeText(entry.description)+'</strong><p class="card-note">'+escapeText(details.join(' · '))+'</p>';
 }

 const fieldLabels={accounts:'Accounts',trackingRules:'Category rules',quickExpenseAccount:'Quick Expense account',
  checks:'Balance checks',reconciliations:'Statement reconciliations',plannedBills:'Bills',subs:'Subscriptions',
  safeSpend:'Safe to Spend',paydayPlan:'Payday plan',categoryBudgets:'Category budgets',savingsGoals:'Savings goals',
  merchantAliases:'Merchant aliases',monthClose:'Month-end checklist'};

 async function latestLedger(){
  const latest=await accountRequest();
  if(latest.owner!==owner||!Array.isArray(latest.data?.entries))throw Error('The signed-in account changed. Reload Saldo.');
  return latest;
 }

 function finish(snapshot){
  const form=$('entryEditor');
  const fromEditor=form.open&&editorTrigger.dataset.reviewing==='true';
  let editorResolved=false;
  for(const change of pending.transactions){
   if(!change.old&&change.updated&&window.saldoEnhancements?.clearMatchingDraft(change.updated)){
    if(!editId)editorResolved=true;
   }else if(editId===change.id)editorResolved=true;
  }
  remember(null);
  acceptInboxSnapshot(snapshot);
  recovery.close();
  if(fromEditor){
   $('error').textContent='';
   if(editorResolved)form.close();
  }
 }

 function draw(latest){
  const entries=byId(latest.data.entries);
  const conflicts=pending.transactions.flatMap(change=>{
   const synced=entries.get(change.id)??null;
   if(!equal(synced,change.old)&&!equal(synced,change.updated))return [{id:change.id,change,synced}];
   if(!synced&&!change.old&&change.updated){
    const similar=latest.data.entries.find(entry=>matchesNewEntry(change.updated,entry));
    if(similar)return [{id:change.id,change,synced:similar,duplicate:true}];
   }
   return [];
  });
  const conflictingIds=new Set(conflicts.map(item=>item.id));
  const fieldConflicts=pending.fields.filter(change=>!equal(fieldValue(latest.data,change.name),change.old)&&!equal(fieldValue(latest.data,change.name),change.updated));
  recovery.innerHTML='<form><div class="heading"><h3 id="recoveryTitle">Review unsaved changes</h3>'+
   '<button type="button" id="recoveryClose" class="light" aria-label="Close">×</button></div>'+
   '<p class="card-note">Compare edits from this tab with the synced ledger. Changes to other transactions stay in place.</p>'+
   '<p>'+pending.transactions.length+' transaction '+(pending.transactions.length===1?'change':'changes')+
   ' · '+pending.fields.length+' other ledger '+(pending.fields.length===1?'change':'changes')+'</p>'+
   pending.transactions.filter(change=>!conflictingIds.has(change.id)).map(change=>
    '<div class="sync-versions"><small>'+(equal(entries.get(change.id)??null,change.updated)?'Already synced':
     change.updated?(change.old?'Edit transaction':'Add transaction'):'Remove transaction')+'</small>'+
    describe(change.updated||change.old)+'</div>').join('')+
   conflicts.map(({change,synced,duplicate},index)=>'<fieldset class="sync-versions"><legend>'+escapeText(change.updated?.description||change.old?.description||'Transaction')+'</legend>'+
    (duplicate?'<p class="card-note">A similar transaction already exists in Activity.</p>':'')+
    '<label class="check-control"><input type="radio" name="choice'+index+'" value="synced" required>'+(duplicate?'Keep existing transaction':'Keep synced version')+'</label>'+
    describe(synced)+
    '<label class="check-control"><input type="radio" name="choice'+index+'" value="local" required>'+(duplicate?'Save as a separate transaction':'Use my unsaved version')+'</label>'+
    describe(change.updated)+'</fieldset>').join('')+
   fieldConflicts.map((change,index)=>'<fieldset class="sync-versions"><legend>'+escapeText(fieldLabels[change.name]||'Ledger settings')+'</legend>'+
    '<p class="card-note">These settings also changed on another device.</p>'+
    '<label class="check-control"><input type="radio" name="field'+index+'" value="synced" required>Keep synced settings</label>'+
    '<label class="check-control"><input type="radio" name="field'+index+'" value="local" required>Use my unsaved settings</label></fieldset>').join('')+
   '<p id="recoveryError" role="alert"></p><div class="actions"><button>Apply reviewed changes</button>'+
   '<button type="button" id="discardRecovery" class="light">Discard my unsaved changes</button></div></form>';
  $('recoveryClose').onclick=()=>recovery.close();
  $('discardRecovery').onclick=async()=>{
   if(!confirm('Discard the unsaved changes from this tab?'))return;
   try{
    const current=await latestLedger();
    finish(current);
   }catch(error){
    $('recoveryError').textContent=error.message;
   }
  };
  recovery.querySelector('form').onsubmit=async event=>{
   event.preventDefault();
   const form=event.currentTarget, button=event.submitter;
   const choices=new FormData(form);
   const selected=new Map(conflicts.map((item,index)=>[item.id,choices.get('choice'+index)]));
   const chosenFields=new Map(fieldConflicts.map((item,index)=>[item.name,choices.get('field'+index)]));
   button.disabled=true;
   $('discardRecovery').disabled=true;
   try{
    await withLedgerLock(async()=>{
     const current=await latestLedger();
     if(current.version!==latest.version){
      draw(current);
      $('recoveryError').textContent='The ledger changed while you reviewed it. Check the updated versions.';
      return;
     }
     const data=structuredClone(current.data);
     for(const change of pending.fields){
      if(chosenFields.get(change.name)==='synced')continue;
      if(change.updated===undefined)delete data[change.name];
      else Object.defineProperty(data,change.name,{value:change.updated,enumerable:true,writable:true,configurable:true});
     }
     const affected=new Set();
     const next=byId(data.entries);
     const additions=[];
     for(const change of pending.transactions){
      if(selected.get(change.id)==='synced')continue;
      affected.add(change.id);
      if(change.updated){
       if(!change.old&&!next.has(change.id)&&[change.updated.account,change.updated.to].filter(Boolean).some(
        id=>!data.accounts.some(account=>account.id===id&&!account.archived)))throw Error('This new transaction uses an account that is no longer active.');
       if(!next.has(change.id))additions.push(change.updated);
       next.set(change.id,change.updated);
      }else next.delete(change.id);
     }
     data.entries=[...additions,...[...entries.keys()].flatMap(id=>next.has(id)?[next.get(id)]:[])];
     const accounts=new Set(data.accounts.map(account=>account.id));
     for(const [id,entry] of next){
      if(affected.has(id)&&(!accounts.has(entry.account)||entry.to&&!accounts.has(entry.to)))throw Error('A selected transaction uses an account that was removed.');
      if(entry.link&&(affected.has(id)||affected.has(entry.link))&&next.get(entry.link)?.link!==id){
       throw Error('Choose consistent versions for both sides of the matched transfer.');
      }
      if(entry.refundOf&&(affected.has(id)||affected.has(entry.refundOf))&&!next.has(entry.refundOf)){
       throw Error('A selected refund needs its original expense.');
      }
     }
     let version=current.version;
     if(!equal(data,current.data)){
      const saved=await accountRequest({action:'save',owner,version,data});
      version=saved.version;
      if(Array.isArray(saved.activityHistory))data.activityHistory=saved.activityHistory;
     }
     finish({owner,version,data});
    });
   }catch(error){
    if(error.status===409){
     try{draw(await latestLedger())}catch{}
    }
    $('recoveryError').textContent=error.message;
   }finally{
    button.disabled=false;
    $('discardRecovery').disabled=false;
   }
  };
 }

 async function openReview(event){
  const button=event.currentTarget;
  if(!pending||recovery.open)return;
  button.disabled=true;
  editorTrigger.dataset.reviewing=String(button===editorTrigger);
  try{
   draw(await latestLedger());
   recovery.showModal();
  }catch(error){
   $(button===editorTrigger?'error':'ledgerSyncStatus').textContent=error.message+' Your unsaved changes are still here.';
  }finally{button.disabled=false}
 }
 trigger.onclick=editorTrigger.onclick=openReview;
 trigger.hidden=editorTrigger.hidden=!pending;
 window.saldoSyncRecovery={capture,pending:()=>Boolean(pending)};
})();
