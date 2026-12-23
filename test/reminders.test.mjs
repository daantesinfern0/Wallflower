import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { openStore } from '../store.mjs';
import { buildReminders, reminderOptions, deadlineValue } from '../reminders.mjs';
import { desktopMessage, startDesktopAlerts } from '../desktop-alerts.mjs';
import { encryptBackup, decryptBackup } from '../transfer.mjs';

const today='2026-01-05';
const at=time=>new Date(today+'T'+time);
const client={newId:'EX-1',name:'Fictional Example',photo:'',contact:'',details:'',pronouns:'',age:'',concerns:''};
const visit=(id,start,end,day=today)=>({id,day,start,end,patient_id:'EX-1',hasNote:true,bill:{fee:0,payments:[],currency:'INR'}});
const feed=(visits,now,settings={},tasks=[])=>buildReminders({visits,tasks,lastBackup:today},reminderOptions(settings),now);
const kinds=output=>output.items.map(i=>i.kind);
const workspace=t=>{
  const db=openStore(':memory:');
  t.after(()=>db.close());
  return db;
};

const lifetime=30*24*60*60*1000;
function exampleRecords(db) {
  const id=db.saveAppointment({patient:client,day:'2025-10-01',title:'Example',start:'10:00',end:'11:00',summary:'',
    terms:{currency:'INR',fee:90000}});
  db.saveBill(id,{currency:'INR',fee:90000,payments:[{amount:40000,day:'2025-10-02',method:'Cash'}]});
  db.savePlan(client.newId,'<p>Example plan</p>');
  const later=db.saveAppointment({patient:{...client,id:client.newId},day:'2025-11-01',title:'Example',start:'10:00',end:'11:00',summary:''});
  db.saveNote(later,'<p>Example</p>','Example');
  const task=db.addTask('daily',today,'Example');
  db.setDeadline(task.id,today+'T09:00');
  return id;
}
function records(db) {
  const data=db.backup();
  delete data.reminders;
  return data;
}

test('dismissals expire individually exactly 30 days after dismissal, including in a cached minute',t=>{
  const db=workspace(t);
  const id=exampleRecords(db), r=db.reminders, start=at('12:00:21');
  const before=records(db);
  const payment=r.get(start).items.find(i=>i.kind==='partial');
  const note=r.get(start).items.find(i=>i.kind==='note');
  r.act({action:'dismiss',key:payment.key},start);
  r.act({action:'dismiss',key:note.key},at('12:00:34'));
  const check=delta=>r.get(new Date(+start+lifetime+delta)).items.filter(i=>i.status==='dismissed').map(i=>i.kind);
  assert.deepEqual(check(-1),['note','partial']);
  assert.deepEqual(check(0),['note']);
  assert.deepEqual(check(13000),[]);
  const after=new Date(+start+lifetime+60000);
  assert.ok(!kinds(r.get(after)).includes('partial'));
  assert.deepEqual(records(db),before);
  db.saveBill(id,{currency:'INR',fee:90000,payments:[{amount:50000,day:today,method:'Cash'}]});
  assert.equal(r.get(after).items.find(i=>i.kind==='partial').balance,40000);
});

test('Clear all affects only dismissals and leaves source records, snoozes, reads and active reminders untouched',t=>{
  const db=workspace(t);
  const id=exampleRecords(db);
  const r=db.reminders, now=at('12:00'), before=records(db);
  const act=(kind,action)=>r.act({key:r.get(now).items.find(i=>i.kind===kind).key,action},now);
  act('note','dismiss');
  act('partial','dismiss');
  act('deadline','snooze');
  act('fee','read');
  const expected=r.get(now).items.filter(i=>i.status!=='dismissed');
  assert.deepEqual(r.act({action:'clearDismissed'},now).items,expected);
  assert.deepEqual(r.act({action:'clearDismissed'},now).items,expected);
  assert.deepEqual(records(db),before);
  assert.deepEqual(r.get(at('12:10')).items.map(i=>i.kind).sort(),['backup','deadline','fee']);
  db.saveNote(id,'<p>Saved</p>','Saved');
  r.get(at('12:11'));
  assert.equal(r.backup().states.filter(s=>s.status==='cleared').length,1);
});

test('cleared payment reminders stay out of the inbox when privacy or reminder switches change',t=>{
  const db=workspace(t), now=at('12:00');
  exampleRecords(db);
  const r=db.reminders;
  const key=r.get(now).items.find(i=>i.kind==='partial').key;
  r.act({key,action:'dismiss'},now);
  db.saveClientSettings({privacy:'on'});
  r.act({action:'clearDismissed'},now);
  db.saveClientSettings({privacy:'off'});
  r.configure({partial:false,unpaid:false,fees:false});
  r.get(now);
  r.configure({partial:true});
  assert.ok(!r.get(now).items.some(i=>i.key===key));
});

test('restoring and dismissing again restarts the 30-day window',t=>{
  const db=workspace(t);
  exampleRecords(db);
  const r=db.reminders, now=at('12:00');
  const key=r.get(now).items.find(i=>i.kind==='deadline').key;
  r.act({key,action:'dismiss'},now);
  r.act({key,action:'undo'},at('12:01'));
  r.act({key,action:'dismiss'},at('12:02'));
  const item=r.get(new Date(+now+lifetime)).items.find(i=>i.key===key);
  assert.equal(item.status,'dismissed');
  assert.equal(item.until,+at('12:02')+lifetime);
});

test('legacy dismissals get a full window and cleared reminders stay suppressed after encrypted migration',async t=>{
  t.mock.timers.enable({apis:['Date'],now:+at('12:00')});
  const db=workspace(t), target=workspace(t), now=new Date();
  exampleRecords(db);
  const r=db.reminders;
  const key=r.get(now).items.find(i=>i.kind==='partial').key;
  r.act({key,action:'dismiss'},now);
  const old=db.backup();
  old.reminders.states[0].until=0;
  db.restore(old);
  const until=r.get(now).items.find(i=>i.key===key).until;
  assert.equal(until,+now+lifetime);
  r.act({action:'clearDismissed'},now);
  const secret=randomUUID();
  target.restore(await decryptBackup(await encryptBackup(db.backup(),secret),secret));
  assert.ok(!target.reminders.get(now).items.some(i=>i.key===key));
  assert.deepEqual(records(target),records(db));
});

test('appointment lead time, active sessions, adjacent bookings, overlap and cancellation',()=>{
  const sessions=[visit(1,'09:00','10:00'),visit(2,'09:30','10:00'),visit(3,'10:00','10:30'),
    {...visit(4,'10:01','10:15'),cancelled:1}];
  const first=feed(sessions,at('08:44'));
  assert.deepEqual(kinds(first),['session','session','session','overlap']);
  assert.equal(first.items[0].due,false);
  assert.equal(feed(sessions,at('08:45')).items[0].due,true);
  assert.equal(feed(sessions,at('08:45'),{lead:10}).items[0].due,false);
  const live=feed(sessions,at('09:00'));
  assert.equal(live.muted,'Session in progress');
  assert.deepEqual(kinds(live),['session','session','overlap']);
  assert.equal(feed(sessions,at('09:00'),{duringSessions:false}).muted,'');
  assert.deepEqual(kinds(feed(sessions,at('10:00'))),[]);
  assert.deepEqual(kinds(feed(sessions,at('08:00'),{sessions:false,overlaps:false})),[]);
  const tomorrow=visit(5,'00:10','01:00','2026-01-06');
  assert.deepEqual(kinds(feed([tomorrow],at('23:54'))),[]);
  assert.equal(feed([tomorrow],at('23:55')).items[0].due,true);
});

test('fees, delayed payment reminders and split payments use actual receipt dates',()=>{
  const sessions=[1,2,3,4].map(i=>visit(i,'09:00','10:00','2026-01-02'));
  sessions[0].bill.fee=null;
  sessions[1].bill.fee=100000;
  sessions[2].bill.fee=80000;
  sessions[2].bill.payments=[{day:today,amount:50000},{day:'2026-01-06',amount:30000}];
  const result=feed(sessions,at('10:00'),{paymentDays:3});
  assert.deepEqual(kinds(result),['fee','unpaid','partial']);
  assert.equal(result.items[2].balance,30000);
  assert.deepEqual(kinds(feed(sessions,at('10:00'),{paymentDays:7})),['fee']);
  assert.deepEqual(kinds(feed(sessions,new Date('2026-01-06T09:00'))),['fee','unpaid']);
  assert.deepEqual(kinds(feed(sessions,at('10:00'),{unpaid:false,partial:false,fees:false})),[]);
});

test('plan reviews count only completed sessions since the last edit and missing notes clear independently',()=>{
  const sessions=[1,2,3,4].map(i=>({...visit(i,'09:00','10:00','2026-01-0'+i),planUpdated:'2026-01-01T10:30',hasNote:false}));
  sessions[2].cancelled=1;
  const result=feed(sessions,at('09:00'),{planEvery:2});
  assert.deepEqual(kinds(result),['note','note','note','plan']);
  assert.equal(result.items.at(-1).count,2);
  assert.deepEqual(kinds(feed(sessions,at('09:00'),{planEvery:2,plans:false,notes:false})),[]);
  for (const s of sessions) {s.hasNote=true;s.planUpdated='2026-01-04T11:00';}
  assert.deepEqual(kinds(feed(sessions,at('09:00'),{planEvery:2})),[]);
});

test('custom snoozes stay inside the session window and manual timers respect Do Not Disturb',t=>{
  const db=workspace(t), r=db.reminders, now=at('09:45');
  const id=db.saveAppointment({patient:client,day:today,title:'Example',start:'10:00',end:'10:50',summary:''});
  const {key}=r.get(now).items[0];
  for(const until of [+now,+at('10:00'),+at('10:15'),'invalid']){
    assert.throws(()=>r.act({action:'snooze',key,until},now));
  }
  const until=+at('09:56');
  assert.equal(r.act({action:'snooze',key,until},now).items[0].until,until);
  assert.equal(r.get(new Date(until)).items[0].status,undefined);
  db.pro.record(db,{id,action:'start'});
  assert.equal(r.get(now).muted,'Session in progress');
  assert.ok(!kinds(r.get(now)).includes('session'));
  r.configure({duringSessions:false});
  assert.equal(r.get(now).muted,'');
  db.pro.record(db,{id,action:'end'});
  r.configure({duringSessions:true});
  assert.ok(!kinds(r.get(now)).includes('session'));
  assert.equal(r.get(at('10:10')).muted,'');
});

test('tomorrow morning survives midnight, carry-forward and restore without a second reminder',t=>{
  const db=workspace(t),r=db.reminders,now=at('18:00');
  db.addTask('daily',today,'Prepare worksheets');
  const task=date=>r.get(date).items.filter(i=>i.kind==='task');
  const until=+new Date('2026-01-06T09:00');
  r.act({action:'snooze',key:task(now)[0].key,until},now);
  r.restore(r.backup());
  db.carryForwardTasks(new Date(until-60000));
  assert.equal(task(new Date(until-60000))[0].status,'snoozed');
  assert.equal(task(new Date(until))[0].status,undefined);
  r.act({action:'read',key:task(new Date(until))[0].key},new Date(until));
  assert.deepEqual(task(new Date('2026-01-06T18:00')).map(i=>i.status),['read']);
  assert.equal(task(new Date('2026-01-07T09:00')).length,0);
});

test('temporary undo preserves prior read states, expires and avoids duplicate desktop delivery',t=>{
  const db=workspace(t),r=db.reminders,now=at('18:00');
  db.addTask('daily',today,'Example');
  const {key}=r.get(now).items.find(i=>i.kind==='task');
  r.act({action:'read',key},now);
  r.act({action:'dismiss',key},now);
  assert.equal(r.act({action:'reverse'},now).items.find(i=>i.key===key).status,'read');
  r.act({action:'readAll'},now);
  const restored=r.act({action:'reverse'},now).items;
  assert.equal(restored.find(i=>i.key===key).status,'read');
  assert.ok(restored.some(i=>!i.status && i.delivered));
  r.act({action:'dismiss',key},now);
  assert.throws(()=>r.act({action:'reverse'},new Date(+now+5001)),/undo period/);
});

test('unread, snooze, dismissal and rescheduling follow the original appointments', t=>{
  const db=workspace(t);
  const id=db.saveAppointment({patient:client,day:today,title:'Example',start:'10:00',end:'10:50',summary:''});
  const now=at('09:45');
  const r=db.reminders;
  const {key}=r.get(now).items[0];
  r.act({action:'readAll'},now);
  assert.equal(r.get(now).items[0].status,'read');
  r.act({key,action:'snooze'},now);
  assert.equal(r.get(at('09:54')).items[0].status,'snoozed');
  assert.equal(r.get(at('09:55')).items[0].status,undefined);
  r.act({key,action:'dismiss'},at('09:55'));
  assert.equal(r.get(at('09:56')).items[0].status,'dismissed');
  db.moveAppointment(id,'2026-01-06');
  assert.ok(!kinds(r.get(now)).includes('session'));
  assert.throws(()=>r.act({key,action:'read'},now));
  const next=new Date('2026-01-06T09:55');
  assert.equal(r.get(next).items[0].kind,'session');
  assert.notEqual(r.get(next).items[0].key,key);
  db.cancelAppointment(id);
  assert.ok(!kinds(r.get(next)).includes('session'));
});

test('task deadlines follow moves, carry-forward, completion and encrypted restore',async t=>{
  const db=workspace(t), target=workspace(t);
  const task=db.addTask('daily','2026-01-02','Fictional task');
  db.setDeadline(task.id,today+'T12:00');
  db.carryForwardTasks(at('10:00'));
  db.reorderTasks('weekly',today,[task.id],task.id);
  db.reminders.configure({desktop:true,lead:30,backupDays:1});
  db.reminders.backedUp(today);
  assert.deepEqual(kinds(db.reminders.get(at('11:59'))),[]);
  const [item]=db.reminders.get(at('12:00')).items;
  assert.equal(item.kind,'deadline');
  assert.equal(item.period,'weekly');
  db.reminders.act({action:'dismiss',key:item.key},at('12:00'));
  const secret=randomUUID();
  target.restore(await decryptBackup(await encryptBackup(db.backup(),secret),secret));
  const restored=target.reminders.get(at('12:00'));
  assert.equal(restored.settings.lead,30);
  assert.equal(restored.settings.desktop,false);
  assert.equal(restored.items[0].status,'dismissed');
  assert.equal(target.listTasks('weekly',today)[0].deadline,today+'T12:00');
  target.updateTask(task.id,task.text,true,at('12:01'));
  assert.deepEqual(kinds(target.reminders.get(at('12:05'))),[]);
  assert.deepEqual(kinds(target.reminders.get(new Date('2026-01-06T11:00'))),['backup']);
  const legacy=db.backup();
  delete legacy.reminders;
  delete legacy.tasks[0].deadline;
  target.restore(legacy);
  assert.equal(target.reminders.get(at('12:00')).settings.lead,15);
  assert.equal(target.listTasks('weekly',today)[0].deadline,null);
});

test('weekly tasks follow Sunday, daily tasks respect reminder time and both can be muted',()=>{
  const tasks=[{id:1,period:'daily',day:today,text:'Daily'}, {id:2,period:'weekly',day:today,text:'Weekly'}];
  assert.deepEqual(kinds(feed([],at('16:59'),{},tasks)),[]);
  assert.deepEqual(kinds(feed([],at('17:00'),{},tasks)),['task']);
  const sunday=new Date('2026-01-11T17:00');
  assert.deepEqual(kinds(feed([],sunday,{},tasks)),['task','task']);
  assert.deepEqual(kinds(feed([],sunday,{tasks:false},tasks)),[]);
  assert.throws(()=>deadlineValue('2026-02-30T00:00'));
  assert.throws(()=>reminderOptions({quiet:true,quietFrom:'24:30'}));
  assert.throws(()=>reminderOptions({lead:0}));
  assert.throws(()=>reminderOptions({planEvery:1.1}));
  assert.throws(()=>reminderOptions({desktop:'true'}));
});

test('quiet hours cross midnight, desktop batches are generic, deduplicated and silent while snoozed',async t=>{
  const settings=reminderOptions({desktop:true,quiet:true});
  const visits=[visit(1,'21:30','22:00')];
  assert.equal(feed(visits,at('21:20'),settings).muted,'Quiet hours');
  assert.equal(feed(visits,at('07:59'),settings).muted,'Quiet hours');
  assert.equal(feed(visits,at('08:00'),settings).muted,'');
  assert.equal(desktopMessage({...feed(visits,at('21:20'),settings),settings},at('21:20')),undefined);
  const db=workspace(t);
  db.reminders.configure({desktop:true,taskTime:'00:00'});
  db.addTask('daily','2020-01-01','Fictional private task');
  const sent=[];
  const alerts=startDesktopAlerts(db.reminders,async message=>sent.push(message));
  await alerts.tick();
  await alerts.tick();
  assert.deepEqual(sent,['You have reminders to review in Wallflower.']);
  const task=db.reminders.get().items.find(i=>i.kind==='task');
  db.reminders.act({action:'snooze',key:task.key});
  await alerts.tick();
  assert.equal(sent.length,1);
  const next=desktopMessage({...feed([visit(1,'09:00','10:00')],at('08:45')),settings},at('08:45'));
  assert.equal(next.text,'A session starts in 15 minutes.');
});

test('payments and reminder states clear after settlement and profile deletion',t=>{
  const db=workspace(t);
  const id=db.saveAppointment({patient:client,day:'2026-01-01',title:'Example',start:'09:00',end:'10:00',summary:'',terms:{currency:'INR',fee:80000}});
  const r=db.reminders, now=at('12:00');
  const unpaid=r.get(now).items.find(i=>i.kind==='unpaid');
  r.act({action:'dismiss',key:unpaid.key},now);
  db.saveClientSettings({privacy:'on'});
  assert.ok(!kinds(r.get(now)).includes('unpaid'));
  db.saveClientSettings({privacy:'off'});
  assert.equal(r.get(now).items.find(i=>i.kind==='unpaid').status,'dismissed');
  db.saveBill(id,{currency:'INR',fee:80000,payments:[{amount:80000,day:today,method:''}]});
  assert.ok(!kinds(r.get(now)).includes('unpaid'));
  db.saveNote(id,'<p>Example</p>','Example');
  assert.ok(!kinds(r.get(now)).includes('note'));
  db.deleteClient(client.newId,db.snapshot().patients[0].updated);
  assert.deepEqual(kinds(r.get(now)),[]);
  assert.deepEqual(r.backup().states,[]);
});
