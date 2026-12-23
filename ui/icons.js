export const iconFiles = {
  bell: 'notification.png',
  tasks: 'to-do-list.png',
  calendar: 'calendar.png',
  notes: 'notes.png',
  clients: 'archive.png',
  payments: 'payments.png',
  settings: 'settings.png',
  shield: 'security.png',
  lock: 'padlock.png',
  eye: 'eye.png',
  hidden: 'eye hidden.png'
};

const icons = {
  save:'<path d="M4 3h12l5 5v13H3V3zM8 3v6h8V3M7 21v-8h10v8"/>',
  versions:'<path d="M3 11a9 9 0 1 1 2 7M3 5v6h6m3-4v5l3 2"/>',
  more: '<path stroke-width="3" d="M5 12h.01M12 12h.01M19 12h.01"/>',
  flag: '<path d="M5 21V4q4-3 8 0t7 0v10q-3 3-7 0t-8 0"/>',
  trash: '<path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7"/>',
  enter: '<path d="M20 5v10H4m6-6-6 6 6 6"/>',
  sidebar: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/><path class="panel-arrow" d="m16 9-3 3 3 3"/>',
  pin: '<path d="M8 3h8l-1 7 4 4v1H5v-1l4-4zM12 15v6"/>',
  columns: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M15 4v16"/>',
  unread: '<circle cx="12" cy="12" r="5" fill="currentColor"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/>',
  chart: '<path d="M4 4v16h17M9 15V9m5 6V4m5 11v-4"/>',
  folder: '<path d="M3 6a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2ZM3 10h18"/>',
  rows: '<rect x="3" y="4" width="18" height="6" rx="2"/><rect x="3" y="14" width="18" height="6" rx="2"/>',
  cards: '<path d="M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z"/>',
  edit: '<path d="m15 5 4 4M4 16 17 3a2.8 2.8 0 0 1 4 4L8 20l-5 1Z"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  check: '<path d="M4 12l5 5L20 6" stroke-width="2.5"/>',
  grip: '<path stroke-width="3" d="M9 5h.01M15 5h.01M9 12h.01M15 12h.01M9 19h.01M15 19h.01"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/>',
  flower: '<path d="M12 9c-5-8-11 0-4 3-7 3-1 11 4 3 5 8 11 0 4-3 7-3 1-11-4-3Z"/><circle cx="12" cy="12" r="1.6"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  left: '<path d="m14 6-6 6 6 6"/>',
  right: '<path d="m10 6 6 6-6 6"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  highlight: '<path d="m4 16 4 4 3-3 2 1 7-7a2 2 0 0 0 0-3l-4-4a2 2 0 0 0-3 0l-7 7 1 2-3 3Zm4-3 4 4M3 22h18"/>',
  list: '<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4" cy="6" r="1"/><circle cx="4" cy="12" r="1"/><circle cx="4" cy="18" r="1"/>',
  numbered: '<path d="m3 5 2-1v6m-2 0h4m-4 5c0-2 4-2 4 0 0 2-4 3-4 5h4m3-13h10m-10 10h10"/>',
  undo: '<path d="M8 7 4 11l4 4m-4-4h10a5 5 0 0 1 5 5v1"/>'
};

export function renderIcon(name) {
  if (Object.hasOwn(iconFiles,name)) return '<span class="stock-icon icon-'+name+'" aria-hidden="true"></span>';
  return '<svg viewBox="0 0 24 24" aria-hidden="true">'+icons[name]+'</svg>';
}
