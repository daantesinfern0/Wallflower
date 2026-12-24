import { renderIcon } from './icons.js';
import { taskDeadline } from './schedule.js';
import { animate, enter, highlight, reflow } from './motion.js';
function shift(date, days) {
  const result = new Date(date);
  result.setDate(result.getDate() + days);
  return result;
}

const panels=new Map();
let dragging;
function closeOptions(except){
  for(const menu of document.querySelectorAll('.task-options:not([hidden])')){
    if(menu===except)continue;
    menu.hidden=true;
    menu.querySelector('label').hidden=true;
    menu.parentElement.querySelector('.task-more').setAttribute('aria-expanded','false');
  }
}
document.addEventListener('pointerdown',e=>{
  if(!e.target.closest('.task-options,.task-more'))closeOptions();
});
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'){
    const button=document.querySelector('.task-more[aria-expanded=true]');
    closeOptions();
    button?.focus();
    endDrag();
  }
});
function endDrag() {
  dragging?.row.classList.remove('dragging');
  dragging = undefined;
  document.querySelector('.task-panel.receiving')?.classList.remove('receiving');
  document.querySelector('.task-row.drop-before, .task-row.drop-after')?.classList.remove('drop-before', 'drop-after');
}

export function createTaskPanel(panel, { api, notify, localDay, dateFor, editDeadline,navigate,schedule }) {
  const { period } = panel.dataset;
  const weekly = period === 'weekly';
  const step = weekly ? 7 : 1;
  const unit = weekly ? 'week' : 'day';
  const title = weekly ? 'This week' : 'Today';
  const formatter = new Intl.DateTimeFormat('en-GB', {
    weekday: weekly ? undefined : 'long', day: 'numeric', month: 'short', year: 'numeric'
  });
  const currentDay = () => {
    const date = dateFor(localDay());
    return weekly ? shift(date, -((date.getDay() + 6) % 7)) : date;
  };
  const route = date => 'tasks/' + period + '/' + localDay(date);
  const drafts = new Map();
  let date;
  let pending = Promise.resolve();
  let flushEdit;

  panel.append(document.querySelector('#task-panel').content.cloneNode(true));
  const heading = panel.querySelector('h1');
  heading.id = period + '-heading';
  heading.textContent = title;
  const previous = panel.querySelector('.task-prev');
  const next = panel.querySelector('.task-next');
  const current = panel.querySelector('.task-current');
  previous.innerHTML = renderIcon('left');
  next.innerHTML = renderIcon('right');
  previous.setAttribute('aria-label', 'Previous ' + unit);
  next.setAttribute('aria-label', 'Next ' + unit);
  current.textContent = weekly ? 'This week' : 'Today';
  const list = panel.querySelector('.task-items');
  const scroll=panel.querySelector('.task-scroll');
  const completed=panel.querySelector('.task-completed');
  const finished=panel.querySelector('.task-finished');
  completed.id=period+'-completed';
  finished.setAttribute('aria-controls',completed.id);
  const measure=()=>reflow(scroll,'.task-row','taskId');
  finished.onclick=()=>{
    completed.hidden=!completed.hidden;
    summary();
    if(!completed.hidden)enter(completed);
  };
  function summary(){
    const left=list.children.length,done=completed.children.length;
    panel.querySelector('.task-count').textContent=left+' left';
    const empty=panel.querySelector('.task-empty');
    empty.hidden=left>0;
    empty.textContent=done?'Everything for '+(current.hidden?title.toLowerCase():'this '+unit)+' is done.':
      !current.hidden?'Nothing planned for this '+unit+'.':weekly?'Your week is clear.':'Nothing planned for today.';
    if(!done)completed.hidden=true;
    finished.hidden=!done;
    finished.setAttribute('aria-expanded',String(!completed.hidden));
    finished.innerHTML=renderIcon(completed.hidden?'right':'down')+'Completed · '+done;
  }
  const form = panel.querySelector('form');
  const input = form.querySelector('input');
  input.setAttribute('aria-label', 'New ' + period + ' task');
  form.insertAdjacentHTML('afterbegin',renderIcon('plus'));
  form.querySelector('button').innerHTML=renderIcon('enter');
  panels.set(panel,{flush,refresh:()=>date&&show(date,true),move,drop});

  function enqueue(action) {
    pending = pending.then(action).catch(error => notify(error.message));
    return pending;
  }

  function flush() {
    flushEdit?.();
    return pending;
  }

  let expiryTimer;
  function updateIndicator(time,now){
    const {status,text}=taskDeadline(time.dateTime,completed.contains(time),now,schedule());
    if(time.dataset.status!==status || time.lastChild?.textContent!==text){
      time.dataset.status=status;
      time.innerHTML=renderIcon('clock');
      time.append(text);
    }
  }
  function refreshExpiry() {
    clearTimeout(expiryTimer);
    const now = Date.now();
    let earliest = Infinity;
    for (const row of completed.querySelectorAll('[data-expires-at]')) {
      if (!row.querySelector('input').checked) continue;
      const deadline = Number(row.dataset.expiresAt);
      if (deadline <= now) {
        if (dragging?.row === row) endDrag();
        if (row.contains(document.activeElement)) document.activeElement.blur();
        row.remove();
      } else {
        earliest = Math.min(earliest, deadline);
      }
    }
    const instant=new Date(now);
    for(const time of scroll.querySelectorAll('.deadline-label time')){
      updateIndicator(time,instant);
      const due=Date.parse(time.dateTime);
      if(due>now && !completed.contains(time))earliest=Math.min(earliest,due);
    }
    summary();
    if (Number.isFinite(earliest)) {
      expiryTimer = setTimeout(refreshExpiry, Math.min(earliest - now, 2147483647));
    }
  }
  document.addEventListener('visibilitychange', refreshExpiry);
  window.addEventListener('focus', refreshExpiry);

  function move(row,destination,day,before=null,keyboard=false) {
    if(!date || !row.isConnected)return;
    const from={period,day:localDay(date)};
    if(from.period===destination && from.day===day &&
        (row===before || row.nextElementSibling===before))return;
    const id=row.dataset.taskId;
    const endpoint='tasks/'+id+'/move';
    const ready=Promise.all([...panels.values()].map(p=>p.flush()));
    const reload=()=>Promise.all([...panels.values()].map(p=>p.refresh()));
    for(const p of panels.keys())p.inert=true;
    enqueue(async()=>{
      try{
        await ready;
        const undo=await api(endpoint,'PUT',{from,period:destination,day,before:before?Number(before.dataset.taskId):null});
        const label=destination==='weekly'?'week of ':'';
        const message=from.period===destination && from.day===day?'Task reordered.':
          'Task moved to '+label+formatter.format(dateFor(day))+'.';
        notify(message,async()=>{
          await Promise.all([...panels.values()].map(p=>p.flush()));
          await api(endpoint,'PUT',undo);
          await reload();
        });
      }finally{
        for(const p of panels.keys())p.inert=false;
        reload().then(()=>{
          if(keyboard && panel.getClientRects().length)
            panel.querySelector('[data-task-id="'+id+'"] .task-grip')?.focus();
        });
      }
    });
  }

  // Keep pinned items together even when dropping among unpinned rows.
  function drop(source,target,after,keyboard=false) {
    const group=source.row.closest('.task-completed')?completed:list;
    const pinned=source.row.classList.contains('pinned');
    const rows=[...group.children];
    let before=target?.parentElement===group?(after?target.nextElementSibling:target):null;
    if(group===list){
      const firstRegular=rows.find(r=>!r.classList.contains('pinned'))??null;
      if(pinned && !before?.classList.contains('pinned'))before=firstRegular;
      if(!pinned && before?.classList.contains('pinned'))before=firstRegular;
    }
    panels.get(source.panel).move(source.row,period,localDay(date),before,keyboard);
  }
  scroll.addEventListener('pointerdown',event=>{
    const grip=event.target.closest('.task-grip');
    if(!grip || event.button!==0 || !event.isPrimary)return;
    const row=grip.closest('.task-row');
    dragging={row,panel,grip,pointer:event.pointerId,x:event.clientX,y:event.clientY};
    grip.setPointerCapture(event.pointerId);
  });
  scroll.addEventListener('pointermove',event=>{
    if(!dragging || dragging.pointer!==event.pointerId)return;
    if(!dragging.active && Math.hypot(event.clientX-dragging.x,event.clientY-dragging.y)<4)return;
    dragging.active=true;
    dragging.row.classList.add('dragging');
    const hit=document.elementFromPoint(event.clientX,event.clientY);
    const dest=hit?.closest('.task-panel');
    const target=hit?.closest('.task-row');
    dragging.dest?.classList.remove('receiving');
    dragging.target?.classList.remove('drop-before','drop-after');
    dragging.dest=dest;
    dragging.target=target;
    if(dest!==panel)dest?.classList.add('receiving');
    if(target){
      const rect=target.getBoundingClientRect();
      dragging.after=event.clientY>=rect.top+rect.height/2;
      if(target!==dragging.row)target.classList.add(dragging.after?'drop-after':'drop-before');
    }
    const area=dest?.querySelector('.task-scroll');
    if(area){
      const r=area.getBoundingClientRect();
      if(event.clientY<r.top+24)area.scrollTop-=12;
      if(event.clientY>r.bottom-24)area.scrollTop+=12;
    }
  });
  scroll.addEventListener('pointerup',event=>{
    if(!dragging || dragging.pointer!==event.pointerId)return;
    const source=dragging;
    endDrag();
    if(source.active && source.target!==source.row && source.dest===document.elementFromPoint(event.clientX,event.clientY)?.closest('.task-panel'))
      panels.get(source.dest)?.drop(source,source.target,source.after);
  });
  scroll.addEventListener('lostpointercapture',endDrag);

  function appendTask(task) {
    const row = document.querySelector('#task-row').content.firstElementChild.cloneNode(true);
    row.dataset.taskId = task.id;
    if (task.expiresAt != null) row.dataset.expiresAt = task.expiresAt;
    const grip = row.querySelector('.task-grip');
    const box = row.querySelector('input[type=checkbox]');
    const text = row.querySelector('textarea');
    const remove = row.querySelector('.task-remove');
    const client=row.querySelector('.task-client');
    client.onclick=()=>navigate('clients',task.clientId);
    const deadline=row.querySelector('.task-deadline'), label=row.querySelector('.deadline-label');
    const more=row.querySelector('.task-more'),menu=row.querySelector('.task-options');
    const flag=row.querySelector('.task-flag'),pin=row.querySelector('.task-pin'),unpin=row.querySelector('.task-unpin');
    const tomorrow=row.querySelector('.task-tomorrow'),today=row.querySelector('.task-today');
    const picker=row.querySelector('.task-date-picker'),other=menu.querySelector('input');
    more.innerHTML=renderIcon('more');
    flag.innerHTML=renderIcon('flag');
    pin.innerHTML=unpin.innerHTML=renderIcon('pin');
    picker.innerHTML=renderIcon('calendar');
    menu.id='task-actions-'+task.id;
    more.setAttribute('aria-controls',menu.id);
    more.onclick=()=>{
      closeOptions(menu);
      menu.hidden=!menu.hidden;
      more.setAttribute('aria-expanded',String(!menu.hidden));
      if(!menu.hidden){
        today.hidden=!weekly && localDay(date)===localDay();
        tomorrow.hidden=!weekly && localDay(date)===localDay(shift(dateFor(localDay()),1));
        menu.scrollIntoView({block:'nearest'});
      }
    };
    today.onclick=()=>move(row,'daily',localDay());
    tomorrow.onclick=()=>move(row,'daily',localDay(shift(dateFor(localDay()),1)));
    picker.onclick=()=>{
      other.parentElement.hidden=false;
      other.min=localDay();
      other.focus();
      other.scrollIntoView({block:'nearest'});
      other.showPicker?.();
    };
    other.onchange=()=>{
      if(other.value && other.validity.valid)move(row,'daily',other.value);
    };
    function place(){
      if(box.checked)completed.append(row);
      else if(task.options?.pinned)list.insertBefore(row,list.querySelector(':not(.pinned).task-row'));
      else list.append(row);
    }
    function mark(action){
      closeOptions();
      enqueue(async()=>{
        task.options=await api('tasks/'+task.id+'/mark','PUT',{mark:action});
        renderDeadline(task.deadline);
        if(action==='pin'){
          const settle=measure();
          place();
          settle();
        }
        refreshExpiry();
        more.focus({preventScroll:true});
        row.scrollIntoView({block:'nearest'});
      });
    }
    flag.onclick=()=>mark('flag');
    pin.onclick=unpin.onclick=()=>mark('pin');
    deadline.innerHTML=renderIcon('clock');
    function renderDeadline(value) {
      task.deadline=value;
      label.replaceChildren();
      const high=task.options?.priority==='High', pinned=Boolean(task.options?.pinned);
      row.classList.toggle('pinned',pinned);
      pin.setAttribute('aria-pressed',String(pinned));
      pin.setAttribute('aria-label',pinned?'Unpin task':'Pin task');
      unpin.hidden=!pinned;
      flag.setAttribute('aria-pressed',String(high));
      if(value){
        const time=document.createElement('time');
        time.dateTime=value;
        label.append(time);
      }
      const details=[task.linked,high?'High Priority':task.options?.priority,task.options?.repeat].filter(Boolean).join(' · ');
      if(details)label.append((value?' · ':'')+details);
      label.hidden=!value&&!details;
      client.hidden=!task.clientId;
      deadline.title='Deadline, repeat, priority and client';
      deadline.setAttribute('aria-label',deadline.title);
    }
    renderDeadline(task.deadline);
    label.onclick=deadline.onclick=()=>{closeOptions();editDeadline(task,value=>{renderDeadline(value);refreshExpiry()})};
    grip.innerHTML = renderIcon('grip');
    grip.setAttribute('aria-label', 'Reorder ' + task.text);
    grip.addEventListener('keydown', event => {
      if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
      event.preventDefault();
      if (event.key === 'ArrowUp' && row.previousElementSibling) drop({panel,row},row.previousElementSibling,false,true);
      if (event.key === 'ArrowDown' && row.nextElementSibling) drop({panel,row},row.nextElementSibling,true,true);
    });
    box.checked = Boolean(task.done);
    box.setAttribute('aria-label', task.text);
    text.value = task.text;
    text.setAttribute('aria-label', 'Edit ' + period + ' task');
    remove.innerHTML = renderIcon('trash');
    let timer;

    function save() {
      clearTimeout(timer);
      if (flushEdit === save) flushEdit = undefined;
      const value = text.value.trim();
      if (!value) {
        text.value = task.text;
        notify('A task needs a name. Use the remove button to delete it.');
      }
      const change = { text: value || task.text, done: box.checked };
      enqueue(async () => {
        if (change.text === task.text && change.done === Boolean(task.done)) return;
        try {
          const { expiresAt } = await api('tasks/' + task.id, 'PUT', change);
          if (expiresAt == null) delete row.dataset.expiresAt;
          else row.dataset.expiresAt = expiresAt;
          const statusChanged=Boolean(task.done)!==change.done;
          Object.assign(task, change);
          if(statusChanged && box.checked===change.done){
            closeOptions();
            const settleTask=()=>{
              if(!row.isConnected||box.checked!==change.done)return;
              const settle=measure();
              place();
              refreshExpiry();
              settle();
              if(!box.checked)row.scrollIntoView({block:'nearest'});
            };
            // Persist immediately. Only the visual move waits for the checkmark.
            const finish=box.checked&&animate(row,[{opacity:1,offset:0},{opacity:.9,offset:.65},{opacity:.45}],180);
            if(finish)finish.finished.then(settleTask,settleTask);
            else settleTask();
          }
          box.setAttribute('aria-label', task.text);
          grip.setAttribute('aria-label', 'Reorder ' + task.text);
        } catch (error) {
          if (box.checked === change.done) box.checked = Boolean(task.done);
          if (text.value.trim() === change.text) text.value = task.text;
          throw error;
        } finally {
          refreshExpiry();
        }
      });
    }

    text.addEventListener('input', () => {
      clearTimeout(timer);
      flushEdit = save;
      if (text.value.trim()) timer = setTimeout(save, 450);
    });
    text.addEventListener('blur', () => {
      text.value = text.value.trim();
      save();
    });
    text.addEventListener('keydown', event => {
      if (event.isComposing) return;
      if (event.key === 'Enter' || ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's')) {
        event.preventDefault();
        text.blur();
      }
    });
    box.addEventListener('change', ()=>{
      if(box.checked){
        const pen=document.createElement('canvas').getContext('2d');
        pen.font=getComputedStyle(text).font;
        const width=Math.min(text.clientWidth,pen.measureText(text.value.split('\n')[0]).width);
        animate(text,[{backgroundSize:'0px 1px'},{backgroundSize:width+'px 1px'}],125,'strike');
      }
      save();
    });
    remove.addEventListener('click', () => {
      remove.disabled = true;
      enqueue(async () => {
        try {
          await api('tasks/' + task.id, 'DELETE');
          const settle=measure();
          row.remove();
          summary();
          settle();
          notify('Task deleted.',async()=>{
            await api('tasks/'+task.id,'POST',{});
            await show(date);
            highlight(panel.querySelector('[data-task-id="'+task.id+'"]'));
          });
        } finally {
          remove.disabled = false;
        }
      });
    });
    place();
    return row;
  }

  function show(target,keepPosition=false) {
    flush();
    panel.inert = true;
    return enqueue(async () => {
      try {
        const tasks = await api(route(target));
        if (date && input.value) drafts.set(localDay(date), input.value);
        date = target;
        input.value = drafts.get(localDay(date)) ?? '';
        drafts.delete(localDay(date));
        panel.querySelector('.task-date').textContent = weekly
          ? formatter.formatRange(date, shift(date, 6)) : formatter.format(date);
        current.hidden = +date === +currentDay();
        heading.textContent=current.hidden?title:weekly?'Week of '+formatter.format(date):date.toLocaleDateString('en-GB',{weekday:'long'});
        endDrag();
        const top=scroll.scrollTop;
        list.replaceChildren();
        completed.replaceChildren();
        if(!keepPosition)completed.hidden=true;
        for (const task of tasks) appendTask(task);
        refreshExpiry();
        scroll.scrollTop = keepPosition?top:0;
      } finally {
        panel.inert = false;
      }
    });
  }

  form.addEventListener('submit', event => {
    event.preventDefault();
    const text = input.value.trim();
    input.focus();
    if (!text || !date) return;
    input.value = '';
    enqueue(async () => {
      try {
        const row=appendTask(await api(route(date), 'POST', { text }));
        enter(row);
        summary();
        row.scrollIntoView({block:'nearest'});
      } catch (error) {
        if (!input.value) input.value = text;
        throw error;
      }
    });
  });
  previous.addEventListener('click', () => show(shift(date ?? currentDay(), -step)));
  next.addEventListener('click', () => show(shift(date ?? currentDay(), step)));
  current.addEventListener('click', () => show(currentDay()));

  async function reveal(item) {
    const target=dateFor(item.day);
    await show(target<currentDay()?currentDay():target);
    const match=list.querySelector('[data-task-id="'+item.task+'"]');
    match?.querySelector('textarea')?.focus();
    highlight(match);
  }
  return { period, reveal, async compose(){ await show(currentDay());input.focus(); }, open: () => show(current.hidden ? currentDay() : date), flush };
}
