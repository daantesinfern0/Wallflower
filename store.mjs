import { driveSpace, storageReport } from './storage.mjs';
import { searchWorkspace } from './search.mjs';
import { DatabaseSync } from 'node:sqlite';
import { clientLibrary } from './library.mjs';
import { safetyStore } from './safety.mjs';
import { professional } from './professional.mjs';
import { billingVault } from './billing.mjs';
import { deadlineValue, reminderStore } from './reminders.mjs';
import { themes, accents, validOptions } from './ui/preferences.js';
import { isFont } from './ui/fonts.js';
import { validateBill, validateFee } from './ui/money.js';

const retiredFonts = new Map([['georgia', 'fraunces'], ...['bahnschrift','candara','lora','manrope'].map(id=>[id,'plex'])]);

const taskLifetimeMs = "(CASE period WHEN 'daily' THEN 12 ELSE 18 END * 3600000)";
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

export function openStore(filename, db = new DatabaseSync(filename), workspaceKey) {
  db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = FULL;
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
    CREATE TABLE IF NOT EXISTS billing (
      appointment_id INTEGER PRIMARY KEY REFERENCES appointments(id) ON DELETE CASCADE,
      sealed BLOB NOT NULL
    );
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
    CREATE TABLE IF NOT EXISTS workspace_security (
      singleton INTEGER PRIMARY KEY CHECK(singleton=1), options TEXT NOT NULL
    );
  `);
  db.exec('BEGIN IMMEDIATE');
  try {
    const migrateFont = db.prepare("UPDATE preferences SET value=? WHERE key='font' AND value=?");
    for (const [previous, replacement] of retiredFonts) migrateFont.run(replacement, previous);
    const columns = db.prepare('PRAGMA table_info(patients)').all();
    for (const name of ['pronouns', 'age', 'concerns', 'source', 'updated', 'archived']) {
      if (!columns.some(column => column.name === name)) {
        db.exec(`ALTER TABLE patients ADD COLUMN ${name} TEXT NOT NULL DEFAULT ''`);
      }
    }
    const sessionColumns = db.prepare('PRAGMA table_info(appointments)').all();
    for (const name of ['session_type', 'mode']) {
      if (!sessionColumns.some(column => column.name === name)) {
        db.exec(`ALTER TABLE appointments ADD COLUMN ${name} TEXT NOT NULL DEFAULT ''`);
      }
    }
    const taskColumns = db.prepare('PRAGMA table_info(tasks)').all().map(column => column.name);
    if (!taskColumns.includes('deadline')) db.exec('ALTER TABLE tasks ADD COLUMN deadline TEXT');
    if (!taskColumns.includes('options')) db.exec("ALTER TABLE tasks ADD COLUMN options TEXT NOT NULL DEFAULT '{}'");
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
  const vault = billingVault(db, filename === ':memory:', workspaceKey);
  const library = clientLibrary(db,vault,clientSettings);
  const getBill = db.prepare('SELECT sealed FROM billing WHERE appointment_id=?');
  const putBill = db.prepare('INSERT OR REPLACE INTO billing VALUES (?,?)');
  const touch = db.prepare("UPDATE patients SET updated=? WHERE id=(SELECT patient_id FROM appointments WHERE id=?)");
  function defaults() {
    const row = db.prepare("SELECT value FROM preferences WHERE key='fee'").get();
    return row ? vault.open('default', row.value) : { currency: 'INR', fee: null };
  }
  function clientSettings() {
    const rows = db.prepare("SELECT key, value FROM preferences WHERE key IN ('layout','paymentLayout','privacy','discreet')").all();
    return { ...Object.fromEntries(rows.map(row => [row.key, row.value])), ...defaults() };
  }
  function saveSettings({ currency, fee, privacy, layout, paymentLayout, discreet }) {
    if(discreet!==undefined){
      if(!['on','off'].includes(discreet))throw new Error('Invalid display preference.');
      putPreference.run('discreet',discreet);
    }
    if (paymentLayout !== undefined) {
      if (!['overview','calendar','register'].includes(paymentLayout)) throw new Error('Invalid payment layout.');
      putPreference.run('paymentLayout',paymentLayout);
    }
    if (layout !== undefined) {
      if (!['profiles','cards','directory','desk'].includes(layout)) throw new Error('Invalid layout.');
      putPreference.run('layout',layout);
    }
    if (privacy !== undefined) {
      if (!['on','off'].includes(privacy)) throw new Error('Invalid privacy setting.');
      putPreference.run('privacy',privacy);
    }
    if (currency !== undefined || fee !== undefined) putPreference.run('fee',vault.seal('default',validateFee({ currency, fee })));
  }
  function bills() {
    return db.prepare('SELECT * FROM billing').all().map(({ appointment_id, sealed }) =>
      ({ appointment_id, ...vault.open(appointment_id, sealed) }));
  }
  const appearance = db.prepare("SELECT key, value FROM preferences WHERE key IN ('theme', 'accent', 'calendarTasks', 'font', 'workspace')");
  const reminders=reminderStore(db,bills,()=>safety.get('health')?.failure,()=>safety.get('timer'),
    client=>library.care(client).visits??{});
  const lastPosition = db.prepare('SELECT COALESCE(MAX(position), 0) AS last FROM tasks WHERE period=? AND day=?');
  const overdue = db.prepare('SELECT id FROM tasks WHERE period=? AND day<? AND done=0 ORDER BY day, position, id');
  const moveTask = db.prepare('UPDATE tasks SET day=?, position=? WHERE id=?');
  const addPatient = db.prepare('INSERT INTO patients (id,name,contact,details,photo,pronouns,age,concerns,source,updated,archived) VALUES (?,?,?,?,?,?,?,?,?,?,?)');
  const updatePatient = db.prepare('UPDATE patients SET id=?,name=?,contact=?,details=?,photo=?,pronouns=?,age=?,concerns=?,source=?,updated=?,archived=? WHERE id=?');
  function clientValues(p, archived = '') {
    return [p.name,p.contact,p.details,p.photo,p.pronouns,p.age,p.concerns,p.source ?? '',new Date().toISOString(),archived];
  }
  const safety=safetyStore(db,transaction,library,vault);
  const pro=professional(db,library,transaction);
  const addAppointment = db.prepare(`
    INSERT INTO appointments(id,patient_id,title,day,start,end,summary,session_type,mode)
    VALUES (max(coalesce((SELECT max(id) FROM appointments),0),coalesce((SELECT max(target) FROM bin),0))+1,?,?,?,?,?,?,?,?)
  `);
  function transaction(work) {
    if (db.inTransaction || db.isTransaction) return work();
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = work();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      if (filename !== ':memory:' && !workspaceKey) vault.clear();
      throw error;
    }
  };

  function getAppearance() {
    return Object.fromEntries(appearance.all().map(({ key, value }) => [key, value]));
  }

  return {
    safety,
    pro,
    search(input) { return searchWorkspace(db,library,pro,clientSettings(),bills,input); },
    driveSpace:()=>driveSpace(filename),
    storage:()=>storageReport(db,filename,library,safety,clientSettings().privacy==='on'),
    advanceWelcome({step,values,back}){
      return transaction(()=>{
        if(![4,5,6,7].includes(step)||step!==safety.get('welcome'))throw new Error('Reopen the workspace to continue setup.');
        if(back===true){
          if(step===4||values!==undefined)throw new Error('Cannot go back from this step.');
          safety.set('welcome',step-1);
          return;
        }
        if(step===4 && values){
          if(!isFont(values.font))throw new Error('Select a font.');
          this.savePreferences(values.theme,values.accent,undefined,values.font,values.workspace);
        }
        if(step===5 && values){
          const {currency,fee,from,to,duration,buffer}=values;
          saveSettings(validateFee({currency,fee}));
          pro.configure({...pro.config(),from,to,duration,buffer});
        }
        safety.set('welcome',step===7?null:step+1);
      });
    },
    checkIntegrity() {
      if (db.prepare('PRAGMA integrity_check(1)').get().integrity_check!=='ok' ||
          db.prepare('PRAGMA foreign_key_check').get()) throw new Error('Workspace integrity check failed.');
    },
    readSnapshot(work) {
      db.exec('BEGIN');
      try { return work(); } finally { db.exec('ROLLBACK'); }
    },
    getAppearance,
    protection() {
      return JSON.parse(db.prepare('SELECT options FROM workspace_security WHERE singleton=1').get()?.options ?? '{}');
    },
    setProtection(options) {
      db.prepare('INSERT OR REPLACE INTO workspace_security VALUES (1,?)').run(JSON.stringify(options));
    },
    prepareMigration() {
      db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
      const mode = db.prepare('PRAGMA journal_mode = DELETE').get();
      if (mode.journal_mode !== 'delete') throw new Error('Close any older Wallflower windows first.');
      db.exec('BEGIN EXCLUSIVE');
    },
    library,
    reminders,
    paymentData() {
      const settings = clientSettings();
      if (settings.privacy === 'on') throw new Error('Turn off privacy mode to export a statement.');
      const byId = new Map(bills().map(bill => [bill.appointment_id,bill]));
      const appointments = db.prepare('SELECT id, day, end, cancelled FROM appointments').all()
        .map(row => ({ ...row, bill:byId.get(row.id) }));
      return { clientSettings:settings, appointments };
    },
    saveClientSettings(settings) {
      transaction(() => saveSettings(settings));
    },
    createClient(client) {
      transaction(()=>{
        addPatient.run(client.newId, ...clientValues(client,client.archived?'yes':''));
        pro.profile(client.newId,client.care);
      });
      return client.newId;
    },
    deleteClient(id, updated, recycle=false) {
      transaction(() => {
        if (recycle) safety.removeClient(id);
        db.prepare('DELETE FROM notes WHERE appointment_id IN (SELECT id FROM appointments WHERE patient_id=?)').run(id);
        db.prepare('DELETE FROM appointments WHERE patient_id=?').run(id);
        if (!db.prepare('DELETE FROM patients WHERE id=? AND updated=?').run(id,updated).changes) {
          throw new Error('This profile has changed or no longer exists. Reopen the workspace and try again.');
        }
      });
    },
    saveClient(client) {
      transaction(() => {
        const { id, newId } = client;
        db.exec('PRAGMA defer_foreign_keys = ON');
        if (!updatePatient.run(newId,...clientValues(client, client.archived ? 'yes' : ''),id).changes) {
          throw new Error('This client could not be found.');
        }
        if (id !== newId) {
          library.renamed(id,newId);
          safety.renamed(id,newId);
          db.prepare('UPDATE appointments SET patient_id=? WHERE patient_id=?').run(newId,id);
          db.prepare('UPDATE treatment_plans SET client_id=? WHERE client_id=?').run(newId,id);
        }
        pro.profile(newId,client.care);
      });
    },
    saveBill(id, bill) {
      return transaction(() => {
        const updated = new Date().toISOString();
        if (!touch.run(updated,id).changes) throw new Error('This session could not be found.');
        const prior=getBill.get(id);
        const original=prior&&vault.open(id,prior.sealed);
        const value = validateBill({...bill,audit:undefined});
        if (original?.payments.length && original.currency!==value.currency) throw new Error('Keep the original currency.');
        if (original && (original.payments.length || original.waiver || original.audit?.length || original.fee!==value.fee)) {
          const {audit=[],...previous}=original;
          value.audit=[...audit,{...previous,at:updated}];
        }
        putBill.run(id, vault.seal(id,value));
        return { updated, bill: value };
      });
    },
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
        SELECT id, text, done, deadline, ${expiresAt} AS expiresAt FROM tasks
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
    markTask(id,mark) {
      const row=db.prepare('SELECT options FROM tasks WHERE id=?').get(id);
      if(!row)throw new Error('Task no longer available.');
      const options=JSON.parse(row.options);
      if(mark==='pin') options.pinned=!options.pinned;
      else if(mark==='flag') options.priority=options.priority==='High'?'':'High';
      else throw new Error('Invalid task option.');
      db.prepare('UPDATE tasks SET options=? WHERE id=?').run(JSON.stringify(options),id);
      return options;
    },
    transferTask(id,{from,period,day,before=null}) {
      checkTaskList(period,day);
      return transaction(()=>{
        const task=db.prepare('SELECT period,day FROM tasks WHERE id=?').get(id);
        if(!task || task.period!==from?.period || task.day!==from.day)
          throw new Error('This task has already moved or been removed.');
        const order=db.prepare('SELECT id FROM tasks WHERE period=? AND day=? ORDER BY position,id');
        const source=order.all(task.period,task.day);
        const next=source[source.findIndex(t=>t.id===id)+1]?.id??null;
        const target=order.all(period,day).filter(t=>t.id!==id);
        const at=target.findIndex(t=>t.id===before);
        target.splice(at<0?target.length:at,0,{id});
        db.prepare('UPDATE tasks SET period=? WHERE id=?').run(period,id);
        target.forEach((t,i)=>moveTask.run(day,i+1,t.id));
        return {from:{period,day},period:task.period,day:task.day,before:next};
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
            RETURNING id, text, done, deadline, ${expiresAt} AS expiresAt
          `).get(period, day, incomingId, period, now);
          if (!incoming) throw new Error('This task has already moved or been removed.');
          if (!incoming.deadline) delete incoming.deadline;
        }
        const rows = db.prepare(`SELECT id FROM tasks WHERE period=? AND day=? AND ${visibleTask}`).all(period, day, now);
        const remaining = new Set(rows.map(row => row.id));
        // A weekly task may already be past the daily cutoff when dropped.
        if (incoming) remaining.add(incoming.id);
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
      return transaction(()=>{
        const result=this.writeTask(id,text,done,now);
        if (done) pro.recur(id);
        return result;
      });
    },
    writeTask(id,text,done,now) {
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
    setDeadline(id,deadline) {
      const value=deadlineValue(deadline);
      if (!db.prepare('UPDATE tasks SET deadline=? WHERE id=?').run(value,id).changes) throw new Error('This task is no longer available.');
      return {deadline:value};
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
    savePlan(clientId, html, checkpoint) {
      return safety.save(clientId,0,html,'',checkpoint);
    },
    exportNotes(id, history) {
      const patient = db.prepare('SELECT p.* FROM patients p JOIN appointments a ON a.patient_id=p.id WHERE a.id=?').get(id);
      if (!patient) throw new Error('Choose a session first.');
      const condition = history ? 'a.patient_id=?' : 'a.id=?';
      const sessions = db.prepare('SELECT a.title,a.day,a.start,a.end,n.html FROM appointments a JOIN notes n ON n.appointment_id=a.id WHERE ' + condition + ' ORDER BY a.day,a.start,a.id').all(history ? patient.id : id);
      if (!sessions.length) throw new Error('There are no saved notes to export.');
      return {patient,sessions};
    },
    backup(migrating = false,stream=false) {
      function* payments() {
        for (const {appointment_id,sealed} of db.prepare('SELECT * FROM billing').iterate())
          yield {appointment_id,...vault.open(appointment_id,sealed)};
      }
      const rows=table=>db.prepare('SELECT * FROM '+table+' ORDER BY rowid')[stream?'iterate':'all']();
      const snapshot = () => ({
        billing:stream?payments():bills(),clientSettings:clientSettings(),reminders:reminders.backup(),library:library.backup(stream),
        patients:rows('patients'),treatment_plans:rows('treatment_plans'),tasks:rows('tasks'),
        appointments:rows('appointments'),notes:rows('notes'),preferences:getAppearance(),
        taskSequence:db.prepare("SELECT seq FROM sqlite_sequence WHERE name='tasks'").get()?.seq??0,
        schedule:pro.config(),retention:safety.retention(),note_versions:rows('note_versions'),bin:rows('bin'),bin_records:rows('bin_records')
      });
      return migrating ? snapshot() : transaction(snapshot);
    },
    restore(data,stream=false,finish) {
      const invalid = () => { throw new Error('The backup contains invalid workspace data.'); };
      const schema = {
        patients: ['id','name','contact','details','photo','pronouns','age','concerns','source','updated','archived'],
        appointments: ['id','patient_id','title','day','start','end','summary','cancelled','session_type','mode'],
        notes: ['appointment_id','html','preview','updated'],
        treatment_plans: ['client_id','html','updated']
      };
      if (!data?.preferences || typeof data.preferences !== 'object' || Array.isArray(data.preferences)) invalid();
      const preferences = { ...data.preferences };
      if (retiredFonts.has(preferences.font)) preferences.font = retiredFonts.get(preferences.font);
      for (const [k,v] of Object.entries(preferences)) {
        if (!(k === 'theme' && themes.includes(v) ||
              k === 'workspace' && typeof v==='string' && validOptions(JSON.parse(v)) ||
              k === 'accent' && accents.includes(v) ||
              k === 'font' && isFont(v) ||
              k === 'calendarTasks' && ['on', 'off'].includes(v))) invalid();
      }
      transaction(() => {
        db.exec('DELETE FROM shared_documents; DELETE FROM bin; DELETE FROM notes; DELETE FROM appointments; DELETE FROM patients; DELETE FROM preferences; DELETE FROM tasks');
        pro.configure(data.schedule);
        if (data.tasks !== undefined) {
          if (!stream && !Array.isArray(data.tasks)) invalid();
          const insertTask = db.prepare('INSERT INTO tasks(id,period,day,text,done,position,completed_on,completed_at,deadline) VALUES (?,?,?,?,?,?,?,?,?)');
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
              task.completed_on ?? null, task.completed_at ?? null, deadlineValue(task.deadline));
            if (task.options) db.prepare('UPDATE tasks SET options=? WHERE id=?').run(JSON.stringify(JSON.parse(task.options)),task.id);
          }
        }
        if (data.taskSequence) {
          if (!Number.isSafeInteger(data.taskSequence)||data.taskSequence<0) invalid();
          const result=db.prepare("UPDATE sqlite_sequence SET seq=max(seq,?) WHERE name='tasks'").run(data.taskSequence);
          if (!result.changes) db.prepare("INSERT INTO sqlite_sequence VALUES ('tasks',?)").run(data.taskSequence);
        }
        for (const [table, cols] of Object.entries(schema)) {
          if (table === 'treatment_plans' && data[table] === undefined) continue;
          if (!stream && !Array.isArray(data[table])) invalid();
          const insert = db.prepare('INSERT INTO '+table+' ('+cols.join(',')+') VALUES ('+cols.map(()=>'?').join(',')+')');
          for (const record of data[table]) {
            const row = table === 'patients' ? { pronouns: '', age: '', concerns: '', source:'', updated:'', archived:'', ...record } :
              table === 'appointments' ? { session_type:'', mode:'', ...record } : record;
            if (!row || cols.some(c => (table === 'appointments' && c === 'id' || c === 'appointment_id')
              ? !Number.isSafeInteger(row[c]) || row[c] < 1 : c === 'cancelled' ? ![0,1].includes(row[c]) : typeof row[c] !== 'string')) invalid();
            if (table === 'appointments' && (!/^\d{4}-\d{2}-\d{2}$/.test(row.day) ||
              ![row.start,row.end].every(t => /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(t)) || row.start >= row.end)) invalid();
            if (table === 'patients' && row.photo && !/^data:image\/(png|jpeg|webp|gif);base64,[a-z\d+/]+={0,2}$/i.test(row.photo)) invalid();
            insert.run(...cols.map(c=>row[c]));
          }
        }
        for (const [k,v] of Object.entries(preferences)) putPreference.run(k,v);
        reminders.restore(data.reminders);
        library.restore(data.library,stream);
        if (data.clientSettings !== undefined) saveSettings(data.clientSettings);
        if (data.billing !== undefined) {
          if (!stream && !Array.isArray(data.billing)) invalid();
          const insert = db.prepare('INSERT INTO billing VALUES (?,?)');
          for (const bill of data.billing) {
            const id = bill?.appointment_id;
            if (!Number.isSafeInteger(id) || id < 1) invalid();
            insert.run(id, vault.seal(id,validateBill(bill)));
          }
        }
        safety.restore(data);
        safety.set('welcome',null);
        pro.clearUndo();
        finish?.();
      });
    },
    snapshot() {
      const profiles=db.prepare(`SELECT patients.*, treatment_plans.updated AS plan_updated FROM patients
          LEFT JOIN treatment_plans ON patients.id=treatment_plans.client_id ORDER BY name COLLATE NOCASE`).all();
      const visits=new Map();
      for (const p of profiles) {
        const {visits:records,...care}=pro.detail(p.id);
        p.care=care;
        for (const [id,value] of Object.entries(records??{})) visits.set(Number(id),value);
      }
      const byId = new Map(bills().map(({appointment_id, ...bill}) => [appointment_id,bill]));
      return {
        clientSettings: clientSettings(),
        patients:profiles,schedule:pro.config(),timer:safety.get('timer'),
        appointments: db.prepare(`
          SELECT appointments.*, notes.updated AS note_updated, notes.preview AS note_preview
          FROM appointments LEFT JOIN notes ON appointments.id=notes.appointment_id
          ORDER BY day, start, id
        `).all().map(row => ({ ...row, visit:visits.get(row.id)??{},bill: byId.get(row.id) })),
        preferences: getAppearance()
      };
    },
    saveAppointment({ id, patient, title, day, start, end, summary, session_type = '', mode = '', terms }) {
      return transaction(() => {
        const appointment = id && db.prepare('SELECT * FROM appointments WHERE id=? AND cancelled=0').get(id);
        if (id && !appointment) throw new Error('This appointment is no longer available.');
        const patientId = appointment?.patient_id ?? patient.id;
        if (patientId) {
          const archived = patient.care ? (patient.care.status==='Archived'?'yes':'') :
            id ? db.prepare('SELECT archived FROM patients WHERE id=?').get(patientId)?.archived : '';
          if (updatePatient.run(patientId,...clientValues(patient,archived),patientId).changes !== 1) {
            throw new Error('This client could not be found.');
          }
        } else {
          addPatient.run(patient.newId,...clientValues(patient,patient.archived?'yes':''));
        }
        if (id) {
          db.prepare('UPDATE appointments SET title=?, day=?, start=?, end=?, summary=?, session_type=?, mode=? WHERE id=?')
            .run(title, day, start, end, summary, session_type, mode, id);
        } else {
          id = Number(addAppointment.run(patientId ?? patient.newId,title,day,start,end,summary,session_type,mode).lastInsertRowid);
          terms ??= defaults();
        }
        if (terms) {
          const existing = getBill.get(id);
          const old = existing && vault.open(id,existing.sealed);
          if (old?.payments.length && old.currency !== terms.currency) throw new Error('Keep the original payment currency.');
          const bill = validateBill({ ...terms, payments: old?.payments ?? [],waiver:old?.waiver,audit:old?.audit });
          if (old && old.fee!==bill.fee) {
            const {audit=[],...previous}=old;
            bill.audit=[...audit,{...previous,at:new Date().toISOString()}];
          }
          putBill.run(id,vault.seal(id,bill));
        }
        return id;
      });
    },
    cancelAppointment(id,recycle=false) {
      if (recycle) return transaction(()=>{safety.cancel(id);this.cancelAppointment(id);});
      if (db.prepare('UPDATE appointments SET cancelled=1 WHERE id=? AND cancelled=0').run(id).changes !== 1) {
        throw new Error('This appointment is no longer available.');
      }
      touch.run(new Date().toISOString(),id);
    },
    moveAppointment(id, day, time) {
      if (db.prepare('UPDATE appointments SET day=?,start=COALESCE(?,start),end=COALESCE(?,end) WHERE id=? AND cancelled=0').run(day,time?.start??null,time?.end??null,id).changes !== 1) {
        throw new Error('This appointment is no longer available.');
      }
      touch.run(new Date().toISOString(),id);
    },
    getPassword() {
      return db.prepare('SELECT digest FROM workspace_password WHERE singleton=1').get()?.digest ?? '';
    },
    setPassword(expected, digest, initialProfile) {
      transaction(() => {
        const current = db.prepare('SELECT digest FROM workspace_password WHERE singleton=1').get()?.digest ?? '';
        if (current !== expected) throw new Error('The password changed. Reopen the workspace and try again.');
        if (initialProfile) {
          if (current || !digest || library.therapist()) throw new Error('Check your setup and try again.');
          library.saveProfile(initialProfile);
        }
        if (digest) db.prepare('INSERT OR REPLACE INTO workspace_password VALUES (1, ?)').run(digest);
        else db.prepare('DELETE FROM workspace_password WHERE singleton=1').run();
      });
    },
    getNote(id) {
      return db.prepare('SELECT html, preview, updated FROM notes WHERE appointment_id=?').get(id) ?? null;
    },
    saveNote(id, html, preview, checkpoint) {
      return safety.save(null,id,html,preview,checkpoint);
    },
    savePreferences(theme, accent, calendarTasks, font, workspace) {
      if (!themes.includes(theme) || !accents.includes(accent) || (workspace!==undefined && !validOptions(workspace))) throw new Error('Unsupported preferences.');
      if (font !== undefined && !isFont(font)) throw new Error('Choose a supported font pairing.');
      transaction(() => {
        if(workspace!==undefined) putPreference.run('workspace', JSON.stringify(workspace));
        putPreference.run('theme', theme);
        putPreference.run('accent', accent);
        if (font !== undefined) putPreference.run('font', font);
        if (calendarTasks !== undefined) putPreference.run('calendarTasks', calendarTasks);
      });
    },
    close() { pro.clearUndo();vault.clear(); db.close(); }
  };
}
