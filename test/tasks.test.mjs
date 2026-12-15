import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { openStore } from '../store.mjs';
import { decryptBackup, encryptBackup } from '../transfer.mjs';

function workspace(t) {
  const db = openStore(':memory:');
  t.after(() => db.close());
  return db;
}

const ids = (db, period, day) => db.listTasks(period, day).map(task => task.id);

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
