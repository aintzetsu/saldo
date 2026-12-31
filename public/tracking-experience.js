'use strict';

(() => {
 const normalize=value=>String(value??'').normalize('NFKC').trim().toLowerCase().replace(/\s+/g,' ');
 const ruleKey=rule=>JSON.stringify([Boolean(rule.exact),normalize(rule.match)]);
 const limit=50;

 function buildSuggester(state){
  const rules=[...(state.trackingRules||[])].sort((a,b)=>Number(Boolean(b.exact))-Number(Boolean(a.exact))||b.match.length-a.match.length);
  const history=new Map();
  for(const entry of state.entries){
   if(entry.amount>=0||entry.to||entry.link||entry.refundOf||entry.splits?.length||entry.subscriptionId)continue;
   const description=normalize(entry.description);
   const category=entry.category?.trim();
   if(!description||!category||category.length>60||normalize(category)==='other')continue;
   const observation=history.get(description)||{category,count:0,conflict:false};
   observation.count++;
   if(normalize(observation.category)!==normalize(category))observation.conflict=true;
   history.set(description,observation);
  }
  return description=>{
   const value=normalize(description);
   if(!value)return null;
   const rule=rules.find(item=>item.exact?value===normalize(item.match):value.includes(normalize(item.match)));
   if(rule)return {category:rule.category,source:'rule'};
   const observation=history.get(value);
   if(observation?.count>=2&&!observation.conflict)return {category:observation.category,source:'history'};
   const brand=window.saldoModel.brand(value);
   return brand&&!observation?{category:brand.category,source:'merchant'}:null;
  };
 }

 const categoryPickers=new WeakMap();
 function categoryDropdown(field,{eligible=()=>true}={}){
  const fieldLabel=field.closest('label');
  const builtIns=['Food','Groceries','Transport','Bills','Shopping','Health','Housing','Entertainment','Salary','Other'];
  const categories=new Map();
  for(const raw of [field.value,...builtIns,...db.entries.flatMap(entry=>[entry.category,...(entry.splits||[]).map(split=>split.category)]),
   ...(db.trackingRules||[]).map(rule=>rule.category),...(db.categoryBudgets||[]).map(budget=>budget.category)]){
   const value=typeof raw==='string'?raw.trim():'';
   if(value&&!categories.has(normalize(value)))categories.set(normalize(value),value);
  }
  const choice=document.createElement('select');
  choice.id=field.id+'Choice';
  for(const value of [...categories.values()].sort((a,b)=>a.localeCompare(b)))choice.add(new Option(value,value));
  choice.add(new Option('Add a custom category…',''));
  const custom=document.createElement('label');
  custom.textContent='Custom category';
  fieldLabel.append(choice);
  custom.append(field);
  fieldLabel.after(custom);
  const display=()=>{
   custom.hidden=Boolean(choice.value);
   field.required=!custom.hidden&&eligible();
  };
  function refresh(){
   const value=field.value.trim();
   if(value&&![...choice.options].some(option=>option.value===value)){
    choice.add(new Option(value,value),choice.options.length-1);
   }
   choice.value=value||'Other';
   if(!value)field.value='Other';
   display();
  }
  choice.onchange=()=>{
   field.value=choice.value;
   display();
   field.dispatchEvent(new Event('input',{bubbles:true}));
   if(!choice.value)field.focus();
  };
  categoryPickers.set(field,{refresh,display,fieldLabel});
  refresh();
 }
 function refreshCategory(field){categoryPickers.get(field)?.refresh()}
 function updateCategoryVisibility(field){categoryPickers.get(field)?.display()}
 function canLearn(original,record){
  return Boolean(original&&transactionType(original)==='expense'&&transactionType(record)==='expense'&&
   !original.subscriptionId&&!original.splits?.length&&!record.splits?.length&&
   normalize(original.category)!==normalize(record.category)&&record.description.trim().length<=100);
 }
 function rememberCategory(state,record){
  const learned={match:record.description,category:record.category,exact:true};
  const rules=(state.trackingRules||[]).filter(rule=>ruleKey(rule)!==ruleKey(learned));
  rules.push(learned);
  if(!validRules(rules))throw Error('The category rule could not be added. Check your category rules in Settings.');
  state.trackingRules=rules;
 }
 function offerCategoryRule(original){
  const fields=$('catField');
  const id='rememberMerchant';
  fields.insertAdjacentHTML('beforeend','<label class="check-control" hidden><input type="checkbox" id="'+id+'">Use this category for future expenses with the same description</label>');
  const checkbox=$(id);
  const refresh=()=>{
   if(!checkbox.isConnected)return;
   const enabled=$('kind').value==='Expense'&&!$('splitToggle')?.checked&&canLearn(original,{
    amount:-1,category:$('cat').value,description:$('desc').value
   })&&Boolean($('cat').value.trim()&&$('desc').value.trim());
   checkbox.parentElement.hidden=!enabled;
   if(!enabled)checkbox.checked=false;
  };
  const form=fields.closest('form');
  form.addEventListener('input',refresh);
  form.addEventListener('change',refresh);
  dialog.addEventListener('close',()=>{
   form.removeEventListener('input',refresh);
   form.removeEventListener('change',refresh);
  },{once:true});
  refresh();
 }

 function watchDraft(description,category,eligible=()=>true,kind=null){
  const baseline=category.value;
  let changedByUser=false;
  let suggestionText;
  category.addEventListener('input',()=>{
   changedByUser=true;
   category.dataset.picked='true';
   if(suggestionText)suggestionText.textContent='';
  });
  const suggest=buildSuggester(db);
  const updateCategory=()=>{
   if(changedByUser)return;
   if(kind?.value==='Income'&&!editId){
    const isSalary=window.saldoCompanion.salarySource(db.entries,{account:$('acct').value,amount:Math.round(Number($('amount').value)*100),description:description.value,date:$('date').value});
    category.value=isSalary?'Salary':baseline;
    refreshCategory(category);
    if(suggestionText)suggestionText.textContent='';
    return;
   }
   if(!eligible())return;
   const match=suggest(description.value);
   category.value=match?.category||baseline;
   refreshCategory(category);
   if(!match&&!suggestionText)return;
   if(!suggestionText){
    suggestionText=document.createElement('small');
    suggestionText.className='card-note';
    suggestionText.setAttribute('role','status');
    (categoryPickers.get(category)?.fieldLabel||category.closest('label')).after(suggestionText);
   }
   suggestionText.textContent=match?(match.source==='rule'?'Filled by a category rule.':match.source==='merchant'?'Suggested from the merchant name.':'Suggested from your ledger.'):'';
  };
  description.addEventListener('input',updateCategory);
  kind?.addEventListener('change',updateCategory);
  if(kind)for(const id of ['amount','acct','date'])$(id).addEventListener('input',()=>{if(kind.value==='Income')updateCategory()});
 }

 function validRules(rules){
  if(rules===undefined)return true;
  if(!Array.isArray(rules)||rules.length>limit)return false;
  const keys=new Set();
  return rules.every(rule=>{
   if(!rule||typeof rule.match!=='string'||typeof rule.category!=='string'||!normalize(rule.match)||
    !rule.category.trim()||rule.match.length>100||rule.category.length>60||keys.has(ruleKey(rule))||
    (rule.exact!==undefined&&typeof rule.exact!=='boolean'))return false;
   keys.add(ruleKey(rule));
   return true;
  });
 }

 function mergeRules(target,source){
  if(!source.trackingRules?.length)return;
  const rules=new Map((target.trackingRules||[]).map(rule=>[ruleKey(rule),rule]));
  for(const rule of source.trackingRules){
   const key=ruleKey(rule);
   if(!rules.has(key)&&rules.size<limit)rules.set(key,rule);
  }
  target.trackingRules=[...rules.values()];
 }

 function editRule(index){
  const rule=db.trackingRules?.[index];
  popup(rule?'Edit category rule':'Add category rule',
   label('Description to match',input('trackingMatch','maxlength="100" placeholder="e.g. GrabFood"'))+
   label('Set category to',input('trackingCategory','maxlength="60" placeholder="e.g. Dining"'))+
   '<label class="check-control"><input type="checkbox" id="trackingExact">Match the full description</label>'+
   (rule?'<label class="check-control"><input type="checkbox" id="removeTrackingRule">Remove this rule</label>':''),
   state=>{
    const list=[...(state.trackingRules||[])];
    const old=rule?list.findIndex(item=>ruleKey(item)===ruleKey(rule)):-1;
    if(rule&&old<0)throw Error('This rule was changed. Open it again.');
    if(old>=0)list.splice(old,1);
    if(!$('removeTrackingRule')?.checked){
     list.push({match:$('trackingMatch').value.trim(),category:$('trackingCategory').value.trim(),exact:$('trackingExact').checked});
     if(!validRules(list))throw Error('Enter a unique description and category. Saldo supports up to 50 rules.');
    }
    state.trackingRules=list;
   });
  $('trackingMatch').value=rule?.match||'';
  $('trackingCategory').value=rule?.category||'';
  $('trackingExact').checked=rule?.exact===true;
  categoryDropdown($('trackingCategory'));
 }

 function renderRules(){
  $('trackingRules').innerHTML=(db.trackingRules||[]).map((rule,index)=>
   '<div class="row"><span>'+escapeText(rule.match)+'<em>'+escapeText(rule.category)+(rule.exact?' · Exact description':'')+'</em></span>'+
   '<button type="button" class="light" data-tracking-rule="'+index+'">Edit</button></div>').join('')||
   hint('Add a rule for a merchant or description you see often.');
 }

 function draftFromText(text){
  const parsed=receiptDraft(text);
  // Only use a labeled amount or an amount prefixed by a currency symbol.
  const value='([0-9][0-9,]*(?:\\.\\d{1,2})?)';
  const labeled=new RegExp('(?:total amount|amount sent|amount paid|amount received|amount debited|amount credited|amount)\\s*[:=]?\\s*(?:PHP|₱)?\\s*'+value,'gi');
  const currency=new RegExp('(?:PHP|₱)\\s*'+value,'gi');
  const usable=text.split(/\r?\n/).filter(line=>!/balance|service fee|reference|ref\.? no/i.test(line));
  const labeledAmounts=usable.flatMap(line=>[...line.matchAll(labeled)].map(match=>match[1]));
  const currencyAmounts=usable.flatMap(line=>[...line.matchAll(currency)].map(match=>match[1]));
  const values=[...new Set(labeledAmounts.length?labeledAmounts:currencyAmounts)];
  const amount=values.length===1?values[0].replaceAll(',',''):'';
  const incoming=/\b(received|credited|deposited)\b/i.test(text);
  const outgoing=/\b(sent|paid|debited|purchase|spent)\b/i.test(text);
  return {...parsed,amount,kind:incoming&&!outgoing?'Income':'Expense'};
 }

 const pasteDialog=document.createElement('dialog');
 pasteDialog.setAttribute('aria-labelledby','pasteTitle');
 pasteDialog.innerHTML='<form><div class="heading"><h3 id="pasteTitle">Paste a transaction</h3><button type="button" class="light" aria-label="Close">×</button></div>'+
  '<p class="card-note">Paste a payment or deposit alert. Saldo fills the fields it recognizes for you to review.</p>'+
  '<label>Transaction text<textarea id="transactionAlert" rows="5" maxlength="5000" required></textarea></label><button>Review draft</button></form>';
 document.body.append(pasteDialog);
 pasteDialog.querySelector('button').onclick=()=>pasteDialog.close();
 $('pasteTransaction').onclick=()=>{
  if(needAccount())return;
  $('transactionAlert').value='';
  pasteDialog.showModal();
 };
 pasteDialog.querySelector('form').onsubmit=event=>{
  event.preventDefault();
  const draft=draftFromText($('transactionAlert').value);
  $('transactionAlert').value='';
  pasteDialog.close();
  openForm('entry');
  if(mode!=='entry')return;
  $('title').textContent='Review pasted transaction';
  $('kind').value=draft.kind;
  $('kind').dispatchEvent(new Event('change'));
  $('amount').value=draft.amount;
  $('date').value=draft.date||'';
  $('desc').value=draft.description;
  receiptFields(draft.reference);
  $('desc').dispatchEvent(new Event('input',{bubbles:true}));
  $('fields').insertAdjacentHTML('afterbegin',hint('Confirm the account, date, amount and transaction type before saving.'));
 };

 $('addTrackingRule').onclick=()=>editRule();
 $('trackingRules').onclick=event=>{
  const button=event.target.closest('[data-tracking-rule]');
  if(button)editRule(Number(button.dataset.trackingRule));
 };
 window.saldoTracking={buildSuggester,watchDraft,validRules,mergeRules,categoryDropdown,refreshCategory,updateCategoryVisibility,canLearn,rememberCategory,offerCategoryRule};
 const renderBeforeTracking=render;
 render=()=>{renderBeforeTracking();renderRules()};
 renderRules();
})();
