import { localDay, paymentReport, reportLabels, shiftMonth, statuses } from './payment-report.js';
import { amount } from './money.js';

const count = (n,label) => n+' '+label+(n===1?'':'s');
const row = (label,value) => `<div class="payment-line-item"><span>${label}</span><strong>${value}</strong></div>`;
const reset = '<button class="quiet compact" data-week="-1">Full month</button>';
const weekDetails = (group,cash) => count(group.sessions,'session')+' · '+statuses(group)+
  (group.label ? ' · '+cash(group.fees)+' in fees · '+cash(group.due)+' still due' : '');

function summaryCards(r,{cash,date,average,receiptsDelta,sessionsDelta,prior}) {
  const card = (label,value,detail,extra='') => `<div><span>${label}</span><strong>${value}</strong>
    <small>${detail}</small>${extra && '<small>'+extra+' '+prior+'</small>'}</div>`;
  return `<section class="payment-cards" aria-label="Month totals">
    ${card('Payments received',cash(r.received),count(r.payments,'payment'),receiptsDelta)}
    ${card('Outstanding',cash(r.outstanding),'As of '+date(r.through))}
    ${card('Sessions taken',r.sessions,r.paid+' fully paid',sessionsDelta)}
    ${card('Session fees',cash(r.fees),'Avg. '+average+' / session')}
  </section>${r.missing ? `<p class="amount-due">${count(r.missing,'completed session')} ${r.missing===1?'has':'have'} no fee set. Set fees in Clients to include them in balances and averages.</p>` : ''}`;
}

function overview(r,selected,{cash}) {
  const group = r.weeks[selected] ?? r;
  const max = Math.max(1,...r.weeks.map(w=>w.received));
  return `<div class="payment-columns">
    <section class="payment-block">
      <div class="payment-heading"><h2>Weekly receipts</h2><span>Avg. ${cash(r.averageWeek)} / week</span></div>
      <div class="payment-bars">${r.weeks.map((w,i)=>`
        <button data-week="${i}" aria-pressed="${selected===i}" title="Show breakdown for ${w.label}">
          <span>${w.label}</span><progress aria-hidden="true" max="${max}" value="${w.received}"></progress>
          <strong>${cash(w.received)}</strong>
        </button>`).join('')}</div>
      <small>By payment date · Select a week to see its breakdown</small>
    </section>
    <section class="payment-block" aria-live="polite">
      <div class="payment-heading"><h2>Payment methods</h2>${group!==r?reset:''}</div>
      <small>${group.label || r.title} · ${count(group.payments,'payment')} · ${cash(group.received)}</small>
      <div class="payment-methods">${Array.from(group.methods,([name,value])=>row(name,cash(value))).join('') ||
        '<p class="muted">No payments recorded for this period.</p>'}</div>
      <small>${weekDetails(group,cash)}</small>
    </section>
  </div>`;
}

function calendar(r,selected,{cash}) {
  const group = r.weeks[selected] ?? r;
  const compact = new Intl.NumberFormat('en-IN',{notation:'compact',maximumFractionDigits:1});
  const cell = n => n ? `<strong><span>${cash(n)}</span><abbr>${compact.format(Number(amount(n,r.currency)))}</abbr></strong>` : '–';
  const weekdays = ['Mon','Tue','Wed','Thu','Fri','Sat','Sun','Week'];
  return `<section class="payment-block payment-calendar">
    <div class="payment-heading"><h2>Payments by date</h2><span>Avg. ${cash(r.averageWeek)} / week</span></div>
    <div class="payment-grid">${weekdays.map(d=>'<small>'+d+'</small>').join('')}</div>
    ${r.weeks.map((w,i)=>`<button class="payment-grid" data-week="${i}" aria-pressed="${selected===i}"
      aria-label="${w.label}, ${cash(w.received)} received, ${count(w.sessions,'session')}">
      ${'<span></span>'.repeat(w.days[0].column)}
      ${w.days.map(d=>`<span class="payment-day" title="${d.key} · ${cash(d.received)} received · ${count(d.sessions,'session')}">
        <small>${d.number}</small>${cell(d.received)}</span>`).join('')}
      <span class="payment-week" title="${w.label} · ${cash(w.received)}">${cell(w.received)}</span>
    </button>`).join('')}
    <div class="payment-heading" aria-live="polite"><strong>${group.label || r.title} · ${cash(group.received)} received</strong>
      <span>${weekDetails(group,cash)}</span>${group===r?'':reset}</div>
  </section>`;
}

function balances(r,{cash,date}) {
  return `<section class="payment-balances">
    <div><h3>Outstanding balances</h3><small>As of ${date(r.through)}</small></div>
    <div><small>${r.title.split(' ')[0]} sessions</small><strong class="amount-due">${cash(r.due)}</strong></div>
    <div><small>Earlier sessions</small><strong class="amount-due">${cash(r.earlier)}</strong></div>
  </section>
  <small class="payment-reconciliation">Opening balance ${cash(r.opening)} + fees ${cash(r.fees)} − receipts ${cash(r.received)}
    ${r.advance ? ' − prior advances '+cash(r.advance) : ''}
    ${r.otherReceipts ? ' + receipts for upcoming or removed sessions '+cash(r.otherReceipts) : ''}
    = ${cash(r.outstanding)} outstanding</small>`;
}

export function createPayments({ $, empty, notify, getData, saveOptions }) {
  const panel = $('#payments'), content = $('#payment-summary'), currency = $('#payment-currency');
  const choices = panel.querySelectorAll('[data-payment-layout]');
  const download = $('[data-transfer="payments-pdf"]');
  let month, previousCurrent, previousDefault, report, timer, selected = -1;

  function render() {
    if (panel.hidden || !report) return;
    const labels = reportLabels(report);
    const layout = getData().clientSettings.paymentLayout || 'overview';
    for (const button of choices) button.setAttribute('aria-pressed',String(button.dataset.paymentLayout===layout));
    const body = layout === 'calendar' ? calendar : overview;
    content.innerHTML = summaryCards(report,labels) + body(report,selected,labels) + balances(report,labels);
  }

  function hide() {
    clearTimeout(timer);
    report = null;
    content.replaceChildren();
  }

  function show() {
    if (panel.hidden) return;
    hide();
    const data = getData(), settings = data.clientSettings;
    const hidden = settings.privacy === 'on';
    for (const el of panel.querySelectorAll('.payment-period,.client-actions')) el.hidden = hidden;
    download.disabled = hidden;
    if (hidden) {
      $('#payment-range').textContent = 'Privacy mode';
      content.innerHTML = empty('hidden','Payments hidden','Use the eye in the top bar to show payment details.');
      return;
    }
    const now = new Date(), current = localDay(now).slice(0,7);
    if (!month || month > current || (month===previousCurrent && month!==current)) {
      month = current;
      selected = -1;
    }
    previousCurrent = current;
    const codes = new Set([settings.currency]);
    for (const s of data.appointments) if (s.bill) codes.add(s.bill.currency);
    const code = previousDefault === settings.currency && codes.has(currency.value) ? currency.value : settings.currency;
    previousDefault = settings.currency;
    currency.replaceChildren(...Array.from(codes,c=>new Option(c,c)));
    currency.value = code;
    currency.hidden = codes.size===1;
    report = paymentReport(data,month,code,now);
    $('#payment-range').textContent = reportLabels(report).range+' · '+code;
    $('#payment-month').textContent = report.title;
    $('#payment-current').disabled = $('#payment-next').disabled = month===current;
    $('#payment-prev').disabled = month==='0001-01';
    render();
    timer = setTimeout(show,report.refreshAt-Date.now()+100);
  }

  function changeMonth(next) {
    month = next;
    selected = -1;
    show();
  }
  $('#payment-prev').onclick = ()=>changeMonth(shiftMonth(month,-1));
  $('#payment-next').onclick = ()=>changeMonth(shiftMonth(month,1));
  $('#payment-current').onclick = ()=>changeMonth(undefined);
  currency.onchange = show;
  for (const button of choices) button.onclick = async ()=>{
    try { await saveOptions({paymentLayout:button.dataset.paymentLayout}); render(); }
    catch (error) { notify(error.message); }
  };
  content.onclick = event=>{
    const button = event.target.closest('[data-week]');
    if (!button) return;
    const index = Number(button.dataset.week);
    const focus = index===-1 ? selected : index;
    selected = selected===index ? -1 : index;
    render();
    content.querySelector('[data-week="'+focus+'"]')?.focus({preventScroll:true});
  };
  return { show, hide, selection:()=>({month,currency:report.currency,title:report.title}) };
}
