import { renderIcon } from './icons.js';
function shift(date, days) {
  const result = new Date(date);
  result.setDate(result.getDate() + days);
  return result;
}

let dragging;
function endDrag() {
  dragging?.row.classList.remove('dragging');
  dragging = undefined;
  document.querySelector('.task-panel.receiving')?.classList.remove('receiving');
  document.querySelector('.task-row.drop-before, .task-row.drop-after')?.classList.remove('drop-before', 'drop-after');
}

export function createTaskPanel(panel, { api, notify, localDay, dateFor, editDeadline,navigate }) {
  const { period } = panel.dataset;
  const weekly = period === 'weekly';
  const step = weekly ? 7 : 1;
  const unit = weekly ? 'week' : 'day';
  const title = weekly ? 'Weekly to-do list' : 'Daily to-do list';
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
  const form = panel.querySelector('form');
  const input = form.querySelector('input');
  input.setAttribute('aria-label', 'New ' + period + ' task');
  form.querySelector('button').insertAdjacentHTML('afterbegin', renderIcon('plus'));

  function enqueue(action) {
    pending = pending.then(action).catch(error => notify(error.message));
    return pending;
  }

  function flush() {
    flushEdit?.();
    return pending;
  }

  let expiryTimer;
  function refreshExpiry() {
    clearTimeout(expiryTimer);
    const now = Date.now();
    let earliest = Infinity;
    for (const row of list.querySelectorAll('[data-expires-at]')) {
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
    if (Number.isFinite(earliest)) {
      expiryTimer = setTimeout(refreshExpiry, Math.min(earliest - now, 2147483647));
    }
  }
  document.addEventListener('visibilitychange', refreshExpiry);
  window.addEventListener('focus', refreshExpiry);

  function reorder(row, before) {
    if (row === before || row.nextElementSibling === before) return;
    list.insertBefore(row, before);
    enqueue(async () => {
      const ids = Array.from(list.children, item => Number(item.dataset.taskId));
      try {
        await api(route(date), 'PUT', { ids });
      } catch (error) {
        show(date);
        throw error;
      }
    });
  }

  function receive(source, before) {
    const incomingId = Number(source.row.dataset.taskId);
    const saved = source.flush();
    flush();
    source.panel.inert = panel.inert = true;
    enqueue(async () => {
      try {
        await saved;
        const rows = Array.from(list.children);
        const index = rows.indexOf(before);
        const ids = rows.map(item => Number(item.dataset.taskId));
        ids.splice(index < 0 ? ids.length : index, 0, incomingId);
        const task = await api(route(date), 'PUT', { ids, incomingId });
        source.row.remove();
        appendTask(task, rows[index] ?? null);
        refreshExpiry();
      } finally {
        source.panel.inert = panel.inert = false;
      }
    });
  }

  function clearMarker() {
    panel.classList.remove('receiving');
    list.querySelector('.drop-before, .drop-after')?.classList.remove('drop-before', 'drop-after');
  }
  list.addEventListener('dragstart', event => {
    if (!event.target.matches('.task-grip')) return;
    const row = event.target.closest('.task-row');
    dragging = { row, panel, flush };
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('application/x-wallflower-task', row.dataset.taskId);
    event.dataTransfer.setDragImage(row, 10, 16);
    row.classList.add('dragging');
  });
  function previewDrop(event) {
    if (!dragging || !date) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    clearMarker();
    if (dragging.panel !== panel) panel.classList.add('receiving');
    const target = event.target.closest('.task-row') ??
      (event.clientY < list.firstElementChild?.getBoundingClientRect().top ? list.firstElementChild : list.lastElementChild);
    if (!target || target === dragging.row) return;
    const rect = target.getBoundingClientRect();
    target.classList.add(event.clientY < rect.top + rect.height / 2 ? 'drop-before' : 'drop-after');
  }
  panel.addEventListener('dragenter', previewDrop);
  panel.addEventListener('dragover', previewDrop);
  panel.addEventListener('dragleave', event => {
    if (!panel.contains(event.relatedTarget)) clearMarker();
  });
  panel.addEventListener('drop', event => {
    if (!dragging || !date) return;
    event.preventDefault();
    const target = list.querySelector('.drop-before, .drop-after');
    const before = target?.matches('.drop-before') ? target : target?.nextElementSibling;
    if (dragging.panel !== panel) receive(dragging, before);
    else if (target) reorder(dragging.row, before);
    endDrag();
  });
  list.addEventListener('dragend', endDrag);

  function appendTask(task, before = null) {
    const row = document.querySelector('#task-row').content.firstElementChild.cloneNode(true);
    row.dataset.taskId = task.id;
    if (task.expiresAt != null) row.dataset.expiresAt = task.expiresAt;
    const grip = row.querySelector('.task-grip');
    const box = row.querySelector('input');
    const text = row.querySelector('textarea');
    const remove = row.querySelector('.task-remove');
    const client=row.querySelector('.task-client');
    client.onclick=()=>navigate('clients',task.clientId);
    const deadline=row.querySelector('.task-deadline'), label=row.querySelector('.deadline-label');
    deadline.innerHTML=renderIcon('clock');
    function renderDeadline(value) {
      task.deadline=value;
      label.hidden=!value;
      label.textContent=value?'Due '+new Date(value).toLocaleString('en-GB',{dateStyle:'medium',timeStyle:'short'}):'';
      label.textContent=[task.linked,task.options?.priority,task.options?.repeat,label.textContent].filter(Boolean).join(' · ');
      label.hidden=!label.textContent;
      client.hidden=!task.clientId;
      deadline.title='Deadline, repeat, priority and client';
      deadline.setAttribute('aria-label',deadline.title);
    }
    renderDeadline(task.deadline);
    label.onclick=deadline.onclick=()=>editDeadline(task,renderDeadline);
    grip.innerHTML = renderIcon('grip');
    grip.setAttribute('aria-label', 'Reorder ' + task.text);
    grip.addEventListener('keydown', event => {
      if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
      event.preventDefault();
      if (event.key === 'ArrowUp' && row.previousElementSibling) reorder(row, row.previousElementSibling);
      if (event.key === 'ArrowDown' && row.nextElementSibling) reorder(row, row.nextElementSibling.nextElementSibling);
      grip.focus();
    });
    box.checked = Boolean(task.done);
    box.setAttribute('aria-label', task.text);
    text.value = task.text;
    text.setAttribute('aria-label', 'Edit ' + period + ' task');
    remove.innerHTML = renderIcon('close');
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
          Object.assign(task, change);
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
    box.addEventListener('change', save);
    remove.addEventListener('click', () => {
      remove.disabled = true;
      enqueue(async () => {
        try {
          await api('tasks/' + task.id, 'DELETE');
          row.remove();
          notify('Task deleted.',async()=>{
            await api('tasks/'+task.id,'POST',{});
            await show(date);
          });
        } finally {
          remove.disabled = false;
        }
      });
    });
    list.insertBefore(row, before);
  }

  function show(target) {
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
        endDrag();
        list.replaceChildren();
        for (const task of tasks) appendTask(task);
        refreshExpiry();
        list.scrollTop = 0;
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
        appendTask(await api(route(date), 'POST', { text }));
        list.scrollTop = list.scrollHeight;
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
    list.querySelector('[data-task-id="'+item.task+'"] textarea')?.focus();
  }
  return { period, reveal, async compose(){ await show(currentDay());input.focus(); }, open: () => show(current.hidden ? currentDay() : date), flush };
}
