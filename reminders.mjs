import { createHash } from 'node:crypto';
import { localDay } from './ui/payment-report.js';
import { received } from './ui/money.js';

export const defaults = {
  sessions:true, lead:15, overlaps:true, unpaid:true, partial:true, paymentDays:1, fees:true,
  notes:true, plans:true, planEvery:5, tasks:true, taskTime:'17:00', deadlines:true,
  backups:true, backupDays:7, quiet:false, quietFrom:'21:00', quietTo:'08:00',
  duringSessions:true, desktop:false
};

const choices = {lead:[5,10,15,30,60], paymentDays:[0,1,3,7,14], backupDays:[1,7,14,30]};
const time = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
export function reminderOptions(values) {
  const result = {...defaults};
  for (const [key,value] of Object.entries(values)) {
    const valid = Object.hasOwn(defaults,key) && (choices[key] ? choices[key].includes(value)
      : key==='planEvery' ? Number.isInteger(value) && value>=1 && value<=100
      : typeof defaults[key]==='boolean' ? typeof value==='boolean' : typeof value==='string' && time.test(value));
    if (!valid) throw new Error('Check your reminder settings.');
    result[key] = value;
  }
  if (result.quiet && result.quietFrom===result.quietTo) throw new Error('Choose different start and end times for quiet hours.');
  return result;
}

export function deadlineValue(value) {
  if (value==null || value==='') return null;
  if (typeof value!=='string' || !/^\d{4}-\d{2}-\d{2}T\d\d:\d\d$/.test(value) ||
      !time.test(value.slice(11)) || !Number.isFinite(Date.parse(value)) ||
      localDay(new Date(value))!==value.slice(0,10)) throw new Error('Choose a valid task deadline.');
  return value;
}

const minutes = 60000;
const dismissalLifetime = 30 * 24 * 60 * minutes;
const snoozeFor = (item,now) => item.kind==='session'
  ? Math.max(0,Math.min(10,Math.ceil((item.stamp-now)/minutes)-1)) : 10;
const dayNumber = day => Date.parse(day+'T00:00Z')/86400000;
const identifier = fields => createHash('sha256').update(JSON.stringify(fields)).digest('hex');
export function buildReminders({visits,tasks,lastBackup,hasData,backupFailure,running},options,now) {
  const today = localDay(now), clock = now.toTimeString().slice(0,5);
  const {quietFrom:from,quietTo:to} = options;
  const quiet = options.quiet && (from<to ? clock>=from && clock<to : clock>=from || clock<to);
  const items = [], plans = new Map();
  let inSession = false, longest;
  function add(kind,source,stamp,extra={},due=true) {
    items.push({ key:identifier([kind,...source]), kind, stamp, due, ...extra });
  }
  for (const s of visits) {
    const start = Date.parse(s.day+'T'+s.start), end = Date.parse(s.day+'T'+s.end);
    const identity = [s.id,start,end];
    const session = { appointment:s.id };
    if (s.cancelled) continue;
    if (end>now) {
      if (s.ended) continue;
      if (start<=now) inSession=true;
      const due = start-now<=options.lead*minutes;
      if (options.sessions && s.id!==running && start>now && (s.day===today || due)) add('session',identity,start,session,due);
      if (options.overlaps) {
        if (longest && longest.end>start) {
          add('overlap',[...identity,...longest.identity],start,{...session,other:longest.id});
        }
        if (!longest || longest.end<end) longest={end,id:s.id,identity};
      }
      continue;
    }
    if (options.notes && !s.hasNote) add('note',identity,end,session);
    if (options.plans && (!s.planUpdated || end>Date.parse(s.planUpdated))) {
      const plan = plans.get(s.patient_id) ?? { count:0 };
      plan.count++;
      plan.appointment=s.id;
      if (plan.count===options.planEvery) Object.assign(plan,{identity:[...identity,s.planUpdated,options.planEvery],end});
      plans.set(s.patient_id,plan);
    }
    if (s.bill?.fee==null) {
      if (options.fees) add('fee',identity,end,session);
    } else if (s.bill.fee && dayNumber(today)-dayNumber(s.day)>=options.paymentDays) {
      const paid=received(s.bill,today), balance=s.bill.fee-paid;
      if (balance>0 && (paid ? options.partial : options.unpaid)) {
        add(paid?'partial':'unpaid',[...identity,s.bill.currency,paid,s.bill.fee],end,
          {...session,balance,currency:s.bill.currency});
      }
    }
  }
  const weekday = (now.getDay()+6)%7;
  for (const {count,appointment,identity,end} of plans.values()) {
    if (identity) add('plan',identity,end,{count,appointment});
  }
  for (const t of tasks) {
    if (t.done) continue;
    const extra = { task:t.id, period:t.period, day:t.day, text:t.text };
    if (t.deadline && options.deadlines) {
      const deadline=Date.parse(t.deadline);
      if (deadline<=now) add('deadline',[t.id,deadline],deadline,extra);
    } else if (options.tasks) {
      const weekly=t.period==='weekly';
      const current = dayNumber(today)-(weekly?weekday:0);
      if (dayNumber(t.day)>current) continue;
      if (!t.deferred && ((weekly && weekday!==6) || clock<options.taskTime)) continue;
      add('task',[t.id,t.period,today],t.deferred || Date.parse(today+'T'+options.taskTime),extra);
    }
  }
  if (options.backups && backupFailure) {
    add('backupFailure',[backupFailure],backupFailure);
  } else if (options.backups && (hasData || visits.length || tasks.length || lastBackup) &&
      (!lastBackup || dayNumber(today)-dayNumber(lastBackup)>=options.backupDays)) {
    add('backup',[lastBackup],lastBackup ? Date.parse(lastBackup+'T00:00') : 0,{lastBackup});
  }
  const rank = item => item.kind==='session' ? 0 : item.kind==='overlap' ? 1 : item.kind==='backup'?3:2;
  items.sort((a,b)=>rank(a)-rank(b) || a.stamp-b.stamp);
  return {items, muted:quiet?'Quiet hours':inSession && options.duringSessions?'Session in progress':''};
}

export function reminderStore(db,bills,backupFailure=()=>null,timer=()=>null,history=()=>({})) {
  db.exec(`CREATE TABLE IF NOT EXISTS reminder_states (
    key TEXT PRIMARY KEY, status TEXT NOT NULL, until INTEGER NOT NULL, delivered INTEGER NOT NULL
  )`);
  const preference=db.prepare('SELECT value FROM preferences WHERE key=?');
  const put=db.prepare('INSERT OR REPLACE INTO preferences VALUES (?,?)');
  const rows=db.prepare('SELECT * FROM reminder_states');
  const save=db.prepare('INSERT OR REPLACE INTO reminder_states VALUES (?,?,?,?)');
  // Older dismissals have no timestamp. Give them a full retention window on upgrade.
  db.prepare("UPDATE reminder_states SET until=? WHERE status='dismissed' AND until=0").run(Date.now()+dismissalLifetime);
  // Keep only a suppression marker while the same unresolved reminder can still be generated.
  const clearDismissed=db.prepare("UPDATE reminder_states SET status='cleared', until=0, delivered=1 WHERE status='dismissed' AND until<=coalesce(?,until)");
  const remove=db.prepare('DELETE FROM reminder_states WHERE key=?');
  const delivered=db.prepare("INSERT INTO reminder_states VALUES (?,'',0,1) ON CONFLICT(key) DO UPDATE SET delivered=1");
  function batch(values,write) {
    if (!values.length) return;
    db.exec('SAVEPOINT reminder_batch');
    try {
      for (const value of values) write(value);
    } catch(error) {
      db.exec('ROLLBACK TO reminder_batch');
      throw error;
    } finally { db.exec('RELEASE reminder_batch'); }
  }
  const visits=db.prepare(`SELECT a.id,a.day,a.start,a.end,a.patient_id,
    length(trim(n.preview))>0 AS hasNote, p.updated AS planUpdated FROM appointments a
    LEFT JOIN notes n ON n.appointment_id=a.id LEFT JOIN treatment_plans p ON p.client_id=a.patient_id
    WHERE a.cancelled=0 ORDER BY a.day,a.start,a.id`);
  const tasks=db.prepare('SELECT id,period,day,text,deadline FROM tasks WHERE done=0');
  const hasData=db.prepare('SELECT EXISTS(SELECT 1 FROM patients) OR EXISTS(SELECT 1 FROM tasks) AS present');
  const options=()=>reminderOptions(JSON.parse(preference.get('reminders')?.value ?? '{}'));
  const backupDate=()=>preference.get('lastBackup')?.value ?? '';
  const changes=db.prepare('SELECT total_changes() AS revision');
  let cache, recent;
  const deferredKey=t=>identifier(['deferred',t.id,t.period]);
  function get(now=new Date()) {
    const revision=changes.get().revision, minute=Math.floor(+now/minutes);
    if (cache?.revision===revision && cache.minute===minute && cache.expiry>now) return cache.result;
    const settings=options(), privateMode=preference.get('privacy')?.value==='on';
    clearDismissed.run(+now);
    const states=new Map(rows.all().map(s=>[s.key,s]));
    const retained=state=>state.status==='dismissed' || state.status==='cleared';
    const byId=new Map(!settings.partial && !settings.unpaid && !settings.fees && ![...states.values()].some(retained) ? [] :
      bills().map(b=>[b.appointment_id,b]));
    const sessions=visits.all().map(s=>({...s,bill:byId.get(s.id)}));
    const running=timer();
    // A session ended manually can still be inside its scheduled reminder window.
    const visitsByClient=new Map();
    for(const s of sessions){
      if(Date.parse(s.day+'T'+s.end)<=now ||
         (s.day!==localDay(now) && Date.parse(s.day+'T'+s.start)-now>60*minutes))continue;
      if(!visitsByClient.has(s.patient_id))visitsByClient.set(s.patient_id,history(s.patient_id));
      s.ended=visitsByClient.get(s.patient_id)[s.id]?.ended;
    }
    const input={visits:sessions,tasks:tasks.all(),running,lastBackup:backupDate(),hasData:hasData.get().present,backupFailure:backupFailure()};
    // An unfinished task normally gets a fresh reminder each day. Keep a
    // cross-day snooze through its return day, even before the usual hour.
    const deferred=new Map();
    for(const task of input.tasks){
      const key=deferredKey(task),state=states.get(key);
      if(!state || (task.deadline && settings.deadlines) || localDay(new Date(state.until))<localDay(now))continue;
      task.deferred=state.until;
      deferred.set(task.id,state.until);
      states.delete(key);
    }
    const {items,muted}=buildReminders(input,settings,now);
    let expiry=Infinity;
    for (const item of items) {
      let state=states.get(item.key);
      const until=item.kind==='task' && deferred.get(item.task);
      if(until>now)state={status:'snoozed',until,delivered:0};
      item.snooze=snoozeFor(item,now);
      if (state && !(state.status==='snoozed' && state.until<=now)) {
        states.delete(item.key);
        Object.assign(item,state);
      }
      if (item.until) expiry=Math.min(expiry,item.until);
      if (privateMode && item.task) item.text='';
    }
    // Muting a category does not resolve a previously dismissed reminder.
    if ([...states.values()].some(retained)) {
      const all={...defaults,lead:60,paymentDays:0,planEvery:settings.planEvery,taskTime:'00:00',backupDays:1};
      for (const {key} of buildReminders(input,all,now).items) {
        if (states.has(key) && retained(states.get(key))) states.delete(key);
      }
    }
    batch([...states.keys()],key=>remove.run(key));
    const visible=items.filter(i=>i.status!=='cleared' && !(privateMode && ['unpaid','partial','fee'].includes(i.kind)));
    const result={items:visible,muted:running && settings.duringSessions?'Session in progress':muted,settings,privateMode};
    cache={revision:changes.get().revision,minute,expiry,result};
    return result;
  }
  function act({action,key,until},now=new Date()) {
    if(action==='reverse'){
      if(!recent || +now>recent.expires)throw new Error('The undo period has ended.');
      const visible=new Map(get(now).items.map(i=>[i.key,i]));
      batch(recent.rows,row=>{
        if(visible.get(row.key)?.status===recent.status)save.run(row.key,row.status,0,1);
      });
      recent=null;
      return get(now);
    }
    recent=null;
    if (action==='clearDismissed') {
      clearDismissed.run(null);
      return get(now);
    }
    const {items}=get(now);
    const targets=action==='readAll' ? items.filter(i=>i.due && !i.status) : items.filter(i=>i.key===key);
    if (!targets.length && action!=='readAll') throw new Error('This reminder is no longer active.');
    batch(targets,item=>{
      switch(action) {
        case 'read': case 'readAll': save.run(item.key,'read',0,1); break;
        case 'dismiss': save.run(item.key,'dismissed',+now+dismissalLifetime,1); break;
        case 'snooze': {
          const length=snoozeFor(item,now);
          const target=until===undefined?+now+length*minutes:until;
          if (!item.due || !Number.isSafeInteger(target) || target<=+now ||
              !Number.isFinite(+new Date(target)) || (item.kind==='session' && target>=item.stamp))
            throw new Error('Choose a future time before the session starts or the reminder expires.');
          if(item.kind==='task')save.run(deferredKey({id:item.task,period:item.period}),'snoozed',target,0);
          save.run(item.key,'snoozed',target,0);
          break;
        }
        case 'undo': case 'unread':
          if(item.kind==='task' && item.status==='snoozed')
            save.run(deferredKey({id:item.task,period:item.period}),'snoozed',+now,0);
          save.run(item.key,'',0,1); break;
        default: throw new Error('Unknown reminder action.');
      }
    });
    if(action==='dismiss'||action==='readAll'){
      recent={expires:+now+5000,status:action==='dismiss'?'dismissed':'read',
        rows:targets.map(i=>({key:i.key,status:i.status||''}))};
    }
    return get(now);
  }
  function backedUp(day=localDay()) {
    if (typeof day!=='string' || !/^\d{4}-\d\d-\d\d$/.test(day) || !Number.isFinite(dayNumber(day))) {
      throw new Error('Invalid backup date.');
    }
    put.run('lastBackup',day);
  }
  return {
    get,act,backedUp,
    configure(values) {
      put.run('reminders',JSON.stringify(reminderOptions(values)));
    },
    desktopEnabled:()=>options().desktop,
    delivered:keys=>batch(keys,key=>delivered.run(key)),
    backup:()=>({settings:options(),lastBackup:backupDate(),states:rows.all()}),
    restore(value) {
      db.exec('DELETE FROM reminder_states');
      if (!value) return;
      const settings=reminderOptions(value.settings);
      put.run('reminders',JSON.stringify({...settings,desktop:false}));
      if (value.lastBackup) backedUp(value.lastBackup);
      for (const row of value.states) {
        if (typeof row.key!=='string' || !/^[a-f0-9]{64}$/.test(row.key) ||
            !['','read','dismissed','snoozed','cleared'].includes(row.status) ||
            !Number.isSafeInteger(row.until) || row.until<0 || !Number.isFinite(+new Date(row.until)) ||
            ![0,1].includes(row.delivered)) throw new Error('Invalid reminder data.');
        const until=row.status==='dismissed' && !row.until ? Date.now()+dismissalLifetime : row.until;
        save.run(row.key,row.status,until,row.delivered);
      }
    }
  };
}
