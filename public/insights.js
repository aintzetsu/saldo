'use strict';
(()=>{
 const {analyze,monthAt,shift}=window.saldoModel;
 const html=escapeText;
 const panel=document.createElement('article');
 panel.id='pulse';
 panel.className='tools';
 panel.dataset.view='overview';
 panel.innerHTML='<div class="heading"><h2><svg class="ui-icon chart" aria-hidden="true"><use href="#i-chart"/></svg> Spending insights</h2><button class="light" data-tab="2">My story →</button></div>'+
  '<div id="recap"></div><div class="pulse-links"><button class="light" data-tab="0">Calendar</button><button class="light" data-tab="1" id="patterns">Patterns</button><button class="light" data-tab="3">Health score</button></div>';
 $('overviewRecent').before(panel);
 viewPanels.push(panel);
 const sheet=document.createElement('dialog');
 sheet.id='insightSheet';
 sheet.setAttribute('aria-labelledby','insightTitle');
 sheet.innerHTML='<div class="heading"><h3 id="insightTitle">Spending insights</h3><button class="light" aria-label="Close">×</button></div>'+
  '<div class="pulse-links">'+['Calendar','Patterns','Story','Health'].map((s,i)=>'<button class="light" data-tab="'+i+'">'+s+'</button>').join('')+'</div>'+
  '<div id="insightContent"></div>';
 document.body.append(sheet);
 sheet.querySelector('button').onclick=()=>sheet.close();
 const body=$('insightContent');
 let month,tab=0,page=0,stats;
 const load=()=>analyze(db,today(),window.saldoEnhancements.merchant,spendingChanges);
 function overview(){
  panel.hidden=$('overview').dataset.currentView!=='overview';
  if(panel.hidden)return;
  if(amountsHidden()){
   $('recap').textContent='Show amounts to see your spending patterns.';
   $('patterns').textContent='Patterns';
   return;
  }
  stats=load();
  const now=today(),start=week(now)[0],sum=stats.netRange(start,now),prior=stats.netRange(shift(start,-7),shift(now,-7));
  const count=stats.alerts.length;
  $('patterns').textContent='Patterns'+(count?' · '+count:'');
  const note=count?count+' unusual '+(count===1?'expense':'expenses')+' in 7 days':stats.repeats.length?stats.repeats.length+' possible recurring payment'+(stats.repeats.length===1?'':'s'):'';
  $('recap').textContent=db.entries.length?(prior>0?money(Math.abs(sum-prior))+(sum<prior?' less':sum>prior?' more':' difference')+' than the same days last week.':'You’ve spent '+money(sum)+' this week.')+(note?' '+note+'.':''):'Your first few transactions will start your weekly recap.';
 }
 const monthName=()=>fullMonthLabel.format(new Date(month+'-01T00:00:00Z'));
 const monthHead=()=>'<div class="month-step"><button class="light" data-month="-1" aria-label="Previous month">‹</button><strong>'+html(monthName())+'</strong><button class="light" data-month="1" aria-label="Next month" '+(month>=today().slice(0,7)?'disabled':'')+'>›</button></div>';
 function calendar(){
  const first=month+'-01',count=+shift(monthAt(month,1)+'-01',-1).slice(-2);
  const days=Array.from({length:count},(_,i)=>shift(first,i));
  const max=Math.max(1,...days.map(d=>stats.days.get(d)||0));
  const peak=days.find(d=>stats.days.get(d)===max);
  return monthHead()+'<div class="heat">'+['M','T','W','T','F','S','S'].map(d=>'<small>'+d+'</small>').join('')+
   '<i></i>'.repeat((new Date(first).getUTCDay()+6)%7)+days.map((d,i)=>{
    const n=stats.days.get(d)||0,level=n<0?'refund':Math.ceil(n/max*4);
    return '<button data-day="'+d+'" data-level="'+level+'" aria-label="'+d+' · '+html(money(n))+'" '+(d>today()?'disabled':'')+' '+(d===today()?'aria-current="date"':'')+'>'+(i+1)+'</button>';
   }).join('')+'</div><div class="heat-key"><span>Less</span><i></i><i></i><i></i><i></i><span>More</span><span>Blue · Net refund</span></div>'+
   row('Net spending','Choose a day to see its transactions',money(stats.months.get(month)?.spent||0))+
   (peak?row('Peak day',activityDate.format(new Date(peak+'T00:00:00Z')),money(max)):'');
 }
 function patterns(){
  const {alerts,repeats,rising}=stats;
  const checks=db.accounts.filter(a=>!a.archived&&db.checks[a.id]&&db.checks[a.id].actual!==db.checks[a.id].expected);
  return '<h4>Unusual spending</h4>'+ (alerts.slice(0,10).map(a=>row(a.name,a.date+' · '+a.cat+' median '+money(a.usual),money(a.n))).join('')||hint('No unusual charges flagged in the last seven days.'))+
   '<p class="card-note">Flags purchases at least 2.5× and ₱100 above the median of 5 to 30 earlier charges in that category.</p>'+
   '<h4>Recurring payments</h4>'+(repeats.map((r,i)=>'<div class="row"><span>'+html(r.name)+'<em>'+html(r.freq+' · '+money(r.amount)+' · Next around '+r.next)+'</em></span><button class="light" data-repeat="'+i+'">Review</button></div>').join('')||hint('Three similar weekly or monthly payments to the same merchant will appear here.'))+
   '<h4>Rising costs</h4>'+(rising.map(r=>row(r.name,'Three full months · From '+money(r.start)+' to '+money(r.end),'+'+Math.round((r.end/r.start-1)*100)+'%')).join('')||hint('Looks for increases across three complete months, with at least 15% total growth.'))+
   '<h4>Balance differences</h4>'+(checks.map(a=>{const c=db.checks[a.id];return row(a.name,'At last check · '+c.date,money(c.actual-c.expected))}).join('')||hint('Compare your recorded balance with your bank to spot missing transactions.'))+'<button class="light" id="compareBank">Check a balance</button>';
 }
 function story(){
  const m=stats.months.get(month),previous=stats.months.get(monthAt(month,-1));
  if(!m)return monthHead()+hint('No posted income or spending for this month.');
  const top=[...m.categories].filter(([,n])=>n>0).sort((a,b)=>b[1]-a[1]);
  const days=[...stats.days].filter(([d,n])=>d.startsWith(month)&&n>0).sort((a,b)=>b[1]-a[1]);
  const slice=month===today().slice(0,7)?'Month to date':'Full month';
  const elapsed=month===today().slice(0,7)?Number(today().slice(-2)):Number(shift(monthAt(month,1)+'-01',-1).slice(-2));
  const slides=[
   ['Net cash flow',money(m.income-m.spent),money(m.income)+' in · '+money(m.spent)+' net spending',slice],
   ['Top category',top[0]?.[0]||'No spending',top.length?money(top[0][1])+' in '+top[0][0]:'No positive categories',top.length+' spending categories'],
   ['Biggest spending day',days[0]?money(days[0][1]):'No spending',days[0]?activityDate.format(new Date(days[0][0]+'T00:00:00Z')):'No posted expenses',days.length+' days with net spending'],
   ['Net spending',money(m.spent),previous?'Previous full month · '+money(previous.spent):'No previous month recorded',slice],
   ['Daily average',money(Math.round(m.spent/elapsed)),(elapsed-days.length)+' of '+elapsed+' days without positive net spending','Based on logged transactions']
  ];
  const [title,amount,detail,caption]=slides[page];
  return monthHead()+'<div class="story story-'+page+'" aria-live="polite"><div class="story-dots">'+slides.map((_,i)=>'<i class="'+(i<=page?'read':'')+'"></i>').join('')+'</div><small>'+html(caption)+'</small><h4>'+title+'</h4><strong>'+html(amount)+'</strong><p>'+html(detail)+'</p></div>'+
   '<div class="month-step"><button class="light" data-page="-1" '+(!page?'disabled':'')+'>Back</button><span>'+(page+1)+' / '+slides.length+'</span><button data-page="1">'+(page===slides.length-1?'Replay':'Next')+'</button></div>';
 }
 function health(){
  const h=stats.health;
  if(!h)return hint('Add at least four weeks of activity with income and spending to see a score.');
  return '<div class="health-ring" style="--score:'+h.score+'%"><strong>'+h.score+'<small> / 100</small></strong></div><h4>Money habits · last 30 days</h4>'+
   row('Income retained','40 points at 20% or more',Math.round(h.retained*100)+'%')+
   row('Within weekly limit',db.budget!=null?'35 points · Your weekly budget':'35 points · Based on 7 days of income',h.within+' of 4')+
   row('Spending consistency','25 points · Variation over four weeks',Math.round(h.steady*100)+'%')+
   '<p class="card-note">A personal tracking score based only on logged transactions. Missing days count as zero spending. It has no effect on your credit.</p>';
 }
 function draw(){
  for(const b of sheet.querySelectorAll('[data-tab]'))b.setAttribute('aria-pressed',String(+b.dataset.tab===tab));
  body.innerHTML=amountsHidden()?hint('Turn off Hide amounts to see your insights.'):[calendar,patterns,story,health][tab]();
  sheet.scrollTop=0;
 }
 function open(index){
  tab=index;page=0;month=today().slice(0,7);stats=load();draw();
  if(!sheet.open)sheet.showModal();
 }
 panel.onclick=event=>{const b=event.target.closest('[data-tab]');if(b)open(+b.dataset.tab)};
 sheet.addEventListener('click',event=>{
  const b=event.target.closest('button');if(!b)return;
  const d=b.dataset;
  if(d.tab!==undefined){tab=+d.tab;page=0;draw()}
  if(d.month){month=monthAt(month,+d.month);page=0;draw()}
  if(d.page){page=(page+5+Number(d.page))%5;draw()}
  if(d.day){
   sheet.close();
   $('clearActivity').click();
   $('activityFrom').value=$('activityTo').value=d.day;
   $('activityRange').value='custom';
   $('activityRange').dispatchEvent(new Event('change'));
   location.hash='activity';
  }
  if(b.id==='compareBank'){sheet.close();$('checkBtn').click()}
  if(d.repeat!==undefined){
   const r=stats.repeats[+d.repeat];sheet.close();openSub();
   $('sName').value=r.name.slice(0,80);$('sAmount').value=r.amount/100;
   $('sAcct').value=r.account;$('sDate').value=r.next;$('freq').value=r.freq;
  }
 });
 let start;
 body.addEventListener('touchstart',e=>{start=e.touches.length===1?e.touches[0]:null},{passive:true});
 body.addEventListener('touchend',e=>{
  if(!start||tab!==2||!body.querySelector('.story'))return;
  const dx=e.changedTouches[0].clientX-start.clientX,dy=e.changedTouches[0].clientY-start.clientY;
  if(Math.abs(dx)>45&&Math.abs(dx)>Math.abs(dy)*1.6){page=Math.max(0,Math.min(4,page+(dx<0?1:-1)));draw()}
 },{passive:true});
 const base=render;
 render=()=>{base();overview();if(sheet.open){stats=load();draw()}};
 window.addEventListener('hashchange',overview);overview();
})();
