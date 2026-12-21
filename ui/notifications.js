import { renderIcon } from './icons.js';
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
  session:['calendar','Upcoming session','Open notes'],overlap:['calendar','Appointment overlap','View day'],
  partial:['payments','Partially paid','Review payment'],unpaid:['payments','Unpaid session','Review payment'],
  fee:['payments','Missing fee','Set fee'],note:['notes','Missing session note','Open notes'],
  plan:['clients','Treatment plan review','Open plan'],task:['tasks','Unfinished task','Open task'],
  deadline:['clock','Task deadline','Open task'],backup:['download','Encrypted backup','Back up'],
  backupFailure:['download','Automatic backup failed','Check backups']
};

const formatDate=new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',year:'numeric'});
const when=new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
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
        desc=[date,s.start+'–'+s.end,hidden?'':s.mode].filter(Boolean).join(' · ');
        break;
      }
      case 'overlap': {
        const other=byAppointment(i.other);
        const otherName=hidden?'':byClient(other.patient_id).name+' ';
        desc=date+' · '+s.start+'–'+s.end+' overlaps '+otherName+other.start+'–'+other.end;
        tag='Overlap';
        break;
      }
      case 'fee': case 'unpaid': case 'partial':
        desc=date+' · '+s.start+' · '+type;
        tag=i.kind==='fee'?'Set fee':money(i.balance,i.currency)+' due';
        break;
      case 'note': desc=date+' · '+s.start+' · '+type; break;
      case 'plan': desc=type+' · '+i.count+' completed sessions'; break;
      case 'deadline': case 'task':
        desc=(i.period==='weekly'?'Weekly':'Daily')+' to-do list';
        tag=i.kind==='deadline'?'Due '+when.format(i.stamp):'Unfinished';
        break;
      case 'backupFailure': desc='Check the backup drive and free space. Wallflower will retry while unlocked.'; break;
      case 'backup': desc=i.lastBackup?'Last backup created '+formatDate.format(new Date(i.lastBackup+'T12:00')):'No recent backup recorded'; break;
    }
    return {title,desc,tag};
  }

  function row(i,hidden,hero) {
    const {title,desc,tag}=details(i,hidden);
    const [icon,,action]=category[i.kind];
    const later=i.status==='snoozed', read=i.status==='read';
    return `<article class="alert-row ${hero?'next-session':''} ${unread(i)?'unread':''}" data-key="${i.key}" data-kind="${i.kind}">
      <span class="alert-symbol">${renderIcon(icon)}</span>
      <div class="alert-copy"><strong>${escape(title)}</strong><small>${escape(desc)}</small>
      ${later?'<small>Snoozed until '+when.format(i.until)+'</small>':''}
      ${i.status==='dismissed'?'<small>Clears '+when.format(i.until)+'</small>':''}</div>
      ${tag?'<strong class="alert-tag">'+escape(tag)+'</strong>':''}
      <div class="alert-actions">
        ${active(i)?button('open',action,'',action)+
          (i.due?button(read?'unread':'read',read?'Mark unread':'Mark as read',read?'unread':'check'):'')+
          (i.due && i.snooze?button('snooze','Snooze for '+i.snooze+' min','clock',i.snooze+' min'):'')+
          button('dismiss','Dismiss','close'):button('undo','Return to inbox','undo','Restore')}
      </div></article>`;
  }
  function paint(panel,compact,items,count,hidden) {
    const current=compact?'active':filter;
    const selected=items.filter(i=>current==='active'?active(i):i.status===current);
    const groups=[['Coming up',selected.filter(i=>i.kind==='session')],['Needs attention',selected.filter(i=>i.kind!=='session')]];
    const tabs=['active','snoozed','dismissed'].map((v,i)=>{
      const label=['Inbox','Snoozed','Dismissed'][i];
      const n=items.filter(item=>i===0?active(item):item.status===v).length;
      return button(v,label,'',label+' · '+n,'aria-pressed="'+(current===v)+'"');
    }).join('');
    const body=groups.map(([label,list])=>list.length?`<section><h2>${label}</h2>
      ${list.map((i,index)=>row(i,hidden,current==='active' && i.kind==='session' && !index)).join('')}</section>`:'').join('');
    const markup=`<header class="section-header">
      <div><h1>Notifications</h1><p class="muted">${count} unread${feed.muted?' · '+feed.muted:''}${hidden?' · Privacy mode':''}</p></div>
      <div class="alert-actions">${compact?button('inbox','Open inbox','rows','Open inbox')+button('close','Close notifications','close'):
        button('settings','Notification settings','settings','Settings')}</div>
      </header>
      <div class="alert-tools">${compact?'':'<div class="layout-choice">'+tabs+'</div>'}
      ${count && current==='active'?button('readAll','Mark all as read','check','Mark all as read'):''}
      ${current==='dismissed'?button('clearDismissed','Clear all dismissed notifications','close','Clear all',selected.length?'':'disabled'):''}</div>
      ${current==='dismissed'?'<p class="dismissed-help muted">Dismissed notifications clear after 30 days. Clearing them leaves your records unchanged.</p>':''}
      <div class="alert-body">${body || '<div class="empty"><span class="empty-icon">'+renderIcon('bell')+'</span><h3>'+
        (current==='active'?'You’re all caught up':'No '+current+' reminders')+'</h3></div>'}</div>`;
    if (panel.firstChild && panelMarkup.get(panel)===markup) return;
    panelMarkup.set(panel,markup);
    const focus=panel.contains(document.activeElement)?document.activeElement:null;
    const key=focus?.closest('[data-key]')?.dataset.key;
    const scroll=panel.scrollTop;
    panel.innerHTML=markup;
    panel.scrollTop=scroll;
    if (focus?.dataset.alert) {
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
      badge.hidden=!count;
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
    if (lastDue && !feed.muted && due.some(i=>!lastDue.has(i.key)) && inbox.hidden && !shown()) {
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
    if (['active','snoozed','dismissed'].includes(action)) { filter=action; render(); return; }
    if (action==='close') return close();
    if (action==='settings'||action==='inbox') {
      close();
      filter='active';
      return open({kind:action});
    }
    try {
      if (action==='open') {
        if (!item) return;
        if (unread(item)) await request('PATCH',{action:'read',key});
        close();
        await open(item);
      } else {
        await request('PATCH',{action,key});
        if (action==='clearDismissed') notify('Dismissed notifications cleared.');
      }
    } catch(error) { notify(error.message); changed(); }
  }
  inbox.onclick=drawer.onclick=handle;
  drawer.ontoggle=()=>{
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
      filter=active(item)?'active':item.status;
      render();
      const row=[...inbox.querySelectorAll('[data-key]')].find(r=>r.dataset.key===key);
      row?.scrollIntoView({block:'center'});
      row?.querySelector('button')?.focus();
    },
    view(){close();render();if(!inbox.hidden) refresh();},
    overlaps:()=>feed?.settings.overlaps ?? true,
    stop(){clearTimeout(timer);clearTimeout(dirtyTimer);close();feed=null;lastDue=null;drawer.replaceChildren();inbox.replaceChildren();panelMarkup.delete(inbox);panelMarkup.delete(drawer);}
  };
}
