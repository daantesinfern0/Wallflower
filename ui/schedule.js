export const defaults={from:'09:00',to:'18:00',duration:50,buffer:0,first:1,clock:24,blocked:'',templates:[],preferred:''};
export const minutes=t=>Number(t.slice(0,2))*60+Number(t.slice(3));
export const clock=n=>String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');
export function movedTime(session,start=session.start) {
  if(typeof start!=='string'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(start))throw new Error('Choose a valid start time.');
  const end=minutes(start)+minutes(session.end)-minutes(session.start);
  if(end>=1440)throw new Error('The appointment must finish before midnight.');
  return {start,end:clock(end)};
}

export function shift(day,days,months=0) {
  const date=new Date(day+'T12:00Z');
  if (months) {
    const d=date.getUTCDate();
    date.setUTCMonth(date.getUTCMonth()+months,1);
    const last=new Date(date);
    last.setUTCMonth(last.getUTCMonth()+1,0);
    date.setUTCDate(Math.min(d,last.getUTCDate()));
  }
  date.setUTCDate(date.getUTCDate()+days);
  if (!Number.isFinite(+date)||date.getUTCFullYear()>9999||date.getUTCFullYear()<1) throw new Error('Date outside the supported range.');
  return date.toISOString().slice(0,10);
}
export function dates(day,repeat,count) {
  if (!repeat) return [day];
  if (!['weekly','fortnightly','monthly'].includes(repeat)||!Number.isInteger(count)||count<2||count>104)
    throw new Error('Choose 2 to 104 appointments.');
  return Array.from({length:count},(_,i)=>repeat==='monthly'?shift(day,0,i):shift(day,i*(repeat==='weekly'?7:14)));
}
export function preferences(input={}) {
  const p={...defaults,...input};
  if (![p.from,p.to].every(t=>/^([01]\d|2[0-3]):[0-5]\d$/.test(t)) || p.from>=p.to ||
      !Number.isInteger(p.duration)||p.duration<1||p.duration>720||!Number.isInteger(p.buffer)||p.buffer<0||p.buffer>180||
      ![0,1].includes(p.first)||![12,24].includes(p.clock)) throw new Error('Check your working hours and calendar settings.');
  p.blocked=p.blocked.trim().split(/[\s,]+/).filter(Boolean).map(d=>{
    if (!/^\d{4}-\d\d-\d\d$/.test(d)||shift(d,0)!==d) throw new Error('Enter blocked dates as YYYY-MM-DD.');
    return d;
  }).join('\n');
  if (!Array.isArray(p.templates)||p.templates.length>100||p.templates.some(t=>typeof t.name!=='string'||!t.name.trim()||t.name.length>80||
    typeof t.body!=='string'||!t.body.trim()||t.body.length>10000)) throw new Error('Check template names and content.');
  return p;
}
export function conflict(day,start,end,existing,p) {
  if (p.blocked.split('\n').includes(day)) return day+' is blocked in Settings.';
  const adjacent=existing.filter(a=>!a.cancelled&&a.day===day);
  if (p.buffer && adjacent.some(a=>minutes(a.start)<minutes(end)+p.buffer && minutes(a.end)+p.buffer>minutes(start)))
    return 'Allow a '+p.buffer+' minute gap on '+day+'.';
  return '';
}
export function taskDeadline(value,done,now,prefs) {
  const due=new Date(value);
  const tomorrow=new Date(now);
  tomorrow.setDate(tomorrow.getDate()+1);
  const today=due.toDateString()===now.toDateString();
  const status=done?'completed':due<=now?'overdue':today?'today':
    due.toDateString()===tomorrow.toDateString()?'tomorrow':'later';
  const date=due.toLocaleDateString('en-GB',{day:'numeric',month:'short',year:due.getFullYear()===now.getFullYear()?undefined:'numeric'});
  const prefix={completed:'Completed',overdue:'Overdue',today:'Today',tomorrow:'Tomorrow'}[status];
  const parts=[prefix,(!today && status!=='tomorrow')?date:null,timeLabel(value.slice(11),prefs)];
  return {status,text:parts.filter(Boolean).join(' · ')};
}

export function timeLabel(value,p) {
  if (p?.clock!==12) return value;
  const h=+value.slice(0,2);
  return (h%12||12)+value.slice(2)+(h<12?' am':' pm');
}
