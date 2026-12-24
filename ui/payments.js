import { localDay, paymentReport, reportLabels, shiftMonth, statuses } from './payment-report.js';
import { amount } from './money.js';
import { renderIcon } from './icons.js';
import {animate} from './motion.js';

const count=(n,label)=>n+' '+label+(n===1?'':'s');

const btn=(attr,label,icon='',only=false)=>`<button class="${only?'icon-button':'quiet compact'}" ${attr}
  ${only?'title="'+label+'" aria-label="'+label+'"':''}>${icon?renderIcon(icon):''}${only?'':label}</button>`;
const net=transactions=>transactions.reduce((n,t)=>n+t.amount,0);
const method=t=>t.method||'Unspecified';

function summary(r,{cash,date,average,receiptsDelta,sessionsDelta,prior},mode){
  const item=(label,value,detail)=>`<div><small>${label}</small><strong>${value}</strong><small>${detail}</small></div>`;
  return `<section class="payment-cards" aria-label="Month totals">
    ${item('Received',cash(r.received),receiptsDelta+' '+prior)}
    <button data-mode="due" aria-pressed="${mode==='due'}"><small>Outstanding ${renderIcon('right')}</small>
      <strong>${cash(r.outstanding)}</strong><small>As of ${date(r.through)}</small></button>
    ${item('Sessions',r.sessions,r.paid+' fully paid · '+sessionsDelta+' '+prior)}
    ${item('Session fees',cash(r.fees),'Avg. '+average+' / session')}
    </section>${r.missing?btn('data-mode="missing" aria-pressed="'+(mode==='missing')+'"',
      count(r.missing,'session')+' without a fee · Review','edit'):''}`;
}

function overview(r,week,{cash}){
  const group=r.weeks[week]??r;
  const max=Math.max(1,...r.weeks.map(w=>Math.abs(w.received)));
  return `<div class="payment-columns">
    <section><div class="payment-heading"><h2>Weekly receipts</h2><small>Avg. ${cash(r.averageWeek)} / week</small></div>
    <div class="payment-bars">${r.weeks.map((w,i)=>`
      <button data-week="${i}" aria-pressed="${week===i}"><span>${w.label}</span>
      <progress aria-hidden="true" max="${max}" value="${Math.abs(w.received)}"></progress>
      <strong>${cash(w.received)}</strong></button>`).join('')}</div>
    <small>By payment date · Net of refunds</small></section>
    <section class="payment-side" aria-live="polite">
      <div class="payment-heading"><h2>Payment methods</h2>${week>=0?btn('data-week="-1"','Full month'):''}</div>
      <small>${group.label||r.title} · ${count(group.payments,'transaction')} · ${cash(group.received)}</small>
      ${[...group.methods].map(([name,value],i)=>`<button class="pay-method" data-method="${i}">${name}
        <strong>${cash(value)}</strong>${renderIcon('right')}</button>`).join('')||'<p>No transactions in this period.</p>'}
      <small>${count(group.sessions,'session')} · ${statuses(group)}</small>
      ${week>=0?'<small>'+cash(group.fees)+' in fees · '+cash(group.due)+' due</small>':''}
    </section></div>`;
}

function calendar(r,selected,{cash,date},detail){
  const days=r.weeks.flatMap(w=>w.days);
  const peak=Math.max(1,...days.map(d=>Math.abs(d.received)));
  const short=new Intl.NumberFormat('en-IN',{notation:'compact',maximumFractionDigits:1});
  const cell=d=>{
    const heat=d.received>0?Math.ceil(5*d.received/peak):0;
    const value=cash(d.received);
    const label=date(d.key)+' · '+value+' net received · '+count(d.sessions,'session');
    return `<button class="pay-day" data-payday="${d.key}" aria-pressed="${d.key===selected}" data-heat="${heat}"
      title="${label}" aria-label="${label}"><span>${d.number}</span>
      ${d.received?'<strong>'+(value.length>9?short.format(Number(amount(d.received,r.currency))):value)+'</strong>':d.transactions?'<strong>'+cash(0)+'</strong>':d.sessions?'<small>—</small>':''}</button>`;
  };
  const picked=days.find(d=>d.key===selected);
  const end=new Date(r.month+'-01T12:00');
  end.setMonth(end.getMonth()+1,0);
  const future=Array.from({length:end.getDate()-days.length},(_,i)=>
    '<button class="pay-day" disabled>'+(days.length+i+1)+'</button>').join('');
  return `<div class="payment-columns by-date"><section>
    <div class="payment-heading"><h2>Receipts by date</h2><small>Net of refunds · ${r.currency}</small></div>
    <div class="pay-grid">${['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(d=>'<small>'+d+'</small>').join('')}
    ${'<span></span>'.repeat(days[0].column)}${days.map(cell).join('')}${future}</div></section>
    <aside class="payment-side" aria-live="polite"><h2>${date(picked.key)}</h2>
      <small>${cash(picked.received)} net received · ${count(picked.sessions,'session')}</small>${detail}</aside></div>`;
}

function balances(r,{cash,date},mode){
  return `<section class="payment-balances">
    <div class="payment-heading"><h3>Outstanding balances</h3>
    ${btn('data-mode="due" aria-expanded="'+(mode==='due')+'"',mode==='due'?'Close':'Review · '+cash(r.outstanding),mode==='due'?'close':'right')}</div>
    <small>${cash(r.due)} from ${r.title} · ${cash(r.earlier)} from earlier sessions · As of ${date(r.through)}</small>
    <details><summary>How the balance is calculated</summary>
    Opening balance ${cash(r.opening)} + fees ${cash(r.fees)} − receipts ${cash(r.received)}
    ${r.advance?' − prior advances '+cash(r.advance):''}
    ${r.otherReceipts?' + receipts for upcoming or removed sessions '+cash(r.otherReceipts):''}
    = ${cash(r.outstanding)} outstanding</details></section>`;
}

export function createPayments({ $, empty, escape, notify, getData, saveOptions, sessionDate, editBill, openClient, openAppointment }) {
  const panel=$('#payments'),content=$('#payment-summary'),currency=$('#payment-currency');
  const choices=panel.querySelectorAll('[data-payment-layout]');
  const download=$('[data-transfer="payments-pdf"]');
  let month,previousCurrent,previousDefault,report,timer,rows=[],names,week=-1,day;
  let chartShown=false;
  let mode='',chosenMethod='',query='',filter='',page=0,expanded;
  const layout=()=>getData().clientSettings.paymentLayout||'overview';
  const name=s=>names.get(s.patient_id)||s.patient_id;
  function reset(){
    query=filter=mode=chosenMethod='';
    page=0;
    expanded=undefined;
  }
  function matches(row){
    const s=row.session;
    const text=[name(s),s.patient_id,s.day,sessionDate(s),row.status,...row.transactions.flatMap(t=>[method(t),t.day])].join(' ').toLowerCase();
    return (!filter||row.status===filter)&&query.toLowerCase().trim().split(/\s+/).every(term=>text.includes(term));
  }
  function records(list,compact=false){
    const {cash,date}=reportLabels(report);
    const limit=compact?5:10;
    const filtered=list.filter(matches);
    if(!filtered.length)return '<p class="muted">'+(mode==='due'?'No outstanding balances.':compact?'No sessions or transactions on this day.':'No matching records.')+'</p>';
    page=Math.min(page,Math.floor((filtered.length-1)/limit));
    const start=page*limit;
    const lines=filtered.slice(start,start+limit).map(row=>{
      const {session:s,status,due,transactions}=row;
      const active=s.id===expanded;
      const value=mode==='due'?cash(due):mode==='missing'?'Set fee':cash(net(transactions));
      const methods=[...new Set(transactions.map(method))].join(' · ');
      const historical=report.through<localDay();
      const label=compact?sessionDate(s):date(s.day);
      const fields=`<span>${label}</span><strong>${escape(name(s))}</strong><span>${status==='Paid'?renderIcon('check'):''}${status}</span>
        <span class="pay-via">${methods||'—'}</span><strong>${value}</strong>${renderIcon(active?'down':'right')}`;
      return `<div class="pay-record"><button class="pay-row" data-expand="${s.id}" aria-expanded="${active}">${fields}</button>
        ${active?`<div class="pay-detail">
          <small>${sessionDate(s)} · ${s.bill?.fee==null?'Fee not set':'Fee '+cash(s.bill.fee)} · ${cash(row.paid)} received by ${date(report.through)}${due?' · '+cash(due)+' due':''}</small>
          ${transactions.map(t=>`<div class="pay-entry">${date(t.day)} · ${method(t)} · ${t.refund?'Refund ':''}${cash(t.amount)}
            ${!t.refund?btn('data-receipt="'+s.id+'-'+t.index+'"','Receipt PDF','download',true):''}</div>`).join('')}
          <div class="pay-links">${btn('data-charge="'+s.id+'"',status==='Missing fee'?'Set fee':historical?'Review payments':due?'Record payment':'Edit payment','edit')}
          ${btn('data-person="'+s.id+'"','Client','clients')}${s.cancelled?'':btn('data-visit="'+s.id+'"','Appointment','calendar')}</div>
        </div>`:''}</div>`;
    }).join('');
    const pages=filtered.length>limit?`<div class="pay-links">${start?btn('data-page="-1"','Previous','left'):''}
      ${start+1}–${Math.min(start+limit,filtered.length)} of ${filtered.length}
      ${start+limit<filtered.length?btn('data-page="1"','Next','right'):''}</div>`:'';
    return (compact?'':`<div class="pay-row pay-label"><span>Session</span><span>Client</span><span>Status</span>
      <span class="pay-via">Method</span><span>${mode==='due'?'Due':mode==='missing'?'Fee':'Net received'}</span></div>`)+lines+pages;
  }
  function register(){
    const statuses=['Paid','Partial','Unpaid','No charge','Missing fee','Advance','Removed'];
    const options=statuses.map(s=>'<option '+(filter===s?'selected':'')+'>'+s+'</option>').join('');
    return `<div class="payment-heading"><h2>Session payments</h2>
      <input id="register-query" type="search" placeholder="Client, ID, date or method" aria-label="Search payments" value="${escape(query)}">
      <select id="register-filter" aria-label="Payment status"><option value="">All statuses</option>${options}</select></div>
      <small>Sessions and transactions in ${report.title} · Status as of ${reportLabels(report).date(report.through)}</small>
      <div id="register-list" aria-live="polite">${records(rows.filter(r=>r.inMonth||r.transactions.length))}</div>`;
  }

  function render(){
    if(panel.hidden||!report)return;
    const labels=reportLabels(report),type=layout();
    for(const button of choices)button.setAttribute('aria-pressed',String(button.dataset.paymentLayout===type));
    let body;
    if(mode==='due')body=records(rows.filter(row=>row.due>0));
    else if(mode==='missing')body='<h2>Missing fees</h2>'+records(rows.filter(row=>row.inMonth&&row.status==='Missing fee'));
    else if(mode==='method'){
      const group=report.weeks[week]??report;
      const list=rows.map(row=>({...row,transactions:row.transactions.filter(t=>method(t)===chosenMethod&&
        (!group.days||group.days.some(d=>d.key===t.day)))})).filter(row=>row.transactions.length);
      body=`<div class="payment-heading"><h2>${chosenMethod} · ${group.label||report.title}</h2>
        ${btn('data-mode="method"','Back to overview','left')}</div>${records(list)}`;
    }else if(type==='calendar'){
      const list=rows.map(row=>({...row,transactions:row.transactions.filter(t=>t.day===day)}))
        .filter(row=>row.transactions.length||row.inMonth&&row.session.day===day);
      body=calendar(report,day,labels,records(list,true));
    }else body=type==='register'?register():overview(report,week,labels);
    const balance=balances(report,labels,mode);
    content.innerHTML=summary(report,labels,mode)+(mode==='due'?balance+body:body+balance);
    const bars=content.querySelector('.payment-bars');
    if(bars&&!chartShown){
      bars.classList.add('revealing');
      chartShown=true;
    }
  }
  function hide(){
    clearTimeout(timer);
    report=null;
    rows=[];
    names=null;
    content.replaceChildren();
  }
  function show(){
    if(panel.hidden)return;
    const scroll=panel.scrollTop;
    hide();
    const data=getData(),settings=data.clientSettings;
    const hidden=settings.privacy==='on';
    for(const el of panel.querySelectorAll('.payment-navigation,.client-actions'))el.hidden=hidden;
    download.disabled=hidden;
    if(hidden){
      reset();
      $('#payment-range').textContent='Privacy mode';
      content.innerHTML=empty('hidden','Payments hidden','Use the eye in the top bar to show payment details.');
      return;
    }
    const now=new Date(),current=localDay(now).slice(0,7);
    if(!month||month>current||(month===previousCurrent&&month!==current)){
      month=current;
      week=-1;
      day=undefined;
      reset();
    }
    previousCurrent=current;
    const codes=new Set([settings.currency]);
    for(const s of data.appointments)if(s.bill)codes.add(s.bill.currency);
    const code=previousDefault===settings.currency&&codes.has(currency.value)?currency.value:settings.currency;
    previousDefault=settings.currency;
    currency.replaceChildren(...Array.from(codes,c=>new Option(c,c)));
    currency.value=code;
    currency.hidden=codes.size===1;
    names=new Map(data.patients.map(c=>[c.id,c.name]));
    report=paymentReport(data,month,code,now,rows);
    const last=row=>row.transactions.reduce((key,t)=>t.day>key?t.day:key,row.inMonth||!row.transactions.length?row.session.day:'');
    rows.sort((a,b)=>last(b).localeCompare(last(a))||b.session.start.localeCompare(a.session.start));
    const days=report.weeks.flatMap(w=>w.days);
    if(!days.some(d=>d.key===day))day=days.findLast(d=>d.sessions||d.transactions)?.key??report.through;
    $('#payment-range').textContent=reportLabels(report).range+' · '+code;
    $('#payment-month').textContent=report.title;
    $('#payment-current').disabled=$('#payment-next').disabled=month===current;
    $('#payment-prev').disabled=month==='0001-01';
    render();
    panel.scrollTop=scroll;
    timer=setTimeout(show,Math.max(100,report.refreshAt-Date.now()+100));
  }
  function changeMonth(next){
    const colors=Array.from(content.querySelectorAll('.pay-day'),cell=>getComputedStyle(cell).backgroundColor);
    month=next;
    week=-1;
    reset();
    show();
    content.querySelectorAll('.pay-day').forEach((cell,i)=>{
      if(colors[i])animate(cell,[{backgroundColor:colors[i]},{}],165);
    });
  }
  $('#payment-prev').onclick=()=>changeMonth(shiftMonth(month,-1));
  $('#payment-next').onclick=()=>changeMonth(shiftMonth(month,1));
  $('#payment-current').onclick=()=>changeMonth(undefined);
  currency.onchange=()=>{reset();week=-1;day=undefined;show();};
  for(const button of choices)button.onclick=async()=>{
    try{
      await saveOptions({paymentLayout:button.dataset.paymentLayout});
      reset();
      render();
    }catch(error){notify(error.message);}
  };
  function updateRegister(){
    page=0;
    expanded=undefined;
    $('#register-list').innerHTML=records(rows.filter(r=>r.inMonth||r.transactions.length));
  }
  content.oninput=e=>{
    if(e.target.id==='register-query'){query=e.target.value;updateRegister();}
  };
  content.onchange=e=>{
    if(e.target.id==='register-filter'){filter=e.target.value;updateRegister();}
  };
  content.onclick=event=>{
    const b=event.target.closest('button');
    if(!b||!report)return;
    const d=b.dataset;
    if(d.receipt)return; // The shared transfer handler needs the original receipt index.
    if(d.charge)return editBill(Number(d.charge));
    if(d.person||d.visit){
      const s=rows.find(r=>r.session.id===Number(d.person||d.visit))?.session;
      if(s)return d.person?openClient(s.patient_id):openAppointment(s);
      return;
    }
    if(d.expand)expanded=expanded===Number(d.expand)?undefined:Number(d.expand);
    else if(d.page){page+=Number(d.page);expanded=undefined;}
    else if(d.mode){
      const next=mode===d.mode?'':d.mode;
      reset();
      mode=next;
    }else if(d.payday){day=d.payday;page=0;expanded=undefined;}
    else if(d.week)week=week===Number(d.week)?-1:Number(d.week);
    else if(d.method){
      reset();
      mode='method';
      chosenMethod=[...(report.weeks[week]??report).methods.keys()][Number(d.method)];
    }else return;
    const [key,value]=Object.entries(d)[0];
    render();
    const target=content.querySelector('[data-'+key+'="'+CSS.escape(value)+'"]');
    target?.focus({preventScroll:true});
    if(d.expand)target?.nextElementSibling?.scrollIntoView({block:'nearest'});
  };
  return {show,hide,selection:()=>({month,currency:report.currency,title:report.title})};
}
