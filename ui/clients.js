import { renderIcon } from './icons.js';
import { amount, money, parseFee, paymentMethods, received, validateBill } from './money.js';
import { localDay } from './payment-report.js';
import { animate, enter, highlight } from './motion.js';

export function clientRecords(data, now = new Date()) {
  const today = localDay(now);
  const groups = Map.groupBy(data.appointments, s => s.patient_id);
  return data.patients.map(client => {
    const sessions = groups.get(client.id) ?? [];
    const completed = [], totals = new Map();
    let next, updated = client.updated || '';
    if (client.plan_updated > updated) updated = client.plan_updated;
    for (const session of sessions) {
      if (session.note_updated > updated) updated = session.note_updated;
      const past = new Date(session.day + 'T' + session.end) <= now;
      if (!session.cancelled) {
        if (past) completed.push(session);
        else next ??= session;
      }
      const bill = session.bill;
      if (bill?.fee == null) continue;
      const paid = received(bill,today);
      if (!paid && (session.cancelled || !past)) continue;
      const sums = totals.get(bill.currency) ?? { paid: 0, due: 0 };
      sums.paid += paid;
      if (past && !session.cancelled) sums.due += bill.fee - paid;
      totals.set(bill.currency, sums);
    }
    return { client, sessions, updated, totals, next, count: completed.length,
      first: completed[0], latest: completed.at(-1) };
  });
}

export function matchesClient(r,filter,now,planEvery){
  const c=r.client;
  const status=c.archived?'Archived':c.care?.status||'Active';
  switch(filter){
    case '':return true;
    case 'today':return r.sessions.some(s=>!s.cancelled && s.day===localDay(now));
    case 'upcoming':return !!r.next;
    case 'unscheduled':return !r.next && !['Archived','Completed'].includes(status);
    case 'pinned':return !!c.care?.pinned;
    case 'due':return [...r.totals.values()].some(t=>t.due>0);
    case 'missing':return r.sessions.some(s=>!s.cancelled && !s.note_preview?.trim() && new Date(s.day+'T'+s.end)<=now);
    case 'review':return r.sessions.filter(s=>{
      const end=Date.parse(s.day+'T'+s.end);
      return !s.cancelled && end<=now && (!c.plan_updated || end>Date.parse(c.plan_updated));
    }).length>=planEvery;
    default:return status===filter;
  }
}

export function createClients({ $, escape, avatar, empty, displayDate, sessionDate, practice,
  api, notify, getData, saveOptions, edit, submitDialog, showFormError, navigate, planEvery, prepare, billingChanged }) {
  const results = $('#client-results'), search = $('#client-search');
  const filter = $('#client-filter'), sort = $('#client-sort');
  const form = $('#billing-form'), entries = $('#payment-entries');
  const fields = form.elements;
  let selected, billingSession, timer, saving,tab='Overview',sessionQuery='';
  let directoryScroll=0,listScroll=0,detailScroll=0;
  const folded=new Set();
  const preferences = () => getData().clientSettings;
  const discreet=()=>preferences().discreet==='on';
  const privateMode = () => preferences().privacy === 'on'||discreet();
  const layout = () => preferences().layout==='desk'?'desk':'directory';
  const date = session => session ? displayDate(session.day) : '—';
  const metric = (label, value) => `<span class="client-field"><small>${label}</small>${escape(value || '—')}</span>`;
  const allSums = (r,key) => Array.from(r.totals, ([code, sums]) => sums[key] ? money(sums[key],code) : '')
    .filter(Boolean).join(' · ');
  const action=(attr,label,icon='',only=false)=>`<button class="${only?'icon-button':'quiet compact'}" ${attr}
    ${only?'title="'+label+'" aria-label="'+label+'"':''}>${icon?renderIcon(icon):''}${only?'':label}</button>`;
  function identity(c,extra='',desk=false){
    const masked=discreet(), status=c.archived?'Archived':c.care.status||'Active';
    const details=[masked?'':c.id,status,desk?'':extra].filter(Boolean);
    return `<span class="client-identity">${masked?'':avatar(c)}
      <span><strong>${escape(masked?c.id:c.name)}</strong>
      <small>${desk?details.map(value=>'<span>'+escape(value)+'</span>').join(' '):escape(details.join(' · '))}</small>
      ${desk?'<small>'+escape(extra)+'</small>':''}</span></span>`;
  }
  const pin=c=>action('data-pin="'+escape(c.id)+'" aria-pressed="'+!!c.care.pinned+'"',c.care.pinned?'Unpin client':'Pin client','pin',true);
  function summary(r,desk){
    const c=r.client, next=r.next?sessionDate(r.next):'Unscheduled';
    const due=allSums(r,'due');
    const label=desk?identity(c,next,true):identity(c)+`<span>${next}</span><span>${date(r.latest)}</span>
      <span class="${!privateMode()&&due?'amount-due':'muted'}">${privateMode()?r.count:due?due+' due':r.totals.size?'Settled':'—'}</span>${renderIcon('right')}`;
    return `<div class="directory-row">${pin(c)}<button class="client-summary" data-client="${escape(c.id)}"
      ${desk?'aria-pressed="'+(c.id===selected)+'"':''}>${label}</button></div>`;
  }
  const visitLabel=s=>discreet()?'Session':[s.title,s.title.toLowerCase().startsWith(s.session_type.toLowerCase())?'':s.session_type,s.mode].filter(Boolean).join(' · ');
  function visit(s,brief=false){
    const state=s.cancelled?'Removed':new Date(s.day+'T'+s.end)>new Date()?'Scheduled':
      s.visit?.amended?.length?'Amended':s.visit?.finalized?'Finalized':s.note_preview?'Draft':'No note';
    return `<div class="profile-line"><div><strong>${sessionDate(s)}</strong><small>${escape(visitLabel(s))} · ${state}</small>
      ${!brief && !discreet() && s.summary?'<p>'+escape(s.summary)+'</p>':''}</div>
      ${!brief&&!s.cancelled?action('data-edit="'+s.id+'"','Edit appointment','edit',true):''}
      ${!s.cancelled||s.note_updated?action('data-note="'+s.id+'"','Open notes','notes'):''}</div>`;
  }
  function history(r){
    const terms=sessionQuery.trim().toLowerCase().split(/\s+/);
    const sessions=r.sessions.filter(s=>(!s.cancelled||s.note_updated||s.bill?.payments.length)&&
      terms.every(word=>[sessionDate(s),s.day,visitLabel(s),discreet()?'':s.summary,discreet()?'':s.note_preview].join(' ').toLowerCase().includes(word))).reverse();
    return [...Map.groupBy(sessions,s=>s.day.slice(0,7))].map(([month,list])=>{
      const title=new Date(month+'-01T12:00').toLocaleDateString('en-GB',{month:'long',year:'numeric'});
      return `<details class="visit-month" data-month="${month}" ${folded.has(month)&&!sessionQuery?'':'open'}>
        <summary>${title} · ${list.length}</summary>${list.map(s=>visit(s)).join('')}</details>`;
    }).join('')||'<p class="muted">No matching sessions</p>';
  }
  function paymentRow(s){
    const b=s.bill,today=localDay(),paid=b?received(b,today):0;
    const upcoming=new Date(s.day+'T'+s.end)>new Date();
    const state=b?.fee==null?'Fee not set':!b.fee?'No charge':paid===b.fee?'Paid':paid?'Partial':upcoming?'Scheduled':'Unpaid';
    const status=[s.cancelled?'Removed':upcoming&&state!=='Scheduled'?'Scheduled':'',state,
      b?.fee?money(b.fee,b.currency):'',paid>0&&paid<b.fee?money(b.fee-paid,b.currency)+' remaining':''].filter(Boolean);
    const lines=b?.payments.map((p,i)=>`<div class="transaction">${money(p.amount,b.currency)} ${p.refund?'refund':p.day>today?'scheduled':'received'} · ${displayDate(p.day)} ${escape(p.method||'')}
      ${!p.refund&&p.day<=today?action('data-receipt="'+s.id+'-'+i+'"','Receipt PDF','download',true):''}</div>`).join('');
    return `<div class="profile-line"><div><strong>${sessionDate(s)}</strong>
      <small>${status.join(' · ')}</small>
      ${lines||''}</div>${action('data-bill="'+s.id+'"',b?.fee==null?'Set fee':paid<b.fee?'Record payment':paid?'Edit payment':'Edit fee','edit')}</div>`;
  }
  function payments(r){
    const totals=[...r.totals].map(([code,t])=>{
      const fees=r.sessions.reduce((sum,s)=>sum+(!s.cancelled && s.bill?.currency===code && new Date(s.day+'T'+s.end)<=new Date()?s.bill.fee||0:0),0);
      return '<div class="client-stats">'+metric('Completed fees',money(fees,code))+metric('Received',money(t.paid,code))+metric('Outstanding',money(t.due,code))+'</div>';
    });
    return totals.join('')+r.sessions.filter(s=>!s.cancelled||s.bill?.payments.length).reverse().map(paymentRow).join('')||'<p>No payments yet</p>';
  }
  function details(r,desk){
    const c=r.client,care=c.care,hidden=privateMode(),due=allSums(r,'due');
    const tabs=['Overview','Sessions',...(hidden?[]:['Payments']),'Files','Details'];
    if(!tabs.includes(tab))tab='Overview';
    const link=t=>action('data-tab="'+t+'"',t,'right');
    const line=(label,text,buttons='')=>`<div class="profile-line"><div><strong>${label}</strong><small>${escape(text||'')}</small></div>${buttons}</div>`;
    let body;
    if(tab==='Overview'){
      const next=r.next;
      body=(next?`<div class="profile-line next-visit"><div><small>Next session</small><strong>${sessionDate(next)}</strong>
        <small>${escape(visitLabel(next))}</small></div>${action('data-prepare="'+next.id+'"','Prepare','notes')}</div>`:
        line('No upcoming session','',action('data-schedule','Schedule','plus')))+
        '<h3>Recent activity</h3>'+(r.latest?visit(r.latest,true):line('No completed sessions',''))+
        line('Treatment Plan',matchesClient(r,'review',new Date(),planEvery())?'Review due':c.plan_updated?'Updated '+displayDate(localDay(new Date(c.plan_updated))):'No plan yet',action('data-plan','Open plan','pin'))+
        (!hidden && due?line('Outstanding balance',due,link('Payments')):'')+
        line('Consent',care.consent,link('Details'));
    }else if(tab==='Sessions'){
      body=`<input type="search" id="visit-search" aria-label="Search sessions" placeholder="Search sessions" value="${escape(sessionQuery)}"><div id="visit-list">${history(r)}</div>`;
    }else if(tab==='Payments')body=payments(r);
    else if(tab==='Files')body=line('Resources','Client files and shared resources',action('data-resources','Browse','folder'))+
      line('Templates','Client documents',action('data-templates','Browse','rows'));
    else body=`<div class="profile-fields">${metric('Client ID',c.id)}${metric('Completed sessions',String(r.count))}
      ${metric('First session',date(r.first))}${metric('Latest session',date(r.latest))}
      ${metric('Consent',care.consent)}${metric('Consent review',care.review)}
      ${hidden?'':metric('Contact',c.contact)+metric('Emergency contact',[care.emergency,care.relationship,care.phone,care.emergency&&(care.permission?'Permission recorded':'No permission recorded'),care.instructions].filter(Boolean).join(' · '))}
      ${discreet()?'':metric('Concerns',c.concerns)+metric('Source',c.source)+metric('Client details',c.details)}</div>
      ${action('data-profile-edit','Edit profile','edit')}`;
    return `<section class="client-page">
      ${desk?'':action('data-back','Directory','left')}
      <div class="profile-title">${identity(c,discreet()?'':[c.pronouns,c.age].filter(Boolean).join(' · '))}
        ${pin(c)}${action('data-schedule','Schedule','plus')}
        ${action('data-options aria-expanded="false"','More actions','more',true)}</div>
      <div class="profile-options" hidden>${action('data-profile-edit','Edit profile','edit')}${action('data-timeline="'+escape(c.id)+'"','Timeline','clock')}</div>
      <div class="client-tabs">${tabs.map(t=>action('data-tab="'+t+'" aria-pressed="'+(tab===t)+'"',t)).join('')}</div>
      <div class="profile-content">${body}</div></section>`;
  }
  function remember(){
    const list=results.querySelector('.directory-list'),page=results.querySelector('.client-page');
    if(list)directoryScroll=list.scrollTop;
    if(page)detailScroll=page.scrollTop;
    const side=results.querySelector('.desk-list');
    if(side)listScroll=side.scrollTop;
  }
  function render(focusClient=false,resetPage=false){
    remember();
    if(resetPage)detailScroll=0;
    clearTimeout(timer);
    const data=getData(),desk=layout()==='desk',hidden=privateMode(),now=new Date();
    for(const button of document.querySelectorAll('[data-layout]'))
      button.setAttribute('aria-pressed',String(button.dataset.layout===layout()));
    $('#client-discreet').setAttribute('aria-pressed',String(discreet()));
    search.placeholder=discreet()?'ID or date':'Search clients';
    search.title=discreet()?'Search by ID or date':hidden?'Search by name, ID or session':'Search by name, ID, contact or session';
    if(hidden && filter.value==='due')filter.value='';
    if(hidden && sort.value==='balance')sort.value='updated';
    filter.querySelector('[value=due]').hidden=sort.querySelector('[value=balance]').hidden=hidden;
    const terms=search.value.trim().toLowerCase().split(/\s+/);
    const records=clientRecords(data,now).filter(r=>{
      if(!matchesClient(r,filter.value,now,planEvery()))return false;
      if(!terms[0])return true;
      const c=r.client;
      const text=[discreet()?'':c.name,c.id,discreet()?'':c.source,hidden?'':c.contact,...r.sessions.map(s=>
        [s.day,sessionDate(s),visitLabel(s),discreet()?'':s.summary].join(' '))].join(' ').toLowerCase();
      return terms.every(t=>text.includes(t));
    });
    const outstanding=r=>r.totals.get(preferences().currency)?.due??0;
    const latest=r=>r.latest?r.latest.day+r.latest.end:'';
    const name=r=>discreet()?r.client.id:r.client.name;
    const order={
      next:(a,b)=>(a.next?a.next.day+a.next.start:'z').localeCompare(b.next?b.next.day+b.next.start:'z'),
      az:(a,b)=>name(a).localeCompare(name(b)),za:(a,b)=>name(b).localeCompare(name(a)),
      count:(a,b)=>b.count-a.count,latest:(a,b)=>latest(b).localeCompare(latest(a)),
      updated:(a,b)=>b.updated.localeCompare(a.updated),balance:(a,b)=>outstanding(b)-outstanding(a)
    };
    sort.querySelector('[value=balance]').textContent='Highest balance ('+preferences().currency+')';
    records.sort((a,b)=>Number(!!b.client.care.pinned)-Number(!!a.client.care.pinned)||order[sort.value](a,b));
    const count=records.length;
    $('#client-count').textContent=(count===data.patients.length?count:count+' of '+data.patients.length)+
      (data.patients.length===1?' client':' clients');
    const active=records.find(r=>r.client.id===selected)??(desk?records[0]:null);
    if(selected!==active?.client.id){
      choose(active?.client.id);
      resetPage=true;
    }
    results.classList.toggle('client-desk',desk&&!!count);
    if(!count){
      results.innerHTML=data.patients.length?empty('search','No matching clients','Try another search or filter.'):
        empty('clients','No clients yet','Create a profile or schedule an appointment in Calendar.')+'<button class="quiet empty-action" data-empty="client">New client</button>';
    }else if(desk){
      results.innerHTML='<div class="desk-list">'+records.map(r=>summary(r,true)).join('')+'</div>'+details(active,true);
      results.firstElementChild.scrollTop=listScroll;
    }else if(active)results.innerHTML=details(active,false);
    else{
      results.innerHTML=`<div class="directory-list"><div class="directory-head"><span>Client</span><span>Next session</span>
        <span>Last session</span><span>${hidden?'Sessions':'Balance'}</span></div>${records.map(r=>summary(r,false)).join('')}</div>`;
      results.firstElementChild.scrollTop=directoryScroll;
    }
    const page=results.querySelector('.client-page');
    if(page)page.scrollTop=detailScroll;
    const input=$('#visit-search');
    if(input)input.oninput=()=>{
      sessionQuery=input.value;
      $('#visit-list').innerHTML=history(active);
    };
    if(focusClient){
      enter(page,5,0);
      const target=results.querySelector('.client-summary[aria-pressed=true], [data-back]');
      target?.focus({preventScroll:true});
      target?.scrollIntoView({block:'nearest'});
    }
    const nearest=data.appointments.reduce((min,s)=>{
      const end=Date.parse(s.day+'T'+s.end);
      return !s.cancelled && end>now?Math.min(end,min):min;
    },new Date().setHours(24,0,0,0));
    timer=setTimeout(()=>render(),Math.max(100,nearest-Date.now()+100));
  }
  function choose(id){
    selected=id;
    tab='Overview';
    sessionQuery='';
    folded.clear();
    detailScroll=0;
  }
  function show(id){
    if(id){
      filter.value=search.value='';
      if(selected!==id)choose(id);
    }
    render(Boolean(id),!!id);
  }
  function addPayment(p) {
    const row = document.createElement('div');
    row.className = 'payment-entry';
    row.innerHTML = `<label>Amount<input required inputmode="decimal" maxlength="14" name="amount"></label>
      <label>Paid on<input required type="date" name="day"></label>
      <label>Method<select name="method"><option value="">Unspecified</option>${paymentMethods.map(m=>'<option>'+m+'</option>').join('')}</select></label>
      <button type="button" class="icon-button" aria-label="Remove payment" title="Remove payment">${renderIcon('close')}</button>`;
    if (p.refund) {
      row.dataset.refund='yes';
      row.querySelector('label').firstChild.textContent='Refund';
      row.querySelectorAll('label')[1].firstChild.textContent='Refunded on';
    }
    row.querySelector('[name=amount]').value = amount(Math.abs(p.amount),fields.currency.value);
    row.querySelector('[name=day]').value = p.day;
    row.querySelector('select').value = p.method;
    row.querySelector('button').onclick = () => row.remove();
    entries.append(row);
  }
  function openBill(s) {
    billingSession = s;
    form.reset();
    showFormError(form);
    $('#billing-session').textContent = getData().patients.find(c=>c.id===s.patient_id).name+' · '+sessionDate(s);
    fields.currency.value = s.bill?.currency ?? preferences().currency;
    fields.currency.disabled = Boolean(s.bill?.payments.length);
    fields.fee.value = amount(s.bill?.fee==null?null:s.bill.fee+(s.bill.waiver||0),fields.currency.value);
    fields.waiver.value=amount(s.bill?.waiver,fields.currency.value);
    $('#corrections').hidden=!s.bill?.audit?.length;
    $('#corrections div').textContent=(s.bill?.audit??[]).slice().reverse().map(r=>new Date(r.at).toLocaleString()+' · Prior fee '+money(r.fee??0,r.currency)+' · Waived '+money(r.waiver||0,r.currency)+' · '+r.payments.map(p=>p.day+' '+money(p.amount,r.currency)+' '+p.method).join(', ')).join('\n');
    entries.replaceChildren();
    s.bill?.payments.forEach(addPayment);
    $('#billing-dialog').showModal();
  }
  $('#billing-dialog').addEventListener('close',()=>{
    billingSession = undefined;
    form.reset();
    entries.replaceChildren();
    $('#billing-session').textContent = '';
  });
  function readBill() {
    const currency = fields.currency.value;
    const payments = Array.from(entries.children,row=>({
      amount:parseFee(row.querySelector('[name=amount]').value,currency)*(row.dataset.refund?-1:1),refund:!!row.dataset.refund,
      day:row.querySelector('[name=day]').value, method:row.querySelector('select').value
    }));
    const gross=parseFee(fields.fee.value,currency),waiver=parseFee(fields.waiver.value,currency)||0;
    return validateBill({currency,fee:waiver?gross-waiver:gross,payments,waiver:waiver||undefined});
  }
  $('#refund').onclick=()=>{
    try {
      const paid=received(readBill(),localDay());
      if (paid<=0) throw new Error('Record the original payment first.');
      addPayment({amount:paid,day:localDay(),method:'',refund:true});
    } catch(error){showFormError(form,error.message);}
  };
  $('#add-payment').onclick = ()=>{
    try {
      const bill = readBill();
      const remaining = bill.fee - received(bill);
      if (remaining <= 0) throw new Error('Enter a session fee greater than the amount already paid.');
      showFormError(form);
      addPayment({ amount:remaining,day:localDay(),method:'' });
    } catch (error) { showFormError(form,error.message); }
  };
  async function saveBill(s,bill) {
    const result = await api('billing/'+s.id,'PUT',bill);
    s.bill = result.bill;
    getData().patients.find(c=>c.id===s.patient_id).updated = result.updated;
    if (!$('#clients').hidden) {
      const locate = () => results.querySelector('[data-bill="'+s.id+'"]');
      const offset = locate()?.getBoundingClientRect().top;
      render();
      const button = locate();
      if (button && offset !== undefined) {
        const panel = results.querySelector('.client-page') ?? results;
        panel.scrollTop += button.getBoundingClientRect().top - offset;
      }
    }
    billingChanged();
    highlight(results.querySelector('.client-stats'));
    notify('✓ Payments saved.');
  }
  form.onsubmit = event=>{
    event.preventDefault();
    submitDialog(form, async ()=>{
      await saveBill(billingSession,readBill());
      $('#billing-dialog').close();
    });
  };
  results.addEventListener('toggle',event=>{
    const key=event.target.dataset.month;
    if(!key||sessionQuery)return;
    if(event.target.open)folded.delete(key);else folded.add(key);
  },true);
  const listButtons=()=>Array.from(results.querySelectorAll('[data-client]'));
  results.onkeydown=event=>{
    const current=event.target.closest('[data-client]');
    if(!current||!['ArrowUp','ArrowDown'].includes(event.key))return;
    event.preventDefault();
    const buttons=listButtons(),target=buttons[buttons.indexOf(current)+(event.key==='ArrowDown'?1:-1)];
    if(layout()==='desk')target?.click();else target?.focus();
  };
  results.onclick=async event=>{
    const b=event.target.closest('button');
    if(!b)return;
    if(b.dataset.pin){
      if(saving)return;
      const client=getData().patients.find(c=>c.id===b.dataset.pin);
      try{
        saving=api('clients/pin','PUT',{clientId:client.id,pinned:!client.care.pinned});
        client.care.pinned=(await saving).pinned;
        render();
        const pinned=Array.from(results.querySelectorAll('[data-pin]')).find(el=>el.dataset.pin===client.id);
        pinned?.focus();
      }catch(error){notify(error.message);}finally{saving=undefined;}
      return;
    }
    if(b.hasAttribute('data-back')){
      const id=selected;
      choose();
      render();
      listButtons().find(el=>el.dataset.client===id)?.focus({preventScroll:true});
      return;
    }
    if(b.dataset.client){
      choose(b.dataset.client);
      render(true,true);
      return;
    }
    if(b.dataset.tab){
      tab=b.dataset.tab;
      render(false,true);
      enter(results.querySelector('.profile-content'));
      results.querySelector('.client-tabs [aria-pressed=true]')?.focus();
      return;
    }
    if(b.hasAttribute('data-options')){
      const options=results.querySelector('.profile-options');
      options.hidden=!options.hidden;
      b.setAttribute('aria-expanded',String(!options.hidden));
    }
    if(b.dataset.prepare)prepare(Number(b.dataset.prepare));
    if(b.hasAttribute('data-profile-edit'))edit(null,selected,true);
    if(b.hasAttribute('data-schedule'))edit(null,selected);
    if(b.hasAttribute('data-plan'))navigate('notes',undefined,selected);
    if(b.hasAttribute('data-resources'))practice.openResources(selected);
    if(b.hasAttribute('data-templates'))practice.openTemplates(selected);
    if(b.dataset.bill)reviewBill(Number(b.dataset.bill));
  };
  for(const button of document.querySelectorAll('[data-layout]')){
    button.onclick=async()=>{
      if(button.dataset.layout===layout())return;
      try{
        await saveOptions({layout:button.dataset.layout});
        if(layout()==='directory')choose();
        render(true,true);
        animate(results,[{opacity:.6},{opacity:1}],145);
      }catch(error){notify(error.message);}
    };
  }
  $('#client-discreet').onclick=async()=>{
    try{
      await saveOptions({discreet:discreet()?'off':'on'});
      search.value=sessionQuery='';
      render();
    }catch(error){notify(error.message);}
  };
  search.oninput=filter.onchange=()=>{
    choose();
    render(false,true);
    const list=results.querySelector('.directory-list,.desk-list');
    if(list)list.scrollTop=0;
  };
  sort.onchange=()=>{if(layout()==='directory')choose();render();};
  function reviewBill(id){
    const session=getData().appointments.find(s=>s.id===id);
    if(!session)return;
    if(!$('#payments').hidden && preferences().privacy!=='on')return openBill(session);
    if(privateMode()){notify('Turn off privacy and Discreet mode to view payments.');return;}
    if(selected!==session.patient_id)show(session.patient_id);
    if(tab!=='Payments'){tab='Payments';render(false,true);}
    openBill(session);
  }
  return {show,reviewBill,flush:()=>saving?.catch(()=>{}),hide(){
    clearTimeout(timer);
    remember();
    results.replaceChildren();
  }};
}
