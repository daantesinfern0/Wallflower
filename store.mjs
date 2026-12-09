import { DatabaseSync } from 'node:sqlite';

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
    CREATE TABLE IF NOT EXISTS workspace_password (
      singleton INTEGER PRIMARY KEY CHECK(singleton=1), digest TEXT NOT NULL
    );
  `);
  const putPreference = db.prepare('INSERT OR REPLACE INTO preferences VALUES (?, ?)');
  const appearance = db.prepare("SELECT key, value FROM preferences WHERE key IN ('theme', 'accent')");
  const addPatient = db.prepare('INSERT INTO patients VALUES (?, ?, ?, ?, ?)');
  const updatePatient = db.prepare('UPDATE patients SET name=?, contact=?, details=?, photo=? WHERE id=?');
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
          if (updatePatient.run(patient.name, patient.contact, patient.details, patient.photo, patientId).changes !== 1) {
            throw new Error('This patient could not be found.');
          }
        } else {
          addPatient.run(patient.newId, patient.name, patient.contact, patient.details, patient.photo);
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
    savePreferences(theme, accent) {
      transaction(() => {
        putPreference.run('theme', theme);
        putPreference.run('accent', accent);
      });
    },
    close() { db.close(); }
  };
}
