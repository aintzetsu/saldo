'use strict';

(() => {
 const host=$('activityInbox');
 if(!host)return;

 host.innerHTML='<details id="inboxPanel">'+
  '<summary class="inbox-summary"><span id="inboxTitle"><svg class="ui-icon inbox" aria-hidden="true"><use href="#i-inbox"/></svg>Activity Inbox</span><span id="inboxDraftCount" class="card-note"></span></summary>'+
  '<div class="inbox-panel-body">'+
  '<div class="actions inbox-source-actions"><button type="button" class="light" id="inboxRefresh">Refresh inbox</button>'+
  '<button type="button" class="light" id="inboxSettings">iPhone capture</button></div>'+
  '<details id="captureHealth" hidden><summary>Capture health</summary><div id="captureHealthRows"></div></details>'+
  '<p class="card-note" id="inboxNotice" role="status"></p>'+
  '<div id="inboxPending"></div>'+
  '<details id="inboxHistory" hidden><summary>Recently reviewed</summary><div id="inboxReviewed"></div></details>'+
  '</div></details>';

 const editor=document.createElement('dialog');
 editor.setAttribute('aria-labelledby','inboxEditorTitle');
 editor.innerHTML='<form><div class="heading"><h3 id="inboxEditorTitle"></h3>'+
  '<button type="button" class="light" id="inboxEditorClose" aria-label="Close">×</button></div>'+
  '<div id="inboxEditorFields"></div><p id="inboxEditorError" role="alert"></p>'+
  '<div class="actions" id="inboxEditorActions"></div></form>';
 document.body.append(editor);

 const editorForm=editor.querySelector('form');
 const notice=$('inboxNotice');
 const reasons={
  pending:'Needs review',
  saved:'Saved',
  dismissed:'Dismissed',
  matched:'Matched'
 };
 const snapshot=()=>db.trackingInbox||{};
 const captureSources=()=>{
  const {sources,source}=snapshot();
  return Array.isArray(sources)?sources:source?[{...source,id:'legacy'}]:[];
 };
 const itemRows=()=>Array.isArray(snapshot().items)?snapshot().items:[];
 const activeAccounts=()=>db.accounts.filter(account=>!account.archived);
 const accountName=id=>db.accounts.find(account=>account.id===id)?.name||'Unassigned account';
 const hasMoney=value=>Number.isSafeInteger(value)&&value!==0;
 const showAmount=value=>hasMoney(value)?money(value):'Amount needed';
 const showDate=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)?value:'Date needed';
 const selectedDrafts=new Set();
 let bulkReview=false;
 let busy=false;
 let refreshing=false;

 function inboxError(error){
  return error?.message||'The inbox request failed.';
 }

 async function request(action,fields={}){
  return withLedgerLock(async()=>{
   const body=action?{action,...fields,version:window.saldoAccount.version}:undefined;
   if(action&&action!=='inboxTest')setLedgerSync('saving');
   try{
    const response=await inboxRequest(body);
    acceptInboxSnapshot(response);
    return response;
   }catch(error){
    if(action==='inboxConfigure'&&(error.status===409||error.status===404)){
     try{acceptInboxSnapshot(await inboxRequest())}catch{}
    }
    if(action&&action!=='inboxTest')setLedgerSync('failed');
    throw error;
   }
  });
 }

 function setBusy(value){
  busy=value;
  $('inboxEditorFields').inert=value;
  $('inboxEditorClose').disabled=value;
  for(const button of $('inboxEditorActions').querySelectorAll('button'))button.disabled=value;
  $('inboxRefresh').disabled=value||refreshing;
  $('inboxSettings').disabled=value;
 }

 function closeEditor(){
  if(!busy)editor.close();
 }
 $('inboxEditorClose').onclick=closeEditor;
 editor.addEventListener('cancel',event=>{if(busy)event.preventDefault()});
 editor.addEventListener('close',()=>{
  editorForm.onsubmit=null;
  $('inboxEditorFields').replaceChildren();
  $('inboxEditorActions').replaceChildren();
  $('inboxEditorError').textContent='';
 });

 function showEditor(title,contents,actions,submit){
  $('inboxEditorTitle').textContent=title;
  $('inboxEditorTitle').ontouchstart=$('inboxEditorTitle').ontouchend=null;
  $('inboxEditorFields').oninput=null;
  $('inboxEditorFields').innerHTML=contents;
  $('inboxEditorActions').innerHTML=actions;
  $('inboxEditorError').textContent='';
  editorForm.onsubmit=event=>{event.preventDefault();if(!busy)submit?.()};
  if(!editor.open)editor.showModal();
 }

 async function submitEditor(action,fields,success,onSuccess){
  setBusy(true);
  try{
   const response=await request(action,fields);
   notice.textContent=success;
   setBusy(false);
   if(onSuccess)onSuccess(response);
   else editor.close();
  }catch(error){
   $('inboxEditorError').textContent=inboxError(error);
  }finally{
   setBusy(false);
  }
 }

 function row(item,pending,selectable=false){
  const line=[showDate(item.date),accountName(item.accountId),showAmount(item.amount),item.fee?'Stated fee '+showAmount(item.fee):''].filter(Boolean).join(' · ');
  return '<div class="row inbox-item">'+
   (selectable?'<label class="check-control"><input type="checkbox" data-select-draft="'+escapeText(item.id)+'" aria-label="Select '+escapeText(item.description)+'"'+(selectedDrafts.has(item.id)?' checked':'')+'></label>':'')+
   '<span>'+escapeText(item.description||'Transaction alert')+'<em>'+escapeText(line)+'</em>'+
   (item.reason&&pending?'<em>'+escapeText(item.reason)+'</em>':'')+'</span>'+
   (pending?'<button type="button" class="light" data-inbox-review="'+escapeText(item.id)+'">Review</button>':
    '<small>'+escapeText(reasons[item.status]||'Reviewed')+'</small>')+'</div>';
 }

 function renderInbox(){
  const sources=captureSources();
  const items=itemRows();
  const pending=items.filter(item=>item.status==='pending');
  const recent=items.filter(item=>item.status!=='pending').slice(0,8);
  const pendingIds=new Set(pending.map(item=>item.id));
  for(const id of selectedDrafts)if(!pendingIds.has(id))selectedDrafts.delete(id);
  if(!pending.length)bulkReview=false;
  const draftCount=$('inboxDraftCount');
  draftCount.textContent=pending.length?pending.length+' to review':'No drafts';
  draftCount.classList.toggle('inbox-has-drafts',pending.length>0);
  $('inboxPending').innerHTML=pending.length
   ?'<div class="actions inbox-batch-actions"><button type="button" class="light" id="inboxToggleBulk" aria-expanded="'+bulkReview+'" aria-controls="inboxBatchToolbar">'+
    (bulkReview?'Done selecting':'Select drafts')+'</button>'+
    '<div class="actions" id="inboxBatchToolbar"'+(bulkReview?'':' hidden')+'><button type="button" class="light" id="inboxSelect">'+
    (selectedDrafts.size?'Clear selection':'Select up to 100')+'</button>'+
    '<button type="button" class="light" id="inboxBatch"'+(selectedDrafts.size?'':' disabled')+'>Review selected ('+selectedDrafts.size+')</button></div></div>'+
    pending.map(item=>row(item,true,bulkReview)).join('')
   :hint('New alerts and imported drafts appear here.');
  $('inboxHistory').hidden=!recent.length;
  $('inboxReviewed').innerHTML=recent.map(item=>row(item,false)).join('');
  $('captureHealth').hidden=!sources.length;
  const healthNames={saved:'Saved',pending:'Needs review',duplicate:'Duplicate',rejected:'Rejected',matched:'Transfer matched'};
  $('captureHealthRows').innerHTML=sources.map((source,index)=>'<div class="row"><span>'+escapeText(source.label)+
   '<em>'+escapeText(accountName(source.accountId)+' · '+(source.health?
    (healthNames[source.health.status]||'Received')+' · '+new Date(source.health.at).toLocaleString('en-PH',{timeZone:'Asia/Manila'}):
    'Waiting for first alert'))+'</em></span><button type="button" class="light" data-test-capture="'+index+'">Test capture</button></div>').join('');
 }

 function showKey(key,sender,replaced){
  showEditor(replaced?'Update iPhone Shortcuts':'Connect iPhone Shortcuts',
   '<p>Copy the Authorization value now. Saldo shows it once.</p>'+
   (replaced?'<p class="card-note">In your existing automation, open <strong>Get Contents of URL</strong> and replace its <strong>Authorization</strong> header. If you changed the sender label, update the JSON sender value too.</p>':'')+
   '<div class="actions"><button type="button" id="copyInboxAuth">Copy Authorization value</button></div>'+
   '<label id="inboxAuthorizationManual" hidden>Authorization value<input id="inboxCaptureAuthorization" type="text" readonly autocomplete="off" autocapitalize="none" spellcheck="false"></label>'+
   '<details><summary>Shortcut setup and manual copy</summary>'+
   '<label>Capture key<input id="inboxCaptureKey" type="text" readonly autocomplete="off" autocapitalize="none" spellcheck="false"></label>'+
   '<label>Endpoint<input id="inboxCaptureEndpoint" type="url" readonly></label>'+
   '<ol><li>In Shortcuts, create a <strong>Notification</strong> automation if available and select the bank app. For alerts delivered by text or mail, use <strong>Message</strong> or <strong>Email</strong> and filter by sender.</li>'+
   '<li>Filter for the wording of a completed payment. Use <strong>Run Immediately</strong> if available. Skip verification codes and alerts with no transaction text.</li>'+
   '<li>Add <strong>Get Contents of URL</strong> with the endpoint above. Choose <strong>POST</strong>.</li>'+
   '<li>Add an <strong>Authorization</strong> header. Enter <strong>Bearer</strong>, a space, and the capture key.</li>'+
   '<li>Choose a <strong>JSON</strong> request body. Set <strong>action</strong> to <strong>inboxCapture</strong> and <strong>text</strong> to the transaction message from the automation input.'+
   (sender?' Set <strong>sender</strong> to <strong>'+escapeText(sender)+'</strong> after selecting and filtering the matching app or sender.':'')+'</li>'+
   '<li>For a dry run from Shortcuts, add a Boolean JSON field named <strong>test</strong> set to true. Run a sample, then remove that field to start collecting drafts.</li>'+
   '<li>Open Saldo and refresh the Activity Inbox after your first real alert.</li></ol>'+
   '<p class="card-note">Keep the key in your personal shortcut. If the bank app does not provide transaction text, try an SMS or email trigger. You can also share receipt text manually.</p>'+
   '<div class="actions"><button type="button" class="light" id="copyInboxKey">Copy capture key</button>'+
   '<button type="button" class="light" id="copyInboxEndpoint">Copy endpoint</button></div></details>',
   '<button type="button" class="light" id="finishInboxKey">Done</button>');
  const field=$('inboxCaptureKey'),endpoint=$('inboxCaptureEndpoint'),authorization=$('inboxCaptureAuthorization');
  field.value=key;
  authorization.value='Bearer '+key;
  endpoint.value=new URL('/api/account',location.origin).href;
  const copy=async(input,message,manualLabel)=>{
   try{
    await navigator.clipboard.writeText(input.value);
    $('inboxEditorError').textContent=message;
   }catch{
    if(manualLabel)manualLabel.hidden=false;
    input.focus();
    input.select();
    $('inboxEditorError').textContent='Touch and hold the selected value, then choose Copy.';
   }
  };
  $('copyInboxKey').onclick=()=>copy(field,'Capture key copied.');
  $('copyInboxAuth').onclick=()=>copy(authorization,'Authorization value copied.',$('inboxAuthorizationManual'));
  $('copyInboxEndpoint').onclick=()=>copy(endpoint,'Endpoint copied.');
  $('finishInboxKey').onclick=showSources;
  editor.scrollTop=0;
  $('copyInboxAuth').focus({preventScroll:true});
 }

 function confirmRevoke(source){
  showEditor('Revoke iPhone capture',
   '<p>The current Shortcut key will stop accepting alerts. Existing drafts remain in the inbox.</p>',
   '<button type="submit">Revoke capture key</button><button type="button" class="light" id="cancelInboxRevoke">Cancel</button>',
   ()=>submitEditor('inboxRevoke',{sourceId:source.id},'iPhone capture key revoked.',showSources));
  $('cancelInboxRevoke').onclick=()=>showSetup(source);
 }

 function showSources(){
  const sources=captureSources();
  showEditor('iPhone capture',
   '<ol class="inbox-instructions"><li>Add a bank source and link its Saldo account.</li><li>Copy the key and set up the matching Shortcuts trigger.</li><li>Test capture, then check the first real alert in the Inbox.</li></ol>'+
   (sources.length?sources.map((source,index)=>
    '<div class="row inbox-item"><span>'+escapeText(source.label)+'<em>'+
    escapeText(accountName(source.accountId)+' · '+(source.autoSave?'Auto-save enabled':'Review alerts'))+
    '</em></span><div class="actions"><button type="button" class="light" data-source-test="'+index+'">Test capture</button>'+
    '<button type="button" class="light" data-source-index="'+index+'">Edit</button></div></div>').join(''):
    hint('No capture sources connected.')),
   '<button type="button" id="addCaptureSource">Add capture source</button>');
  $('addCaptureSource').onclick=()=>showSetup(null);
  $('inboxEditorFields').querySelectorAll('[data-source-index]').forEach(button=>{
   button.onclick=()=>showSetup(sources[Number(button.dataset.sourceIndex)]);
  });
  $('inboxEditorFields').querySelectorAll('[data-source-test]').forEach(button=>{
   button.onclick=()=>testCapture(sources[Number(button.dataset.sourceTest)]);
  });
 }

 function showSetup(source){
  const accounts=activeAccounts();
  if(!accounts.length){
   showEditor('iPhone capture',hint('Add an active account before connecting iPhone alerts.'),
    (source?'<button type="button" class="light" id="inboxNoAccountsRevoke">Revoke key</button>':'')+
    '<button type="button" id="inboxNoAccountsDone">Back</button>');
   if(source)$('inboxNoAccountsRevoke').onclick=()=>confirmRevoke(source);
   $('inboxNoAccountsDone').onclick=showSources;
   return;
  }
  const configured=Boolean(source);
  showEditor('iPhone capture',
   '<p>Choose where transactions from this bank or wallet should go.</p>'+
   '<label>Source name<input id="inboxSourceLabel" maxlength="80" list="captureSourceNames" placeholder="e.g. GCash" required></label>'+
   '<datalist id="captureSourceNames"><option value="GCash"><option value="MariBank"><option value="UnionBank"></datalist>'+
   '<label>Alert format'+select('captureProvider',[['generic','Other bank or wallet'],['gcash','GCash'],['maribank','MariBank'],['unionbank','UnionBank']])+'</label>'+
   '<label>Account'+select('inboxSourceAccount',accounts.map(account=>[account.id,account.name]))+'</label>'+
   '<label>App or sender label<input id="inboxSourceSender" type="text" maxlength="100" placeholder="Label used in the shortcut" autocomplete="off"></label>'+
   '<label class="check-control"><input type="checkbox" id="inboxSourceAuto">Auto-save clear matches from this source</label>'+
   '<p class="card-note">Auto-save requires the expected sender. Unclear alerts and possible duplicates wait for review. Enable automatic transfer matching separately in Settings.</p>'+
   (configured?'<p class="card-note">Replacing the key or changing the linked account means updating the key in Shortcuts.</p>':''),
   '<button type="submit">'+(configured?'Save capture settings':'Create capture key')+'</button>'+
   (configured?'<button type="button" class="light" id="inboxRotateKey">Replace key</button>'+
    '<button type="button" class="light" id="inboxRevokeKey">Revoke key</button>':'')+
   '<button type="button" class="light" id="backToCaptureSources">Back</button>',
   ()=>configure(false));
  const label=$('inboxSourceLabel'),account=$('inboxSourceAccount'),auto=$('inboxSourceAuto'),sender=$('inboxSourceSender');
  label.value=source?.label||'';
  $('captureProvider').value=source?.provider||'generic';
  label.onchange=()=>{
   const name=label.value.trim().toLowerCase();
   if(!source&&['gcash','maribank','unionbank'].includes(name))$('captureProvider').value=name;
  };
  sender.value=source?.sender||'';
  if(accounts.some(item=>item.id===source?.accountId))account.value=source.accountId;
  else if(source)account.selectedIndex=-1;
  account.required=true;
  auto.checked=Boolean(source?.autoSave);
  auto.onchange=()=>{sender.required=auto.checked};
  auto.onchange();
  function configure(rotate){
   if(busy||!editorForm.reportValidity())return;
   if(!label.value.trim()){
    $('inboxEditorError').textContent='Enter a source name.';
    label.focus();
    return;
   }
   if(auto.checked&&!sender.value.trim()){
    $('inboxEditorError').textContent='Enter the exact sender for auto-save.';
    sender.focus();
    return;
   }
   const senderLabel=sender.value.trim();
   submitEditor('inboxConfigure',{sourceId:source?.id??null,expectedRevision:source?.configRevision??null,
    label:label.value.trim(),accountId:account.value,sender:senderLabel,autoSave:auto.checked,provider:$('captureProvider').value,rotate},
    'iPhone capture settings saved.',response=>{
     if(response.captureKey)showKey(response.captureKey,senderLabel,configured);
     else showSources();
    });
  }
  if(configured){
   $('inboxRotateKey').onclick=()=>configure(true);
   $('inboxRevokeKey').onclick=()=>confirmRevoke(source);
  }
  $('backToCaptureSources').onclick=showSources;
 }

 function showReview(item){
  const accounts=activeAccounts();
  const pending=itemRows().filter(draft=>draft.status==='pending');
  const index=pending.findIndex(draft=>draft.id===item.id);
  const continueReview=()=>{
   const remaining=itemRows().filter(draft=>draft.status==='pending');
   const next=remaining[index]||remaining.at(-1);
   if(next)showReview(next);
   else editor.close();
  };
  if(!accounts.length){
   showEditor('Review transaction draft',hint('Add an active account before saving drafts.'),
    '<button type="button" class="light" id="inboxDismissDraft">Dismiss draft</button>');
   $('inboxDismissDraft').onclick=()=>submitEditor('inboxReview',{id:item.id,decision:'dismiss'},'Draft dismissed.',continueReview);
   return;
  }
  const matchId=item.duplicateOf||item.transferOf;
  const possibleMatches=item.transferPending?itemRows():db.entries;
  const candidate=matchId&&possibleMatches.find(entry=>entry.id===matchId);
  const matchLabel=item.duplicateOf?'Use existing transaction':'Match transfer';
  const needsConfirmation=Boolean(matchId);
  showEditor('Review transaction draft',
   (item.reason?'<p class="card-note">'+escapeText(item.reason)+'</p>':'')+
   (candidate?'<p class="card-note"><strong>Suggested match</strong> '+escapeText([candidate.description,accountName(candidate.account),showDate(candidate.date),showAmount(candidate.amount)].join(' · '))+'</p>':'')+
   '<label>Account'+select('inboxReviewAccount',accounts.map(account=>[account.id,account.name]))+'</label>'+
   '<label>Description (optional)<input id="inboxReviewDescription" maxlength="140"></label>'+
   '<label>Date<input id="inboxReviewDate" type="date" required></label>'+
   '<label>Amount in PHP<input id="inboxReviewAmount" type="number" step=".01" inputmode="decimal" required></label>'+
   '<p class="card-note">Use a negative amount for money out and a positive amount for money in.</p>'+
   '<label>Reference<input id="inboxReviewReference" maxlength="100"></label>'+
   '<label>Category<input id="inboxReviewCategory" maxlength="60"></label>'+
   '<label class="check-control" id="inboxRememberLabel" hidden><input id="inboxRememberCategory" type="checkbox">Use this category for future expenses with the same description</label>'+
   (needsConfirmation?'<label class="check-control"><input type="checkbox" id="inboxSaveSeparate">Save separately from the suggested match</label>':''),
   '<button type="submit">Save transaction</button>'+
   (matchId?'<button type="button" class="light" id="inboxMatchDraft">'+matchLabel+'</button>':'')+
   '<button type="button" class="light" id="inboxDismissDraft">Dismiss draft</button>'+
   '<button type="button" class="light" id="previousDraft"'+(index>0?'':' disabled')+'>Previous draft</button>'+
   '<button type="button" class="light" id="nextDraft"'+(index+1<pending.length?'':' disabled')+'>Next draft</button>',
   ()=>review('save'));
  if(accounts.some(account=>account.id===item.accountId))$('inboxReviewAccount').value=item.accountId;
  $('inboxReviewDescription').value=item.description||'';
  $('inboxReviewDate').value=item.date||'';
  $('inboxReviewAmount').value=hasMoney(item.amount)?String(item.amount/100):'';
  $('inboxReviewReference').value=item.reference||'';
  $('inboxReviewCategory').value=item.category||'';
  window.saldoTracking?.categoryDropdown($('inboxReviewCategory'));
  const fields=$('inboxEditorFields');
  const refreshRemember=()=>{
   const category=$('inboxReviewCategory').value.trim();
   const description=$('inboxReviewDescription').value.trim();
   const offered=Number($('inboxReviewAmount').value)<0&&description&&description.length<=100&&
    category&&category.toLowerCase()!==(item.category||'Other').trim().toLowerCase();
   $('inboxRememberLabel').hidden=!offered;
   if(!offered)$('inboxRememberCategory').checked=false;
  };
  fields.oninput=refreshRemember;
  refreshRemember();
  const initial=()=>[...fields.querySelectorAll('input,select')].map(field=>field.type==='checkbox'?field.checked:field.value).join('\n');
  const original=initial();
  function move(direction){
   const next=pending[index+direction];
   if(!busy&&next&&(initial()===original||confirm('Discard unsaved draft edits?')))showReview(next);
  }
  $('previousDraft').onclick=()=>move(-1);
  $('nextDraft').onclick=()=>move(1);
  const title=$('inboxEditorTitle');
  let startX,startY;
  title.ontouchstart=event=>{startX=event.touches[0].clientX;startY=event.touches[0].clientY};
  title.ontouchend=event=>{
   const end=event.changedTouches[0], dx=end.clientX-startX;
   if(Math.abs(dx)>60&&Math.abs(end.clientY-startY)<35)move(dx<0?1:-1);
  };
  $('inboxDismissDraft').onclick=()=>submitEditor('inboxReview',{id:item.id,decision:'dismiss'},'Draft dismissed.',continueReview);
  if(matchId)$('inboxMatchDraft').onclick=()=>review('match');

  function review(decision){
   if(busy||!editorForm.reportValidity())return;
   if(decision==='save'&&needsConfirmation&&!$('inboxSaveSeparate').checked){
    $('inboxEditorError').textContent='Choose the suggested match or confirm this should be saved separately.';
    return;
   }
   let amount;
   try{
    amount=cents($('inboxReviewAmount').value);
    if(!amount)throw Error('Enter a nonzero amount.');
   }catch(error){
    $('inboxEditorError').textContent=error.message;
    return;
   }
   submitEditor('inboxReview',{
    id:item.id,decision,
    accountId:$('inboxReviewAccount').value,
    description:$('inboxReviewDescription').value.trim()||$('inboxReviewCategory').value.trim()||(amount<0?'Expense':'Income'),
    date:$('inboxReviewDate').value,
    amount,
    reference:$('inboxReviewReference').value.trim(),
    category:$('inboxReviewCategory').value.trim()||'Other',
    rememberCategory:decision==='save'&&$('inboxRememberCategory').checked,
    allowPossibleDuplicate:Boolean($('inboxSaveSeparate')?.checked)
   },decision==='match'?(item.duplicateOf?'Linked to the existing transaction.':'Transfer matched.'):'Transaction saved.',continueReview);
  }
 }

 $('inboxPending').onclick=event=>{
  if(event.target.closest('#inboxToggleBulk')){
   bulkReview=!bulkReview;
   if(!bulkReview)selectedDrafts.clear();
   renderInbox();
   $('inboxToggleBulk').focus();
   return;
  }
  if(event.target.closest('#inboxSelect')){
   if(selectedDrafts.size)selectedDrafts.clear();
   else for(const draft of itemRows().filter(item=>item.status==='pending').slice(0,100))selectedDrafts.add(draft.id);
   renderInbox();
   $('inboxSelect').focus();
   return;
  }
  if(event.target.closest('#inboxBatch')&&selectedDrafts.size){
   showEditor('Review selected drafts',
    '<p>'+selectedDrafts.size+' drafts selected.</p>'+
    label('Action',select('batchDecision',[['category','Set category'],['dismiss','Dismiss drafts']]))+
    '<div id="batchCategoryFields">'+label('Category','<input id="batchCategory" maxlength="60" required>')+'</div>',
    '<button type="submit">Apply to selected drafts</button>',
    ()=>submitEditor('inboxBatch',{ids:[...selectedDrafts],decision:$('batchDecision').value,category:$('batchCategory').value},
     'Selected drafts updated.',()=>{bulkReview=false;selectedDrafts.clear();editor.close();renderInbox()}));
   window.saldoTracking?.categoryDropdown($('batchCategory'),{eligible:()=>$('batchDecision').value==='category'});
   $('batchDecision').onchange=()=>{
    $('batchCategoryFields').hidden=$('batchDecision').value!=='category';
    window.saldoTracking?.updateCategoryVisibility($('batchCategory'));
   };
   return;
  }
  const button=event.target.closest('[data-inbox-review]');
  const item=button&&itemRows().find(item=>item.id===button.dataset.inboxReview&&item.status==='pending');
  if(item)showReview(item);
 };
 $('inboxPending').onchange=event=>{
  const field=event.target.closest('[data-select-draft]');
  if(!field)return;
  if(field.checked&&selectedDrafts.size===100){field.checked=false;notice.textContent='Select up to 100 drafts at a time.';return}
  if(field.checked)selectedDrafts.add(field.dataset.selectDraft);
  else selectedDrafts.delete(field.dataset.selectDraft);
  const button=$('inboxBatch');
  button.textContent='Review selected ('+selectedDrafts.size+')';
  button.disabled=!selectedDrafts.size;
  $('inboxSelect').textContent=selectedDrafts.size?'Clear selection':'Select up to 100';
 };
 $('captureHealthRows').onclick=event=>{
  const button=event.target.closest('[data-test-capture]');
  if(!button)return;
  const source=captureSources()[Number(button.dataset.testCapture)];
  if(source)testCapture(source);
 };
 function testCapture(source){
  showEditor('Test '+source.label,
   '<p>Check how Saldo reads an alert. This test does not create a draft or transaction.</p>'+
   '<label>Sample alert<textarea id="captureTestText" maxlength="4000" required></textarea></label>'+
   '<p id="captureTestResult" role="status"></p>',
   '<button type="submit">Analyze sample</button>',
   ()=>submitEditor('inboxTest',{sourceId:source.id,text:$('captureTestText').value},'Sample tested.',response=>{
    const result=response.test;
    $('captureTestResult').textContent=[accountName(result.accountId),result.description,showAmount(result.amount),showDate(result.date)].join(' · ')+
     (result.reliable?' · Complete alert format':'. '+result.reason);
   }));
  $('captureTestText').value='Amount paid: PHP 125.00\nPaid to: Sample Store\nDate: '+today()+'\nRef. No: SAMPLE123456';
 }
 $('inboxSettings').onclick=showSources;

 async function refresh(announce=true){
  if(busy||refreshing||(!announce&&document.querySelector('dialog[open]')))return;
  refreshing=true;
  $('inboxRefresh').disabled=true;
  try{
   await request();
   if(announce)notice.textContent='Inbox refreshed.';
  }catch(error){
   if(announce)notice.textContent=inboxError(error);
  }finally{
   refreshing=false;
   $('inboxRefresh').disabled=busy;
  }
 }
 $('inboxRefresh').onclick=()=>refresh();
 const refreshActivity=()=>{
  if(!document.hidden&&location.hash==='#activity')refresh(false);
 };
 window.addEventListener('hashchange',refreshActivity);
 document.addEventListener('visibilitychange',refreshActivity);

 const renderBeforeInbox=render;
 render=()=>{renderBeforeInbox();renderInbox()};
 window.saldoInbox={request,refresh,render:renderInbox};
 renderInbox();
})();
