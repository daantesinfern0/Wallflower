import { defaults, accents, options } from './preferences.js';
import { fontPairs } from './fonts.js';
import { renderIcon } from './icons.js';

const categories = [
  ['General','rows'],['Appearance','flower'],['Therapist profile','clients'],['Calendar','calendar'],
  ['Notes','notes'],['Payments','payments'],['Notifications','bell'],['Accessibility','list'],
  ['Privacy','eye'],['Security','shield'],['Backup & recovery','download'],['Storage','folder'],['About','check']
];
const shortcuts = [
  ['Ctrl+K','Search workspace'],['Ctrl+F','Search current section'],['Ctrl+N','New appointment'],
  ['Ctrl+Shift+N','New client'],['Ctrl+T','New daily task'],['Ctrl+S','Save note or task'],
  ['Ctrl+,','Settings'],['Ctrl+1–7','Switch sections in sidebar order'],['Ctrl+Shift+F','Toggle client panel'],
  ['Ctrl+L','Lock workspace'],['Ctrl+Shift+H','Hide workspace'],['Ctrl++ / − / 0','Increase, decrease or reset text size'],
  ['Esc','Close dialog or show client panel'],['F1','Keyboard shortcuts']
];
const cap = s=>s[0].toUpperCase()+s.slice(1);
const select = (key,label,names=options[key].map(cap)) =>
  `<label class="pref-row">${label}<select name="${key}">${options[key].map((v,i)=>`<option value="${v}">${names[i]}</option>`).join('')}</select></label>`;
const toggle = (key,label)=>`<label class="calendar-option"><input type="checkbox" name="${key}">${label}</label>`;
function range(key,label) {
  const [min,max,step]=options[key];
  return `<label class="pref-row">${label}<input type="range" min="${min}" max="${max}" step="${step}" name="${key}"><output data-range="${key}"></output></label>`;
}
export function setupStudio($,save) {
  const form=$('#settings-form'), nav=$('.settings-menu nav'), find=$('#settings-find');
  const root=document.documentElement;
  const prefs={...defaults};
  for (const pair of fontPairs) form.elements.font.add(new Option(pair.heading===pair.body?pair.heading:pair.heading+' + '+pair.body,pair.id));
  $('.accent-options').innerHTML=accents.map(n=>`<label><input type="radio" name="accent" value="${n}"><span class="swatch ${n}"></span>${cap(n)}</label>`).join('');
  function add(group,legend,html) {
    form.insertAdjacentHTML('beforeend',`<fieldset data-group="${group}"><legend>${legend}</legend>${html}</fieldset>`);
  }
  add('General','Workspace',select('startup','Open at startup',['Calendar','To-do lists','Notifications','Clients','Payments','Settings','Last section'])+
    select('dateStyle','Session and client dates',['18 Dec 2026','18/12/2026','12/18/2026','2026-12-18'])+
    toggle('tips','Show button tooltips'));
  add('Appearance','Layout',select('navigation','Navigation',['Visible labels','Compact'])+select('density','Spacing')+range('size','Note text size'));
  add('Notes','Editor',select('width','Writing width')+range('spacing','Line spacing')+
    toggle('selectionTools','Show formatting tools when selecting text')+
    '<p class="muted">Adjust text size in Appearance. Open Versions in the editor to review up to 20 earlier versions of each note or plan.</p>');
  add('Accessibility','Reading and navigation',range('scale','Interface text')+toggle('contrast','High contrast')+
    toggle('motion','Reduce motion')+'<button class="quiet" type="button" id="show-keys">Keyboard shortcuts</button>');
  add('About','Wallflower','<p class="brand"><span class="flower" aria-hidden="true"></span>wallflower</p><p>Version 0.1.0 · Offline desktop workspace</p><p class="muted">Typeface families are bundled under the SIL Open Font License. Licence files are included in the fonts folder.</p>');
  form.append($('#settings-status'));
  form.insertAdjacentHTML('beforeend',`<div class="type-sample"><h2>Session notes</h2><p>Taking a short walk after work made it easier to settle into the evening.</p><strong>${renderIcon('pin')} Treatment Plan</strong></div>`);
  const blocks=[...document.querySelectorAll('#settings-form > fieldset, .settings-panel > .security-settings')];
  nav.innerHTML=categories.map(([name,icon])=>`<button type="button" data-category="${name}">${renderIcon(icon)}${name}</button>`).join('');
  const keywords={Security:'clipboard capture password recovery key Windows Hello',Appearance:'font color accent typography dark warm navigation compact labels sidebar polished monochrome black white amoled light text size '+fontPairs.map(p=>p.heading+' '+p.body).join(' '),
    Calendar:'duration buffer blocked hours week',Notes:'templates versions line spacing',Accessibility:'zoom keyboard shortcuts contrast reduce motion',
    General:'date format launch startup',Storage:'disk space size files attachments resources deleted restore recycle bin',Notifications:'reminders quiet hours'};
  const entries=()=>categories.map(([name])=>{
    const labels=blocks.filter(b=>b.dataset.group===name)
      .flatMap(b=>[...b.querySelectorAll('legend,h2,label,button,option')])
      .filter(n=>!n.closest('#space-report'))
      .map(n=>n.querySelector('select') ? n.firstChild?.textContent.trim() : n.textContent.trim())
      .filter(Boolean);
    return {name,labels:[...new Set(labels)],text:[name,keywords[name],...labels].join(' ')};
  });
  function show(name,reset=true){
    if(reset){find.value='';for(const b of nav.children)b.hidden=false; $('#settings-match').textContent='';}
    for(const b of nav.children) b.setAttribute('aria-current',b.dataset.category===name?'page':'false');
    for(const b of blocks) b.hidden=b.dataset.group!==name;
    $('.type-sample').hidden=!['Notes','Appearance','Accessibility'].includes(name);
    $('#settings-title').textContent=name;
    $('#settings-status').textContent='';
    $('.settings-panel').scrollTop=0;
    nav.dispatchEvent(new Event('categorychange'));
  }
  nav.onclick=e=>{const b=e.target.closest('button');if(b)show(b.dataset.category);};
  find.oninput=()=>{
    const words=find.value.toLowerCase().trim().split(/\s+/);
    const hits=entries().filter(e=>words.every(w=>e.text.toLowerCase().includes(w)));
    for(const b of nav.children)b.hidden=!hits.some(h=>h.name===b.dataset.category);
    $('#settings-match').textContent=hits.length?'':'No matching settings';
    if(hits.length && find.value.trim())show(hits[0].name,false);
  };
  find.onkeydown=e=>{
    if(e.key==='Enter' || e.key==='ArrowDown'){
      e.preventDefault();
      nav.querySelector('button:not([hidden])')?.focus();
    }
  };
  const help=document.createElement('dialog');
  help.id='key-help';
  help.setAttribute('aria-label','Keyboard shortcuts');
  help.innerHTML='<form method="dialog"><header class="dialog-heading"><h2>Keyboard shortcuts</h2><button class="quiet">Close</button></header>'+
    shortcuts.map(([keys,label])=>`<div class="pref-row">${label}<kbd>${keys}</kbd></div>`).join('')+'</form>';
  document.body.append(help);
  $('#show-keys').onclick=()=>help.showModal();
  function paint(){
    for(const key of ['navigation','density','width','motion','contrast','tips']) root.dataset[key]=prefs[key];
    const expanded=prefs.clientPanel==='on' && $('#note-reference').hidden;
    $('#client-panel').hidden=!expanded;
    $('#toggle-client-panel').setAttribute('aria-expanded',String(expanded));
    $('#toggle-client-panel').setAttribute('aria-label',expanded?'Hide client panel':'Show client panel');
    const agenda=prefs.agenda==='on';
    $('#day-panel').hidden=!agenda;
    $('#toggle-agenda').setAttribute('aria-expanded',String(agenda));
    $('#toggle-agenda').setAttribute('aria-label',agenda?'Hide daily schedule':'Show daily schedule');
    root.style.fontSize=14*prefs.scale/100+'px';
    root.style.setProperty('--writing-size',prefs.size+'px');
    root.style.setProperty('--leading',prefs.spacing/10);
    for(const out of form.querySelectorAll('[data-range]')){
      const k=out.dataset.range;
      out.value=k==='scale'?prefs.scale+'%':k==='size'?prefs.size+' px':(prefs.spacing/10).toFixed(1);
    }
  }
  function load(raw){
    Object.assign(prefs,defaults,raw?JSON.parse(raw):{});
    for(const [key,value] of Object.entries(prefs)){
      const input=form.elements[key];
      if(!input)continue;
      if(input.type==='checkbox') input.checked=value==='on';
      else input.value=value;
    }
    $('#client-sort').value=prefs.clientOrder;
    paint();
  }
  form.addEventListener('input',({target:t})=>{
    if(!Object.hasOwn(options,t.name))return;
    prefs[t.name]=t.type==='range'?Number(t.value):t.type==='checkbox'?(t.checked?'on':'off'):t.value;
    paint();
  });
  function change(key,v){
    if(prefs[key]===v)return;
    prefs[key]=v;
    if(form.elements[key])form.elements[key].value=v;
    paint();
    save();
  }
  $('#toggle-client-panel').onclick=()=>{
    if(!$('#note-reference').hidden){
      $('#close-reference').click();
      if(prefs.clientPanel==='off')change('clientPanel','on');
    }else change('clientPanel',prefs.clientPanel==='on'?'off':'on');
  };
  document.addEventListener('keydown',event=>{
    if(event.key==='Escape'&&!event.defaultPrevented&&!$('#notes').hidden&&!document.querySelector('dialog[open]'))
      change('clientPanel','on');
  });
  $('#client-sort').addEventListener('change',event=>change('clientOrder',event.target.value));
  setupHints();
  show('Appearance');
  return {show,entries,prefs,change,load,help,paint};
}

function setupHints(){
  const hint=document.createElement('div');
  hint.popover='manual';
  hint.id='button-tip';
  hint.setAttribute('role','tooltip');
  document.body.append(hint);
  const keys={'new-appointment':'Ctrl+N','new-client':'Ctrl+Shift+N','save-note':'Ctrl+S','toggle-client-panel':'Ctrl+Shift+F'};
  let target,delay;
  function hide(){
    clearTimeout(delay);
    if(hint.matches(':popover-open'))hint.hidePopover();
    if(target?.dataset.hint){
      if(!target.title)target.title=target.dataset.hint;
      delete target.dataset.hint;
    }
    target=null;
  }
  function start(event){
    const b=event.target.closest('button');
    if(event.buttons || !b||b===target||b.disabled||!b.closest('.workspace,.app-header'))return;
    hide();
    const key=keys[b.id]||(b.closest('.rail')?'Ctrl+'+([...b.parentElement.children].indexOf(b)+1):'');
    const label=b.title||b.getAttribute('aria-label')||(key?b.textContent.trim():'');
    if(!label)return;
    target=b;
    if(b.title){b.dataset.hint=b.title;b.removeAttribute('title');}
    if(document.documentElement.dataset.tips==='off')return;
    delay=setTimeout(()=>{
      if(!b.getClientRects().length||document.querySelector('dialog[open]'))return;
      hint.textContent=label+(key?'  ·  '+key:'');
      hint.showPopover();
      const r=b.getBoundingClientRect();
      hint.style.left=Math.max(6,Math.min(innerWidth-hint.offsetWidth-6,r.left))+'px';
      hint.style.top=(r.bottom+hint.offsetHeight+12>innerHeight?r.top-hint.offsetHeight-6:r.bottom+6)+'px';
    },450);
  }
  for(const k of ['pointerover','focusin'])document.addEventListener(k,start);
  for(const k of ['pointerout','focusout'])document.addEventListener(k,e=>{
    if(target?.contains(e.target)&&!target.contains(e.relatedTarget))hide();
  });
  for(const k of ['click','pointerdown','keydown','scroll','workspace-lock','workspace-shield'])window.addEventListener(k,hide,true);
  new MutationObserver(hide).observe(document.querySelector('.workspace'),{attributes:true,attributeFilter:['hidden']});
}
