import { randomUUID } from 'node:crypto';

const day=86400000;
const versionLimit=20;
const columns={
  patients:'id,name,contact,details,photo,pronouns,age,concerns,source,updated,archived',
  appointments:'id,patient_id,title,day,start,end,summary,cancelled,session_type,mode',
  notes:'appointment_id,html,preview,updated',
  treatment_plans:'client_id,html,updated',
  note_versions:'client_id,target,html,preview,updated',
  tasks:'id,period,day,text,done,position,completed_on,completed_at,deadline,options',
  bin:'id,kind,client_id,title,target,deleted,parent',
  bin_records:'entry,category,value'
};

export function safetyStore(db,transaction,library,vault) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS safety_state (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    INSERT OR IGNORE INTO safety_state VALUES ('changes','0');
    CREATE TABLE IF NOT EXISTS note_versions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      client_id TEXT NOT NULL REFERENCES patients(id) ON UPDATE CASCADE ON DELETE CASCADE,
      target INTEGER NOT NULL, html TEXT NOT NULL, preview TEXT NOT NULL, updated TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS versions_target ON note_versions(client_id,target,id);
    CREATE TRIGGER IF NOT EXISTS limit_versions_20 AFTER INSERT ON note_versions BEGIN
      DELETE FROM note_versions WHERE client_id=NEW.client_id AND target=NEW.target AND id < (
        SELECT id FROM note_versions WHERE client_id=NEW.client_id AND target=NEW.target
        ORDER BY id DESC LIMIT 1 OFFSET ${versionLimit-1}
      );
    END;
    CREATE TABLE IF NOT EXISTS bin (
      id TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK(kind IN ('Client','Appointment','Note','Plan','Resource')),
      client_id TEXT NOT NULL, title TEXT NOT NULL, target INTEGER NOT NULL, deleted INTEGER NOT NULL,
      parent TEXT REFERENCES bin(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED
    );
    CREATE TABLE IF NOT EXISTS bin_records (
      entry TEXT NOT NULL REFERENCES bin(id) ON DELETE CASCADE, category TEXT NOT NULL, value TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS bin_contents ON bin_records(entry);
  `);
  for (const table of ['patients','appointments','notes','tasks','preferences','billing','treatment_plans',
    'therapist','client_documents','shared_documents','reminder_states','bin','note_versions']) {
    for (const op of ['INSERT','UPDATE','DELETE']) {
      const guard=table==='preferences' ? " WHEN "+(op==='DELETE'?'OLD':'NEW')+".key!='lastBackup'" : '';
      db.exec(`CREATE TRIGGER IF NOT EXISTS track_${table}_${op} AFTER ${op} ON ${table}${guard}
        BEGIN UPDATE safety_state SET value=value+1 WHERE key='changes'; END`);
    }
  }
  const get=(key,fallback=null)=>JSON.parse(db.prepare('SELECT value FROM safety_state WHERE key=?').get(key)?.value ?? 'null') ?? fallback;
  const set=(key,value)=>db.prepare('INSERT OR REPLACE INTO safety_state VALUES (?,?)').run(key,JSON.stringify(value));
  if (get('versionLimit')!==versionLimit) transaction(()=>{
    db.exec(`DELETE FROM note_versions WHERE id IN (
      SELECT id FROM (SELECT id,row_number() OVER (PARTITION BY client_id,target ORDER BY id DESC) AS position
        FROM note_versions) WHERE position>${versionLimit}
    )`);
    set('versionLimit',versionLimit);
  });
  const insert=Object.fromEntries(Object.entries(columns).map(([table,names])=>{
    const keys=names.split(',');
    const statement=db.prepare(`INSERT INTO ${table} (${names}) VALUES (${keys.map(()=>'?')})`);
    return [table,row=>statement.run(...keys.map(k=>row[k]))];
  }));
  const versions=db.prepare('SELECT * FROM note_versions WHERE client_id=? AND target=? ORDER BY id DESC');
  function document(client,target) {
    if (typeof client!=='string' || !Number.isSafeInteger(target) || target<0) throw new Error('Select a document.');
    const owner=target ? db.prepare('SELECT patient_id AS id,day FROM appointments WHERE id=?').get(target)
      : db.prepare('SELECT id FROM patients WHERE id=?').get(client);
    if (owner?.id!==client) throw new Error('This document is no longer available.');
    const current=target ? db.prepare('SELECT * FROM notes WHERE appointment_id=?').get(target)
      : db.prepare('SELECT * FROM treatment_plans WHERE client_id=?').get(client);
    return {current,title:owner.day || 'Treatment plan'};
  }
  function save(client,target,html,preview='',checkpoint=true,amend=false) {
    if (target && !amend && library.care(client).visits?.[target]?.finalized) throw new Error('Use a dated amendment for a finalized note.');
    const {current}=document(client,target);
    const updated=new Date().toISOString();
    if (current && current.html!==html) {
      const last=db.prepare('SELECT updated FROM note_versions WHERE client_id=? AND target=? ORDER BY id DESC LIMIT 1').get(client,target);
      if (checkpoint || !last || Date.now()-Date.parse(last.updated)>=120000) {
        insert.note_versions({client_id:client,target,html:current.html,preview:current.preview??'',updated:current.updated});
      }
    }
    if (target) db.prepare('INSERT OR REPLACE INTO notes VALUES (?,?,?,?)').run(target,html,preview,updated);
    else db.prepare('INSERT OR REPLACE INTO treatment_plans VALUES (?,?,?)').run(client,html,updated);
    set('resume',{client,target,updated});
    return {updated};
  }
  function stash(kind,client,title,target=0) {
    const id=randomUUID();
    insert.bin({id,kind,client_id:client,title,target,deleted:Date.now(),parent:null});
    const add=(category,row)=>insert.bin_records({entry:id,category,value:JSON.stringify(row)});
    if (kind==='Client') {
      db.prepare('UPDATE bin SET parent=? WHERE client_id=? AND parent IS NULL AND kind!=?').run(id,client,'Client');
      add('patients',db.prepare('SELECT * FROM patients WHERE id=?').get(client));
      const removeTask=db.prepare('DELETE FROM tasks WHERE id=? RETURNING *');
      for (const key of library.care(client).tasks??[]) {
        const task=removeTask.get(key);
        if (task) add('tasks',task);
      }
      const appointments=db.prepare('SELECT * FROM appointments WHERE patient_id=? ORDER BY id').all(client);
      db.prepare('UPDATE bin SET target=? WHERE id=?').run(appointments.at(-1)?.id??0,id);
      for (const row of appointments) {
        add('appointments',row);
        const bill=db.prepare('SELECT sealed FROM billing WHERE appointment_id=?').get(row.id);
        if (bill) add('billing',{id:row.id,bill:vault.open(row.id,bill.sealed)});
        const note=db.prepare('SELECT * FROM notes WHERE appointment_id=?').get(row.id);
        if (note) add('notes',note);
      }
      const plan=db.prepare('SELECT * FROM treatment_plans WHERE client_id=?').get(client);
      if (plan) add('treatment_plans',plan);
      for (const row of library.documents(client)) add('documents',row);
      const next=db.prepare('SELECT * FROM note_versions WHERE client_id=? AND id>? ORDER BY id LIMIT 1');
      let row;
      while ((row=next.get(client,row?.id??0))) add('note_versions',row);
    }
    return add;
  }
  function retention(days=get('retention',30)) {
    if (![7,14,30,60,90].includes(days)) throw new Error('Choose a retention period.');
    return days;
  }
  function expire(now=Date.now()) {
    db.prepare('DELETE FROM bin WHERE deleted<=?').run(now-retention()*day);
  }
  function recycle(id,permanent) {
    const item=db.prepare('SELECT * FROM bin WHERE id=? AND parent IS NULL').get(id);
    if (!item) throw new Error('This item is no longer in the recycle bin.');
    const {kind,client_id:client,target}=item;
    if (!permanent) {
      if (kind==='Appointment') {
        if (!db.prepare('UPDATE appointments SET cancelled=0 WHERE id=? AND patient_id=? AND cancelled=1').run(target,client).changes)
          throw new Error('This appointment is no longer available.');
      }
      if (kind==='Client' && db.prepare('SELECT 1 FROM patients WHERE id=?').get(client))
        throw new Error('A client already uses this ID. Change their ID before restoring.');
      if ((kind==='Note'||kind==='Plan') && document(client,target).current)
        throw new Error('A newer document exists. Move it to the bin first to avoid overwriting it.');
      const next=db.prepare('SELECT rowid,* FROM bin_records WHERE entry=? AND rowid>? ORDER BY rowid LIMIT 1');
      let cursor=0,part;
      while ((part=next.get(id,cursor))) {
        cursor=part.rowid;
        const row=JSON.parse(part.value);
        const category=part.category;
        if (category==='documents') library.restore({documents:[{...row,client_id:client||null}]});
        else if (category==='tasks'&&kind==='Client') insert.tasks(row);
        else if (category==='billing') db.prepare('INSERT INTO billing VALUES (?,?)').run(row.id,vault.seal(row.id,row.bill));
        else if (['patients','appointments','notes','treatment_plans','note_versions'].includes(category))
          insert[category]({...row,client_id:client});
        else throw new Error('Invalid recycle bin record.');
      }
      db.prepare('UPDATE bin SET parent=NULL WHERE parent=?').run(id);
    }
    db.prepare('DELETE FROM bin WHERE id=?').run(id);
  }
  return {
    get,set,retention,expire,
    configure(days) {transaction(()=>{set('retention',retention(days));expire();});},
    list() {
      expire();
      return db.prepare(`SELECT b.id,b.kind,b.title,b.deleted,p.name FROM bin b
        LEFT JOIN patients p ON b.kind!='Client' AND p.id=b.client_id
        WHERE parent IS NULL ORDER BY deleted DESC`).all();
    },
    recycle(id,permanent) {expire();transaction(()=>recycle(id,permanent));},
    removeResource(client,id) {
      return transaction(()=>{
        const row=library.documents(client,id).next().value;
        if (!row) throw new Error('Choose a resource.');
        stash('Resource',client??'',client===null?'Shared · '+row.value.title:row.value.title)('documents',row);
        return library.resources(client,{action:'remove',id});
      });
    },
    removeClient(client) {
      if (db.prepare('SELECT 1 FROM appointments WHERE id=? AND patient_id=?').get(get('timer'),client)) throw new Error('End the active session first.');
      const row=db.prepare('SELECT name FROM patients WHERE id=?').get(client);
      if (row) stash('Client',client,row.name);
      if (get('resume')?.client===client) set('resume',null);
    },
    cancel(id) {
      if (get('timer')===id) throw new Error('End the active session first.');
      const row=db.prepare('SELECT * FROM appointments WHERE id=?').get(id);
      if (row) stash('Appointment',row.patient_id,row.day+' · '+row.start+' · '+row.title,id);
    },
    renamed(client,next) {
      db.prepare("UPDATE bin SET client_id=? WHERE client_id=? AND parent IS NULL AND kind!='Client'").run(next,client);
      const resume=get('resume');
      if (resume?.client===client) set('resume',{...resume,client:next});
    },
    save(client,target,html,preview,checkpoint,amend=false) {
      return transaction(()=>{
        client??=db.prepare('SELECT patient_id FROM appointments WHERE id=?').get(target)?.patient_id;
        return save(client,target,html,preview,checkpoint,amend);
      });
    },
    history({client,target,action,id,updated}) {
      return transaction(()=>{
        const {current,title}=document(client,target);
        if (action==='list') return db.prepare('SELECT id,updated FROM note_versions WHERE client_id=? AND target=? ORDER BY id DESC').all(client,target);
        const version=()=>db.prepare('SELECT * FROM note_versions WHERE client_id=? AND target=? AND id=?').get(client,target,id);
        if (action==='preview') return version();
        if (target && library.care(client).visits?.[target]?.finalized) throw new Error('A finalized note cannot be replaced or removed.');
        if (!current || current.updated!==updated) throw new Error('The document changed. Reopen it and try again.');
        if (action==='restore') {
          const row=version();
          if (!row) throw new Error('Version unavailable.');
          return save(client,target,row.html,row.preview);
        }
        if (action!=='remove') throw new Error('Choose a version.');
        const add=stash(target?'Note':'Plan',client,title,target);
        add(target?'notes':'treatment_plans',current);
        for (const row of versions.all(client,target).reverse()) add('note_versions',row);
        db.prepare('DELETE FROM note_versions WHERE client_id=? AND target=?').run(client,target);
        if (target) db.prepare('DELETE FROM notes WHERE appointment_id=?').run(target);
        else db.prepare('DELETE FROM treatment_plans WHERE client_id=?').run(client);
        set('resume',null);
        return {};
      });
    },
    restore(data) {
      set('timer',null);
      for (const table of ['note_versions','bin','bin_records']) {
        for (const row of data[table]??[]) insert[table](row);
      }
      set('retention',retention(data.retention??30));
      set('resume',null);
    }
  };
}
