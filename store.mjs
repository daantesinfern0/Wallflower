import { DatabaseSync } from 'node:sqlite';

const taskLifetimeMs = 18 * 60 * 60 * 1000;
// Count from local midnight after a date-only completion. Undated tasks stay visible.
const expiresAt = `(COALESCE(completed_at, unixepoch(completed_on, '+1 day', 'utc') * 1000) + ${taskLifetimeMs})`;
const visibleTask = `(completed_on IS NULL OR ${expiresAt} > ?)`;

function localDateKey(now, daysAgo = 0) {
  return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate() - daysAgo))
    .toISOString().slice(0, 10);
}

function currentTaskDays(now) {
  return { daily: localDateKey(now), weekly: localDateKey(now, (now.getDay() + 6) % 7) };
}

function checkTaskList(period, day) {
  const date = new Date(day + 'T00:00:00Z');
  if (!['daily', 'weekly'].includes(period) || !/^\d{4}-\d{2}-\d{2}$/.test(day) ||
      !Number.isFinite(+date) || date.toISOString().slice(0, 10) !== day ||
      (period === 'weekly' && date.getUTCDay() !== 1)) {
    throw new Error('Choose a valid task list and date.');
  }
}

function taskText(text) {
  if (typeof text !== 'string' || !text.trim() || text.length > 500 || text.includes('\0')) {
    throw new Error('Enter a task of up to 500 characters.');
  }
  return text.trim();
}

export function openStore(filename) {
  const db = new DatabaseSync(filename);
  db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 3000;
    CREATE TABLE IF NOT EXISTS patients (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, contact TEXT NOT NULL,
      details TEXT NOT NULL, photo TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS appointments (
      id INTEGER PRIMARY KEY, patient_id TEXT NOT NULL REFERENCES patients(id),
      title TEXT NOT NULL, day TEXT NOT NULL, start TEXT NOT NULL, end TEXT NOT NULL,
      summary TEXT NOT NULL, cancelled INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS appointments_day ON appointments(day, start);
    CREATE INDEX IF NOT EXISTS appointments_patient ON appointments(patient_id, day);
    CREATE TABLE IF NOT EXISTS notes (
      appointment_id INTEGER PRIMARY KEY REFERENCES appointments(id),
      html TEXT NOT NULL, preview TEXT NOT NULL, updated TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS preferences (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS tasks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      period TEXT NOT NULL CHECK(period IN ('daily', 'weekly')),
      day TEXT NOT NULL, text TEXT NOT NULL, done INTEGER NOT NULL DEFAULT 0 CHECK(done IN (0,1)),
      position INTEGER NOT NULL DEFAULT 0, completed_on TEXT, completed_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS tasks_list ON tasks(period, day);
    CREATE INDEX IF NOT EXISTS tasks_unfinished ON tasks(period, day) WHERE done=0;
    CREATE TABLE IF NOT EXISTS treatment_plans (
      client_id TEXT PRIMARY KEY REFERENCES patients(id) ON DELETE CASCADE,
      html TEXT NOT NULL, updated TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS workspace_password (
      singleton INTEGER PRIMARY KEY CHECK(singleton=1), digest TEXT NOT NULL
    );
  `);
  db.exec('BEGIN IMMEDIATE');
  try {
    const columns = db.prepare('PRAGMA table_info(patients)').all();
    for (const name of ['pronouns', 'age', 'concerns']) {
      if (!columns.some(column => column.name === name)) {
        db.exec(`ALTER TABLE patients ADD COLUMN ${name} TEXT NOT NULL DEFAULT ''`);
      }
    }
    const taskColumns = db.prepare('PRAGMA table_info(tasks)').all().map(column => column.name);
    if (!taskColumns.includes('position')) {
      db.exec('ALTER TABLE tasks ADD COLUMN position INTEGER NOT NULL DEFAULT 0');
    }
    if (!taskColumns.includes('completed_on')) db.exec('ALTER TABLE tasks ADD COLUMN completed_on TEXT');
    if (!taskColumns.includes('completed_at')) db.exec('ALTER TABLE tasks ADD COLUMN completed_at INTEGER');
    db.exec('CREATE INDEX IF NOT EXISTS tasks_completed ON tasks(completed_on) WHERE done=1');
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  const putPreference = db.prepare('INSERT OR REPLACE INTO preferences VALUES (?, ?)');
  const appearance = db.prepare("SELECT key, value FROM preferences WHERE key IN ('theme', 'accent', 'calendarTasks')");
  const lastPosition = db.prepare('SELECT COALESCE(MAX(position), 0) AS last FROM tasks WHERE period=? AND day=?');
  const overdue = db.prepare('SELECT id FROM tasks WHERE period=? AND day<? AND done=0 ORDER BY day, position, id');
  const moveTask = db.prepare('UPDATE tasks SET day=?, position=? WHERE id=?');
  const addPatient = db.prepare('INSERT INTO patients (id,name,contact,details,photo,pronouns,age,concerns) VALUES (?,?,?,?,?,?,?,?)');
  const updatePatient = db.prepare('UPDATE patients SET name=?, contact=?, details=?, photo=?, pronouns=?, age=?, concerns=? WHERE id=?');
  const addAppointment = db.prepare(`
    INSERT INTO appointments(patient_id,title,day,start,end,summary) VALUES (?,?,?,?,?,?)
  `);
  const saveNote = db.prepare(`
    INSERT INTO notes VALUES (?,?,?,?) ON CONFLICT(appointment_id) DO UPDATE SET
      html=excluded.html, preview=excluded.preview, updated=excluded.updated
  `);
  const transaction = work => {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = work();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  };

  function getAppearance() {
    return Object.fromEntries(appearance.all().map(({ key, value }) => [key, value]));
  }

  return {
    getAppearance,
    carryForwardTasks(now = new Date()) {
      transaction(() => {
        for (const [period, day] of Object.entries(currentTaskDays(now))) {
          const rows = overdue.all(period, day);
          if (!rows.length) continue;
          let { last } = lastPosition.get(period, day);
          for (const { id } of rows) moveTask.run(day, ++last, id);
        }
      });
    },
    listTasks(period, day) {
      checkTaskList(period, day);
      return db.prepare(`
        SELECT id, text, done, ${expiresAt} AS expiresAt FROM tasks
        WHERE period=? AND day=? AND ${visibleTask} ORDER BY position, id
      `).all(period, day, Date.now());
    },
    completedTasks(firstDay) {
      checkTaskList('daily', firstDay);
      return db.prepare(`
        SELECT id, period, completed_on AS day, text FROM tasks
        WHERE done=1 AND completed_on>=? AND completed_on<date(?, '+42 days')
        ORDER BY completed_on, period, day, position, id
      `).all(firstDay, firstDay);
    },
    reopenTask(id, completedOn, now = new Date()) {
      checkTaskList('daily', completedOn);
      return transaction(() => {
        const task = db.prepare(`
          UPDATE tasks SET done=0, completed_on=NULL, completed_at=NULL
          WHERE id=? AND done=1 AND completed_on=? RETURNING period, day
        `).get(id, completedOn);
        if (!task) throw new Error('This task is no longer marked complete on that date.');
        const current = currentTaskDays(now)[task.period];
        if (task.day < current) {
          moveTask.run(current, lastPosition.get(task.period, current).last + 1, id);
          task.day = current;
        }
        return task;
      });
    },
    reorderTasks(period, day, ids, incomingId) {
      checkTaskList(period, day);
      return transaction(() => {
        const now = Date.now();
        let incoming;
        if (incomingId !== undefined) {
          if (!Number.isSafeInteger(incomingId)) throw new Error('Invalid task.');
          incoming = db.prepare(`
            UPDATE tasks SET period=?, day=? WHERE id=? AND period<>? AND ${visibleTask}
            RETURNING id, text, done, ${expiresAt} AS expiresAt
          `).get(period, day, incomingId, period, now);
          if (!incoming) throw new Error('This task has already moved or been removed.');
        }
        const rows = db.prepare(`SELECT id FROM tasks WHERE period=? AND day=? AND ${visibleTask}`).all(period, day, now);
        const remaining = new Set(rows.map(row => row.id));
        if (!Array.isArray(ids) || ids.length !== remaining.size || !ids.every(id => remaining.delete(id))) {
          throw new Error('The task list changed. Reopen it and try again.');
        }
        ids.forEach((id, index) => moveTask.run(day, index + 1, id));
        return incoming;
      });
    },
    addTask(period, day, text) {
      checkTaskList(period, day);
      text = taskText(text);
      const { lastInsertRowid } = db.prepare(`
        INSERT INTO tasks(period, day, text, position)
        SELECT ?, ?, ?, COALESCE(MAX(position), 0) + 1 FROM tasks WHERE period=? AND day=?
      `).run(period, day, text, period, day);
      return { id: lastInsertRowid, text, done: 0 };
    },
    updateTask(id, text, done, now = new Date()) {
      if (typeof done !== 'boolean') throw new Error('Invalid task status.');
      const result = db.prepare(`
        UPDATE tasks SET text=?, done=?,
          completed_on=CASE WHEN ?=0 THEN NULL WHEN done=0 THEN ? ELSE completed_on END,
          completed_at=CASE WHEN ?=0 THEN NULL WHEN done=0 THEN ? ELSE completed_at END
        WHERE id=? RETURNING ${expiresAt} AS expiresAt
      `).get(taskText(text), Number(done), Number(done), localDateKey(now), Number(done), +now, id);
      if (!result) throw new Error('This task is no longer available.');
      return result;
    },
    removeTask(id) {
      db.prepare('DELETE FROM tasks WHERE id=?').run(id);
    },
    getClientProfile(clientId) {
      return db.prepare('SELECT id, name, age, pronouns, contact, concerns, details FROM patients WHERE id=?').get(clientId);
    },
    getPlan(clientId) {
      return db.prepare('SELECT html, updated FROM treatment_plans WHERE client_id=?').get(clientId) ?? null;
    },
    savePlan(clientId, html) {
      const updated = new Date().toISOString();
      db.prepare('INSERT INTO treatment_plans VALUES (?,?,?) ON CONFLICT(client_id) DO UPDATE SET html=excluded.html, updated=excluded.updated')
        .run(clientId, html, updated);
      return { updated };
    },
    exportNotes(id, history) {
      const patient = db.prepare('SELECT p.* FROM patients p JOIN appointments a ON a.patient_id=p.id WHERE a.id=?').get(id);
      if (!patient) throw new Error('Choose a session first.');
      const condition = history ? 'a.patient_id=?' : 'a.id=?';
      const sessions = db.prepare('SELECT a.title,a.day,a.start,a.end,n.html FROM appointments a JOIN notes n ON n.appointment_id=a.id WHERE ' + condition + ' ORDER BY a.day,a.start,a.id').all(history ? patient.id : id);
      if (!sessions.length) throw new Error('There are no saved notes to export.');
      return {patient,sessions};
    },
    backup() {
      return transaction(() => ({
        patients: db.prepare('SELECT * FROM patients').all(),
        treatment_plans: db.prepare('SELECT * FROM treatment_plans').all(),
        tasks: db.prepare('SELECT * FROM tasks ORDER BY id').all(),
        appointments: db.prepare('SELECT * FROM appointments').all(),
        notes: db.prepare('SELECT * FROM notes').all(), preferences: getAppearance()
      }));
    },
    restore(data) {
      const invalid = () => { throw new Error('The backup contains invalid workspace data.'); };
      const schema = {
        patients: ['id','name','contact','details','photo','pronouns','age','concerns'],
        appointments: ['id','patient_id','title','day','start','end','summary','cancelled'],
        notes: ['appointment_id','html','preview','updated'],
        treatment_plans: ['client_id','html','updated']
      };
      if (!data?.preferences || typeof data.preferences !== 'object' || Array.isArray(data.preferences)) invalid();
      for (const [k,v] of Object.entries(data.preferences)) {
        if (!(k === 'theme' && ['dark','light','system'].includes(v) ||
              k === 'accent' && ['lavender','sage','slate','clay'].includes(v) ||
              k === 'calendarTasks' && ['on', 'off'].includes(v))) invalid();
      }
      transaction(() => {
        db.exec('DELETE FROM notes; DELETE FROM appointments; DELETE FROM patients; DELETE FROM preferences; DELETE FROM tasks');
        if (data.tasks !== undefined) {
          if (!Array.isArray(data.tasks)) invalid();
          const insertTask = db.prepare('INSERT INTO tasks(id,period,day,text,done,position,completed_on,completed_at) VALUES (?,?,?,?,?,?,?,?)');
          for (const task of data.tasks) {
            if (!Number.isSafeInteger(task?.id) || task.id < 1 || ![0, 1].includes(task.done)) invalid();
            const position = task.position === undefined ? 0 : task.position;
            if (!Number.isSafeInteger(position) || position < 0 || position > 2147483647) invalid();
            checkTaskList(task.period, task.day);
            if (task.completed_on != null) {
              if (!task.done) invalid();
              checkTaskList('daily', task.completed_on);
            }
            if (task.completed_at != null && (!task.completed_on || !Number.isSafeInteger(task.completed_at) ||
                !Number.isFinite(+new Date(task.completed_at)))) invalid();
            insertTask.run(task.id, task.period, task.day, taskText(task.text), task.done, position,
              task.completed_on ?? null, task.completed_at ?? null);
          }
        }
        for (const [table, cols] of Object.entries(schema)) {
          if (table === 'treatment_plans' && data[table] === undefined) continue;
          if (!Array.isArray(data[table])) invalid();
          const insert = db.prepare('INSERT INTO '+table+' ('+cols.join(',')+') VALUES ('+cols.map(()=>'?').join(',')+')');
          for (const record of data[table]) {
            const row = table === 'patients' ? { pronouns: '', age: '', concerns: '', ...record } : record;
            if (!row || cols.some(c => (table === 'appointments' && c === 'id' || c === 'appointment_id')
              ? !Number.isSafeInteger(row[c]) || row[c] < 1 : c === 'cancelled' ? ![0,1].includes(row[c]) : typeof row[c] !== 'string')) invalid();
            if (table === 'appointments' && (!/^\d{4}-\d{2}-\d{2}$/.test(row.day) ||
              ![row.start,row.end].every(t => /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(t)) || row.start >= row.end)) invalid();
            if (table === 'patients' && row.photo && !/^data:image\/(png|jpeg|webp|gif);base64,[a-z\d+/]+={0,2}$/i.test(row.photo)) invalid();
            insert.run(...cols.map(c=>row[c]));
          }
        }
        for (const [k,v] of Object.entries(data.preferences)) putPreference.run(k,v);
      });
    },
    snapshot() {
      return {
        patients: db.prepare('SELECT * FROM patients ORDER BY name COLLATE NOCASE').all(),
        appointments: db.prepare(`
          SELECT appointments.*, notes.updated AS note_updated, notes.preview AS note_preview
          FROM appointments LEFT JOIN notes ON appointments.id=notes.appointment_id
          ORDER BY day, start, id
        `).all(),
        preferences: getAppearance()
      };
    },
    saveAppointment({ id, patient, title, day, start, end, summary }) {
      return transaction(() => {
        const appointment = id && db.prepare('SELECT * FROM appointments WHERE id=? AND cancelled=0').get(id);
        if (id && !appointment) throw new Error('This appointment is no longer available.');
        const patientId = appointment?.patient_id ?? patient.id;
        if (patientId) {
          if (updatePatient.run(patient.name, patient.contact, patient.details, patient.photo, patient.pronouns, patient.age, patient.concerns, patientId).changes !== 1) {
            throw new Error('This client could not be found.');
          }
        } else {
          addPatient.run(patient.newId, patient.name, patient.contact, patient.details, patient.photo, patient.pronouns, patient.age, patient.concerns);
        }
        if (id) {
          db.prepare('UPDATE appointments SET title=?, day=?, start=?, end=?, summary=? WHERE id=?')
            .run(title, day, start, end, summary, id);
          return id;
        }
        return Number(addAppointment.run(patientId ?? patient.newId, title, day, start, end, summary).lastInsertRowid);
      });
    },
    cancelAppointment(id) {
      if (db.prepare('UPDATE appointments SET cancelled=1 WHERE id=? AND cancelled=0').run(id).changes !== 1) {
        throw new Error('This appointment is no longer available.');
      }
    },
    moveAppointment(id, day) {
      if (db.prepare('UPDATE appointments SET day=? WHERE id=? AND cancelled=0').run(day, id).changes !== 1) {
        throw new Error('This appointment is no longer available.');
      }
    },
    getPassword() {
      return db.prepare('SELECT digest FROM workspace_password WHERE singleton=1').get()?.digest ?? '';
    },
    setPassword(expected, digest) {
      transaction(() => {
        const current = db.prepare('SELECT digest FROM workspace_password WHERE singleton=1').get()?.digest ?? '';
        if (current !== expected) throw new Error('The password changed. Reopen the workspace and try again.');
        if (digest) db.prepare('INSERT OR REPLACE INTO workspace_password VALUES (1, ?)').run(digest);
        else db.prepare('DELETE FROM workspace_password WHERE singleton=1').run();
      });
    },
    getNote(id) {
      return db.prepare('SELECT html, preview, updated FROM notes WHERE appointment_id=?').get(id) ?? null;
    },
    saveNote(id, html, preview) {
      const updated = new Date().toISOString();
      saveNote.run(id, html, preview, updated);
      return { updated };
    },
    savePreferences(theme, accent, calendarTasks) {
      transaction(() => {
        putPreference.run('theme', theme);
        putPreference.run('accent', accent);
        if (calendarTasks !== undefined) putPreference.run('calendarTasks', calendarTasks);
      });
    },
    close() { db.close(); }
  };
}
