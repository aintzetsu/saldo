'use strict';
const get=id=>document.getElementById(id),form=document.querySelector('form');
let profile,dirty=false;
form.addEventListener('input',()=>{dirty=true});
try{profile=JSON.parse(localStorage.getItem('saldo-offline-accounts'))}catch{}
if(profile?.expires>Date.now()&&profile.accounts?.length){
 form.hidden=false;
 get('notice').textContent='Saved entries sync when you reopen Saldo online.';
 get('date').value=new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Manila'});
 for(const a of profile.accounts)get('account').add(new Option(a.name,a.id));
 form.onsubmit=event=>{
  event.preventDefault();
  const kind=get('kind').value,category=get('category').value.trim()||'Other';
  const amount=Math.round(Number(get('amount').value)*100)*(kind==='Income'?1:-1);
  const entry={id:crypto.randomUUID(),account:get('account').value,to:null,date:get('date').value,amount,category,description:get('description').value.trim()||(category==='Other'?kind:category)};
  try{
   const current=JSON.parse(localStorage.getItem('saldo-offline-accounts'));
   if(current?.owner!==profile.owner||current.expires<=Date.now())throw Error();
   localStorage.setItem('saldo-outbox-'+profile.owner+'-'+entry.id,JSON.stringify({entry,at:Date.now()}));
   get('amount').value=get('description').value='';dirty=false;
   get('notice').textContent='Queued on this device. Balances update after sync.';
  }catch{get('notice').textContent='Could not save on this device. Reconnect to Saldo.'}
 };
}
get('retry').onclick=()=>{if(!dirty||confirm('Leave without saving this entry?'))location.replace('/')};
window.addEventListener('online',()=>{if(!dirty)location.replace('/');else get('notice').textContent='Online again. Finish this entry, then choose Reconnect.'});
