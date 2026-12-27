import { currencies, money } from './money.js';

const pad = n => String(n).padStart(2, '0');
export function localDay(date = new Date()) {
  return String(date.getFullYear()).padStart(4, '0') + '-' + pad(date.getMonth()+1) + '-' + pad(date.getDate());
}

export function shiftMonth(month, delta) {
  const first = new Date(month+'-01T12:00');
  first.setMonth(first.getMonth()+delta);
  return localDay(first).slice(0,7);
}

function monthEnd(month) {
  const date = new Date(month+'-01T12:00');
  date.setMonth(date.getMonth()+1,0);
  return localDay(date);
}

function totals() {
  return { received:0, payments:0, methods:new Map(), fees:0, sessions:0, paid:0, partial:0,
    unpaid:0, free:0, missing:0, due:0 };
}

function addReceipt(group, payment) {
  group.received += payment.amount;
  group.payments++;
  const method = payment.method || 'Unspecified';
  group.methods.set(method,(group.methods.get(method) || 0) + payment.amount);
}

function addSession(group, fee, paid) {
  group.sessions++;
  if (fee == null) {
    group.missing++;
    return;
  }
  group.fees += fee;
  group.due += fee - paid;
  if (!fee) group.free++;
  else if (paid === fee) group.paid++;
  else if (paid) group.partial++;
  else group.unpaid++;
}

// Only the unlocked Payments view requests individual rows. Statements stay aggregate-only.
export function paymentReport({ appointments, clientSettings }, month, currency, now = new Date(), rows) {
  const today = localDay(now);
  if (typeof month !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month) ||
      month < '0001-01' || month > today.slice(0,7) || !currencies.includes(currency)) {
    throw new Error('Choose a valid month and currency.');
  }
  const start = month+'-01', last = monthEnd(month);
  const through = last < today ? last : today;
  const previous = shiftMonth(month,-1);
  const comparisonEnd = monthEnd(previous);
  const sameDay = previous+through.slice(7);
  const priorThrough = through < last && sameDay < comparisonEnd ? sameDay : comparisonEnd;
  const first = new Date(start+'T12:00');
  const offset = (first.getDay()+6)%7;
  const weeks = [], days = [];
  const short = first.toLocaleString('en-GB',{month:'short'});
  for (let i=0; i<Number(through.slice(-2)); i++) {
    const key = month+'-'+pad(i+1);
    if (!i || (i+offset)%7 === 0) weeks.push({ ...totals(), first:i+1, days:[] });
    const week = weeks.at(-1);
    const day = { number:i+1, key, received:0, transactions:0, sessions:0, column:(i+offset)%7 };
    week.days.push(day);
    week.label = (week.first === i+1 ? '' : week.first+'–') + (i+1)+' '+short;
    days.push(day);
  }
  const weekFor = key => weeks[Math.floor((Number(key.slice(-2))-1+offset)/7)];
  const report = { ...totals(), month, currency, through, weeks, priorThrough, priorReceived:0, priorSessions:0,
    title:first.toLocaleString('en-GB',{month:'long',year:'numeric'}), earlier:0, opening:0, advance:0,
    otherReceipts:0, refreshAt:new Date(now.getFullYear(),now.getMonth(),now.getDate()+1).getTime() };
  for (const s of appointments) {
    if ((s.bill?.currency ?? clientSettings.currency) !== currency) continue;
    const ends = new Date(s.day+'T'+s.end).getTime();
    if (!s.cancelled && ends > now) report.refreshAt = Math.min(report.refreshAt,ends);
    const completed = !s.cancelled && s.day <= through && ends <= now;
    if (completed && s.day >= previous+'-01' && s.day <= priorThrough) report.priorSessions++;
    let paid = 0, prepaid = 0;
    const transactions=rows?[]:null;
    for (const [index,p] of (s.bill?.payments ?? []).entries()) {
      if (p.day > through) continue;
      paid += p.amount;
      if (p.day < start) {
        prepaid += p.amount;
        if (p.day >= previous+'-01' && p.day <= priorThrough) report.priorReceived += p.amount;
        continue;
      }
      addReceipt(report,p);
      transactions?.push({...p,index});
      addReceipt(weekFor(p.day),p);
      const day=days[Number(p.day.slice(-2))-1];
      day.received+=p.amount;
      day.transactions++;
      if (!completed) report.otherReceipts += p.amount;
    }
    if (rows) {
      const fee=s.bill?.fee;
      const due=completed && fee!=null ? fee-paid : 0;
      const inMonth=completed && s.day>=start;
      if(inMonth || transactions.length || due>0){
        const status=s.cancelled?'Removed':!completed?'Advance':fee==null?'Missing fee':
          !fee?'No charge':!due?'Paid':paid?'Partial':'Unpaid';
        rows.push({session:s,transactions,inMonth,paid,due,status});
      }
    }
    if (!completed) continue;
    const fee = s.bill?.fee;
    if (s.day < start) {
      report.opening += (fee ?? 0) - prepaid;
      report.earlier += (fee ?? 0) - paid;
    } else {
      report.advance += prepaid;
      addSession(report,fee,paid);
      addSession(weekFor(s.day),fee,paid);
      days[Number(s.day.slice(-2))-1].sessions++;
    }
  }
  report.outstanding = report.earlier + report.due;
  report.averageWeek = Math.round(report.received/weeks.length);
  const known = report.sessions-report.missing;
  report.averageFee = known ? Math.round(report.fees/known) : null;
  return report;
}

export function statuses(group) {
  return [group.paid+' fully paid',group.partial+' partial',group.unpaid+' unpaid',
    group.free && group.free+' no charge',group.missing && group.missing+' missing fee'].filter(Boolean).join(' · ');
}

export function reportLabels(r) {
  const cash = n => money(n,r.currency).replace(/\.0+$/,'');
  const date = day => new Date(day+'T12:00').toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'});
  const change = (a,b,format) => (a===b ? 'No change' : (a>b ? '+' : '−')+format(Math.abs(a-b)));
  const range = day => (day.endsWith('-01') ? '' : '1–') + date(day);
  const priorRange = range(r.priorThrough);
  const prior = 'vs '+(r.priorThrough.slice(0,4)===r.through.slice(0,4) ? priorRange.replace(/ \d{4}$/, '') : priorRange);
  return { cash, date, prior, receiptsDelta:change(r.received,r.priorReceived,cash),
    sessionsDelta:change(r.sessions,r.priorSessions,String),
    range:range(r.through),
    average:r.averageFee == null ? '—' : cash(r.averageFee) };
}
