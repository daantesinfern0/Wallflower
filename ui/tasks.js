function shift(date, days) {
  const result = new Date(date);
  result.setDate(result.getDate() + days);
  return result;
}

export function createTaskPanel(panel, { api, notify, svg, localDay, dateFor }) {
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
  previous.innerHTML = svg('left');
  next.innerHTML = svg('right');
  previous.setAttribute('aria-label', 'Previous ' + unit);
  next.setAttribute('aria-label', 'Next ' + unit);
  current.textContent = weekly ? 'This week' : 'Today';
  const list = panel.querySelector('.task-items');
  const form = panel.querySelector('form');
  const input = form.querySelector('input');
  input.setAttribute('aria-label', 'New ' + period + ' task');
  form.querySelector('button').insertAdjacentHTML('afterbegin', svg('plus'));

  // Finish edits in order, including when the user immediately checks a task or changes dates.
  function enqueue(action) {
    pending = pending.then(action).catch(error => notify(error.message));
    return pending;
  }

  function flush() {
    flushEdit?.();
    return pending;
  }

  function appendTask(task) {
    const row = document.querySelector('#task-row').content.firstElementChild.cloneNode(true);
    const box = row.querySelector('input');
    const text = row.querySelector('textarea');
    const remove = row.querySelector('button');
    box.checked = Boolean(task.done);
    box.setAttribute('aria-label', task.text);
    text.value = task.text;
    text.setAttribute('aria-label', 'Edit ' + period + ' task');
    remove.innerHTML = svg('close');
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
          await api('tasks/' + task.id, 'PUT', change);
          Object.assign(task, change);
          box.setAttribute('aria-label', task.text);
        } catch (error) {
          if (box.checked === change.done) box.checked = Boolean(task.done);
          if (text.value.trim() === change.text) text.value = task.text;
          throw error;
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
      if (!confirm('Remove this task?')) return;
      enqueue(async () => {
        await api('tasks/' + task.id, 'DELETE');
        row.remove();
      });
    });
    list.append(row);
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
        list.replaceChildren();
        tasks.forEach(appendTask);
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

  // Follow the current day or week on return, while keeping a deliberately browsed date.
  return { open: () => show(current.hidden ? currentDay() : date), flush };
}
