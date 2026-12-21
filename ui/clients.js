import { renderIcon } from './icons.js';
import { amount, money, parseFee, paymentMethods, received, validateBill } from './money.js';
import { localDay } from './payment-report.js';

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

export function createClients({ $, escape, avatar, empty, displayDate, sessionDate, practice,
  api, notify, getData, saveOptions, edit, submitDialog, showFormError, navigate }) {
  const results = $('#client-results'), search = $('#client-search');
  const filter = $('#client-filter'), sort = $('#client-sort');
  const form = $('#billing-form'), entries = $('#payment-entries');
  const fields = form.elements;
  let selected, billingSession, timer, saving;
  const preferences = () => getData().clientSettings;
  const privateMode = () => preferences().privacy === 'on';
  const layout = () => preferences().layout || 'profiles';
  const date = session => session ? displayDate(session.day) : '—';
  const metric = (label, value) => `<span class="client-field"><small>${label}</small>${escape(value || '—')}</span>`;
  const allSums = (r,key) => Array.from(r.totals, ([code, sums]) => sums[key] ? money(sums[key],code) : '')
    .filter(Boolean).join(' · ');
  const balance = r => {
    if (privateMode()) return '';
    const due = allSums(r,'due');
    return `<span class="client-field"><small>${allSums(r,'paid') || money(0,preferences().currency)} paid</small>
      ${due ? '<strong class="amount-due">' + due + ' due</strong>' : r.totals.size ? 'Settled' : 'No balance'}</span>`;
  };
  const identity = c => `<span class="client-identity">${avatar(c)}<span><strong>${escape(c.name)}</strong>
    <small>${escape(c.id)} · ${escape(c.archived?'Archived':c.care.status||'Active')}</small></span></span>`;
  function metrics(r) {
    const last = r.latest || r.next;
    return `<div class="client-metrics">${metric('First session',date(r.first))}${metric('Latest session',date(r.latest))}
      ${metric('Source',r.client.source)}${metric('Session type',last?.session_type || last?.title)}</div>`;
  }
  function summary(r, cards) {
    const c = r.client, active = c.id === selected;
    const count = r.count + (r.count === 1 ? ' session' : ' sessions');
    const content = cards
      ? identity(c) + '<span>' + count + '</span>' + metrics(r) + balance(r)
      : identity(c) + metric('Source',c.source) + metric(count,r.latest ? 'Latest · ' + date(r.latest) : '—') + balance(r) + renderIcon(active ? 'down' : 'right');
    return `<button class="client-summary" data-client="${escape(c.id)}" ${cards?'aria-pressed':'aria-expanded'}="${active}">${content}</button>`;
  }
  function sessionRow(s) {
    const bill = s.bill;
    const today = localDay();
    const paid = bill && received(bill,today);
    const hasFuturePayment = bill?.payments.some(p=>p.day>today);
    const full = bill?.fee > 0 && paid === bill.fee;
    const pending = new Date(s.day+'T'+s.end) > new Date();
    const type = s.title.toLocaleLowerCase().startsWith(s.session_type.toLocaleLowerCase()) ? '' : s.session_type;
    const label = [s.title,type,s.mode].filter(Boolean).map(escape).join(' · ');
    let payment = '';
    if (!privateMode()) {
      const fee = bill?.fee == null ? 'Set fee' : bill.fee === 0 ? 'No charge' : money(bill.fee,bill.currency);
      payment = `<div class="bill-actions"><button class="quiet compact" data-bill="${s.id}" title="Edit fee and payments">${fee}</button>
        ${bill?.fee ? `<label><input type="checkbox" data-paid="${s.id}" aria-label="Paid for ${sessionDate(s)}"
          ${full?'checked':''} ${hasFuturePayment?'disabled title="Edit the scheduled payment using the fee button"':''}>Paid</label>` : ''}</div>`;
    }
    return `<article class="visit">
      <div class="visit-head"><strong>${sessionDate(s)}${s.cancelled?' · Removed':pending?' · Scheduled':''}</strong>${payment}</div>
      <div class="muted">${label}</div>
      ${s.summary ? `<p>${escape(s.summary)}</p>` : ''}
      ${privateMode() || !bill ? '' : bill.payments.map((p,i)=>`<p class="payment-line">${money(p.amount,bill.currency)} ${p.refund?'refund':p.day>today?'scheduled':'received'} · ${displayDate(p.day)}${p.method?' · '+escape(p.method):''}
        ${!p.refund&&p.day<=today?'<button class="quiet compact" data-receipt="'+s.id+'-'+i+'">Receipt PDF</button>':''}</p>`).join('')}
      <div class="visit-actions">${s.cancelled?'':`<button class="quiet compact" data-edit="${s.id}">Edit appointment</button>`}
        ${!s.cancelled || s.note_updated ? `<button class="quiet compact" data-note="${s.id}">Open notes ${renderIcon('right')}</button>`:''}</div>
    </article>`;
  }
  function details(r, cards) {
    const c = r.client;
    const visits = r.sessions.filter(s=>!s.cancelled || s.note_updated || s.bill?.payments.length).reverse();
    return `<div class="client-details">
      <section><div class="client-heading">${cards ? identity(c) : '<h3>Client details</h3>'}
        <button class="quiet compact" data-profile-edit>${renderIcon('edit')} Edit profile</button></div>
        <p>${[c.pronouns,c.age && 'Age '+c.age].filter(Boolean).map(escape).join(' &nbsp; · &nbsp; ')}</p>
        ${privateMode()?'':metric('Contact',c.contact)}
        <div class="pro-actions"><strong class="consent-state">Consent · ${escape(c.care.consent)}</strong>
        ${c.care.review?'Review '+escape(c.care.review):''}
        <button class="quiet compact" data-timeline="${escape(c.id)}">Timeline</button></div>
        ${privateMode()||!c.care.emergency?'':metric('Emergency contact',[c.care.emergency,c.care.relationship,c.care.phone,c.care.permission?'Permission recorded':'No permission recorded',c.care.instructions].filter(Boolean).join(' · '))}
        ${metric('Concerns',c.concerns)}${metric('Client details',c.details)}
        ${metrics(r)}${metric('Next session',r.next && sessionDate(r.next))}
        <div class="visit-actions"><button class="quiet compact" data-plan>Treatment plan</button>
        <button class="quiet compact" data-resources>${renderIcon('folder')} Resources</button>
        <button class="quiet compact" data-templates>Templates</button>
        <button class="quiet compact" data-schedule>${renderIcon('plus')} Appointment</button></div>
      </section>
      <section><div class="client-heading"><h3>Session history</h3>${cards ? balance(r) : ''}</div>
        ${visits.map(sessionRow).join('') || '<p class="muted">No sessions to show.</p>'}</section>
    </div>`;
  }

  function render(focusClient = false) {
    clearTimeout(timer);
    const data = getData();
    const cards = layout() === 'cards';
    const hidden = privateMode();
    for (const button of document.querySelectorAll('[data-layout]')) {
      button.setAttribute('aria-pressed',String(button.dataset.layout === layout()));
    }
    if (hidden && filter.value === 'due') filter.value = '';
    if (hidden && sort.value === 'balance') sort.value = 'updated';
    filter.querySelector('[value=due]').hidden = sort.querySelector('[value=balance]').hidden = hidden;
    const terms = search.value.toLocaleLowerCase().trim().split(/\s+/);
    const records = clientRecords(data).filter(r => {
      const c = r.client;
      if (filter.value && filter.value!=='due' && filter.value!==(c.archived?'Archived':c.care.status||'Active') ||
          filter.value === 'due' && !allSums(r,'due')) return false;
      if (!terms[0]) return true;
      const text = [c.name,c.id,c.source,hidden?'':c.contact,...r.sessions.map(s=>
        [s.day,sessionDate(s),s.title,s.summary,s.session_type,s.mode].join(' '))].join(' ').toLocaleLowerCase();
      return terms.every(t=>text.includes(t));
    });
    const outstanding = r => r.totals.get(preferences().currency)?.due ?? 0;
    const latest = r => r.latest ? r.latest.day+r.latest.end : '';
    const order = {
      az: (a,b)=>a.client.name.localeCompare(b.client.name),
      za: (a,b)=>b.client.name.localeCompare(a.client.name),
      count: (a,b)=>b.count-a.count,
      latest: (a,b)=>latest(b).localeCompare(latest(a)),
      updated: (a,b)=>b.updated.localeCompare(a.updated),
      balance: (a,b)=>outstanding(b)-outstanding(a)
    };
    sort.querySelector('[value=balance]').textContent = 'Highest balance ('+preferences().currency+')';
    records.sort(order[sort.value]);
    const count = records.length;
    $('#client-count').textContent = (count===data.patients.length ? count : count+' of '+data.patients.length) +
      (data.patients.length===1?' client':' clients');
    const active = records.find(r=>r.client.id===selected) ?? (cards ? records[0] : null);
    selected = active?.client.id;
    results.classList.toggle('card-layout',cards && !!count);
    if (!count) {
      results.innerHTML = data.patients.length ? empty('search','No matching clients','Try another search or filter.') :
        empty('clients','No clients yet','Create a profile or schedule an appointment in Calendar.')+'<button class="quiet empty-action" data-empty="client">New client</button>';
    } else if (cards) {
      const scroll = results.querySelector('.client-cards')?.scrollTop || 0;
      results.innerHTML = '<div class="client-cards">'+records.map(r=>summary(r,true)).join('')+'</div>'+details(active,true);
      results.firstElementChild.scrollTop=scroll;
    } else {
      results.innerHTML = records.map(r=>'<article class="client-record">'+summary(r,false)+
        (active===r ? details(r,false) : '')+'</article>').join('');
    }
    if (focusClient) {
      const button = results.querySelector('.client-summary:is([aria-expanded=true],[aria-pressed=true])');
      button?.focus({preventScroll:true});
      button?.scrollIntoView({block:'nearest'});
    }
    const now = Date.now();
    const nearest = data.appointments.reduce((min,s)=>{
      const end = Date.parse(s.day+'T'+s.end);
      return !s.cancelled && end>now ? Math.min(end,min) : min;
    }, new Date().setHours(24,0,0,0));
    if (Number.isFinite(nearest)) timer = setTimeout(()=>render(), Math.min(2147483647,nearest-now+100));
  }
  function show(id) {
    if (id) {
      filter.value = search.value = '';
      selected = id;
    }
    render(Boolean(id));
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
    $('#billing-session').textContent = getData().patients.find(c=>c.id===selected).name+' · '+sessionDate(s);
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
        const panel = results.querySelector('.card-layout > .client-details') ?? results;
        panel.scrollTop += button.getBoundingClientRect().top - offset;
      }
    }
    notify('Payments saved.');
  }
  form.onsubmit = event=>{
    event.preventDefault();
    submitDialog(form, async ()=>{
      await saveBill(billingSession,readBill());
      $('#billing-dialog').close();
    });
  };
  results.onchange = async event=>{
    const box = event.target.closest('[data-paid]');
    if (!box || privateMode()) return;
    if (saving) { box.checked = !box.checked; return; }
    results.inert = true;
    try {
      const s = getData().appointments.find(s=>s.id===Number(box.dataset.paid));
      const bill = structuredClone(s.bill);
      if (box.checked) bill.payments.push({amount:bill.fee-received(bill),day:localDay(),method:''});
      else bill.payments.pop();
      saving = saveBill(s,bill);
      await saving;
    } catch(error) {
      box.checked = !box.checked;
      notify(error.message);
    } finally { saving = undefined; results.inert = false; }
  };
  results.onclick = event=>{
    const b = event.target.closest('button');
    if (!b) return;
    if (b.dataset.client) {
      const id = b.dataset.client;
      selected = selected===id && layout()==='profiles' ? undefined : id;
      render();
      Array.from(results.querySelectorAll('[data-client]')).find(el=>el.dataset.client===id)?.focus({preventScroll:true});
    }
    if (b.hasAttribute('data-profile-edit')) edit(null,selected,true);
    if (b.hasAttribute('data-schedule')) edit(null,selected);
    if (b.hasAttribute('data-plan')) navigate('notes',undefined,selected);
    if (b.hasAttribute('data-resources')) practice.openResources(selected);
    if (b.hasAttribute('data-templates')) practice.openTemplates(selected);
    if (b.dataset.bill && !privateMode()) openBill(getData().appointments.find(s=>s.id===Number(b.dataset.bill)));
  };
  for (const button of document.querySelectorAll('[data-layout]')) {
    button.onclick = async ()=>{
      try { await saveOptions({ layout:button.dataset.layout }); render(true); }
      catch(error) { notify(error.message); }
    };
  }
  search.oninput = filter.onchange = sort.onchange = ()=>{ render(); results.scrollTop=0; };
  function reviewBill(id) {
    const session=getData().appointments.find(s=>s.id===id);
    if (session && !privateMode()) openBill(session);
  }
  return { show, reviewBill, flush: () => saving?.catch(()=>{}), hide() { clearTimeout(timer); results.replaceChildren(); } };
}
