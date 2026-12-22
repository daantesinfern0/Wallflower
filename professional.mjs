import { randomUUID } from 'node:crypto';
import { conflict, dates, movedTime, preferences, shift } from './ui/schedule.js';
import { deadlineValue } from './reminders.mjs';
import { localDay } from './ui/payment-report.js';

const stamp=()=>new Date().toISOString();
const plain=(v,max=200)=>{if (typeof v!=='string'||v.length>max) throw new Error('Check the entered details.');return v.trim();};
const safe=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');

export function professional(db,library,transaction) {
  const get=id=>library.care(id);
  const deleted=new Map();
  const put=(id,value)=>library.care(id,value);
  const session=id=>db.prepare('SELECT * FROM appointments WHERE id=?').get(id);
  const config=()=>preferences(JSON.parse(db.prepare("SELECT value FROM preferences WHERE key='schedule'").get()?.value??'{}'));
  function configure(value) {
    const settings=preferences(value);
    db.prepare("INSERT OR REPLACE INTO preferences VALUES ('schedule',?)").run(JSON.stringify(settings));
    return settings;
  }
  function profile(client,input) {
    if (!input) return;
    const data=get(client);
    const {status,withdrawn,review,permission}=input;
    if (!['Active','Prospective','On hold','Completed','Archived'].includes(status)) throw new Error('Choose a client status.');
    if (review && (!/^\d{4}-\d\d-\d\d$/.test(review)||shift(review,0)!==review)) throw new Error('Check the review date.');
    const fields={status,withdrawn:!!withdrawn,review:review||'',permission:!!permission};
    for (const k of ['emergency','relationship','phone','instructions']) fields[k]=plain(input[k]??'',1000);
    if (fields.withdrawn!==!!data.withdrawn) fields.withdrawnAt=fields.withdrawn?stamp():null;
    put(client,{...data,...fields,created:data.created??stamp()});
  }
  function detail(client) {
    const care=get(client);
    const signed=library.list(client).filter(r=>r.signed);
    const consent=care.withdrawn?'Withdrawn':!signed.length?'Pending':care.review && care.review<=localDay()?'Review due':'Received';
    return {...care,consent,signed:signed.map(({id,title,received,version,updated})=>({id,title,received,version,updated}))};
  }
  function moved(visit,old,next) {
    if (['day','start','end'].some(k=>old[k]!==next[k]))
      (visit.moves??=[]).push({at:stamp(),day:old.day,start:old.start,end:old.end});
  }
  function book(store,input,{repeat,count,scope='one',allowOverlap=false}) {
    return transaction(()=>{
      const {id,patient}=input;
      const reference=id&&session(id);
      if (id && (!reference||reference.cancelled)) throw new Error('Choose an available session.');
      const client=reference?.patient_id??patient.id??patient.newId;
      const care=reference||patient.id?get(client):{};
      const visits=care.visits??={};
      const series=id?visits[id]?.series:repeat?randomUUID():null;
      const all=db.prepare('SELECT * FROM appointments WHERE cancelled=0').all();
      const settings=config();
      const delta=reference?(Date.parse(input.day)-Date.parse(reference.day))/86400000:0;
      const targets=!id?dates(input.day,repeat,count).map(day=>({day})):
        all.filter(a=>a.id===id || (series && a.patient_id===client && visits[a.id]?.series===series &&
          (scope==='all'||scope==='future'&&visits[a.id].position>=visits[id].position)));
      const occupied=all.filter(a=>!targets.some(t=>t.id===a.id));
      let first;
      for (const [index,old] of targets.entries()) {
        const next={...input,id:old.id,day:id?shift(old.day,delta):old.day};
        if (id && old.id!==id) {
          for (const k of ['start','end','title','summary','mode','session_type']) if (input[k]===reference[k]) next[k]=old[k];
          next.terms=undefined;
        }
        if (first) next.patient={...patient,id:client};
        if (next.start>=next.end) throw new Error('Check start and end times across this series.');
        if (!id || ['day','start','end'].some(k=>next[k]!==old[k])) {
          const problem=conflict(next.day,next.start,next.end,occupied,settings);
          if (problem) throw new Error(problem);
          if (!allowOverlap && occupied.some(a=>a.day===next.day && a.start<next.end&&a.end>next.start))
            throw new Error('Overlap on '+next.day+'. Select “Allow overlap” to continue.');
        }
        const key=store.saveAppointment(next);
        first??=key;
        const visit=visits[key]??={};
        if (!id && series) Object.assign(visit,{series,position:index,repeat});
        if (id) moved(visit,old,next);
        occupied.push(next);
      }
      put(client,care);
      profile(client,patient.care);
      return id||first;
    });
  }
  function move(store,id,day,start,end) {
    transaction(()=>{
      const old=session(id);
      if (!old) throw new Error('Session unavailable.');
      const time=movedTime(old,start);
      if(end!==undefined){
        if(day!==old.day || start!==undefined || typeof end!=='string' ||
          !/^([01]\d|2[0-3]):[0-5]\d$/.test(end) || end<=old.start)
          throw new Error('Choose an end time after the start on the same day.');
        time.end=end;
      }
      const problem=conflict(day,time.start,time.end,db.prepare('SELECT * FROM appointments WHERE id<>? AND day=?').all(id,day),config());
      if (problem) throw new Error(problem);
      const data=get(old.patient_id);
      moved((data.visits??={})[id]??={},old,{...old,day,...time});
      store.moveAppointment(id,day,time);
      put(old.patient_id,data);
    });
  }
  function record(store,{id,action,text,updated}) {
    return transaction(()=>{
      const current=session(id);
      if (!current) throw new Error('Choose a session.');
      const client=current.patient_id,data=get(client);
      const visit=(data.visits??={})[id]??={};
      const now=stamp();
      if (action==='start') {
        if (current.cancelled) throw new Error('This session was removed.');
        if (store.safety.get('timer')) throw new Error('End the current session first.');
        store.safety.set('timer',id);
        visit.started=now;
        delete visit.ended;
      } else if (action==='end') {
        if (store.safety.get('timer')!==id) throw new Error('This session is not running.');
        store.safety.set('timer',null);
        visit.ended=now;
      }
      else {
        const note=store.getNote(id);
        if (!note?.html || note.updated!==updated) throw new Error('Save the current note first.');
        if (action==='finalize' && !visit.finalized) visit.finalized=now;
        else if (action==='amend' && visit.finalized) {
          const correction=plain(text,10000);
          if (!correction) throw new Error('Enter an amendment.');
          const html=note.html+'<h3>Amendment · '+now+'</h3><p>'+safe(correction).replaceAll('\n','<br>')+'</p>';
          if (html.length>500000) throw new Error('This note has reached the size limit.');
          store.safety.save(client,id,html,note.preview,true,true);
          (visit.amended??=[]).push(now);
        } else throw new Error('Finalized notes only accept dated amendments.');
      }
      put(client,data);
      return visit;
    });
  }
  function options(id,input) {
    return transaction(()=>{
      const task=db.prepare('SELECT * FROM tasks WHERE id=?').get(id);
      if (!task || !['','daily','weekly','monthly'].includes(input.repeat)||!['','Low','Normal','High'].includes(input.priority))
        throw new Error('Choose valid task options.');
      const old=JSON.parse(task.options||'{}');
      for (const {id:client} of db.prepare('SELECT id FROM patients').all()) {
        const care=get(client);
        if (care.tasks?.includes(id)||client===input.client) {
          care.tasks=(care.tasks??[]).filter(k=>k!==id);
          if (client===input.client) care.tasks.push(id);
          put(client,care);
        }
      }
      db.prepare('UPDATE tasks SET options=? WHERE id=?').run(JSON.stringify({...old,priority:input.priority,repeat:input.repeat}),id);
      const deadline=deadlineValue(input.deadline);
      db.prepare('UPDATE tasks SET deadline=? WHERE id=?').run(deadline,id);
      return {deadline};
    });
  }
  function recur(id) {
    const task=db.prepare('SELECT * FROM tasks WHERE id=? AND done=1').get(id);
    const opts=JSON.parse(task?.options||'{}');
    if (!opts.repeat||opts.child) return;
    const base=task.deadline?.slice(0,10)>task.completed_on?task.deadline.slice(0,10):task.completed_on;
    const due=shift(base,opts.repeat==='weekly'?7:opts.repeat==='daily'?1:0,opts.repeat==='monthly'?1:0);
    const day=task.period==='weekly'?shift(due,-((new Date(due+'T12:00').getDay()+6)%7)):due;
    const next=db.prepare('INSERT INTO tasks(period,day,text,position,deadline,options) VALUES (?,?,?,?,?,?)')
      .run(task.period,day,task.text,task.position,task.deadline?due+task.deadline.slice(10):null,task.options).lastInsertRowid;
    db.prepare('UPDATE tasks SET options=? WHERE id=?').run(JSON.stringify({...opts,child:next}),id);
    for (const {id:client} of db.prepare('SELECT id FROM patients').all()) {
      const data=get(client);
      if (data.tasks?.includes(id)) {data.tasks.push(next);put(client,data);}
    }
  }
  return {config,configure,profile,detail,book,move,record,options,recur,
    clearUndo(){deleted.clear();},
    removeTask(id) {
      const task=db.prepare('DELETE FROM tasks WHERE id=? RETURNING *').get(id);
      if (!task) throw new Error('Task no longer available.');
      deleted.set(id,task);
      setTimeout(()=>deleted.delete(id),10000).unref();
    },
    undo(id) {
      const row=deleted.get(id);
      if (!row) throw new Error('The undo period has ended.');
      const fields=['id','period','day','text','position','done','completed_at','completed_on','deadline','options'];
      db.prepare('INSERT INTO tasks('+fields.join(',')+') VALUES ('+fields.map(()=>'?')+')').run(...fields.map(k=>row[k]));
      deleted.delete(id);
    },
    completed(period) {
      return db.prepare('SELECT id,text,completed_on FROM tasks WHERE period=? AND done=1 ORDER BY completed_at DESC,id DESC').all(period);
    },
    decorate(tasks) {
      const names=new Map();
      for (const {id,name} of db.prepare('SELECT id,name FROM patients').all())
        for (const task of get(id).tasks??[]) names.set(task,{linked:name,clientId:id});
      const read=db.prepare('SELECT options FROM tasks WHERE id=?');
      return tasks.map(t=>({...t,options:JSON.parse(read.get(t.id).options),...names.get(t.id)}));
    },
    link(client,id,linked) {
      if (!library.list(null).some(r=>r.id===id)) throw new Error('Choose a shared resource.');
      const care=get(client);
      care.links=(care.links??[]).filter(k=>k!==id);
      if (linked) care.links.push(id);
      put(client,care);
    },
    notes(client) {
      return db.prepare('SELECT appointment_id,html FROM notes JOIN appointments ON appointments.id=appointment_id WHERE patient_id=?').all(client);
    },
    followups(client) {
      const ids=new Set(get(client).tasks);
      return db.prepare('SELECT id,text,deadline FROM tasks WHERE done=0').all().filter(t=>ids.has(t.id));
    }
  };
}
