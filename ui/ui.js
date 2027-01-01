import { createWorkspaceTools, setupProgress } from './workspace.js';
import { setupStudio } from './studio.js';
import { setupDesk } from './desk.js';
import { installFinder } from './finder.js';
import { animate, enter, highlight, stopMotion, enabled } from './motion.js';

import { shortDate, accentKey } from './preferences.js';
import { renderIcon } from './icons.js';
import { treatmentPlan, upgradePlan } from './treatment-plan.js';
import { cleanNote, createNoteEditor } from './editor.js';
import { safetyControls } from './safety.js';
import { professionalUI } from './professional.js';
import { shift,minutes,clock,timeLabel,conflict } from './schedule.js';
import { createTaskPanel } from './tasks.js';
import { createClients } from './clients.js';
import { createPractice } from './practice.js';
import { createProtection, copyText } from './security.js';
import { createPayments } from './payments.js';
import { createNotifications } from './notifications.js';
import { localDay } from './payment-report.js';
import { defaultFont, fontPairs, isFont } from './fonts.js';
import { openings,weekMove,weekResize,paintPlanner,showNow,sessionType,typeHue,completed } from './planner.js';
import { amount, parseFee, currencies, money, received } from './money.js';

matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change',stopMotion);
const $ = selector => document.querySelector(selector);
const $$ = selector => Array.from(document.querySelectorAll(selector));
const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[char]);
for (const element of $$('[data-icon]')) element.innerHTML = renderIcon(element.dataset.icon);

const dateFor = key => new Date(key + 'T12:00:00');
const displayDate = (key, options) => options ? dateFor(key).toLocaleDateString('en-GB', options) : shortDate(key,studio.prefs.dateStyle);
const byClient = id => data.patients.find(client => client.id === id);
const byAppointment = id => data.appointments.find(session => session.id === Number(id));
const timeRange = session => timeLabel(session.start,data.schedule) + '–' + timeLabel(session.end,data.schedule);
let weekly=false,receiptSelection,weekScroll;
const sessionDate = session => displayDate(session.day) + ' · ' + timeRange(session);
const editor = $('#editor');
const appointmentDialog = $('#appointment-dialog');
const appointmentForm = $('#appointment-form');
const appointmentFields = appointmentForm.elements;
const removeDialog = $('#remove-dialog');
const deleteProfileDialog = $('#delete-profile-dialog');
const sessionDialog = $('#session-dialog');
const systemTheme = matchMedia('(prefers-color-scheme: dark)');
const today = localDay();
let selectedDay = today;
let month = new Date(dateFor(today).getFullYear(), dateFor(today).getMonth(), 1);
let data = { patients: [], appointments: [], preferences: {} };
let view = 'calendar';
let currentSession;
let planClientId;
const planRoute = clientId => 'treatment-plan?client=' + encodeURIComponent(clientId);
const previousPlanTemplate = [
  ['What brings the client here?', 'What would the client like to change? Record their own words and what matters most to them.'],
  ['Context and support', 'Note relevant turning points, relationships, health history and past care. What has helped already?'],
  ['Working understanding', 'What seems to trigger or sustain the difficulty? Distinguish the client’s account from observations and questions to explore.'],
  ['Safety and follow-up', 'Record concerns discussed, available supports and any agreed follow-up or referral.'],
  ['Goals agreed together', 'For each priority, describe a change the client would notice, a first step and how progress will be reviewed.'],
  ['Focus for upcoming sessions', 'For each planned session, link a goal to an activity or practice. Note what might help or get in the way.'],
  ['Review and revisions', 'Review date: ____. What has shifted since the last review? What will we continue or change?']
].map(([heading, prompt]) => '<h3>' + heading + '</h3><p>' + prompt + '</p>').join('');
let editingId;
let editingProfile;
let deletionTarget;
let sessionCurrency;
let clientPhoto = '';
let photoRead = Promise.resolve();
let photoVersion = 0;
let noticeTimer;
let noteTimer;
let checkpoint=true;
let noteRevision = 0;
let savedRevision = 0;
let saveInFlight;
let changingView = false;
let settingsQueue = Promise.resolve();
let preferenceRevision = 0;
let draggedAppointment;
let movingAppointment = false;
let security;
let workspaceOpen = false;
let locking = false;
let lastActivity;
let lastPulse;
let idleTimer;
let pulseTimer;
const noteEditor = createNoteEditor(editor, markDirty);
const taskPanels = $$('.task-panel').map(panel => createTaskPanel(panel, { api, notify, localDay, dateFor, editDeadline,navigate, schedule:()=>data.schedule }));
const practice = createPractice({ $, api, byClient, escape, submitDialog, showFormError, notify, copy:copyText,
  async changed(id){await reloadData();if(view==='clients') clients.show(id);else if(view==='notes') renderHistory();} });
const clients = createClients({ $, escape, avatar, empty, displayDate, sessionDate, practice,
  api, notify, getData: () => data, saveOptions, edit: openAppointment, submitDialog, showFormError, navigate,
  planEvery:()=>notifications.planEvery(),prepare:id=>pro.prepare(byAppointment(id)),
  billingChanged:()=>{
    if(view==='payments'){
      payments.show();
      highlight($('#payment-summary .payment-cards'));
    }
  } });
const payments = createPayments({ $, empty, escape, notify, getData: () => data, saveOptions, sessionDate,
  editBill:id=>clients.reviewBill(id),openClient:id=>navigate('clients',id),
  async openAppointment(s){
    await navigate('calendar');
    if(view!=='calendar')return;
    studio.change('agenda','on');
    $('#search').value='';
    selectDay(s.day);
    revealAppointment(s.id);
  }
});
const notifications = createNotifications({ $, escape, api, money, getData:()=>data, notify,
  open:openReminder, isOpen:()=>workspaceOpen && !locking, isPrivate:()=>data.clientSettings.privacy==='on' });

function insert(name) {
  const custom=data.schedule.templates.find(t=>t.name===name);
  if (custom||['SOAP','DAP'].includes(name)) noteEditor.insertTemplate(name,custom?.body);
}
const pro=professionalUI({$,api,escape,notify,submitDialog,showFormError,getData:()=>data,
  current:()=>({s:currentSession,plan:planClientId}),flushNote,reloadData,navigate,practice,clients,payments,insert,
  async reopen(id){currentSession=undefined;await reloadData();await navigate('notes',id);}});

async function openReminder(item) {
  const s=byAppointment(item.appointment);
  if (item.kind==='inbox') return navigate('notifications');
  if (item.kind==='settings' || item.kind==='backup' || item.kind==='backupFailure') {
    await navigate('settings');
    if (view!=='settings') return;
    studio.show(item.kind==='settings'?'Notifications':'Backup & recovery');
    if (item.kind!=='settings') $('#backup-health').scrollIntoView({block:'center'});
    else $('#reminder-settings').scrollIntoView({block:'start'});
  } else if (item.task) {
    await navigate('tasks');
    if (view==='tasks') await taskPanels.find(p=>p.period===item.period).reveal(item);
  } else if (!s || s.cancelled) {
    notifications.changed();
  } else if (item.startSession) return pro.start(s.id);
  else if (item.kind==='overlap'||item.kind==='session') {
    await navigate('calendar');
    if (view==='calendar') { studio.change('agenda','on'); $('#search').value=''; selectDay(s.day); }
    if (view==='calendar' && item.kind==='session') revealAppointment(s.id);
  } else if (['partial','unpaid','fee'].includes(item.kind)) {
    if (data.clientSettings.privacy==='on') return;
    await navigate('clients',s.patient_id);
    if (view==='clients') clients.reviewBill(s.id);
  } else if (item.kind==='plan') await navigate('notes',undefined,s.patient_id);
  else await navigate('notes',s.id);
}

function editDeadline(task,onSave) {
  const dialog=$('#deadline-dialog'), form=$('#deadline-form'), clear=$('#clear-deadline');
  const input=form.elements.deadline;
  showFormError(form);
  input.value=task.deadline || '';
  const linked=byClient(task.clientId);
  form.elements.client.replaceChildren(new Option('None',''),...data.patients.map(c=>new Option(c.name+' · '+c.id,c.id)));
  form.elements.client.value=linked?.id||'';
  for(const key of ['repeat','priority']) form.elements[key].value=task.options?.[key]||'';
  clear.hidden=!task.deadline;
  const save=value=>submitDialog(form,async()=>{
    const body={...Object.fromEntries(new FormData(form)),deadline:value||null};
    const result=await api('tasks/'+task.id+'/deadline','PUT',body);
    await reloadData();
    task.options={...task.options,...body};
    task.linked=byClient(body.client)?.name;
    task.clientId=body.client;
    onSave(result.deadline);
    dialog.close();
  });
  form.onsubmit=event=>{event.preventDefault();save(input.value);};
  clear.onclick=()=>save(null);
  dialog.showModal();
}

async function api(route, method = 'GET', body) {
  const response = await fetch('api/' + route, {
    method,
    keepalive: route.startsWith('tasks/') && method !== 'GET',
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const result = await response.json();
  if (response.status === 401 && workspaceOpen) reloadLocked();
  if (!response.ok) throw new Error(result.error);
  if (method!=='GET' && /^(session|tasks|clients|client-settings|appointments|notes|treatment-plan|billing)\b/.test(route)) notifications.changed();
  return result;
}

function notify(message,undo,label="Undo") {
  clearTimeout(noticeTimer);
  $('#notice').textContent = message;
  if (typeof undo==='function') {
    const button=document.createElement('button');
    button.className='quiet compact';
    button.textContent=label;
    button.onclick=async()=>{button.disabled=true;try{await undo();if(label==='Undo')notify('Task restored.');else $('#notice').hidden=true;}catch(error){notify(error.message);}};
    $('#notice').append(' ',button);
  }
  $('#notice').hidden = false;
  enter($('#notice'),0,5);
  noticeTimer=setTimeout(()=>{$('#notice').hidden=true;},typeof undo==='function'?8000:5000);
}

function avatar(client) {
  const initials = client.name.split(/\s+/).slice(0, 2).map(part => Array.from(part)[0]).join('').toUpperCase();
  return client.photo
    ? '<img class="avatar" src="' + escape(client.photo) + '" alt="">'
    : '<span class="avatar" aria-hidden="true">' + escape(initials) + '</span>';
}

function empty(icon, headline, detail) {
  return '<div class="empty"><span class="empty-icon">' + renderIcon(icon) + '</span><h3>' +
    escape(headline) + '</h3><p>' + escape(detail) + '</p></div>';
}

function resultButton(session, attributes) {
  const client = byClient(session.patient_id);
  return '<button class="result" ' + attributes + '><span><strong>' + escape(client.name) +
    '</strong> · ' + escape(session.title) + '</span><small>' + escape(sessionDate(session)) +
    (session.cancelled ? ' · Removed' : '') + '</small></button>';
}

function appointmentCard(session) {
  const client=byClient(session.patient_id);
  const earlier=data.appointments.findLast(other=>!other.cancelled && other.patient_id===client.id &&
    (other.day<session.day || (other.day===session.day && other.start<session.start)));
  const type=sessionType(session);
  const note=session.visit?.finalized?'Note finalized':session.note_updated?'Note saved':'No note yet';
  const bill=session.bill;
  const paid=bill && received(bill,localDay());
  const payment=bill?.fee==null?'Fee not set':!bill.fee?'No charge':paid>=bill.fee?'Paid':paid?'Partly paid':'Unpaid';
  return `<details class="appointment${completed(session)?' finished':''}" data-drag-appointment="${session.id}" data-hue="${typeHue(type)}">
    <summary><time>${timeLabel(session.start,data.schedule)}</time><span class="timeline-dot"></span>
      <span><strong>${escape(client.name)}</strong><small>${[type,session.mode].filter(Boolean).map(escape).join(' · ')}</small></span>
      ${completed(session)?renderIcon('check'):renderIcon('right')}</summary>
    <div class="session-details">
      <div class="appointment-top">${avatar(client)}<div><strong>${escape(session.title)}</strong><p>${timeRange(session)} · ${minutes(session.end)-minutes(session.start)} min</p></div></div>
      <div class="appointment-info">
        <p>ID ${escape(client.id)}<span class="sensitive"> · ${escape(client.contact||'No contact details')}</span></p>
        <p>Last appointment · ${earlier?escape(displayDate(earlier.day)):'—'}</p>
        <p>${note}<span class="sensitive"> · ${payment}</span></p>
      </div>
      ${session.summary?'<p class="appointment-summary">'+escape(session.summary)+'</p>':''}
      <div class="appointment-actions">
        <button class="quiet compact" data-edit="${session.id}">Edit</button>
        <button class="quiet compact" data-note="${session.id}">Notes</button>
        <button class="primary compact" data-start="${session.id}">${data.timer?'Resume session':'Start session'}</button>
      </div>
    </div></details>`;
}

function renderSchedule(sessions,blocked){
  const prefs=data.schedule;
  const gaps=openings(selectedDay,sessions,prefs);
  const removed=data.appointments.filter(a=>a.cancelled && a.day===selectedDay);
  $('#day-weekday').textContent=displayDate(selectedDay,{weekday:'long'});
  $('#day-label').textContent=displayDate(selectedDay,{day:'numeric',month:'long'});
  $('#day-count').textContent=sessions.length+(sessions.length===1?' session':' sessions')+
    (blocked?' · Blocked':gaps.length?' · '+gaps.length+(gaps.length===1?' opening':' openings'):' · No openings');
  const entries=sessions.map(s=>[s.start,appointmentCard(s)]);
  for(const gap of gaps){
    const range=timeLabel(gap.start,prefs)+' – '+timeLabel(gap.end,prefs);
    entries.push([gap.start,`<button class="free-time" data-slot="${gap.start}" aria-label="Book at ${timeLabel(gap.start,prefs)}">${range} · Open ${renderIcon('plus')}</button>`]);
  }
  const panel=$('#day-appointments');
  panel.innerHTML=entries.sort(([a],[b])=>a.localeCompare(b)).map(([,html])=>html).join('')+
    (!sessions.length?empty('calendar',blocked?'Day blocked':'No appointments',blocked?'Review blocked dates in Calendar settings.':gaps.length?'Select an opening to schedule a session.':'No available session in working hours.'):'')+
    (removed.length?'<details class="removed"><summary>Removed appointments ('+removed.length+')</summary>'+
      removed.map(s=>'<p><s>'+timeRange(s)+' · '+escape(byClient(s.patient_id).name)+'</s></p>').join('')+'</details>':'');
  panel.scrollTop=0;
}

function revealAppointment(id) {
  const card=$('#day-appointments [data-drag-appointment="'+id+'"]');
  if(!card)return;
  card.open=true;
  highlight(card);
  card.querySelector('summary').focus({preventScroll:true});
  card.scrollIntoView({block:'nearest'});
}

function renderCalendar() {
  hideTaskPreview();
  const prefs=data.schedule;
  if(weekly && monthGrid.classList.contains('week-grid') && monthGrid.clientHeight)weekScroll=monthGrid.scrollTop;
  const currentDay=localDay();
  const offset=(month.getDay()+7-prefs.first)%7;
  const week=shift(selectedDay,-((dateFor(selectedDay).getDay()+7-prefs.first)%7));
  const monthNumber=month.getMonth(),year=month.getFullYear();
  const count=weekly?7:7*Math.ceil((offset+new Date(year,monthNumber+1,0).getDate())/7);
  const byDay=Map.groupBy(data.appointments.filter(s=>!s.cancelled),s=>s.day);
  const blocked=new Set(prefs.blocked.split('\n'));
  const days=Array.from({length:count},(_,i)=>{
    const date=weekly?dateFor(shift(week,i)):new Date(year,monthNumber,1-offset+i);
    const day=localDay(date);
    return {day,date:date.getDate(),weekday:displayDate(day,{weekday:'short'}),outside:!weekly&&date.getMonth()!==monthNumber,
      label:displayDate(day,{weekday:'long',day:'numeric',month:'long',year:'numeric'}),
      blocked:blocked.has(day),sessions:byDay.get(day)??[]};
  });
  monthGrid.classList.toggle('week-grid',weekly);
  $('#week-toggle').setAttribute('aria-pressed',String(weekly));
  $('#month-toggle').setAttribute('aria-pressed',String(!weekly));
  for(const key of ['prev','next']) $('#'+key).ariaLabel=(key==='prev'?'Previous ':'Next ')+(weekly?'week':'month');
  $('#month-label').textContent=weekly?displayDate(week,{day:'numeric',month:'short'})+' – '+displayDate(shift(week,6)):
    month.toLocaleDateString('en-GB',{month:'long',year:'numeric'});
  paintPlanner(monthGrid,$('#type-key'),days,prefs,weekly,selectedDay,currentDay,byClient,escape);
  renderSchedule(byDay.get(selectedDay)??[],blocked.has(selectedDay));
  for(const item of $$('#calendar [data-hue]'))item.style.setProperty('--rotation',item.dataset.hue);
  showNow(monthGrid);
  if(settings.elements.calendarTasks.checked)renderCompletedTasks();
  renderSearch();
  if(weekly && monthGrid.clientHeight)monthGrid.scrollTop=weekScroll??minutes(prefs.from);
}


function renderSearch() {
  const query = $('#search').value.trim().toLocaleLowerCase();
  if (query) hideTaskPreview();
  const results = $('#search-results');
  results.hidden = !query;
  $('#month-grid').hidden = Boolean(query);
  $('#type-key').hidden = Boolean(query);
  if (!query) return;
  const terms = query.split(/\s+/);
  const sessions = data.appointments.filter(session => {
    if (session.cancelled && !session.note_updated) return false;
    const client = byClient(session.patient_id);
    const searchable = [client.name, client.id, session.title, session.day, sessionDate(session), session.summary,
      session.note_preview].join(' ').toLocaleLowerCase();
    return terms.every(term => searchable.includes(term));
  }).reverse();
  results.innerHTML = sessions.length ? sessions.map(session => resultButton(session,
    session.cancelled ? 'data-note="' + session.id + '"' : 'data-result="' + session.id + '"')).join('')
    : empty('search', 'No matching sessions', 'Try a client name, ID, session title or date.');
}

function selectDay(day) {
  selectedDay = day;
  const date = dateFor(day);
  month = new Date(date.getFullYear(), date.getMonth(), 1);
  renderCalendar();
}

// Keep appointment moves inside the calendar. Native desktop drags can lose
// the drop when crossing buttons, scroll containers or the timeline.
const calendar=$('#calendar');
calendar.addEventListener('pointerdown',event=>{
  const source=event.target.closest('.event-pill, .appointment summary')?.closest('[data-drag-appointment]');
  if(!source || movingAppointment || !event.isPrimary || event.button!==0)return;
  const session=byAppointment(source.dataset.dragAppointment);
  if(!session || session.cancelled)return;
  const offset=source.closest('.week-track')?event.clientY-source.getBoundingClientRect().top:null;
  const resize=!!event.target.closest('.resize-edge');
  draggedAppointment={source,session,offset,resize,scrollStart:monthGrid.scrollTop,pointer:event.pointerId,x:event.clientX,y:event.clientY};
});

function endAppointmentDrag(){
  const drag=draggedAppointment;
  if(!drag)return;
  draggedAppointment=undefined;
  clearTimeout(drag.turn);
  cancelAnimationFrame(drag.scroll);
  drag.target?.classList.remove('drop-target');
  drag.source.classList.remove('dragging');
  drag.hint?.remove();
  drag.preview?.remove();
  calendar.classList.remove('moving','resizing');
  if(calendar.hasPointerCapture(drag.pointer))calendar.releasePointerCapture(drag.pointer);
}
function scrollDuringDrag(drag){
  const {top,bottom}=monthGrid.getBoundingClientRect();
  const y=drag.clientY;
  const edge=top+(weekly?monthGrid.querySelector('.scale-head').offsetHeight:0);
  const delta=y>=edge && y<edge+22?-3:y>bottom-22?3:0;
  if(!delta || !drag.target?.matches('.day,.week-column'))return;
  const before=monthGrid.scrollTop;
  monthGrid.scrollTop+=delta;
  if(before!==monthGrid.scrollTop)updateDrag(drag);
}
function destination(event){
  return document.elementFromPoint(event.clientX,event.clientY)?.closest('#calendar .week-column, #calendar .day, #prev, #next');
}
function destinationDay(target){
  return target?.dataset.column ?? target?.dataset.day;
}
calendar.addEventListener('pointermove',event=>{
  const drag=draggedAppointment;
  if(!drag || event.pointerId!==drag.pointer)return;
  if(!(event.buttons&1))return endAppointmentDrag();
  if(!drag.hint){
    if(drag.resize?Math.abs(event.clientY-drag.y)<(event.shiftKey?1:2):Math.hypot(event.clientX-drag.x,event.clientY-drag.y)<5)return;
    calendar.setPointerCapture(drag.pointer);
    hideTaskPreview();
    drag.source.classList.add('dragging');
    calendar.classList.add('moving');
    calendar.classList.toggle('resizing',drag.resize);
    drag.hint=document.createElement('span');
    drag.hint.className='move-hint';
    calendar.append(drag.hint);
  }
  drag.precise=event.shiftKey;
  drag.clientX=event.clientX;
  drag.clientY=event.clientY;
  updateDrag(drag);
});
function dragTarget(drag,event){
  const target=destination(event);
  if(!drag.resize)return target;
  return target?.matches('.week-column')?drag.source.closest('.week-column'):null;
}
function dropTime(drag,target,y){
  if(drag.resize && target)return weekResize(drag.session,y-drag.y+monthGrid.scrollTop-drag.scrollStart,drag.precise);
  const track=target?.querySelector('.week-track');
  if(!track || y<target.querySelector('.day').getBoundingClientRect().bottom)return drag.session;
  return weekMove(drag.session,y-track.getBoundingClientRect().top,drag.offset,drag.precise);
}
function updateDrag(drag){
  cancelAnimationFrame(drag.scroll);
  drag.scroll=requestAnimationFrame(()=>scrollDuringDrag(drag));
  const target=dragTarget(drag,drag);
  if(target!==drag.target){
    clearTimeout(drag.turn);
    drag.target?.classList.remove('drop-target');
    drag.target=target;
    drag.others=data.appointments.filter(s=>s.id!==drag.session.id && s.day===destinationDay(target));
    if(!drag.resize)target?.classList.add('drop-target');
    if(target?.matches('#prev,#next')){
      drag.turn=setTimeout(()=>moveMonth(target.id==='prev'?-1:1),650);
    }
  }
  const day=destinationDay(target);
  const {hint}=drag;
  const time=dropTime(drag,target,drag.clientY);
  const problem=day && conflict(day,time.start,time.end,drag.others,data.schedule);
  if(time!==drag.session){
    const marker=drag.preview??=document.createElement('div');
    marker.className='move-preview'+(problem?' invalid':'');
    marker.style.top=minutes(time.start)+'px';
    marker.style.height=(minutes(time.end)-minutes(time.start))+'px';
    if(drag.resize){
      marker.style.left=drag.source.style.left;
      marker.style.width=drag.source.style.width;
    }
    const track=target.querySelector('.week-track');
    if(marker.parentNode!==track)track.append(marker);
    if(!drag.precise&&drag.slot!==time.start+time.end){
      drag.slot=time.start+time.end;
      animate(marker,[{opacity:.72},{opacity:1}],80);
    }
  }else drag.preview?.remove();
  const label=drag.resize?'End '+timeLabel(time.end,data.schedule)+' / '+(minutes(time.end)-minutes(time.start))+' min':
    displayDate(day||drag.session.day)+' / '+timeRange(time);
  hint.textContent=day?label+(problem?' / '+problem:''):
    drag.resize?'Release to cancel':target?.ariaLabel || 'Drop on a date';
  hint.style.left=Math.max(0,Math.min(innerWidth-hint.offsetWidth-8,drag.clientX+14))+'px';
  hint.style.top=(drag.clientY<56?drag.clientY+18:drag.clientY-hint.offsetHeight-10)+'px';
}
window.addEventListener('pointerup',event=>{
  const drag=draggedAppointment;
  if(!drag || event.pointerId!==drag.pointer)return;
  const target=drag.hint && dragTarget(drag,event);
  const day=destinationDay(target);
  const time=dropTime(drag,target,event.clientY);
  endAppointmentDrag();
  if(day && workspaceOpen && view==='calendar')moveSession(drag.session.id,day,time,drag.resize);
});
calendar.addEventListener('lostpointercapture',event=>{
  if(event.target===calendar && event.pointerId===draggedAppointment?.pointer)endAppointmentDrag();
});
for(const type of ['blur','workspace-lock','workspace-shield','pointercancel'])
  window.addEventListener(type,endAppointmentDrag);
window.addEventListener('keydown',event=>{
  if(draggedAppointment && event.key==='Escape')endAppointmentDrag();
});
for(const type of ['keydown','keyup'])window.addEventListener(type,event=>{
  const drag=draggedAppointment;
  if(event.key!=='Shift'||!drag?.hint||event.repeat)return;
  drag.precise=event.shiftKey;
  updateDrag(drag);
});

const monthGrid = $('#month-grid');
const taskPreview = $('#task-preview');
monthGrid.addEventListener('scroll',()=>{
  hideTaskPreview();
  if(weekly && draggedAppointment?.hint)updateDrag(draggedAppointment);
});
setInterval(()=>{
  if(!workspaceOpen || view!=='calendar')return;
  const current=monthGrid.querySelector('.day.current');
  if(current?.dataset.day!==localDay() && (current||monthGrid.querySelector('[data-day="'+localDay()+'"]'))) renderCalendar();
  else showNow(monthGrid);
},30000);
let previewTimer;
let taskUpdates = Promise.resolve();
function hideTaskPreview() {
  clearTimeout(previewTimer);
  taskPreview.hidden = true;
  taskPreview.replaceChildren();
  monthGrid.querySelector('[aria-controls="task-preview"]')?.removeAttribute('aria-controls');
}
function delayHidePreview() {
  clearTimeout(previewTimer);
  previewTimer = setTimeout(hideTaskPreview, 300);
}
taskPreview.addEventListener('mouseenter', () => clearTimeout(previewTimer));
taskPreview.addEventListener('mouseleave', delayHidePreview);
taskPreview.addEventListener('focusin', () => clearTimeout(previewTimer));
taskPreview.addEventListener('focusout', event => {
  if (event.relatedTarget && !taskPreview.contains(event.relatedTarget)) hideTaskPreview();
});
document.addEventListener('keydown', event => {
  if (taskPreview.hidden) return;
  const day = monthGrid.querySelector('[aria-controls="task-preview"]');
  if (event.key === 'Escape') {
    if (taskPreview.contains(event.target)) day?.focus({ preventScroll: true });
    hideTaskPreview();
  } else if (event.key === 'Tab' && !event.shiftKey && event.target === day) {
    event.preventDefault();
    taskPreview.querySelector('input:enabled')?.focus();
  }
});
window.addEventListener('resize', hideTaskPreview);

function showTaskPreview(day, badge, tasks, refreshBadge) {
  hideTaskPreview();
  const heading = document.createElement('strong');
  heading.id = 'task-preview-title';
  heading.textContent = 'Completed · ' + displayDate(day.dataset.day);
  const items = document.createElement('ul');
  for (const task of tasks) {
    const item = document.createElement('li');
    item.dataset.taskId = task.id;
    const label = document.createElement('label');
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = true;
    const name = document.createElement('span');
    name.textContent = task.text;
    const kind = document.createElement('small');
    kind.textContent = task.period === 'daily' ? 'Daily' : 'Weekly';
    label.title = 'Uncheck to return to the ' + task.period + ' list';
    label.append(box, name, kind);
    item.append(label);
    box.addEventListener('change', () => {
      const keyboard = box.matches(':focus-visible');
      box.disabled = true;
      taskUpdates = taskUpdates.then(async () => {
        try {
          const { period, day: listDay } = await api('tasks/' + task.id, 'PATCH', { completedOn: task.day });
          const index = tasks.indexOf(task);
          if (index !== -1) tasks.splice(index, 1);
          const entry = taskPreview.querySelector('[data-task-id="' + task.id + '"]');
          const next = entry?.nextElementSibling ?? entry?.previousElementSibling;
          entry?.remove();
          refreshBadge();
          if (entry && keyboard) (next?.querySelector('input') ?? day).focus({ preventScroll: true });
          if (entry && !tasks.length) hideTaskPreview();
          notify('Returned to the ' + period + ' list for ' +
            (period === 'weekly' ? 'the week of ' : '') + displayDate(listDay) + '.');
        } catch (error) {
          box.checked = true;
          box.disabled = false;
          notify(error.message);
        }
      });
    });
    items.append(item);
  }
  taskPreview.append(heading, items);
  taskPreview.hidden = false;
  day.setAttribute('aria-controls', 'task-preview');
  const rect = badge.getBoundingClientRect();
  const left = Math.max(8, Math.min(rect.left, innerWidth - taskPreview.offsetWidth - 8));
  const top = rect.bottom + 6 + taskPreview.offsetHeight <= innerHeight - 8
    ? rect.bottom + 6 : rect.top - taskPreview.offsetHeight - 6;
  taskPreview.style.left = left + 'px';
  taskPreview.style.top = Math.max(8, top) + 'px';
}

async function renderCompletedTasks() {
  const first = monthGrid.querySelector('.day');
  try {
    await taskUpdates;
    const rows = await api('tasks/completed/' + first.dataset.day);
    if (!first.isConnected || view !== 'calendar' || !settings.elements.calendarTasks.checked) return;
    for (const [date, tasks] of Map.groupBy(rows, task => task.day)) {
      const day = monthGrid.querySelector('[data-day="' + date + '"]');
      if (!day) continue;
      const badge = document.createElement('span');
      badge.className = 'task-pill';
      badge.innerHTML = renderIcon('check');
      badge.title='Completed tasks';
      day.querySelector('.day-top').append(badge);
      const originalLabel = day.getAttribute('aria-label');
      function refreshBadge() {
        if (!tasks.length) {
          badge.remove();
          day.setAttribute('aria-label', originalLabel);
          return;
        }
        day.setAttribute('aria-label', originalLabel + ', ' + tasks.length +
          (tasks.length === 1 ? ' completed task' : ' completed tasks'));
      }
      refreshBadge();
      const preview = () => {
        if (tasks.length) showTaskPreview(day, badge, tasks, refreshBadge);
      };
      badge.addEventListener('mouseenter', preview);
      badge.addEventListener('mouseleave', delayHidePreview);
      day.addEventListener('focus', () => { if (day.matches(':focus-visible')) preview(); });
      day.addEventListener('blur', event => {
        if (!taskPreview.contains(event.relatedTarget)) hideTaskPreview();
      });
    }
  } catch (error) {
    if (first.isConnected && view === 'calendar') notify(error.message);
  }
}

async function moveSession(id,day,{start,end},resize){
  const session = byAppointment(id);
  if (movingAppointment || !session || session.cancelled || (day===session.day && start===session.start && end===session.end)) return;
  const problem=conflict(day,start,end,data.appointments.filter(s=>s.id!==id),data.schedule);
  if(problem)return notify(problem);
  if (hasOverlap(day,start,end,id)&&!confirm('This change overlaps another appointment. Continue?')) return;
  movingAppointment = true;
  try {
    await api('appointments/' + id, 'PATCH', resize?{day,end}:{day,start});
    await reloadData();
    selectDay(day);
    for(const card of $$('#calendar [data-drag-appointment="'+id+'"]'))highlight(card);
    notify((resize?'Appointment resized on ':'Appointment moved to ') + displayDate(day) + ' / ' + timeRange({start,end}) + '.' + (hasOverlap(day,start,end,id)?' This time overlaps another appointment.':''));
  } catch (error) {
    notify(error.message);
  } finally {
    movingAppointment = false;
  }
}

function renderHistory() {
  const clientId = planClientId ?? currentSession?.patient_id;
  $('#pinned-plan').hidden = !clientId;
  $('#pinned-plan').setAttribute('aria-pressed', String(Boolean(planClientId)));
  $('[data-transfer="history-pdf"]').disabled = !currentSession;
  $('#new-note').disabled = !clientId;
  if (!clientId) {
    $('#note-client').innerHTML = '<h2>Client details</h2><p class="muted">Select a session to see the client profile.</p>';
    $('#note-history').innerHTML = empty('notes', 'No session selected', 'Client notes will appear here.');
    desk.history();
    return;
  }
  const client = byClient(clientId);
  $('#note-client').innerHTML = '<div class="profile">' + avatar(client) + '<div><h2>' +
    escape(client.name) + '</h2>' +
    (client.pronouns || client.age ? '<p class="muted">' +
      [client.pronouns, client.age && 'Age ' + client.age].filter(Boolean).map(escape).join(' · ') + '</p>' : '') + '</div>' +
    '<div class="profile-tools"><button class="icon-button" id="open-profile" title="Open client profile" aria-label="Open client profile">' + renderIcon('clients') + '</button>' +
    '<button class="icon-button" id="open-resources" title="Open client resources" aria-label="Open client resources">' + renderIcon('folder') + '</button></div>' +
    (client.concerns ? '<p><span class="muted">Concerns · </span>' + escape(client.concerns) + '</p>' : '') +
    (client.contact ? '<p class="sensitive">' + escape(client.contact) + '</p>' : '') + '</div>';
  $('#open-profile').onclick = () => navigate('clients',clientId);
  $('#open-resources').onclick = () => practice.openResources(clientId);
  const sessions = data.appointments.filter(session => session.patient_id === client.id &&
    (session.note_updated || (session === currentSession && !session.cancelled))).reverse();
  $('#note-history').innerHTML = sessions.length ? sessions.map(session =>
    '<button class="history-item" data-note="' + session.id + '" aria-pressed="' +
    (!planClientId && session.id === currentSession?.id) + '"><strong>' + escape(displayDate(session.day)) +
    ' · ' + timeLabel(session.start,data.schedule) + '</strong><p>' + escape(session.title) +
    (session.cancelled ? ' · Removed' : '') + ' · ' + (session.visit?.amended?.length?'Amended':session.visit?.finalized?'Finalized':'Draft') +
    '</p></button>').join('')
    : empty('notes', 'No saved notes yet', 'Save a session note to add it to this history.');
  desk.history();
}

function updateView(next, clientId) {
  const changed=view!==next;
  const previous=$('.rail [aria-current=page]');
  endAppointmentDrag();
  hideTaskPreview();
  CSS.highlights?.delete('found');
  view = next;
  if(studio.prefs.startup==='last')studio.change('lastView',next);
  if(next!=='notes')desk.reset();
  if(currentSession && !planClientId && next==='notes')noteHeading(currentSession);
  for (const section of $$('.view')) section.hidden = section.id !== next;
  for (const button of $$('.rail button')) {
    if (button.dataset.view === next) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }
  if (next === 'calendar') renderCalendar();
  if (next === 'settings') safety.health().catch(error=>notify(error.message));
  workspaceTools.storage();
  clearTimeout(taskMidnight);
  if (next === 'tasks') openTaskLists();
  if (next === 'notes') {
    renderHistory();
    if(!changed)highlight($('#notes .history-item[aria-pressed=true]'));
  }
  if (next === 'clients') clients.show(clientId);
  else clients.hide();
  if (next === 'payments') payments.show();
  else payments.hide();
  notifications.view();
  if(changed){
    const active=$('.rail [aria-current=page]');
    if(previous&&active&&enabled()){
      const dy=previous.getBoundingClientRect().top-active.getBoundingClientRect().top;
      animate(active,[{translate:'0 '+dy+'px'},{translate:'0 0'}],175,'rail','::after');
    }
    animate($('#'+next),[{opacity:.73},{opacity:1}],140);
  }
}

function noteHeading(session){
  $('#note-title').textContent=byClient(session.patient_id)?.name||session.title;
  const when=document.createElement('span');
  when.className='session-when';
  when.textContent=sessionDate(session);
  $('#note-date').replaceChildren(when,' · '+session.title+(session.cancelled?' · Removed from calendar':''));
}
let taskMidnight;
function openTaskLists() {
  taskPanels.forEach(panel => panel.open());
  const midnight = new Date();
  midnight.setHours(24, 0, 0, 0);
  taskMidnight = setTimeout(() => {
    if (workspaceOpen && !locking && view === 'tasks') openTaskLists();
  }, midnight.getTime() - Date.now());
}

window.addEventListener('pagehide', () => {
  if (workspaceOpen && view === 'tasks') taskPanels.forEach(panel => panel.flush());
});

async function navigate(next, id, requestedPlan) {
  if (changingView) return;
  changingView = true;
  try {
    if (view === 'clients') await clients.flush();
    if (view === 'settings') await notifications.flush();
    await settingsQueue;
    const targetClient = next === 'clients' ? id : undefined;
    if (next === 'clients') id = undefined;
    if (view === 'calendar') await taskUpdates;
    if (view === 'notes' && !(await flushNote())) return;
    if (view === 'notes' && next!=='notes') checkpoint=true;
    if (view === 'tasks') await Promise.all(taskPanels.map(panel => panel.flush()));
    if (requestedPlan || (id && (id !== currentSession?.id || planClientId))) {
      const session = requestedPlan
        ? (currentSession?.patient_id === requestedPlan ? currentSession : data.appointments.findLast(s => s.patient_id === requestedPlan))
        : byAppointment(id);
      if (!requestedPlan && !session) throw new Error('This session could not be found.');
      const note = await api(requestedPlan ? planRoute(requestedPlan) : 'notes/' + id);
      if (view==='notes' && noteRevision!==savedRevision && !await flushNote())return;
      desk.reset();
      planClientId = requestedPlan;
      currentSession = session;
      let content = note?.html ?? '';
      if (requestedPlan && /^<article data-plan-version="[23]">/.test(content)) {
        content = upgradePlan(content);
      } else if (requestedPlan && !content.startsWith('<article data-plan-version="4">')) {
        const priorEntries = content && content !== previousPlanTemplate
          ? '<h3>Previous plan entries</h3>' + content : '';
        content = treatmentPlan + priorEntries;
      }
      editor.contentEditable='true';
      noteEditor.setContent(content, Boolean(requestedPlan));
      checkpoint=true;
      editor.classList.toggle('blank', !editor.textContent.trim());
      noteRevision = 0;
      savedRevision = 0;
      if (!note&&!requestedPlan&&data.schedule.preferred) insert(data.schedule.preferred);
      if(requestedPlan){
        $('#note-title').textContent='Treatment Plan';
        $('#note-date').textContent=byClient(requestedPlan).name;
      }else noteHeading(session);
      $('#note-status').textContent = note ? 'Saved locally' : noteRevision?'Unsaved changes':'Autosave on';
    }
    const hasDocument = Boolean(currentSession || planClientId);
    $('#note-body').hidden = !hasDocument;
    $('#note-empty').hidden = hasDocument;
    $('#save-note').title = planClientId ? 'Save plan' : 'Save note';
    $('#save-note').setAttribute('aria-label',$('#save-note').title);
    $('[data-transfer="session-pdf"]').hidden = Boolean(planClientId);
    $('[data-transfer="plan-pdf"]').hidden = !planClientId;
    for (const button of $$('[data-format], [data-template]')) button.disabled = !hasDocument;
    for (const button of $$('[data-template]')) button.hidden = Boolean(planClientId);
    pro.render();
    desk.render();
    updateView(next,targetClient);
  } catch (error) {
    notify(error.message);
  } finally {
    changingView = false;
  }
}

let writingTimer;
function markDirty() {
  if (!currentSession && !planClientId) return;
  editor.classList.toggle('blank', !editor.textContent.trim());
  noteRevision++;
  $('#notes').classList.add('writing');
  clearTimeout(writingTimer);
  writingTimer=setTimeout(()=>$('#notes').classList.remove('writing'),850);
  desk.draft();
  if(!saveInFlight&&$('#note-status').textContent!=='Unsaved changes')$('#note-status').textContent = 'Unsaved changes';
  noteTimer ??= setTimeout(flushNote, 180);
}

async function flushNote() {
  clearTimeout(noteTimer);
  noteTimer=undefined;
  if (!currentSession && !planClientId) return true;
  if (saveInFlight) await saveInFlight;
  if (noteRevision === savedRevision) return true;
  if (saveInFlight) return flushNote();
  const session = currentSession;
  const revision = noteRevision;
  const preview = editor.innerText.replace(/\s+/g, ' ').trim().slice(0, 240);
  const html = planClientId
    ? '<article data-plan-version="4">' + cleanNote(editor.innerHTML, true) + '</article>'
    : preview ? cleanNote(editor.innerHTML) : '';
  const plan = planClientId;
  const saving=setTimeout(()=>$('#note-status').textContent='Saving…',250);
  saveInFlight = api(plan ? planRoute(plan) : 'notes/' + session.id, 'PUT', { html, preview,checkpoint }).then(({ updated }) => {
    checkpoint=false;
    savedRevision = revision;
    if (!plan) {
      session.note_preview = preview;
      session.note_updated = updated;
    } else byClient(plan).plan_updated = updated;
    renderHistory();
    clearTimeout(saving);
    $('#note-status').textContent = noteRevision === revision ? '✓ Saved locally' : 'Unsaved changes';
    return true;
  }).catch(error => {
    clearTimeout(saving);
    $('#note-status').textContent = 'Unsaved changes. ' + error.message;
    return false;
  });
  const success = await saveInFlight;
  saveInFlight = undefined;
  if (success && noteRevision !== savedRevision) return flushNote();
  return success;
}

window.addEventListener('beforeunload', event => {
  if (workspaceOpen && !locking && noteRevision !== savedRevision) event.preventDefault();
});
let saveFeedback;
$('#save-note').addEventListener('click', () => {
  if (!planClientId&&currentSession?.visit.finalized) return;
  if (!noteRevision && (planClientId || !currentSession.note_updated)) markDirty();
  flushNote().then(saved=>{
    if(!saved)return;
    checkpoint=true;
    const button=$('#save-note');
    button.innerHTML=renderIcon('check');
    highlight(button);
    clearTimeout(saveFeedback);
    saveFeedback=setTimeout(()=>{button.innerHTML=renderIcon('save');},1100);
  });
});
document.addEventListener('keydown', event => {
  if (workspaceOpen && !$('dialog[open]') && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's' && view === 'notes' && (currentSession || planClientId)) {
    event.preventDefault();
    $('#save-note').click();
  }
});
function refreshFormatting() {
  for (const button of $$('[data-format]')) {
    const command = button.dataset.format;
    if (['bold', 'italic', 'underline', 'highlight', 'insertUnorderedList', 'insertOrderedList'].includes(command)) {
      button.setAttribute('aria-pressed', String(noteEditor.isActive(command)));
    }
  }
}
document.addEventListener('selectionchange', refreshFormatting);
for (const button of $$('[data-format]')) {
  button.addEventListener('mousedown', event => event.preventDefault());
  button.addEventListener('click', () => {
    noteEditor.format(button.dataset.format);
    refreshFormatting();
  });
}
for (const button of $$('[data-template]')) {
  button.addEventListener('click', () => noteEditor.insertTemplate(button.dataset.template));
}

function showFormError(form, message = '') {
  const error = form.querySelector('.form-error');
  error.textContent = message;
  error.hidden = !message;
}

function populateClient() {
  const client = byClient(appointmentFields.client.value);
  appointmentFields.name.value = client?.name ?? '';
  appointmentFields.clientId.value = client?.id ?? '';
  appointmentFields.clientId.readOnly = Boolean(client);
  appointmentFields.contact.value = client?.contact ?? '';
  for (const key of ['pronouns', 'age', 'concerns']) appointmentFields[key].value = client?.[key] ?? '';
  appointmentFields.details.value = client?.details ?? '';
  appointmentFields.source.value = client?.source ?? '';
  const care=client?.care??{};
  appointmentFields.lifecycle.value=client?.archived?'Archived':care.status||'Active';
  for (const key of ['emergency','relationship','phone','instructions','review']) appointmentFields[key].value=care[key]||'';
  for (const key of ['withdrawn','permission']) appointmentFields[key].checked=!!care[key];
  appointmentFields.photo.value = '';
  clientPhoto = client?.photo ?? '';
  photoVersion++;
  photoRead = Promise.resolve();
  $('#remove-photo').hidden = !clientPhoto;
}

function hasOverlap(day,start,end,id) {
  return notifications.overlaps() && start && end && start<end && data.appointments.some(s=>
    !s.cancelled && s.id!==id && s.day===day && s.start<end && s.end>start);
}
function warnOverlap() {
  const {day,start,end}=appointmentFields;
  const warning=$('#overlap-warning');
  const s=data.schedule;
  warning.textContent=conflict(day.value,start.value,end.value,data.appointments.filter(a=>a.id!==editingId),s)||
    (hasOverlap(day.value,start.value,end.value,editingId)?'This overlaps another appointment.':
    start.value<s.from||end.value>s.to?'Outside working hours.':'');
  warning.hidden=editingProfile||!warning.textContent;
}
for (const field of ['day','start','end']) appointmentFields[field].addEventListener('input',warnOverlap);

function openAppointment(session, clientId, profileOnly = false) {
  appointmentForm.reset();
  showFormError(appointmentForm);
  editingId = session?.id;
  editingProfile = profileOnly;
  appointmentFields.client.innerHTML = '<option value="">New client</option>' + data.patients.map(client =>
    '<option value="' + escape(client.id) + '">' + escape(client.name + ' · ' + client.id) + '</option>').join('');
  appointmentFields.client.value = session?.patient_id ?? clientId ?? '';
  $('#client-choice').hidden = Boolean(session) || profileOnly;
  $('#session-fields').hidden = $('#session-fields').disabled = profileOnly;
  $('#care-details').open=false;
  $('#repeat-options').hidden=!!session;
  appointmentFields.count.parentElement.hidden=true;
  appointmentFields.repeat.onchange=()=>appointmentFields.count.parentElement.hidden=!appointmentFields.repeat.value;
  $('#edit-scope').hidden=!session?.visit.series;
  $('#rescheduled').textContent=(session?.visit.moves??[]).map(m=>'Previously '+m.day+' · '+m.start+'–'+m.end).join(' / ');
  populateClient();
  if (profileOnly) appointmentFields.clientId.readOnly = false;
  appointmentFields.clientId.required = profileOnly && Boolean(clientId);
  appointmentFields.session_type.value = session?.session_type ?? 'Individual';
  appointmentFields.mode.value = session?.mode ?? '';
  sessionCurrency = session?.bill?.currency ?? data.clientSettings.currency;
  $('#session-fee-label').textContent = 'Session fee (' + sessionCurrency + ')';
  appointmentFields.fee.value = amount(session ? session.bill?.fee : data.clientSettings.fee, sessionCurrency);
  appointmentFields.title.value = session?.title ?? 'Individual therapy';
  appointmentFields.day.value = session?.day ?? (view === 'clients' ? localDay() : selectedDay);
  appointmentFields.start.value = session?.start ?? data.schedule.from;
  const setEnd=()=>{
    appointmentFields.end.value=clock(Math.min(1439,minutes(appointmentFields.start.value)+data.schedule.duration));
    warnOverlap();
  };
  appointmentFields.start.onchange=session?null:setEnd;
  if(session) appointmentFields.end.value=session.end;
  else setEnd();
  appointmentFields.summary.value = session?.summary ?? '';
  const profileTitle = clientId ? 'Edit client profile' : 'New client';
  $('#appointment-heading').textContent = profileOnly ? profileTitle : session ? 'Edit appointment' : 'New appointment';
  const profileAction = clientId ? 'Save profile' : 'Create profile';
  appointmentForm.querySelector('[type=submit]').textContent = profileOnly ? profileAction : 'Save appointment';
  $('#delete-appointment').hidden = !session;
  $('#delete-profile').hidden = !profileOnly || !clientId;
  warnOverlap();
  appointmentDialog.showModal();
}

appointmentFields.client.addEventListener('change', populateClient);
appointmentFields.photo.addEventListener('change', () => {
  const file = appointmentFields.photo.files[0];
  if (!file) return;
  const version = ++photoVersion;
  if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(file.type) || file.size > 850_000) {
    showFormError(appointmentForm, 'Choose a PNG, JPEG, WebP or GIF photo smaller than 850 KB.');
    appointmentFields.photo.value = '';
    photoRead = Promise.resolve();
    return;
  }
  showFormError(appointmentForm);
  photoRead = new Promise(resolve => {
    const reader = new FileReader();
    reader.onloadend = () => {
      if (version === photoVersion) {
        if (typeof reader.result === 'string') {
          clientPhoto = reader.result;
          $('#remove-photo').hidden = false;
        } else {
          showFormError(appointmentForm, 'The photo could not be read.');
        }
      }
      resolve();
    };
    reader.readAsDataURL(file);
  });
});
$('#remove-photo').addEventListener('click', () => {
  clientPhoto = '';
  appointmentFields.photo.value = '';
  photoVersion++;
  photoRead = Promise.resolve();
  $('#remove-photo').hidden = true;
  showFormError(appointmentForm);
});

async function reloadData() {
  data = await api('state');
  if (workspaceOpen) notifications.changed();
  if (view === 'payments') payments.show();
  currentSession = currentSession && byAppointment(currentSession.id);
  if (planClientId) $('#note-date').textContent = byClient(planClientId)?.name ?? '';
  if (currentSession && !planClientId) {
    noteHeading(currentSession);
  }
}

async function submitDialog(form, action) {
  const busy=setTimeout(()=>form.setAttribute('aria-busy','true'),350);
  showFormError(form);
  const buttons = Array.from(form.querySelectorAll('button'));
  for (const button of buttons) button.disabled = true;
  const dialog = form.closest('dialog');
  const preventClose = event => event.preventDefault();
  dialog?.addEventListener('cancel', preventClose);
  try {
    await action();
  } catch (error) {
    showFormError(form, error.message);
  } finally {
    dialog?.removeEventListener('cancel', preventClose);
    clearTimeout(busy);
    form.removeAttribute('aria-busy');
    for (const button of buttons) button.disabled = false;
  }
}

appointmentForm.addEventListener('submit', event => {
  event.preventDefault();
  submitDialog(appointmentForm, async () => {
    await photoRead;
    const request = {
      id: editingId,
      repeat:appointmentFields.repeat.value,count:+appointmentFields.count.value,scope:appointmentFields.scope.value,
      allowOverlap:appointmentFields.allowOverlap.checked,
      day: appointmentFields.day.value,
      start: appointmentFields.start.value,
      end: appointmentFields.end.value,
      title: appointmentFields.title.value,
      summary: appointmentFields.summary.value,
      session_type: appointmentFields.session_type.value,
      mode: appointmentFields.mode.value,
      patient: {
        id: appointmentFields.client.value,
        newId: appointmentFields.clientId.value,
        name: appointmentFields.name.value,
        contact: appointmentFields.contact.value,
        details: appointmentFields.details.value,
        pronouns: appointmentFields.pronouns.value,
        age: appointmentFields.age.value,
        concerns: appointmentFields.concerns.value,
        source: appointmentFields.source.value,
        archived: appointmentFields.lifecycle.value==='Archived',
        care:{status:appointmentFields.lifecycle.value,...Object.fromEntries(['emergency','relationship','phone','instructions','review'].map(k=>[k,appointmentFields[k].value])),
          permission:appointmentFields.permission.checked,withdrawn:appointmentFields.withdrawn.checked},
        photo: clientPhoto
      }
    };
    if (!request.patient.id) {
      const norm=s=>s.normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
      const key=norm(request.patient.name),contact=norm(request.patient.contact);
      const phone=s=>s.replace(/\D/g,'').slice(-10);
      const similar=(a,b)=>{
        if (!a||!b) return false;
        if (a===b) return true;
        if (Math.min(a.length,b.length)<5) return false;
        if (a.includes(b)||b.includes(a)) return true;
        if (Math.abs(a.length-b.length)>1) return false;
        let i=0;
        while(i<a.length&&a[i]===b[i]) i++;
        return a.slice(i+Number(a.length>=b.length))===b.slice(i+Number(b.length>=a.length));
      };
      const number=phone(request.patient.contact);
      const duplicate=data.patients.find(c=>(contact&&contact===norm(c.contact))||
        (number.length>=7&&number===phone(c.contact))||similar(norm(c.name),key));
      if (duplicate&&!confirm('Possible existing client: '+duplicate.name+' · '+duplicate.id+'. Create a separate profile? Cancel to review the existing client.')) {
        appointmentDialog.close();await navigate('clients',duplicate.id);return;
      }
    }
    if (editingProfile) {
      const client = request.patient;
      const { id: newId } = await api('clients', client.id ? 'PUT' : 'POST', client);
      if (client.id && planClientId === client.id) planClientId = newId;
      await reloadData();
      appointmentDialog.close();
      clients.show(newId);
      highlight($('#client-results .profile-title'));
      notify(client.id ? 'Client profile saved.' : 'Client profile created.');
      return;
    }
    if (data.clientSettings.privacy !== 'on') {
      request.terms = { currency: sessionCurrency, fee: parseFee(appointmentFields.fee.value.trim(),sessionCurrency) };
    }
    const { id } = await api('appointments', 'POST', request);
    await reloadData();
    appointmentDialog.close();
    $('#search').value = '';
    selectDay(request.day);
    if (view === 'clients') clients.show(byAppointment(id).patient_id);
    if (view === 'notes') await navigate('notes', id);
    notify('Appointment saved.');
  });
});

$('#delete-profile').addEventListener('click', () => {
  if (!editingProfile) return;
  const client = byClient(appointmentFields.client.value);
  if (!client) return;
  deletionTarget = { id:client.id, updated:client.updated };
  $('#delete-profile-target').textContent = client.name + ' · ID ' + client.id;
  showFormError($('#delete-profile-form'));
  deleteProfileDialog.showModal();
});
deleteProfileDialog.addEventListener('close', () => {
  deletionTarget = undefined;
  $('#delete-profile-target').textContent = '';
});

function forgetClient(id) {
  data.patients = data.patients.filter(c => c.id !== id);
  data.appointments = data.appointments.filter(s => s.patient_id !== id);
  if (planClientId === id || currentSession?.patient_id === id) {
    desk.reset();
    clearTimeout(noteTimer);
    noteTimer=undefined;
    planClientId = currentSession = undefined;
    noteRevision = savedRevision = 0;
    noteEditor.setContent('');
    $('#note-body').hidden = true;
    $('#note-empty').hidden = false;
    for (const el of $$('#note-title, #note-date, #note-status')) el.textContent = '';
  }
  appointmentForm.reset();
  appointmentFields.client.replaceChildren();
  populateClient();
  $('#unwritten-sessions').replaceChildren();
  $('#search-results').replaceChildren();
  $('#search').value = $('#client-search').value = '';
  renderHistory();
  renderCalendar();
  clients.show();
}

$('#delete-profile-form').addEventListener('submit', event => {
  event.preventDefault();
  submitDialog(event.currentTarget, async () => {
    const target = deletionTarget;
    await api('clients','DELETE',target);
    deleteProfileDialog.close();
    appointmentDialog.close();
    forgetClient(target.id);
    notify('Client profile and linked records moved to the recycle bin.');
  });
});

$('#delete-appointment').addEventListener('click', () => {
  showFormError($('#remove-form'));
  removeDialog.showModal();
});
$('#remove-form').addEventListener('submit', event => {
  event.preventDefault();
  submitDialog(event.currentTarget, async () => {
    await api('appointments/' + editingId, 'DELETE');
    await reloadData();
    removeDialog.close();
    appointmentDialog.close();
    updateView(view);
    notify('Appointment removed.');
  });
});

$('#new-note').addEventListener('click', () => {
  const clientId = planClientId ?? currentSession.patient_id;
  const scheduled = data.appointments.filter(session => session.patient_id === clientId && !session.cancelled);
  const sessions = scheduled.filter(session => !session.note_updated);
  const hint = scheduled.length ? 'Every scheduled session for this client already has a note.' :
    'Schedule the first appointment for this client to start a session note.';
  $('#unwritten-sessions').innerHTML = sessions.length ? sessions.map(session => resultButton(session,
    'data-unwritten="' + session.id + '"')).join('') : '<p class="muted">' + hint + '</p>';
  sessionDialog.showModal();
});
$('#schedule-session').addEventListener('click', async () => {
  if (!(await flushNote())) return;
  sessionDialog.close();
  openAppointment(null, planClientId ?? currentSession.patient_id);
});

let themeTimer;
function applyPreferences(theme, accent, font=settings.elements.font.value) {
  const root=document.documentElement;
  const resolved=theme==='system'?(systemTheme.matches?'studio':'light'):theme;
  if(workspaceOpen&&enabled()&&root.dataset.theme!==resolved){
    root.classList.add('changing-theme');
    clearTimeout(themeTimer);
    themeTimer=setTimeout(()=>root.classList.remove('changing-theme'),240);
  }
  root.dataset.theme=resolved;
  document.documentElement.dataset.accent = accent;
  document.documentElement.dataset.font = font || defaultFont;
}

const settings = $('#settings-form');
const studio=setupStudio($,()=>settings.dispatchEvent(new Event('change')));
const desk=setupDesk({$,api,studio,current:()=>({s:currentSession,plan:planClientId}),
  getData:()=>data,sessionDate,planRoute,insert,notify});
installFinder({$,api,studio,navigate,notify,notifications,taskPanels,current:()=>view,ready:()=>workspaceOpen&&!locking&&!$('.workspace').hidden,
  async prepare(){
    if(view==='tasks')await Promise.all(taskPanels.map(p=>p.flush()));
    if(view==='clients')await clients.flush();
    await settingsQueue;
    return view!=='notes'||await flushNote();
  },
  async follow(hit){
    const {kind,id,client}=hit;
    if(kind==='Settings'){await navigate('settings');studio.show(hit.title);if(hit.profile)$('#edit-therapist').click();return;}
    if(kind==='Notifications'){await navigate('notifications');return notifications.reveal(hit.key);}
    if(kind==='Notes')return navigate('notes',id);
    if(kind==='Plans')return navigate('notes',undefined,client);
    if(kind==='Tasks'){
      await navigate('tasks');
      if(hit.done)return pro.completed(hit.period,hit.task);
      return taskPanels.find(p=>p.period===hit.period).reveal(hit);
    }
    if(kind==='Appointments'){
      await navigate('calendar');
      $('#search').value='';
      studio.change('agenda','on');
      selectDay(hit.day);
      revealAppointment(id);
      return;
    }
    if(kind==='Templates'){
      if(hit.template)return practice.openTemplates(client,hit.template);
      return pro.template(hit.index);
    }
    if(kind==='Resources')return practice.openResources(client,id,client===null);
    await navigate('clients',client);
    highlight($('#client-results .profile-title'));
    if(kind==='Payments' && view==='clients')clients.reviewBill(id);
  }
});
const currencyNames = new Intl.DisplayNames(['en'],{ type:'currency' });
for (const select of $$('select[name=currency]')) {
  for (const code of currencies) select.add(new Option(code+' · '+currencyNames.of(code),code));
}
function saveOptions(change) {
  const operation = settingsQueue.then(async () => {
    await api('client-settings','PUT',change);
    Object.assign(data.clientSettings,change);
  });
  settingsQueue = operation.catch(()=>{});
  return operation;
}
function showPrivacy() {
  const hidden = data.clientSettings.privacy === 'on';
  document.body.classList.toggle('private',hidden);
  workspaceTools.storage();
  const button = $('#privacy');
  button.innerHTML = renderIcon(hidden?'hidden':'eye');
  button.setAttribute('aria-pressed',String(hidden));
  button.title = hidden ? 'Show contact and payment details' : 'Hide contact and payment details';
  button.setAttribute('aria-label',button.title);
  settings.elements.privacy.checked = hidden;
  studio.sync();
  if (hidden) $('#client-search').value = '';
  if (view === 'clients') clients.show();
  if (view === 'payments') payments.show();
}
async function togglePrivacy(hidden) {
  $('#privacy').disabled = settings.elements.privacy.disabled = true;
  studio.sync();
  try { await saveOptions({privacy:hidden?'on':'off'}); }
  catch(error) { notify(error.message); }
  finally {
    showPrivacy();
    notifications.render();
    notifications.changed();
    $('#privacy').disabled = settings.elements.privacy.disabled = false;
    studio.sync();
  }
}
$('#privacy').onclick = () => togglePrivacy(data.clientSettings.privacy !== 'on');
settings.onsubmit = e=>e.preventDefault();
settings.elements.defaultFee.addEventListener('keydown',event=>{
  if (event.key === 'Enter') {
    event.preventDefault();
    event.target.blur();
  }
});
const { theme: defaultTheme, accent: defaultAccent } = document.documentElement.dataset;
function loadAppearance({ theme = defaultTheme, accent = defaultAccent, calendarTasks = 'on', font, workspace, texture, motion }) {
  studio.load(workspace,texture,motion);
  studio.prefs[accentKey(theme)]=accent;
  weekScroll=undefined;
  weekly=studio.prefs.layoutWeek==='on';
  settings.elements.theme.value = theme;
  settings.elements.accent.value = accent;
  settings.elements.font.value = isFont(font) ? font : defaultFont;
  settings.elements.calendarTasks.checked = calendarTasks === 'on';
  applyPreferences(theme, accent);
  studio.sync();
}

settings.addEventListener('change', async event => {
  if (event.target.name === 'privacy') return togglePrivacy(event.target.checked);
  if (['currency','defaultFee'].includes(event.target.name)) {
    const currency = settings.elements.currency.value;
    const status = $('#settings-status');
    try {
      const fee = parseFee(settings.elements.defaultFee.value.trim(),currency);
      status.textContent = 'Saving…';
      await saveOptions({currency,fee});
      status.textContent = 'Defaults saved for new appointments.';
    } catch(error) {
      settings.elements.currency.value = data.clientSettings.currency;
      settings.elements.defaultFee.value = amount(data.clientSettings.fee,data.clientSettings.currency);
      status.textContent = error.message;
      notify(error.message);
    }
    return;
  }
  const theme = settings.elements.theme.value;
  const key=accentKey(theme);
  if(event.target.name==='theme')settings.elements.accent.value=studio.prefs[key];
  const accent = settings.elements.accent.value;
  studio.prefs[key]=accent;
  const workspace={...studio.prefs};
  const font = settings.elements.font.value;
  const calendarTasks = settings.elements.calendarTasks.checked ? 'on' : 'off';
  const revision=++preferenceRevision;
  applyPreferences(theme, accent);
  studio.sync();
  $('#settings-status').textContent = 'Saving…';
  settingsQueue = settingsQueue.then(async () => {
    try {
      const preferences = { theme, accent, calendarTasks, font };
      await api('preferences', 'PUT', {...preferences,workspace});
      data.preferences = {...preferences,workspace:JSON.stringify(workspace)};
      if(revision===preferenceRevision)$('#settings-status').textContent = 'Saved locally';
    } catch (error) {
      if(revision!==preferenceRevision)return;
      loadAppearance(data.preferences);
      $('#settings-status').textContent = 'Could not save. ' + error.message;
      notify('Could not save preferences. ' + error.message,()=>{
        loadAppearance({theme,accent,font,calendarTasks,workspace:JSON.stringify(workspace)});
        settings.dispatchEvent(new Event('change'));
      },'Retry');
    }
  });
});
systemTheme.addEventListener('change', () => {
  if($('#welcome-dialog').open)workspaceTools.preview();
  else applyPreferences(settings.elements.theme.value, settings.elements.accent.value);
});

const lockScreen = $('#lock-screen');
const unlockForm = $('#unlock-form');
const safety=safetyControls({$,api,escape,notify,showFormError,submitDialog,flushNote,navigate,
  documentInfo:()=>({client:planClientId??currentSession.patient_id,target:planClientId?0:currentSession.id,
    finalized:!planClientId&&!!currentSession?.visit.finalized,updated:planClientId?byClient(planClientId).plan_updated:currentSession.note_updated}),
  async reopen({client,target}) {
    currentSession=planClientId=undefined;
    await reloadData();
    await navigate('notes',target||undefined,target?undefined:client);
  },
  async refresh() {
    await reloadData();
    if (currentSession||planClientId) {
      const id=currentSession?.id,plan=planClientId;
      currentSession=planClientId=undefined;
      await navigate('notes',id,plan);
      await navigate('settings');
    }
  }
});
setInterval(()=>{
  if (workspaceOpen && !locking && safety.status?.desktop)
    safety.health().catch(()=>{});
},30000);
const workspaceTools=createWorkspaceTools({$,api,escape,notify,practice,studio,settings,safety,navigate,
  submitDialog,showFormError,applyPreferences,getData:()=>data,
  async refresh(){
    await reloadData();
    loadAppearance(data.preferences);
    settings.elements.currency.value=data.clientSettings.currency;
    settings.elements.defaultFee.value=amount(data.clientSettings.fee,data.clientSettings.currency);
    renderCalendar();
  }
});
const transferDialog = $('#transfer-dialog');
const transferForm = $('#transfer-form');
let transferMode, statement;
const transferTitles = {
  'receipt-pdf':'Export payment receipt',
  'template-pdf': 'Download template PDF',
  'resource-download': 'Download resource',
  backup: 'Create encrypted backup',
  schedule: 'Automatic backups',
  verify: 'Verify backup',
  'run-backup':'Back up now',
  'stop-backups':'Turn off automatic backups',
  restore: 'Restore backup',
  'session-pdf': 'Export session PDF',
  'history-pdf': 'Export client history PDF',
  'payments-pdf': 'Export monthly payment statement',
  'plan-pdf': 'Export treatment plan PDF'
};
for (const button of $$('[data-transfer]')) {
  button.addEventListener('click', async () => {
    if (!await flushNote()) return;
    transferMode = button.dataset.transfer;
    statement = transferMode === 'payments-pdf' ? payments.selection() : null;
    const schedule=transferMode==='schedule',verify=transferMode==='verify';
    const backup = transferMode === 'backup' || schedule, restore = transferMode === 'restore';
    transferForm.reset();
    showFormError(transferForm);
    $('#transfer-title').textContent = transferTitles[transferMode];
    $('#schedule-fields').hidden=!schedule;
    if (schedule) {
      const {oneDrive,folder,options}=safety.status;
      const destination=transferForm.elements.destination;
      destination.replaceChildren(...oneDrive.map(path=>new Option('OneDrive · '+path,path)),
        new Option('Choose a folder…',''));
      if (folder || oneDrive.length>1) destination.value=oneDrive.includes(folder)?folder:'';
      for (const [name,value] of Object.entries(options)) transferForm.elements[name].value=value;
    }
    for (const [id, visible] of [['transfer-pass',backup || restore || verify],['transfer-repeat',backup],['transfer-file',restore&&!safety.status?.desktop],['transfer-confirm',restore]]) {
      const label = $('#'+id);
      label.hidden = !visible;
      label.querySelector('input').required = visible;
    }
    $('#transfer-help').textContent = schedule?'Keep this separate passphrase somewhere accessible if you lose this computer. Older copies require their original passphrases.':
      verify?'Choose a backup to test in an isolated encrypted workspace. Your records will stay unchanged.':
      transferMode==='run-backup'?'Create and verify a copy in your automatic backup folder.':
      transferMode==='stop-backups'?'Remove the saved schedule and backup key from this workspace. Existing files stay in place.':
      backup ? 'Keep the backup passphrase separately. You will need it to restore this file.' :
      transferMode==='receipt-pdf'?'The receipt includes the client name and payment details. The PDF opens without a password.':
      transferMode === 'resource-download' ? 'The downloaded copy will be outside Wallflower’s encryption. Store it securely.' :
      transferMode === 'template-pdf' ? 'The PDF opens without a password. Linked fees are included even when privacy mode is on.' :
      restore ? 'Enter the passphrase used to create this backup. Your current workspace password will stay in use.' :
      statement ? statement.title + ' · ' + statement.currency + ' · Includes the full monthly summary without client names. The downloaded PDF opens without a password.' :
      'The downloaded PDF contains identifiable client information and can be opened without a password.';
    transferDialog.showModal();
  });
}
transferDialog.addEventListener('close', () => transferForm.reset());
transferForm.addEventListener('submit', event => {
  event.preventDefault();
  submitDialog(transferForm, async () => {
    const fields = transferForm.elements;
    const body = { password: fields.password.value };
    if (transferMode==='receipt-pdf') Object.assign(body,receiptSelection);
    if (['template-pdf','resource-download'].includes(transferMode)) Object.assign(body,practice.selection(transferMode));
    if (statement) Object.assign(body,{ month:statement.month, currency:statement.currency });
    if (transferMode === 'session-pdf' || transferMode === 'history-pdf') body.id = currentSession?.id;
    if (transferMode === 'plan-pdf') {
      body.clientId = planClientId;
      body.html = cleanNote(editor.innerHTML, true);
    }
    if (['backup','restore','schedule','verify'].includes(transferMode)) body.passphrase = fields.passphrase.value;
    if (['backup','schedule'].includes(transferMode) && body.passphrase !== fields.repeat.value) throw new Error('Backup passphrases do not match.');
    if (safety.status?.desktop && ['backup','schedule','verify','restore','run-backup','stop-backups'].includes(transferMode)) {
      if (transferMode==='schedule') {
        body.oneDrive=fields.destination.value;
        for (const name of Object.keys(safety.status.options)) body[name]=Number(fields[name].value);
      }
      if (transferMode==='restore') body.replace=fields.replace.checked;
      const result=await api(transferMode,'POST',body);
      if (result.cancelled) {transferDialog.close();return;}
      if (transferMode==='restore') {location.reload();return;}
      transferDialog.close();
      await safety.health();
      workspaceTools.backupStatus();
      notifications.changed();
      notify(transferMode==='verify'?'Backup verified. Your workspace is unchanged.':
        transferMode==='stop-backups'?'Automatic backups turned off.':'Encrypted backup created and verified.');
      return;
    }
    if (transferMode === 'restore') {
      const file = fields.file.files[0];
      if (!file || file.size > 64*1024*1024) throw new Error('Choose a backup up to 64 MiB.');
      body.replace = fields.replace.checked;
      body.file = await new Promise((resolve,reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result.split(',')[1]);
        reader.onerror = () => reject(new Error('Could not read the backup.'));
        reader.readAsDataURL(file);
      });
    }
    const response = await fetch('api/'+transferMode,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    if (response.status === 401) { reloadLocked(); return; }
    if (!response.ok) throw new Error((await response.json()).error);
    if (transferMode === 'restore') { location.reload(); return; }
    const link = document.createElement('a');
    link.download = decodeURIComponent(response.headers.get('Content-Disposition').split("UTF-8''")[1]);
    link.href = URL.createObjectURL(await response.blob());
    link.click();
    if (transferMode==='backup') notifications.changed();
    setTimeout(() => URL.revokeObjectURL(link.href),60000);
    transferDialog.close();
    notify('Download started.');
  });
});
const pulseDelay = 10000;
const protection=createProtection({$,api,submitDialog,notify,getStatus:()=>security,unlock,
  isOpen:()=>workspaceOpen && !locking,lock:()=>lockWorkspace(true).catch(()=>{}),
  setStatus(value) {
    security=value;
    lastActivity=lastPulse=security.activeAt;
    checkIdle();
  }
});

function hideWorkspace() {
  stopMotion();
  desk.reset();
  endAppointmentDrag();
  CSS.highlights?.delete('found');
  window.wallflower?.clear();
  if ($('#alert-drawer').matches(':popover-open')) $('#alert-drawer').hidePopover();
  notifications.stop();
  $('.workspace').hidden = true;
  workspaceTools.storage();
  $('.app-header').hidden = true;
  $('#notice').hidden = true;
  for (const dialog of $$('dialog[open]')) dialog.close();
}

function reloadLocked() {
  if (!workspaceOpen) return;
  workspaceOpen = false;
  clearTimeout(idleTimer);
  clearTimeout(pulseTimer);
  sessionStorage.setItem('wallflower-resume', JSON.stringify({ view, day: selectedDay, id: currentSession?.id,planClientId }));
  hideWorkspace();
  history.replaceState(null, '', '#locked');
  location.reload();
}

async function lockWorkspace(flush = false) {
  if (!workspaceOpen || locking) return;
  locking = true;
  const pending=flush ? flushNote() : Promise.resolve();
  hideWorkspace();
  try {
    await Promise.allSettled([pending,settingsQueue,notifications.flush(),...taskPanels.map(panel=>panel.flush())]);
    await api('lock', 'POST');
  } finally {
    reloadLocked();
  }
}

function checkIdle() {
  if (!workspaceOpen) return;
  clearTimeout(idleTimer);
  const remaining = security.idleMs - (Date.now() - lastActivity);
  if (remaining <= 0) lockWorkspace().catch(() => {});
  else idleTimer = setTimeout(checkIdle, remaining);
}

function sendActivity() {
  pulseTimer = undefined;
  if (!workspaceOpen || locking) return;
  lastPulse = Date.now();
  const ageMs = Math.max(0, lastPulse - lastActivity);
  if (ageMs < security.idleMs) api('activity', 'POST', { ageMs }).catch(() => {});
}

function recordActivity(event) {
  if (!workspaceOpen || locking || !event.isTrusted) return;
  const now = Date.now();
  if (now - lastActivity >= security.idleMs) {
    checkIdle();
    return;
  }
  lastActivity = now;
  const untilPulse = pulseDelay - (now - lastPulse);
  if (pulseTimer === undefined) pulseTimer = setTimeout(sendActivity, Math.max(0, untilPulse));
}

for (const type of ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart', 'input', 'dragover']) {
  document.addEventListener(type, recordActivity, { capture: true, passive: true });
}
document.addEventListener('visibilitychange', checkIdle);
window.addEventListener('focus', checkIdle);
$('#lock-now').addEventListener('click', () => lockWorkspace(true).catch(() => {}));

function showLockScreen() {
  lockScreen.hidden = false;
  if(location.hash==='#setup'&&!unlockForm.hidden){
    $('#lock-title').textContent='Continue setup';
    $('#lock-subtitle').textContent='Unlock with the password you just created to personalize your workspace.';
    history.replaceState(null,'',location.pathname);
  }
  unlockForm.reset();
  if (!unlockForm.hidden) unlockForm.elements.password.focus();
}

async function openWorkspace() {
  if (!await api('therapist')) {
    lockScreen.hidden = true;
    workspaceOpen = true;
    lastActivity = lastPulse = security.activeAt;
    checkIdle();
    practice.setup(false,()=>{
      history.replaceState(null,'',location.pathname);
      location.reload();
    });
    return;
  }
  await reloadData();
  settings.elements.currency.value = data.clientSettings.currency;
  settings.elements.defaultFee.value = amount(data.clientSettings.fee,data.clientSettings.currency);
  loadAppearance(data.preferences);
  showPrivacy();
  protection.render();
  let resume;
  if (location.hash === '#locked') {
    resume = JSON.parse(sessionStorage.getItem('wallflower-resume') ?? 'null');
    sessionStorage.removeItem('wallflower-resume');
    history.replaceState(null, '', location.pathname);
  }
  lockScreen.hidden = true;
  $('.app-header').hidden = false;
  $('.workspace').hidden = false;
  if (resume?.day) selectDay(resume.day);
  if (resume?.id || resume?.planClientId) await navigate('notes', resume.id, resume.planClientId);
  if (resume?.view !== 'notes' || !resume?.id && !resume?.planClientId) await navigate(resume?.view ?? (studio.prefs.startup==='last'?studio.prefs.lastView:studio.prefs.startup));
  workspaceOpen = true;
  notifications.start();
  await safety.health(true);
  if(safety.status.welcome)workspaceTools.welcome(safety.status.welcome);
  lastActivity = security.activeAt;
  lastPulse = lastActivity;
  checkIdle();
}

async function unlock(route,body) {
  security = await api(route,'POST',body);
  unlockForm.reset();
  await openWorkspace();
}
unlockForm.addEventListener('submit', event => {
  event.preventDefault();
  submitDialog(unlockForm,()=>unlock('unlock',{password:unlockForm.elements.password.value}));
});

document.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button || button.disabled) return;
  if (button.hasAttribute('data-close-dialog')) button.closest('dialog').close();
  if(button.dataset.empty==='appointment')openAppointment();
  if(button.dataset.empty==='client')openAppointment(null,null,true);
  if (button.dataset.view) navigate(button.dataset.view);
  const column=button.closest('.week-column');
  const day=button.dataset.day ?? column?.dataset.column;
  if (day || button.dataset.slot) {
    const slot=button.dataset.slot;
    const add=event.target.closest('[data-add]');
    const appointment=event.target.closest('.event-pill')?.dataset.dragAppointment;
    if(day){
      if(!slot&&!add)studio.change('agenda','on');
      selectDay(day);
    }
    if(slot||add){
      openAppointment();
      if(slot){
        appointmentFields.start.value=slot;
        appointmentFields.start.onchange();
      }
      return;
    }
    if(appointment)revealAppointment(appointment);
    else $('.day[data-day="'+day+'"]')?.focus({preventScroll:true});
  }
  if (button.dataset.edit) openAppointment(byAppointment(button.dataset.edit));
  if (button.dataset.start) pro.start(data.timer||Number(button.dataset.start));
  if (button.dataset.receipt) {
    const [id,index]=button.dataset.receipt.split('-').map(Number);
    receiptSelection={id,index};
    $('[data-transfer="receipt-pdf"]').click();
  }
  if (button.dataset.result) {
    studio.change('agenda','on');
    $('#search').value = '';
    selectDay(byAppointment(button.dataset.result).day);
    revealAppointment(button.dataset.result);
  }
  if (button.dataset.note) navigate('notes', Number(button.dataset.note));
  if (button.dataset.unwritten) {
    sessionDialog.close();
    navigate('notes', Number(button.dataset.unwritten));
  }
});

function moveMonth(direction) {
  selectDay(weekly?shift(selectedDay,7*direction):shift(selectedDay,0,direction));
  if(!draggedAppointment)enter(monthGrid,direction*7,0);
}
$('#prev').addEventListener('click', () => moveMonth(-1));
$('#toggle-agenda').onclick=()=>studio.change('agenda',studio.prefs.agenda==='on'?'off':'on');
$('#month-toggle').onclick=$('#week-toggle').onclick=event=>{
  if(weekly===(event.currentTarget.id==='week-toggle'))return;
  if(weekly)weekScroll=monthGrid.scrollTop;
  monthGrid.scrollTop=0;
  if (!weekly && selectedDay.slice(0,7)!==localDay(month).slice(0,7)) selectedDay=localDay(month);
  weekly=!weekly;
  studio.change("layoutWeek",weekly?"on":"off");
  renderCalendar();
};
$('#next').addEventListener('click', () => moveMonth(1));

let wheelDistance = 0;
let wheelDirection = 0;
let lastWheel = -Infinity;
let monthMoved = false;
monthGrid.addEventListener('wheel', event => {
  if(weekly||monthGrid.scrollHeight>monthGrid.clientHeight+1)return;
  if (event.ctrlKey || !event.deltaY || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
  event.preventDefault();
  const now = performance.now();
  const direction = Math.sign(event.deltaY);
  if (now - lastWheel > 160 || direction !== wheelDirection) {
    wheelDistance = 0;
    monthMoved = false;
  }
  lastWheel = now;
  wheelDirection = direction;
  wheelDistance += Math.abs(event.deltaY) * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? monthGrid.clientHeight : 1);
  if (!monthMoved && wheelDistance >= 40) {
    moveMonth(direction);
    monthMoved = true;
  }
}, { passive: false });
$('#today').addEventListener('click', () => {
  $('#search').value = '';
  selectDay(localDay());
});
$('#new-appointment').addEventListener('click', () => openAppointment());
$('#new-client').addEventListener('click', () => openAppointment(null, null, true));
$('#search').addEventListener('input', renderSearch);
$('#pinned-plan').addEventListener('click', () => navigate('notes', undefined, planClientId ?? currentSession.patient_id));


try {
  security = await api('security');
  protection.start(security);
  loadAppearance(security.appearance);
  const font = fontPairs.find(pair => pair.id === settings.elements.font.value);
  await Promise.allSettled([
    document.fonts.load(`600 26px "${font.heading}"`),
    document.fonts.load(`400 14px "${font.body}"`),
    document.fonts.load(`600 14px "${font.body}"`)
  ]);
  if (location.hash === '#locked' && security.unlocked) {
    await api('lock', 'POST');
    security.unlocked = false;
  }
  if (security.unlocked) await openWorkspace();
  else if (security.setup==='new') practice.setup(true,result=>{
    setupProgress($('#recovery-dialog'),3);
    protection.finish(result,true);
  });
  else {
    showLockScreen();
  }
} catch (error) {
  notify('The local workspace could not load. ' + error.message);
}
