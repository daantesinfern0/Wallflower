import test from 'node:test';
import assert from 'node:assert/strict';
import { openStore } from '../store.mjs';
import { clientRecords } from '../ui/clients.js';
import { paymentReport, reportLabels, shiftMonth } from '../ui/payment-report.js';

const payment = (day,amount,method='UPI') => ({ amount, day, method });
const session = (day,fee,payments=[],currency='INR') =>
  ({ day, end:'10:00', patient_id:'EX', bill:{currency,fee,payments} });
const data = appointments => ({ appointments, patients:[{id:'EX'}], clientSettings:{currency:'INR'} });
const report = (appointments,month,currency='INR',now='2026-12-16T11:00') =>
  paymentReport(data(appointments),month,currency,new Date(now));
const sum = (rows,field) => rows.reduce((total,row)=>total+row[field],0);

test('comparison dates keep the year when the previous month crosses January',()=>{
  assert.equal(reportLabels(report([],'2026-12')).prior,'vs 1–16 Nov');
  assert.equal(reportLabels(report([],'2026-01','INR','2026-01-16T11:00')).prior,'vs 1–16 Dec 2025');
});

test('register, daily receipts, refunds and outstanding rows reconcile to the same statement',()=>{
  const appointments=[
    session('2026-11-30',8000,[payment('2026-11-30',1000),payment('2026-12-02',2000)]),
    session('2026-12-02',7000,[payment('2026-11-25',7000),{...payment('2026-12-02',-2000),refund:true}]),
    session('2026-12-03',null),
    session('2026-12-07',1500,[payment('2026-12-08',1500)]),
    session('2026-12-18',9000,[payment('2026-12-12',3000)]),
    session('2026-12-04',2000,[payment('2026-12-22',2000)]),
    session('2026-12-05',5000,[payment('2026-12-05',5000)],'USD')
  ];
  const rows=[];
  const r=paymentReport(data(appointments),'2026-12','INR',new Date('2026-12-16T11:00'),rows);
  assert.deepEqual(r,report(appointments,'2026-12'));
  assert.deepEqual(rows.map(a=>a.status),['Partial','Partial','Missing fee','Paid','Advance','Unpaid']);
  assert.equal(rows[0].transactions[0].index,1);
  assert.equal(rows[1].transactions[0].refund,true);
  assert.equal(sum(rows,'due'),r.outstanding);
  assert.equal(r.weeks[0].days[1].received,0);
  assert.equal(r.weeks[0].days[1].transactions,2);
  const payments=rows.flatMap(row=>row.transactions);
  assert.equal(sum(payments,'amount'),r.received);
  for(const d of r.weeks.flatMap(w=>w.days))
    assert.equal(sum(payments.filter(p=>p.day===d.key),'amount'),d.received);
});

test('a late instalment settles earlier dues without changing the earlier statement',()=>{
  const records = [
    session('2026-10-31',10000,[payment('2026-10-31',2500),payment('2026-11-02',7500,'Cash')]),
    session('2026-11-01',6000,[payment('2026-11-01',1000,''),payment('2026-11-02',1000)]),
    session('2026-11-02',5000,[payment('2026-11-03',5000)])
  ];
  const oct=report(records,'2026-10'), nov=report(records,'2026-11');
  assert.equal(oct.received,2500);
  assert.equal(oct.partial,1);
  assert.equal(oct.outstanding,7500);
  assert.equal(nov.opening,oct.outstanding);
  assert.equal(nov.earlier,0);
  assert.equal(nov.outstanding,4000);
  assert.equal(nov.sessions,2);
  assert.equal(nov.paid,1);
  assert.equal(nov.partial,1);
  assert.equal(nov.averageFee,5500);
  assert.equal(nov.received,14500);
  assert.equal(nov.priorReceived,2500);
  assert.equal(nov.priorSessions,1);
  assert.equal(nov.payments,4);
  assert.deepEqual(Object.fromEntries(nov.methods),{Cash:7500,Unspecified:1000,UPI:6000});
  assert.equal(nov.weeks[0].label,'1 Nov');
  assert.equal(nov.weeks[0].received,1000);
  assert.equal(nov.weeks[1].days[0].received,8500);
  assert.equal(nov.weeks[1].methods.get('Cash'),7500);
  for (const field of ['received','sessions','fees','due','payments','paid','partial']) {
    assert.equal(sum(nov.weeks,field),nov[field]);
  }
  assert.equal(sum(nov.weeks.flatMap(w=>w.days),'received'),nov.received);
  assert.equal(nov.averageWeek,Math.round(nov.received/nov.weeks.length));
});

test('month-to-date uses local end times and payment dates, matching Clients',()=>{
  const records = [
    session('2026-11-16',1000,[payment('2026-11-16',1000)]),
    session('2026-11-17',1000,[payment('2026-11-17',1000)]),
    session('2026-12-16',2000,[payment('2026-12-17',2000)]),
    session('2026-12-17',3000,[payment('2026-12-15',2500)])
  ];
  const before = report(records,'2026-12','INR','2026-12-16T09:59');
  assert.equal(before.sessions,0);
  assert.equal(before.received,2500);
  assert.equal(before.refreshAt,+new Date('2026-12-16T10:00'));
  const r = report(records,'2026-12');
  assert.equal(r.sessions,1);
  assert.equal(r.unpaid,1);
  assert.equal(r.outstanding,2000);
  assert.equal(r.priorSessions,1);
  assert.equal(r.priorReceived,1000);
  assert.equal(r.through,'2026-12-16');
  assert.equal(r.weeks.at(-1).days.at(-1).number,16);
  const profile = clientRecords(data(records),new Date('2026-12-16T11:00'))[0];
  assert.equal(profile.totals.get('INR').due,r.outstanding);
  assert.equal(profile.totals.get('INR').paid,r.received+2000);
  assert.equal(report(records,'2026-12','INR','2026-12-17T11:00').outstanding,500);
});

test('prepaid, cancelled, waived, missing and mixed currency fees stay distinct',()=>{
  const records = [
    session('2026-10-31',10000,[payment('2026-09-30',2500)]),
    {...session('2026-10-01',7500,[payment('2026-10-02',5000)]),cancelled:1},
    session('2026-11-01',4000,[payment('2026-10-04',1000)]),
    session('2026-10-31',null), session('2026-10-31',0),
    {day:'2026-10-03',end:'12:00'}, session('2026-10-31',8000,[],'USD')
  ];
  const r=report(records,'2026-10');
  assert.equal(r.sessions,4);
  assert.equal(r.free,1);
  assert.equal(r.missing,2);
  assert.equal(r.averageFee,5000);
  assert.equal(r.received,6000);
  assert.equal(r.advance,2500);
  assert.equal(r.otherReceipts,6000);
  assert.equal(r.outstanding,7500);
  assert.equal(r.opening+r.fees-r.received-r.advance+r.otherReceipts,r.outstanding);
  const usd=report(records,'2026-10','USD');
  assert.equal(usd.sessions,1);
  assert.equal(usd.outstanding,8000);
  assert.equal(usd.received,0);
});

test('month boundaries, short comparisons, leap days, six-week grids and empty reports',()=>{
  assert.equal(shiftMonth('2026-01',-1),'2025-12');
  assert.equal(shiftMonth('2025-12',1),'2026-01');
  const r=report([],'2024-02');
  assert.equal(r.weeks[0].days[0].column,3);
  assert.equal(r.weeks.at(-1).days.at(-1).number,29);
  assert.equal(report([],'2026-03').weeks.length,6);
  assert.equal(report([],'2026-03','INR','2026-03-30T09:00').priorThrough,'2026-02-28');
  assert.equal(reportLabels(r).average,'—');
  assert.equal(reportLabels(r).receiptsDelta,'No change');
  for (const month of ['2026-13','2027-01','2026-00','bad',null]) assert.throws(()=>report([],month));
  assert.throws(()=>report([],'2026-10','XXX'));
});

test('billing edits, moves, removal, privacy and restored layouts agree across report sources',t=>{
  const db=openStore(':memory:');
  t.after(()=>db.close());
  const patient={newId:'EX',name:'Fictional Example',contact:'',photo:'',details:'',age:'',pronouns:'',concerns:'',source:''};
  db.saveClientSettings({currency:'INR',fee:10000,layout:'cards',paymentLayout:'calendar'});
  const id=db.saveAppointment({patient,day:'2026-10-03',start:'09:00',end:'10:00',title:'Example',summary:''});
  const read=()=>{
    const args=['2026-10','INR',new Date('2026-12-16T11:00')];
    const r=paymentReport(db.snapshot(),...args);
    assert.deepEqual(paymentReport(db.paymentData(),...args),r);
    return r;
  };
  assert.equal(read().outstanding,10000);
  db.saveBill(id,{currency:'INR',fee:12000,payments:[payment('2026-10-05',5000)]});
  assert.equal(read().outstanding,7000);
  db.moveAppointment(id,'2026-11-10');
  assert.equal(read().sessions,0);
  assert.equal(read().outstanding,0);
  assert.equal(read().received,5000);
  db.cancelAppointment(id);
  assert.equal(read().otherReceipts,5000);
  const saved=db.backup();
  db.saveClientSettings({privacy:'on',paymentLayout:'overview'});
  assert.throws(()=>db.paymentData(),/privacy/);
  assert.throws(()=>db.saveClientSettings({paymentLayout:'invalid'}));
  db.restore(saved);
  assert.equal(db.snapshot().clientSettings.paymentLayout,'calendar');
  db.saveClientSettings({paymentLayout:'register'});
  assert.equal(db.snapshot().clientSettings.paymentLayout,'register');
  assert.equal(db.snapshot().clientSettings.layout,'cards');
  assert.equal(read().received,5000);
});
