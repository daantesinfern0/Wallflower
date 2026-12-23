import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { openStore } from '../store.mjs';
import { clientRecords, matchesClient } from '../ui/clients.js';
import { parseFee, amount, received } from '../ui/money.js';
import { encryptBackup, decryptBackup } from '../transfer.mjs';

function workspace(t) {
  const db = openStore(':memory:');
  t.after(() => db.close());
  return db;
}

const client = { newId:'EX-1',name:'Fictional Example',contact:'sample@example.com',pronouns:'',age:'',details:'',
  concerns:'',photo:'',source:'Referral' };
const existing = { ...client,id:client.newId };
const appointment = (day,patient=existing) => ({
  patient, day, start:'09:00',end:'10:00',title:'Example',summary:'',mode:'Online',session_type:'Individual'
});
const at = (db,time) => clientRecords(db.snapshot(),new Date(time))[0];

test('client filters track scheduling, notes, review intervals and payments',t=>{
  const db=workspace(t),now=new Date('2026-01-08T12:00');
  const past=db.saveAppointment({...appointment('2026-01-08',client),terms:{currency:'USD',fee:12000}});
  const match=(key,every=1)=>matchesClient(clientRecords(db.snapshot(),now)[0],key,now,every);
  for(const key of ['today','missing','unscheduled','due','review'])assert.ok(match(key),key);
  assert.equal(match('review',2),false);
  db.saveNote(past,'<p>Fictional session</p>','Fictional session');
  db.saveBill(past,{currency:'USD',fee:12000,payments:[{amount:12000,day:'2026-01-08',method:''}]});
  const next=db.saveAppointment(appointment('2026-01-09'));
  for(const key of ['missing','due','unscheduled'])assert.equal(match(key),false,key);
  assert.ok(match('upcoming'));
  db.cancelAppointment(next);
  assert.equal(match('upcoming'),false);
  assert.ok(match('unscheduled'));
});

test('client desk, discreet preference and pin survive restore without changing the client status',t=>{
  const db=workspace(t),target=workspace(t);
  db.saveAppointment(appointment('2026-01-08',client));
  db.saveClientSettings({layout:'desk',discreet:'on'});
  db.library.care(client.newId,{...db.library.care(client.newId),status:'On hold',pinned:true});
  target.restore(db.backup());
  const data=target.snapshot();
  assert.equal(data.clientSettings.layout,'desk');
  assert.equal(data.clientSettings.discreet,'on');
  assert.equal(data.patients[0].care.status,'On hold');
  assert.ok(matchesClient(clientRecords(data)[0],'pinned'));
  target.saveClientSettings({layout:'directory'});
  assert.equal(target.snapshot().clientSettings.layout,'directory');
  assert.throws(()=>target.saveClientSettings({discreet:'bad'}));
});
const payment = {amount:40000,day:'2026-01-01',method:'Cash'};

test('a standalone profile can have a plan before its first booking and survives restore', t=>{
  const db=workspace(t);
  const id=db.createClient(client);
  assert.equal(id,client.newId);
  assert.throws(()=>db.createClient({...client,name:'Duplicate'}));
  const [record]=clientRecords(db.snapshot());
  assert.equal(record.client.name,client.name);
  assert.equal(record.count,0);
  assert.equal(record.next,undefined);
  assert.deepEqual(record.sessions,[]);
  assert.deepEqual(db.backup().billing,[]);
  db.savePlan(id,'<p>Example plan</p>');
  const restored=workspace(t);
  restored.restore(db.backup());
  assert.equal(restored.snapshot().appointments.length,0);
  restored.saveAppointment(appointment('2026-01-01'));
  assert.equal(restored.snapshot().patients.length,1);
  assert.equal(restored.snapshot().appointments[0].patient_id,id);
  assert.equal(restored.getPlan(id).html,'<p>Example plan</p>');
});

test('client records follow appointment end time, rescheduling and removal without losing payments', t=>{
  const db = workspace(t);
  db.saveClientSettings({currency:'INR',fee:100000});
  const id = db.saveAppointment(appointment('2026-01-01',client));
  const later = db.saveAppointment(appointment('2026-01-03'));
  assert.equal(at(db,'2026-01-01T09:59').count,0);
  assert.equal(at(db,'2026-01-01T10:00').count,1);
  db.saveBill(id,{currency:'INR',fee:100000,payments:[payment]});
  const check = ()=>at(db,'2026-01-02T11:00');
  assert.deepEqual(check().totals.get('INR'),{paid:40000,due:60000});
  assert.equal(check().next.id,later);
  db.moveAppointment(later,'2025-12-21');
  assert.equal(check().count,2);
  assert.equal(check().first.id,later);
  assert.equal(check().latest.id,id);
  db.cancelAppointment(id);
  assert.equal(check().count,1);
  assert.equal(check().latest.id,later);
  assert.deepEqual(check().totals.get('INR'),{paid:40000,due:100000});
  db.cancelAppointment(later);
  assert.equal(check().count,0);
  assert.equal(check().first,undefined);
  assert.equal(db.snapshot().patients.length,1);
});

test('renaming a client and ID preserves all notes, plans, sessions and billing atomically', t=>{
  const db=workspace(t);
  const id=db.saveAppointment(appointment('2026-01-01',client));
  db.saveAppointment(appointment('2026-01-08'));
  db.saveAppointment(appointment('2026-01-02',{...client,newId:'EX-2'}));
  db.saveNote(id,'<p>Example</p>','Example');
  db.savePlan('EX-1','<p>Plan</p>');
  db.saveBill(id,{fee:40000,currency:'INR',payments:[payment]});
  assert.throws(()=>db.saveClient({...existing,newId:'EX-2'}));
  assert.equal(db.getPlan('EX-1').html,'<p>Plan</p>');
  db.saveClient({...existing,newId:'EX-3',name:'Changed Example',source:'Website',archived:true});
  const state=db.snapshot();
  assert.equal(state.patients.find(c=>c.id==='EX-3').archived,'yes');
  assert.equal(state.appointments.filter(s=>s.patient_id==='EX-3').length,2);
  assert.equal(db.getPlan('EX-3').html,'<p>Plan</p>');
  assert.equal(db.getPlan('EX-1'),null);
  assert.equal(db.exportNotes(id,true).patient.name,'Changed Example');
  assert.equal(db.getNote(id).preview,'Example');
  assert.equal(received(state.appointments[0].bill),40000);
  db.saveAppointment(appointment('2026-02-02',{...existing,id:'EX-3'}));
  assert.equal(db.snapshot().patients.find(c=>c.id==='EX-3').archived,'');
});

test('deleting an archived client removes all linked records and leaves unrelated data intact', t=>{
  const db=workspace(t);
  const keep=db.saveAppointment(appointment('2026-01-02',{...client,newId:'EX-2'}));
  db.savePlan('EX-2','<p>Other plan</p>');
  db.saveNote(keep,'<p>Other note</p>','Other note');
  db.saveBill(keep,{currency:'INR',fee:60000,payments:[payment]});
  db.addTask('daily','2026-01-01','Example task');
  db.saveClientSettings({currency:'INR',fee:75000,layout:'cards'});
  const expected=db.backup();
  const first=db.saveAppointment(appointment('2026-01-01',client));
  const removed=db.saveAppointment(appointment('2026-01-03'));
  db.saveAppointment(appointment('2030-01-01'));
  for (const id of [first,removed]) {
    db.saveNote(id,'<p>Example</p>','Example');
    db.saveBill(id,{currency:'INR',fee:50000,payments:[payment]});
  }
  db.cancelAppointment(removed);
  db.savePlan('EX-1','<p>Example plan</p>');
  db.saveClient({...existing,archived:true});
  const target=db.snapshot().patients.find(c=>c.id==='EX-1');
  const before=db.backup();
  assert.throws(()=>db.deleteClient(target.id,'stale'),/changed/);
  assert.deepEqual(db.backup(),before);
  db.deleteClient(target.id,target.updated);
  assert.deepEqual(db.backup(),expected);
  assert.equal(db.getClientProfile(target.id),undefined);
  assert.equal(db.getPlan(target.id),null);
  assert.equal(db.getNote(removed),null);
  assert.throws(()=>db.exportNotes(first,true));
  assert.deepEqual(db.paymentData().appointments.map(s=>s.id),[keep]);
  const restored=workspace(t);
  restored.restore(db.backup());
  assert.deepEqual(restored.snapshot(),db.snapshot());
});

test('a standalone profile and plan can be deleted without any appointments', t=>{
  const db=workspace(t);
  const id=db.createClient(client);
  db.savePlan(id,'<p>Example</p>');
  const {updated}=db.snapshot().patients[0];
  assert.throws(()=>db.deleteClient('unknown',updated));
  db.deleteClient(id,updated);
  assert.throws(()=>db.deleteClient(id,updated));
  assert.deepEqual(db.snapshot().patients,[]);
  db.createClient(client);
  assert.equal(db.getPlan(id),null);
});

test('new defaults never reprice a future booking or convert historical payments', t=>{
  const db=workspace(t);
  assert.deepEqual(db.snapshot().clientSettings,{currency:'INR',fee:null});
  db.saveClientSettings({currency:'INR',fee:123456});
  const first=db.saveAppointment(appointment('2030-01-01',client));
  db.saveBill(first,{currency:'INR',fee:123456,payments:[payment]});
  db.saveClientSettings({currency:'USD',fee:3900});
  db.saveAppointment({...appointment('2030-01-02'),id:first});
  db.saveAppointment(appointment('2030-01-03'));
  assert.deepEqual(db.snapshot().appointments[0].bill,{currency:'INR',fee:123456,payments:[payment]});
  assert.deepEqual(db.snapshot().appointments[1].bill,{currency:'USD',fee:3900,payments:[]});
  const record=at(db,'2031-01-01T00:00');
  assert.deepEqual(record.totals.get('INR'),{paid:40000,due:83456});
  assert.deepEqual(record.totals.get('USD'),{paid:0,due:3900});
  assert.throws(()=>db.saveBill(first,{currency:'INR',fee:1,payments:[payment]}));
  assert.equal(db.snapshot().appointments[0].bill.fee,123456);
});

test('minor units preserve decimal amounts and reject invalid fees',()=>{
  assert.equal(parseFee('1000.01','INR'),100001);
  assert.equal(parseFee('0.10','INR'),10);
  assert.equal(parseFee('1.00','JPY'),1);
  assert.equal(amount(parseFee('1.025','KWD'),'KWD'),'1.025');
  for(const text of ['-1','1.231','1e3','1234567890','NaN']) assert.throws(()=>parseFee(text,'INR'));
});

test('encrypted backup preserves profile settings and split payments, malformed restore rolls back', async t=>{
  const db=workspace(t), target=workspace(t);
  db.saveClientSettings({currency:'INR',fee:100000,privacy:'on',layout:'cards'});
  const id=db.saveAppointment(appointment('2026-01-01',client));
  db.saveBill(id,{currency:'INR',fee:100000,payments:[payment,{...payment,amount:60000,method:'UPI'}]});
  const secret=randomUUID();
  const file=await encryptBackup(db.backup(),secret);
  assert.equal(file.includes('payments'),false);
  const data=await decryptBackup(file,secret);
  target.restore(data);
  assert.deepEqual(target.snapshot(),db.snapshot());
  data.billing[0].payments[0].amount++;
  assert.throws(()=>target.restore(data));
  assert.deepEqual(target.snapshot(),db.snapshot());
  delete data.billing;
  delete data.clientSettings;
  for(const field of ['source','updated','archived']) delete data.patients[0][field];
  for(const field of ['session_type','mode']) delete data.appointments[0][field];
  target.restore(data);
  assert.equal(target.snapshot().appointments[0].bill,undefined);
  assert.equal(target.snapshot().patients[0].source,'');
  assert.equal(target.snapshot().clientSettings.fee,null);
});

test('an existing workspace gains client profiles without backfilling fees or changing appointments', t=>{
  const dir = mkdtempSync(join(tmpdir(),'wf-upgrade-'));
  const file = join(dir,'old.sqlite');
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const raw = new DatabaseSync(file);
  raw.exec(`
    CREATE TABLE patients (id TEXT PRIMARY KEY, name TEXT, contact TEXT, details TEXT, photo TEXT,
      pronouns TEXT, age TEXT, concerns TEXT);
    CREATE TABLE appointments (id INTEGER PRIMARY KEY, patient_id TEXT REFERENCES patients(id),
      title TEXT, day TEXT, start TEXT, end TEXT, summary TEXT, cancelled INTEGER DEFAULT 0);
    INSERT INTO patients VALUES ('EX-1','Example','','','','','','');
    INSERT INTO appointments VALUES (1,'EX-1','Example','2030-01-01','09:00','10:00','',0);
  `);
  raw.close();
  const db=openStore(file);
  try {
    assert.equal(db.snapshot().patients[0].source,'');
    assert.equal(db.snapshot().appointments[0].bill,undefined);
    db.moveAppointment(1,'2030-01-02');
    const record=at(db,'2031-01-01T00:00');
    assert.equal(record.latest.day,'2030-01-02');
    assert.equal(record.totals.size,0);
  } finally { db.close(); }
});

test('Windows protects the local billing key, survives restart and rejects swapped ciphertext',
  {skip:process.platform!=='win32'}, t=>{
    const dir=mkdtempSync(join(tmpdir(),'wf-synthetic-'));
    t.after(()=>rmSync(dir,{recursive:true,force:true}));
    const file=join(dir,'test.sqlite');
    let db=openStore(file);
    db.saveClientSettings({currency:'INR',fee:123456});
    const id=db.saveAppointment(appointment('2026-01-01',client));
    db.saveAppointment(appointment('2026-01-02'));
    db.saveBill(id,{currency:'INR',fee:123456,payments:[payment]});
    db.close();
    db=openStore(file);
    assert.equal(db.snapshot().appointments[0].bill.payments[0].method,'Cash');
    db.close();
    const raw=new DatabaseSync(file);
    assert.equal(raw.prepare('SELECT length(wrapped)>32 AS ok FROM billing_key').get().ok,1);
    assert.equal(raw.prepare("SELECT typeof(value) AS type FROM preferences WHERE key='fee'").get().type,'blob');
    for (const {sealed} of raw.prepare('SELECT sealed FROM billing').all()) {
      assert.equal(Buffer.from(sealed).includes('payments'),false);
    }
    raw.exec('UPDATE billing SET sealed=(SELECT sealed FROM billing WHERE appointment_id=1) WHERE appointment_id=2');
    raw.close();
    db=openStore(file);
    try { assert.throws(()=>db.snapshot(),/verified/); }
    finally { db.close(); }
  });
