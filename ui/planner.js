import {minutes,clock,timeLabel,movedTime} from './schedule.js';

// Stable offsets keep a session type recognisable when other types leave the view.
const known=new Map([['individual',0],['couples',-65],['family',-155],['group',82]]);
export function typeHue(type) {
  const name=type.trim().toLowerCase();
  if (known.has(name)) return known.get(name);
  let hue=0;
  for (const c of name) hue=(31*hue+c.codePointAt(0))%360;
  return hue;
}

export function openings(day,sessions,prefs) {
  if (prefs.blocked.split('\n').includes(day)) return [];
  const result=[],end=minutes(prefs.to);
  let start=minutes(prefs.from);
  function add(until) {
    if (until-start>=prefs.duration) result.push({start:clock(start),end:clock(until)});
  }
  for (const a of sessions.filter(a=>!a.cancelled).sort((a,b)=>a.start.localeCompare(b.start))) {
    add(Math.min(end,minutes(a.start)-prefs.buffer));
    start=Math.max(start,minutes(a.end)+prefs.buffer);
    if (start>=end) break;
  }
  add(end);
  return result;
}

// One CSS pixel per minute. Keep the exact start on horizontal moves,
// then snap vertical movement to clock marks, even after a precise move.
export function weekMove(session,minute,offset,precise=false){
  const raw=minute-(offset??0);
  const origin=minutes(session.start);
  const step=precise?1:5;
  const proposed=offset!==null && Math.abs(raw-origin)<step/2 ? origin : step*Math.round(raw/step);
  const latest=1439-(minutes(session.end)-minutes(session.start));
  return movedTime(session,clock(Math.max(0,Math.min(latest,proposed))));
}

export function weekResize(session,delta,precise=false){
  const step=precise?1:5;
  const proposal=minutes(session.end)+delta;
  const snapped=Math.round(proposal/step)*step;
  const end=Math.max(minutes(session.start)+1,Math.min(1439,snapped));
  return {start:session.start,end:clock(end)};
}

export function weekSlots(day,sessions,prefs) {
  const slots=[];
  for(const gap of openings(day,sessions,prefs)){
    const end=minutes(gap.end);
    for(let m=minutes(gap.start);m+prefs.duration<=end;m+=Math.max(30,prefs.duration+prefs.buffer)){
      slots.push({start:clock(m),end:clock(m+prefs.duration)});
    }
  }
  return slots;
}


// Only overlapping groups share the width of a day.
export function lanes(sessions,minHeight=0) {
  const result=[];
  let ends=[],group=[];
  for(const session of [...sessions].sort((a,b)=>a.start.localeCompare(b.start))){
    const start=minutes(session.start);
    if(ends.every(end=>end<=start)){ ends=[]; group=[]; }
    let lane=ends.findIndex(end=>end<=start);
    if(lane<0)lane=ends.length;
    ends[lane]=Math.max(minutes(session.end),start+minHeight);
    const item={session,lane,count:ends.length};
    if(group.length && group[0].count!==item.count)for(const other of group)other.count=item.count;
    group.push(item);
    result.push(item);
  }
  return result;
}

export const sessionType=s=>s.session_type?.trim()||'Unspecified';
export const completed=s=>Boolean(s.visit?.ended||s.visit?.finalized);

export function paintPlanner(grid,key,days,prefs,weekly,selected,today,client,escape) {
  const sessions=days.flatMap(d=>d.sessions);
  const bounds={from:0,to:24*60};
  const time=t=>timeLabel(t,prefs);
  const labels=new Map(sessions.map(sessionType).map(t=>[t.toLowerCase(),t]));
  const types=[...known.keys(),...[...labels.keys()].filter(t=>!known.has(t)).sort()]
    .filter(t=>labels.has(t)).map(t=>labels.get(t));
  key.innerHTML=types.map(t=>'<span data-hue="'+typeHue(t)+'">'+escape(t)+'</span>').join('');
  const html=[];
  if(weekly){
    const ticks=[];
    for(let m=bounds.from;m<bounds.to;m+=60)ticks.push('<span>'+time(clock(m))+'</span>');
    html.push('<div class="week-scale"><div class="scale-head"></div>'+ticks.join('')+'</div>');
    grid.style.setProperty('--hours',ticks.length);
    grid.style.setProperty('--work-start',minutes(prefs.from)+'px');
    grid.style.setProperty('--work-end',minutes(prefs.to)+'px');
    grid.dataset.from=bounds.from;
    grid.dataset.to=bounds.to;
  }else{
    grid.style.setProperty('--weeks',days.length/7);
    for(const d of days.slice(0,7))html.push('<span class="weekday">'+d.weekday+'</span>');
  }
  function pill(s,position=''){
    const name=client(s.patient_id).name;
    const info=[time(s.start)+' – '+time(s.end),name,sessionType(s),s.mode,completed(s)?'Completed':''].filter(Boolean).join(' · ');
    const tag=weekly?'button':'span';
    const overtime=s.start<prefs.from||s.end>prefs.to;
    return '<'+tag+' class="event-pill'+(overtime?' overtime':'')+(completed(s)?' finished':'')+'" '+
      'data-hue="'+typeHue(sessionType(s))+'" data-drag-appointment="'+s.id+'" '+position+' title="'+escape(info)+'" aria-label="'+escape(info)+'">'+
      '<time>'+(completed(s)?'✓ ':'')+time(s.start)+'</time> <span class="event-name">'+escape(name.trim().split(/\s+/)[0])+'</span>'+(weekly?'<span class="resize-edge" title="Drag to change end time" aria-hidden="true"></span>':'')+'</'+tag+'>';
  }
  for(const d of days){
    const {day,blocked,sessions:items}=d;
    const active=day===selected;
    const cls=(blocked?' blocked':'')+(d.outside?' outside':'')+(day===today?' current':'');
    const count=items.length;
    const label=d.label+', '+count+(count===1?' appointment':' appointments')+(blocked?', blocked':'');
    const head='<button class="day'+cls+'" data-day="'+day+'" aria-label="'+escape(label)+'" aria-pressed="'+active+'">'+
      '<span class="day-top"><span class="day-number">'+d.date+'</span>'+(weekly?'<span class="week-name">'+d.weekday+'</span>':'')+'</span>';
    if(!weekly){
      html.push(head+(blocked?'<small>Blocked</small>':'<span class="day-add" data-add title="New appointment">+</span>')+
        items.slice(0,2).map(s=>pill(s)).join('')+
        (count>2?'<span class="day-more">+'+(count-2)+' more</span>':'')+'</button>');
      continue;
    }
    const positions=(start,end)=>'data-minute="'+(minutes(start)-bounds.from)+'" data-length="'+(minutes(end)-minutes(start))+'"';
    const events=lanes(items,20).map(({session:s,lane,count})=>
      pill(s,positions(s.start,s.end)+' data-lane="'+lane+'" data-count="'+count+'"')).join('');
    const free=weekSlots(day,items,prefs).map(({start,end})=>
      '<button class="week-free" data-slot="'+start+'" '+positions(start,end)+' aria-label="Book '+d.label+' at '+time(start)+'" title="Available '+time(start)+' – '+time(end)+'">+</button>').join('');
    html.push('<div class="week-column'+cls+(active?' selected':'')+'" data-column="'+day+'">'+head+'</button>'+
      '<div class="week-track">'+(blocked?'<small>Blocked</small>':'')+free+events+
      (day===today?'<span class="now-line" hidden></span>':'')+'</div></div>');
  }
  grid.innerHTML=html.join('');
  for(const el of grid.querySelectorAll('[data-minute]')){
    const {minute,length,lane,count}=el.dataset;
    el.style.top=minute+'px';
    el.style.height=Math.max(lane===undefined?1:20,Number(length))+'px';
    if(count){
      el.style.left=lane/count*100+'%';
      el.style.width=100/count+'%';
      el.classList.toggle('brief',Number(length)<40);
    }
  }
}

export function showNow(grid,now=new Date()){
  const line=grid.querySelector('.now-line');
  if(!line)return;
  const minute=now.getHours()*60+now.getMinutes();
  line.hidden=minute<grid.dataset.from||minute>=grid.dataset.to;
  line.style.top=(minute-grid.dataset.from)+'px';
}
