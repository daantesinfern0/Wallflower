import { timeLabel } from './schedule.js';
import { renderIcon } from './icons.js';
import {animate,highlight,reflow} from './motion.js';
const options = [
  ['sessions','Upcoming sessions','lead',[5,10,15,30,60],'min before'],
  ['overlaps','Appointment overlaps'],
  ['unpaid','Unpaid sessions','paymentDays',[0,1,3,7,14],'days after'],
  ['partial','Partially paid sessions'],
  ['fees','Completed sessions without a fee'],
  ['notes','Completed sessions without a note'],
  ['plans','Treatment plan reviews','planEvery'],
  ['tasks','Unfinished tasks','taskTime'],
  ['deadlines','Task deadlines'],
  ['backups','Encrypted backup reminders','backupDays',[1,7,14,30],'days'],
  ['duringSessions','Do Not Disturb during sessions'],
  ['quiet','Quiet hours','quietFrom'],
  ['desktop','Windows desktop notifications']
];

const help = {
  unpaid:'The delay applies to unpaid and partially paid sessions.',
  plans:'Count completed sessions since the last plan update or the first appointment.',
  tasks:'Daily lists are checked every day and weekly lists on Sundays. Tasks with deadline reminders use their own time.',
  quiet:'Quiet hours and Do Not Disturb silence pop-ups. Reminders stay in your inbox.',
  desktop:'Generic alerts only, including while locked. Keep the Wallflower process running. Windows notification settings apply.'
};

function settingsMarkup() {
  return options.map(([name,label,field,values,unit])=>{
    let control='';
    if (values) {
      const choices=values.map(v=>`<option value="${v}">${v===0?'At session end':v+' '+(v===1?unit.replace('days','day'):unit)}</option>`);
      control=`<select name="${field}" aria-label="${label} timing">${choices.join('')}</select>`;
    }
    if (name==='plans') control='<label>Every <input name="planEvery" aria-label="Sessions between reviews" type="number" min="1" max="100" required> sessions</label>';
    if (name==='tasks') control='<input type="time" name="taskTime" aria-label="Task reminder time" required>';
    if (name==='quiet') control='<input type="time" name="quietFrom" aria-label="Quiet hours start" required> to <input type="time" name="quietTo" aria-label="Quiet hours end" required>';
    return `<div class="reminder-option">
      <label class="calendar-option"><input type="checkbox" name="${name}">${label}</label>
      ${control?'<div>'+control+'</div>':''}
      ${help[name]?'<small class="muted">'+help[name]+'</small>':''}
    </div>`;
  }).join('')+'<p id="reminder-save" role="status" class="muted"></p>';
}

const category={
  session:['calendar','Upcoming session','View session'],overlap:['calendar','Appointment overlap','View day'],
  partial:['payments','Partially paid','Review payment'],unpaid:['payments','Unpaid session','Review payment'],
  fee:['payments','Missing fee','Set fee'],note:['notes','Missing session note','Open notes'],
  plan:['clients','Treatment plan review','Open plan'],task:['tasks','Unfinished task','Open task'],
  deadline:['clock','Task deadline','Open task'],backup:['download','Encrypted backup','Check backups'],
  backupFailure:['download','Automatic backup failed','Check backups']
};

const formatDate=new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',year:'numeric'});
const shortDate=new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short'});
const active=i=>!['snoozed','dismissed'].includes(i.status);
const unread=i=>i.due && !i.status;

export function createNotifications({$,escape,api,money,getData,notify,open,isOpen,isPrivate}) {
  const inbox=$('#notifications'), drawer=$('#alert-drawer'), quick=$('#quick-alerts');
  const form=$('#reminder-settings');
  form.insertAdjacentHTML('beforeend',settingsMarkup());
  const controls=Array.from(form.elements);
  let feed, timer, dirtyTimer, pending=Promise.resolve(), saving=0;
  let filter='active', lastDue;
  let indexed, sessions, clients;
  const byAppointment=id=>sessions.get(id);
  const byClient=id=>clients.get(id);
  const shown=()=>drawer.matches(':popover-open');
  const close=()=>{ if (shown()) drawer.hidePopover(); };
  const button=(action,title,icon,label='',extra='')=>`<button class="${label?'quiet compact':'icon-button'}" type="button"
    data-alert="${action}" aria-label="${title}" title="${title}" ${extra}>${icon?renderIcon(icon):''}${label}</button>`;

  function populate() {
    for (const c of controls) {
      if (c.type==='checkbox') c.checked=feed.settings[c.name];
      else c.value=feed.settings[c.name];
    }
  }
  const clock=value=>timeLabel(value,getData().schedule);
  const range=s=>clock(s.start)+'–'+clock(s.end);
  const when=ms=>shortDate.format(ms)+', '+clock(new Date(ms).toTimeString().slice(0,5));
  function details(i,hidden) {
    const s=byAppointment(i.appointment);
    const client=s && byClient(s.patient_id);
    const [,type]=category[i.kind];
    const title=hidden ? type : client?.name || i.text || type;
    const date=s ? formatDate.format(new Date(s.day+'T12:00')) : '';
    let desc='', tag='';
    switch (i.kind) {
      case 'session': {
        const left=Math.max(1,Math.ceil((i.stamp-Date.now())/60000));
        tag=left<60?'In '+left+' min':'In '+Math.floor(left/60)+' h '+left%60+' min';
        desc=[date,range(s),hidden?'':s.mode].filter(Boolean).join(' · ');
        break;
      }
      case 'overlap': {
        const other=byAppointment(i.other);
        const otherName=hidden?'':byClient(other.patient_id).name+' ';
        desc=date+' · '+range(s)+' overlaps '+otherName+range(other);
        tag='Overlap';
        break;
      }
      case 'fee': case 'unpaid': case 'partial':
        desc=date+' · '+clock(s.start)+' · '+type;
        tag=i.kind==='fee'?'Set fee':money(i.balance,i.currency)+' due';
        break;
      case 'note': desc=date+' · '+clock(s.start)+(hidden?'':' · '+type); break;
      case 'plan': desc=type+' · '+i.count+' completed sessions'; break;
      case 'deadline': case 'task':
        desc=(i.period==='weekly'?'Weekly':'Daily')+' to-do list';
        tag=i.kind==='deadline'?'Overdue · '+when(i.stamp):'Unfinished';
        break;
      case 'backupFailure': desc='Check the backup drive and free space. Wallflower will retry while unlocked.'; break;
      case 'backup': desc=i.lastBackup?'Last backup created '+formatDate.format(new Date(i.lastBackup+'T12:00')):'No recent backup recorded'; break;
    }
    return {title,desc,tag};
  }

  let menu, undo, undoTimer, onlyUnread=false, sessionBaseline;
  const expandedGroups=new Map();
  const groups={
    backupFailure:'Backup failures',overlap:'Appointment overlaps',deadline:'Overdue tasks',
    note:'Missing notes',plan:'Treatment plan reviews',task:'Unfinished tasks',
    payment:'Payments',backup:'Backups'
  };
  const groupOf=i=>['partial','unpaid','fee'].includes(i.kind)?'payment':i.kind;
  const localTime=ms=>{
    const date=new Date(ms);
    return new Date(ms-date.getTimezoneOffset()*60000).toISOString().slice(0,16);
  };
  function choices(i) {
    const now=Date.now(), later=new Date(now), tomorrow=new Date(now);
    later.setHours(18,0,0,0);
    tomorrow.setDate(tomorrow.getDate()+1);
    tomorrow.setHours(9,0,0,0);
    const limit=i.kind==='session'?i.stamp:Infinity;
    const presets=[...[5,15,60].map(n=>[n+' min',now+n*60000,n]),['Today · '+clock('18:00'),+later],['Tomorrow · '+clock('09:00'),+tomorrow]];
    return presets.filter(([,t])=>t>now && t<limit).map(([label,t,minutes])=>
      button('delay',label,'',label,minutes?'data-minutes="'+minutes+'"':'data-until="'+t+'"')).join('')+
      `<input type="datetime-local" aria-label="Custom reminder time" required min="${localTime(now+60000)}"
      ${isFinite(limit)?'max="'+localTime(limit-60000)+'"':''} value="${escape(menu.value||'')}">`+
      button('custom','Snooze until selected time','check');
  }
  function row(i,hidden,hero,panel) {
    const {title,desc,tag}=details(i,hidden);
    const [icon,,action]=category[i.kind];
    const show=menu?.panel===panel && menu.key===i.key;
    const toggle=(name,label,symbol)=>button(name,label,symbol,'','aria-expanded="'+(show && menu.name===name)+'"');
    const controls=active(i)?
      (hero && i.due && !getData().timer && panel===inbox?button('start','Start session','','Start session'):'')+
      (i.due && i.snooze?toggle('snooze','Snooze','clock'):'')+toggle('more','More options','more'):
      button('undo','Return to inbox','undo');
    const read=i.status==='read';
    const tools=show && active(i)?'<div class="alert-menu">'+(menu.name==='snooze'?choices(i):
      (i.due?button(read?'unread':'read',read?'Mark unread':'Mark as read',read?'unread':'check',read?'Mark unread':'Mark as read'):'')+
      button('dismiss','Dismiss','close','Dismiss'))+button('cancel','Close options','close')+'</div>':'';
    return `<article class="alert-row ${hero?'next-session':''} ${unread(i)?'unread':''}" data-key="${i.key}" data-kind="${i.kind}">
      <button type="button" class="alert-open" data-alert="open" title="${action}" ${unread(i)?'aria-description="Unread"':''} ${active(i)?'':'disabled'}>
        <span class="alert-symbol">${renderIcon(icon)}</span>
        <span class="alert-copy">${hero?'<small class="alert-kicker">Next session</small>':''}
        <strong>${escape(title)}</strong><small>${escape(desc)}</small>
        ${active(i)?'':'<small>'+(i.status==='snoozed'?'Snoozed until ':'Clears ')+when(i.until)+'</small>'}</span>
        ${tag?'<span class="alert-tag">'+escape(tag)+'</span>':''}
      </button>
      <div class="alert-actions">${controls}</div>${tools}</article>`;
  }
  function paint(panel,compact,items,count,hidden) {
    const current=compact?'active':filter;
    const selected=items.filter(i=>current==='active'?active(i)&&(compact||!onlyUnread||unread(i)):i.status===current);
    const rows=list=>list.map(i=>row(i,hidden,false,panel)).join('');
    const tabs=['active','snoozed','dismissed'].map((v,i)=>{
      const label=['Inbox','Snoozed','Dismissed'][i];
      const n=items.filter(item=>i===0?active(item):item.status===v).length;
      return button(v,label,'',label+' · '+n,'aria-pressed="'+(current===v)+'"');
    }).join('');
    let body='';
    if(current==='active'){
      const [first,...later]=selected.filter(i=>i.kind==='session');
      if(first)body=row(first,hidden,true,panel);
      let space=compact?(first?3:4):Infinity, attention='';
      for(const [key,label] of Object.entries(groups)){
        const list=selected.filter(i=>groupOf(i)===key).slice(0,space);
        if(!list.length)continue;
        space-=list.length;
        if(compact || list.length===1)attention+=rows(list);
        else {
          const expanded=expandedGroups.get(key)??(list.length<=3), n=list.filter(unread).length;
          attention+=`<section class="alert-group"><button type="button" data-alert="group" data-group="${key}" aria-expanded="${expanded}">
            ${renderIcon(expanded?'down':'right')}${label} · ${list.length}<small>${n?n+' unread':''}</small></button>
            ${expanded?rows(list):''}</section>`;
        }
      }
      if(attention)body+='<h2>Needs attention</h2>'+attention;
      if(space && later.length)body+='<h2>Later today</h2>'+rows(later.slice(0,space));
    }else body=rows(selected.sort((a,b)=>current==='dismissed'?b.until-a.until:a.until-b.until));
    const empty=current==='active'?(onlyUnread?'No unread notifications':'You’re all caught up'):
      current==='snoozed'?'No reminders scheduled for later':'No dismissed notifications';
    const markup=`<header class="section-header">
      <div><h1>Notifications</h1><p class="muted">${count} unread${feed.muted?' · '+feed.muted:''}${hidden?' · Privacy mode':''}</p></div>
      <div class="alert-actions">${compact?(count?button('readAll','Mark all as read','check'):'')+
        button('inbox','Open inbox','rows','Open inbox')+button('close','Close notifications','close'):
        button('settings','Notification settings','settings')}</div></header>
      ${compact?'':`<div class="alert-tools"><div class="layout-choice">${tabs}</div><div class="alert-actions">
        ${current==='active'?button('only','Unread only','unread','Unread only','aria-pressed="'+onlyUnread+'"')+
        button('readAll','Mark all as read','check','',count?'':'disabled'):''}
        ${current==='dismissed'?button('clearDismissed','Clear all dismissed notifications','close','Clear all',selected.length?'':'disabled'):''}</div></div>`}
      ${current==='dismissed'?'<p class="dismissed-help muted">Dismissed notifications clear after 30 days. Clearing them leaves your records unchanged.</p>':''}
      <div class="alert-body">${body || '<div class="empty"><span class="empty-icon">'+renderIcon('bell')+'</span><h3>'+empty+'</h3></div>'}</div>
      ${undo?'<div class="alert-undo" role="status">'+undo+button('reverse','Undo','','Undo')+'</div>':''}`;
    if (panel.firstChild && panelMarkup.get(panel)===markup) return;
    panelMarkup.set(panel,markup);
    const focus=panel.contains(document.activeElement)?document.activeElement:null;
    const key=focus?.closest('[data-key]')?.dataset.key;
    const scroll=panel.scrollTop;
    const settle=panel.firstChild&&!hidden?reflow(panel,'.alert-row','key'):null;
    panel.innerHTML=markup;
    panel.scrollTop=scroll;
    settle?.();
    if(focus?.matches('input'))panel.querySelector('input')?.focus({preventScroll:true});
    else if(focus?.dataset.group)panel.querySelector('[data-group="'+focus.dataset.group+'"]')?.focus({preventScroll:true});
    else if (focus?.dataset.alert) {
      const area=key ? panel.querySelector('[data-key="'+key+'"]') : panel;
      (area?.querySelector('[data-alert="'+focus.dataset.alert+'"]') ?? area?.querySelector('button') ??
        panel.querySelector('button'))?.focus({preventScroll:true});
    }
  }
  const panelMarkup=new WeakMap();
  function render() {
    if (!feed || !isOpen()) return;
    const data=getData();
    if (indexed!==data.appointments) {
      indexed=data.appointments;
      sessions=new Map(indexed.map(s=>[s.id,s]));
      clients=new Map(data.patients.map(c=>[c.id,c]));
    }
    const hidden=feed.privateMode || isPrivate();
    const items=feed.items.filter(i=>(!i.appointment || byAppointment(i.appointment)) &&
      (!i.other || byAppointment(i.other)) && !(hidden && ['unpaid','partial','fee'].includes(i.kind)));
    const count=items.filter(unread).length;
    for (const badge of document.querySelectorAll('.alert-count')) {
      const increased=count>Number(badge.dataset.count);
      badge.dataset.count=count;
      badge.hidden=!count;
      if(increased)animate(badge,[{scale:1},{scale:1.1},{scale:1}],170);
      badge.textContent=count>99?'99+':String(count);
      badge.closest('button').setAttribute('aria-label',(badge.closest('button')===quick?'Quick notifications':'Notifications')+', '+count+' unread');
    }
    if (inbox.hidden) {inbox.replaceChildren();panelMarkup.delete(inbox);}
    else paint(inbox,false,items,count,hidden);
    if (shown()) paint(drawer,true,items,count,hidden);
    else {drawer.replaceChildren();panelMarkup.delete(drawer);}
  }
  function update(next) {
    if (!isOpen()) return;
    const initial=!feed;
    feed=next;
    if (initial) populate();
    const due=feed.items.filter(unread);
    if(feed.muted==='Session in progress')sessionBaseline??=lastDue||new Set(due.map(i=>i.key));
    const waiting=sessionBaseline && !feed.muted && due.filter(i=>!sessionBaseline.has(i.key)).length;
    if(!feed.muted)sessionBaseline=null;
    if(waiting && inbox.hidden && !shown()) {
      const message=waiting+' new reminder'+(waiting===1?'':'s')+' during your session.';
      const summary=$('#session-reminder-summary');
      if(summary?.closest('dialog[open]')){
        summary.textContent=message;
        summary.hidden=false;
      }else notify(message,()=>open({kind:'inbox'}),'Open inbox');
    } else if (lastDue && !feed.muted && due.some(i=>!lastDue.has(i.key)) && inbox.hidden && !shown() && $('#notice').hidden) {
      // A reminder refresh after a save must not replace confirmation or Undo.
      notify('New reminders in Notifications.');
    }
    lastDue=new Set(due.map(i=>i.key));
    render();
    clearTimeout(timer);
    const until=Math.min(...feed.items.filter(i=>i.until).map(i=>i.until),Date.now()+60000-Date.now()%60000);
    timer=setTimeout(refresh,Math.max(500,until-Date.now()+150));
    if (feed.desktopError && feed.settings.desktop) $('#reminder-save').textContent='Windows alerts unavailable. In-app reminders are still active.';
  }
  function request(method,body) {
    const work=pending.then(async()=>{
      if (!isOpen()) return;
      const next=await api('reminders',method,body);
      update(next);
    });
    pending=work.catch(()=>{});
    return work;
  }
  function refresh() {
    clearTimeout(dirtyTimer);
    if (!isOpen()) return;
    return request('GET').catch(error=>{
      if (!isOpen()) return;
      notify(error.message);
      clearTimeout(timer);
      timer=setTimeout(refresh,15000);
    });
  }
  function changed() {
    clearTimeout(dirtyTimer);
    dirtyTimer=setTimeout(refresh,80);
  }
  form.onchange=async event=>{
    event.stopPropagation();
    const status=$('#reminder-save');
    const settings={};
    for (const field of controls) {
      if (!field.reportValidity()) return;
      settings[field.name]=field.type==='checkbox'?field.checked:
        field.type==='number'||field.tagName==='SELECT'?Number(field.value):field.value;
    }
    saving++;
    status.textContent='Saving…';
    try {
      await request('PUT',settings);
      status.textContent=feed.desktopError && settings.desktop?'Windows alerts unavailable.':'Notification settings saved.';
    } catch (error) {
      if (saving===1 && feed) populate();
      status.textContent=error.message;
    } finally { saving--; }
  };
  async function handle(event) {
    const b=event.target.closest('button[data-alert]');
    if (!b) return;
    const action=b.dataset.alert;
    const key=b.closest('[data-key]')?.dataset.key;
    const item=feed.items.find(i=>i.key===key);
    const panel=event.currentTarget;
    const previous=menu;
    menu=null;
    if (['active','snoozed','dismissed'].includes(action)) { filter=action; render(); return; }
    if(action==='only'){onlyUnread=!onlyUnread;render();return;}
    if(action==='group'){
      const group=b.dataset.group;
      expandedGroups.set(group,b.getAttribute('aria-expanded')!=='true');
      render();return;
    }
    if(action==='cancel'){render();return;}
    if(action==='more'||action==='snooze'){
      if(previous?.panel!==panel || previous.key!==key || previous.name!==action)menu={panel,key,name:action};
      render();
      panel.querySelector('.alert-menu')?.scrollIntoView({block:'nearest'});
      return;
    }
    if (action==='close') return close();
    if (action==='settings'||action==='inbox') {
      close();
      filter='active';onlyUnread=false;
      return open({kind:action});
    }
    try {
      let until;
      if(action==='custom'){
        const input=b.parentElement.querySelector('input');
        if(!input.reportValidity()){menu=previous;return;}
        until=Date.parse(input.value);
      }else if(action==='delay')until=b.dataset.minutes?Date.now()+Number(b.dataset.minutes)*60000:Number(b.dataset.until);
      clearTimeout(undoTimer);
      undo=null;
      if (action==='open'||action==='start') {
        if (!item) return;
        if (unread(item)) await request('PATCH',{action:'read',key});
        close();
        await open({...item,startSession:action==='start'});
      } else {
        await request('PATCH',{action:until!==undefined?'snooze':action,key,until});
        if(action==='dismiss'||action==='readAll'){
          undo=action==='dismiss'?'Notification dismissed':'Marked all as read';
          undoTimer=setTimeout(()=>{undo=null;render();},5000);
          render();
        }
        if (action==='clearDismissed') notify('Dismissed notifications cleared.');
      }
    } catch(error) { notify(error.message); changed(); }
  }
  for(const panel of [inbox,drawer]){
    panel.onclick=handle;
    panel.oninput=e=>{if(menu && e.target.matches('input'))menu.value=e.target.value;};
    panel.onkeydown=e=>{
      if(e.key==='Escape' && menu?.panel===panel){
        e.preventDefault();
        const {key,name}=menu;
        menu=null;render();
        panel.querySelector('[data-key="'+key+'"] [data-alert="'+name+'"]')?.focus();
      }
    };
  }
  drawer.ontoggle=()=>{
    menu=null;
    quick.setAttribute('aria-expanded',String(shown()));
    render();
    if (!shown()) return;
    refresh();
    drawer.querySelector('[data-alert=close]')?.focus();
  };
  window.addEventListener('focus',changed);
  return {
    start:refresh,changed,flush:()=>pending, render,
    searchable(){
      if(!feed || feed.privateMode || isPrivate())return [];
      return feed.items.filter(i=>(!i.appointment||byAppointment(i.appointment))&&(!i.other||byAppointment(i.other))).map(i=>{
        const {title,desc,tag}=details(i,false);
        return {kind:'Notifications',title,snippet:[title,desc,tag].join(' '),key:i.key};
      });
    },
    reveal(key){
      const item=feed?.items.find(i=>i.key===key);
      if(!item)return;
      onlyUnread=false;menu=null;expandedGroups.set(groupOf(item),true);
      filter=active(item)?'active':item.status;
      render();
      const row=[...inbox.querySelectorAll('[data-key]')].find(r=>r.dataset.key===key);
      row?.scrollIntoView({block:'center'});
      highlight(row);
      row?.querySelector('button')?.focus();
    },
    view(){menu=null;close();render();if(!inbox.hidden) refresh();},
    overlaps:()=>feed?.settings.overlaps ?? true,
    planEvery:()=>feed?.settings.planEvery??5,
    stop(){clearTimeout(undoTimer);undo=menu=sessionBaseline=null;filter='active';onlyUnread=false;expandedGroups.clear();clearTimeout(timer);clearTimeout(dirtyTimer);close();feed=null;lastDue=null;drawer.replaceChildren();inbox.replaceChildren();panelMarkup.delete(inbox);panelMarkup.delete(drawer);}
  };
}
