import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { openStore } from '../store.mjs';
import { taskDeadline } from '../ui/schedule.js';
import { decryptBackup, encryptBackup } from '../transfer.mjs';

function workspace(t) {
  const db = openStore(':memory:');
  t.after(() => db.close());
  return db;
}

const ids = (db, period, day) => db.listTasks(period, day).map(task => task.id);

test('deadline labels follow local time, clock preferences and completion',()=>{
  const now=new Date('2026-12-31T15:30');
  const label=(value,done=false,clock=24)=>taskDeadline(value,done,now,{clock});
  assert.deepEqual(label('2026-12-31T15:31'),{status:'today',text:'Today · 15:31'});
  assert.deepEqual(label('2026-12-31T15:30'),{status:'overdue',text:'Overdue · 15:30'});
  assert.equal(label('2026-12-30T09:00').text,'Overdue · 30 Dec · 09:00');
  assert.equal(label('2026-12-31T09:00',true).text,'Completed · 09:00');
  assert.equal(label('2027-01-01T00:00',false,12).text,'Tomorrow · 12:00 am');
  assert.equal(label('2027-01-02T13:30',false,12).text,'2 Jan 2027 · 1:30 pm');
});

test('pin and flag preserve task details and survive detail edits',t=>{
  const db=workspace(t),day='2026-12-23';
  const {id}=db.addTask('daily',day,'Example');
  const details={deadline:day+'T15:30',repeat:'weekly',priority:'',client:''};
  db.pro.options(id,details);
  assert.equal(db.markTask(id,'pin').pinned,true);
  assert.equal(db.markTask(id,'flag').priority,'High');
  db.pro.options(id,{...details,priority:'High'});
  const [task]=db.pro.decorate(db.listTasks('daily',day));
  assert.equal(task.options.pinned,true);
  assert.equal(task.options.repeat,'weekly');
  assert.equal(task.deadline,details.deadline);
  assert.equal(db.markTask(id,'flag').priority,'');
  assert.equal(db.markTask(id,'pin').pinned,false);
  assert.throws(()=>db.markTask(id,'other'));
});

test('date moves, list transfers and undo preserve position and options',t=>{
  const db=workspace(t),day='2026-12-23',tomorrow='2026-12-24';
  const from={day,period:'daily'};
  const [a,b,c]=['A','B','C'].map(text=>db.addTask('daily',day,text).id);
  db.markTask(b,'pin');
  const move={from,period:'daily',day:tomorrow};
  const undo=db.transferTask(b,move);
  assert.deepEqual(ids(db,'daily',day),[a,c]);
  assert.deepEqual(ids(db,'daily',tomorrow),[b]);
  assert.throws(()=>db.transferTask(b,move));
  db.transferTask(b,undo);
  assert.deepEqual(ids(db,'daily',day),[a,b,c]);
  const back=db.transferTask(b,{from,period:'weekly',day:'2026-12-21'});
  assert.equal(db.pro.decorate(db.listTasks('weekly','2026-12-21'))[0].options.pinned,true);
  db.transferTask(b,back);
  assert.deepEqual(ids(db,'daily',day),[a,b,c]);
  assert.throws(()=>db.transferTask(a,{from,period:'weekly',day:tomorrow}));
});

test('rollover follows local midnight and Monday, retaining completed and future tasks', t => {
  const db = workspace(t);
  const saturday = '2026-01-03', sunday = '2026-01-04', monday = '2026-01-05';
  const daily = db.addTask('daily', saturday, 'A');
  const weekly = db.addTask('weekly', '2025-12-29', 'B');
  const future = db.addTask('daily', monday, 'C');
  for (const [period, day] of [['daily', saturday], ['weekly', '2025-12-29']]) {
    const { id } = db.addTask(period, day, 'D');
    db.updateTask(id, 'D', true);
  }
  db.carryForwardTasks(new Date(2026, 0, 4, 23, 59));
  assert.deepEqual(ids(db, 'daily', sunday), [daily.id]);
  assert.deepEqual(ids(db, 'daily', monday), [future.id]);
  assert.equal(db.listTasks('weekly', '2025-12-29').length, 2);
  db.carryForwardTasks(new Date(2026, 0, 5, 0, 0));
  assert.deepEqual(ids(db, 'daily', monday), [future.id, daily.id]);
  assert.deepEqual(ids(db, 'weekly', monday), [weekly.id]);
  assert.deepEqual(ids(db, 'daily', sunday), []);
  assert.deepEqual(db.listTasks('daily', saturday).map(task => task.done), [1]);
  assert.deepEqual(db.listTasks('weekly', '2025-12-29').map(task => task.done), [1]);
});

test('missed weeks roll forward once, preserving custom order through encrypted restore', async t => {
  const db = workspace(t);
  const start = '2025-12-15', end = '2026-01-05';
  const a = db.addTask('weekly', start, 'A').id;
  const b = db.addTask('weekly', start, 'B').id;
  const c = db.addTask('weekly', start, 'C').id;
  db.reorderTasks('weekly', start, [c, a, b]);
  db.removeTask(a);
  db.carryForwardTasks(new Date(2026, 0, 6));
  db.carryForwardTasks(new Date(2026, 0, 7));
  assert.deepEqual(ids(db, 'weekly', start), []);
  assert.deepEqual(ids(db, 'weekly', end), [c, b]);
  const passphrase = randomUUID();
  const backup = await encryptBackup(db.backup(), passphrase);
  const restored = workspace(t);
  restored.restore(await decryptBackup(backup, passphrase));
  assert.deepEqual(ids(restored, 'weekly', end), [c, b]);
});

test('older backups keep creation order and invalid moves cannot mix or drop tasks', t => {
  const db = workspace(t);
  const day = '2026-01-05';
  const a = db.addTask('daily', day, 'A').id;
  const b = db.addTask('daily', day, 'B').id;
  const c = db.addTask('weekly', day, 'C').id;
  const backup = db.backup();
  for (const task of backup.tasks) delete task.position;
  db.restore(backup);
  for (const order of [[a], [b, b], [c, a], [a, b, c]]) {
    assert.throws(() => db.reorderTasks('daily', day, order));
  }
  assert.deepEqual(ids(db, 'daily', day), [a, b]);
  assert.deepEqual(ids(db, 'weekly', day), [c]);
});

test('a move between lists preserves identity, order and completion, or rolls back entirely', t => {
  t.mock.timers.enable({ apis: ['Date'], now: +new Date(2026, 3, 16) });
  const db = workspace(t);
  const day = '2026-04-15', week = '2026-04-20';
  const a = db.addTask('daily', day, 'A').id;
  const b = db.addTask('weekly', week, 'B').id;
  const c = db.addTask('weekly', week, 'C').id;
  db.updateTask(a, 'A', true, new Date(2026, 3, 16));
  assert.throws(() => db.reorderTasks('weekly', week, [b, a], a));
  assert.deepEqual(ids(db, 'daily', day), [a]);
  assert.deepEqual(ids(db, 'weekly', week), [b, c]);
  const moved = db.reorderTasks('weekly', week, [b, a, c], a);
  assert.deepEqual({ ...moved }, { id: a, text: 'A', done: 1, expiresAt: Date.now() + 18 * 3600000 });
  assert.deepEqual(ids(db, 'daily', day), []);
  assert.deepEqual(ids(db, 'weekly', week), [b, a, c]);
  assert.throws(() => db.reorderTasks('weekly', week, [b, a, c], a));
  db.reorderTasks('daily', day, [a], a);
  assert.deepEqual(ids(db, 'weekly', week), [b, c]);
  assert.deepEqual(ids(db, 'daily', day), [a]);
  assert.equal(db.completedTasks(day)[0].day, '2026-04-16');
});

test('calendar tracks check-off day for both lists, including edits, unchecking and deletion', t => {
  const db = workspace(t);
  const a = db.addTask('daily', '2026-01-02', 'A').id;
  const b = db.addTask('weekly', '2026-02-16', 'B').id;
  const calendar = () => db.completedTasks('2026-01-01').map(row => [row.day, row.text]);
  const late = new Date(2026, 0, 31, 23, 59);
  const early = new Date(2026, 1, 1, 0, 1);
  db.updateTask(a, 'A', true, late);
  db.updateTask(b, 'B', true, late);
  db.updateTask(a, 'Edited', true, early);
  assert.deepEqual(calendar(), [['2026-01-31', 'Edited'], ['2026-01-31', 'B']]);
  db.updateTask(a, 'Edited', false, early);
  assert.deepEqual(calendar(), [['2026-01-31', 'B']]);
  db.updateTask(a, 'Edited', true, early);
  db.removeTask(b);
  assert.deepEqual(calendar(), [['2026-02-01', 'Edited']]);
  assert.deepEqual(db.completedTasks('2026-02-02'), []);
});

test('backups preserve calendar preferences and never invent unknown completion dates', async t => {
  const db = workspace(t);
  const day = '2026-04-02';
  const task = db.addTask('daily', day, 'A');
  db.updateTask(task.id, 'A', true, new Date(2026, 3, 7));
  db.savePreferences('dark', 'lavender', 'off');
  const passphrase = randomUUID();
  const data = await decryptBackup(await encryptBackup(db.backup(), passphrase), passphrase);
  const restored = workspace(t);
  restored.restore(data);
  assert.equal(restored.getAppearance().calendarTasks, 'off');
  assert.equal(restored.completedTasks(day)[0].day, '2026-04-07');
  delete data.tasks[0].completed_on;
  delete data.tasks[0].completed_at;
  delete data.preferences.calendarTasks;
  restored.restore(data);
  assert.equal(restored.listTasks('daily', day)[0].done, 1);
  assert.deepEqual(restored.completedTasks(day), []);
});

test('daily tasks expire after 12 hours and weekly after 18, retaining calendar history', t => {
  t.mock.timers.enable({ apis: ['Date'], now: +new Date(2026, 0, 5, 23, 30) });
  const db = workspace(t);
  const day = '2026-01-05';
  const a = db.addTask('daily', day, 'A').id;
  const b = db.addTask('weekly', day, 'B').id;
  db.updateTask(a, 'A', true);
  db.updateTask(b, 'B', true);
  t.mock.timers.tick(12 * 3600000 - 1);
  db.updateTask(a, 'Edited', true);
  assert.deepEqual(ids(db, 'daily', day), [a]);
  assert.deepEqual(ids(db, 'weekly', day), [b]);
  t.mock.timers.tick(1);
  assert.deepEqual(ids(db, 'daily', day), []);
  assert.deepEqual(ids(db, 'weekly', day), [b]);
  t.mock.timers.tick(6 * 3600000 - 1);
  assert.deepEqual(ids(db, 'weekly', day), [b]);
  t.mock.timers.tick(1);
  assert.deepEqual(ids(db, 'weekly', day), []);
  const c = db.addTask('weekly', day, 'C').id;
  db.reorderTasks('weekly', day, [c]);
  assert.throws(() => db.reorderTasks('weekly', day, [a, c], a));
  assert.deepEqual(db.completedTasks(day).map(row => [row.day, row.text]), [[day, 'Edited'], [day, 'B']]);
});

test('rechecking resets completion time and a move uses the destination list cutoff', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: +new Date(2026, 0, 5, 9) });
  const db = workspace(t);
  const day = '2026-01-05';
  const id = db.addTask('daily', day, 'A').id;
  db.updateTask(id, 'A', true);
  t.mock.timers.tick(3600000);
  assert.equal(db.updateTask(id, 'A', false).expiresAt, null);
  t.mock.timers.tick(18 * 3600000);
  assert.deepEqual(ids(db, 'daily', day), [id]);
  const completed = Date.now();
  assert.equal(db.updateTask(id, 'A', true).expiresAt, completed + 12 * 3600000);
  t.mock.timers.tick(3600000);
  const expiresAt = completed + 18 * 3600000;
  assert.equal(db.reorderTasks('weekly', day, [id], id).expiresAt, expiresAt);
  const passphrase = randomUUID();
  const restored = workspace(t);
  restored.restore(await decryptBackup(await encryptBackup(db.backup(), passphrase), passphrase));
  assert.equal(restored.listTasks('weekly', day)[0].expiresAt, expiresAt);
  t.mock.timers.tick(17 * 3600000);
  assert.deepEqual(ids(restored, 'weekly', day), []);
  assert.equal(restored.completedTasks(day)[0].day, '2026-01-06');
});

test('moving a completed weekly task after 12 hours keeps it on the calendar and allows reopening', t => {
  t.mock.timers.enable({ apis: ['Date'], now: +new Date(2026, 0, 5, 8) });
  const db = workspace(t);
  const day = '2026-01-05';
  const id = db.addTask('weekly', day, 'Example').id;
  db.updateTask(id, 'Example', true);
  t.mock.timers.tick(13 * 3600000);
  assert.deepEqual(ids(db, 'weekly', day), [id]);
  const moved = db.reorderTasks('daily', day, [id], id);
  assert.equal(moved.expiresAt, Date.now() - 3600000);
  assert.deepEqual(ids(db, 'weekly', day), []);
  assert.deepEqual(ids(db, 'daily', day), []);
  assert.equal(db.completedTasks(day)[0].period, 'daily');
  db.reopenTask(id, day);
  assert.deepEqual(ids(db, 'daily', day), [id]);
});

test('date-only backups use each list cutoff after the known completion day', t => {
  t.mock.timers.enable({ apis: ['Date'], now: +new Date(2026, 0, 6, 11, 59, 59, 999) });
  const db = workspace(t);
  const day = '2026-01-05';
  const backup = db.backup();
  backup.tasks.push({ id: 1, day, period: 'weekly', done: 1, text: 'A', completed_on: day });
  backup.tasks.push({ id: 2, day, period: 'daily', done: 1, text: 'B', completed_on: day });
  db.restore(backup);
  assert.deepEqual(ids(db, 'daily', day), [2]);
  t.mock.timers.tick(1);
  assert.deepEqual(ids(db, 'daily', day), []);
  t.mock.timers.tick(6 * 3600000 - 1);
  assert.deepEqual(ids(db, 'weekly', day), [1]);
  t.mock.timers.tick(1);
  assert.deepEqual(ids(db, 'weekly', day), []);
  assert.deepEqual(db.completedTasks(day).map(row=>row.text).sort(), ['A', 'B']);
});

test('reopening expired calendar entries returns each task to its own current list once', t => {
  const db = workspace(t);
  const day = '2026-01-05', today = '2026-01-14', monday = '2026-01-12';
  const daily = db.addTask('daily', day, 'Same name').id;
  const weekly = db.addTask('weekly', day, 'Same name').id;
  const existing = db.addTask('daily', today, 'Existing').id;
  t.mock.timers.enable({ apis: ['Date'], now: +new Date(2026, 0, 5, 10) });
  db.updateTask(daily, 'Same name', true);
  db.updateTask(weekly, 'Same name', true);
  t.mock.timers.tick(9 * 24 * 3600000);
  assert.deepEqual(ids(db, 'daily', day), []);
  assert.deepEqual(ids(db, 'weekly', day), []);
  assert.deepEqual(db.completedTasks(day).map(row => row.id), [daily, weekly]);
  db.reopenTask(daily, day);
  assert.deepEqual(db.completedTasks(day).map(row => row.id), [weekly]);
  assert.throws(() => db.reopenTask(daily, day));
  db.reopenTask(weekly, day);
  db.carryForwardTasks();
  assert.deepEqual(ids(db, 'daily', today), [existing, daily]);
  assert.deepEqual(ids(db, 'weekly', monday), [weekly]);
  assert.deepEqual(db.completedTasks(day), []);
  for (const task of db.backup().tasks) {
    assert.equal(task.done, 0);
    assert.equal(task.completed_at, null);
    assert.equal(task.completed_on, null);
  }
});

test('reopening keeps future placement and a stale calendar entry cannot undo a later completion', t => {
  const db = workspace(t);
  const future = '2026-04-20', day = '2026-04-13';
  const id = db.addTask('weekly', future, 'A').id;
  const other = db.addTask('weekly', future, 'B').id;
  db.updateTask(id, 'Edited', true, new Date(2026, 3, 13));
  db.reopenTask(id, day, new Date(2026, 3, 13, 1));
  assert.deepEqual(ids(db, 'weekly', future), [id, other]);
  assert.equal(db.listTasks('weekly', future)[0].text, 'Edited');
  db.updateTask(id, 'Edited', true, new Date(2026, 3, 14));
  assert.throws(() => db.reopenTask(id, day));
  assert.equal(db.completedTasks(day)[0].day, '2026-04-14');
});
