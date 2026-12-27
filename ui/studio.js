import { defaults, accents, options, sections, accentDefaults, accentKey } from './preferences.js';
import { fontPairs, defaultFont } from './fonts.js';
import { renderIcon } from './icons.js';
import {animate,enter,stopMotion} from './motion.js';

const categories = [
  ['Quick settings','cards'],['General','rows','Workspace'],['Appearance','flower'],['Therapist profile','clients'],
  ['Accessibility','list'],['Keyboard shortcuts','enter'],['Calendar','calendar','Daily work'],['Notes','notes'],
  ['Payments','payments'],['Notifications','bell'],['Privacy','eye','Privacy & data'],['Security','shield'],
  ['Backup & recovery','download'],['Storage','folder'],['About','check','Application']
];
const shortcuts = {
  'Workspace':[
    ['Ctrl+K','Search workspace'],['Ctrl+F','Search the current section'],['Ctrl+,','Open Settings'],
    ['F1','Show keyboard shortcuts'],['Ctrl+L','Lock workspace'],['Ctrl+Shift+H','Hide or reveal workspace'],
    ['Ctrl++ or Ctrl+=','Increase interface text size'],['Ctrl+-','Decrease interface text size'],['Ctrl+0','Reset interface text size']
  ],
  'Go to':sections.map((name,i)=>['Ctrl+'+(i+1),name[0].toUpperCase()+name.slice(1)]),
  'Calendar and clients':[
    ['Ctrl+N','New appointment'],['Ctrl+Shift+N','New client'],['↑ / ↓','Move between clients in the list'],
    ['Shift + drag','Move or resize in one-minute steps in Week view'],['Esc','Cancel an appointment drag'],
    ['Tab','Enter the completed tasks preview from a day'],['Esc','Close the task preview']
  ],
  'Notes and treatment plans':[
    ['Ctrl+S','Save note or treatment plan'],['Ctrl+Shift+F','Toggle the client panel'],['Esc','Dismiss note tools or show the client panel'],
    ['Ctrl+B','Toggle bold'],['Ctrl+Z','Undo'],['Ctrl+Y or Ctrl+Shift+Z','Redo']
  ],
  'Tasks':[['Ctrl+T','New daily task'],['Enter or Ctrl+S','Save the task being edited'],['↑ / ↓','Reorder a task with its drag handle focused']],
  'Search and dialogs':[['↑ / ↓','Move through search results'],['Enter','Open the selected result'],['Esc','Dismiss a menu or dialog, or clear search highlights'],
    ['Enter','Save the default session fee in Payments settings']]
};
function shortcutList(){
  return Object.entries(shortcuts).map(([title,items])=>`<section class="keys-group"><h3>${title}</h3>${items.map(([keys,label])=>
    `<div class="key-row"><span>${label}</span><kbd>${keys}</kbd></div>`).join('')}</section>`).join('');
}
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
  add('About','Wallflower','<p class="brand"><span class="flower" aria-hidden="true"></span>wallflower</p><p>Version 0.1.0 · Offline desktop workspace</p><button type="button" class="quiet" id="replay-tour">Take a tour</button><p class="muted">Typeface families are bundled under the SIL Open Font License. Licence files are included in the fonts folder.</p>');
  const quick=$('#quick-settings'), results=$('#settings-results'), protection=$('#protection-form');
  const reset=$('#reset-appearance'), sample=document.createElement('div');
  const paper=document.createElement('div');
  paper.className='journal-texture';
  paper.innerHTML=range('texture','Paper texture');
  form.querySelector('.theme-options').after(paper);
  sample.className='type-sample';
  sample.innerHTML='<h2>Session notes</h2><p>Review progress and next steps.</p>';
  form.append(sample);
  const keyboard=document.createElement('section');
  keyboard.dataset.group='Keyboard shortcuts';
  keyboard.innerHTML='<p class="muted">Press F1 in the workspace to open this list.</p>'+shortcutList();
  quick.after(keyboard);
  const blocks=[quick,keyboard,...document.querySelectorAll('#settings-form > fieldset, .settings-panel > .security-settings')];
  nav.innerHTML=categories.map(([name,icon,group])=>
    (group?'<h3>'+group+'</h3>':'')+`<button type="button" data-category="${name}">${renderIcon(icon)}${name}</button>`).join('');
  const appearance={theme:root.dataset.theme,accent:root.dataset.accent,font:defaultFont,
    navigation:defaults.navigation,density:defaults.density,size:defaults.size,texture:defaults.texture};
  const singleResets=new Map();
  function restore(keys){
    if(keys.includes('theme')&&keys.includes('accent'))Object.assign(prefs,accentDefaults);
    for(const key of keys){
      if(key==='accent')prefs[accentKey(form.elements.theme.value)]=defaults[accentKey(form.elements.theme.value)];
      else form.elements[key].value=appearance[key];
      if(Object.hasOwn(defaults,key))prefs[key]=appearance[key];
    }
    form.elements.accent.value=prefs[accentKey(form.elements.theme.value)];
    paint();
    save();
  }
  for(const key of Object.keys(appearance)){
    const input=form.querySelector('[name="'+key+'"]'), button=document.createElement('button');
    const row=input.closest('.pref-row');
    const label=row?row.firstChild.textContent:input.closest('fieldset').querySelector('legend').textContent;
    button.type='button';
    button.className='setting-reset quiet compact';
    button.textContent='Reset';
    button.setAttribute('aria-label','Reset '+label);
    button.onclick=()=>restore([key]);
    if(row)row.after(button);
    else input.closest('fieldset').querySelector('legend').append(button);
    singleResets.set(key,button);
  }
  reset.onclick=()=>restore(Object.keys(appearance));
  const quickFields=[...quick.querySelectorAll('[data-quick]')];
  for(const field of quickFields){
    const key=field.dataset.quick;
    if(key==='theme')for(const radio of form.elements.theme)field.add(new Option(radio.parentElement.textContent.trim(),radio.value));
    if(key==='idle')for(const o of protection.elements.idle.options)field.add(o.cloneNode(true));
    field.onchange=()=>{
      if(key==='idle'){
        protection.elements.idle.value=field.value;
        protection.dispatchEvent(new Event('change',{bubbles:true}));
      }else if(key==='theme'){
        form.elements.theme.value=field.value;
        form.elements.accent.value=prefs[accentKey(field.value)];
        save();
      }else{
        const source=form.elements[key];
        source.checked=field.checked;
        source.dispatchEvent(new Event('change',{bubbles:true}));
      }
      sync();
    };
  }
  function sync(){
    paper.hidden=form.elements.theme.value!=='warm';
    for(const field of quickFields){
      const key=field.dataset.quick;
      const source=key==='idle'?protection.elements.idle:form.elements[key];
      if(field.type==='checkbox')field.checked=source.checked;
      else field.value=source.value;
      field.disabled=key==='idle'?protection.inert:!!source.disabled;
    }
    const mono=form.elements.theme.value==='mono';
    for(const radio of form.elements.accent)radio.disabled=mono;
    $('#quick-look').textContent=(mono?'Monochrome':cap(form.elements.accent.value||appearance.accent))+' · '+form.elements.navigation.selectedOptions[0].text;
    for(const [key,b] of singleResets){
      const initial=key==='accent'?defaults[accentKey(form.elements.theme.value)]:appearance[key];
      b.hidden=form.elements[key].value===String(initial)||(mono&&key==='accent')||(paper.hidden&&key==='texture');
    }
    const customAccent=Object.keys(accentDefaults).some(key=>prefs[key]!==defaults[key]);
    reset.hidden=$('#settings-title').textContent!=='Appearance'||(!customAccent&&[...singleResets.values()].every(b=>b.hidden));
  }
  protection.addEventListener('protection-render',sync);
  quick.onclick=e=>{
    const b=e.target.closest('[data-open]');
    if(b)show(b.dataset.open);
  };
  const aliases={
    idle:'auto lock timeout inactivity',clipboard:'clipboard copy',scale:'zoom',theme:'dark warm journal polished monochrome black white amoled light system lagoon blue hour',
    texture:'journal grain honey vellum intensity',
    navigation:'sidebar labels compact',font:'typography typeface',startup:'launch',dateStyle:'date format',
    calendarTasks:'completed tasks',privacy:'privacy mode',capture:'screenshots',quiet:'quiet hours',
    'hours':'duration buffer blocked hours week','bin-days':'recycle bin deleted trash retention',
    'space-refresh':'disk space storage usage attachments files resources','manage-notes':'default templates',
    'show-keys':'keyboard shortcuts',size:'writing font size',spacing:'line height',accent:'colour color'
  };
  function index(){
    const records=[];
    for(const block of blocks){
      const name=block.dataset.group;
      if(block===quick)continue;
      for(const node of block.querySelectorAll('legend,h2,.key-row,label,button,select,input,summary')){
        if(node.closest('#space-report,.setting-reset,.journal-texture[hidden]')||node.hidden||node.closest('.native-control[hidden]'))continue;
        if(node.matches('input,select')&&node.closest('label'))continue;
        const control=node.querySelector('input,select')||node;
        const key=control.name||control.id;
        const label=node.matches('.key-row')?node.firstChild.textContent+' · '+node.lastChild.textContent:
          [...node.childNodes].filter(n=>n.nodeType===3).map(n=>n.textContent).join(' ').trim()||node.getAttribute('aria-label');
        if(!label)continue;
        const extra=control.options?[...control.options].map(o=>o.text).join(' '):'';
        const words=[label,aliases[key],extra,node.matches('.key-row')?node.closest('section').querySelector('h3').textContent:''].join(' ').toLowerCase();
        records.push({name,label,node,words});
      }
    }
    return records;
  }
  const entries=()=>{
    const records=index();
    return categories.map(([name])=>{
      const rows=records.filter(r=>r.name===name);
      return {name,labels:[...new Set(rows.map(r=>r.label))],text:[name,...rows.map(r=>r.words)].join(' ')};
    });
  };
  function show(name){
    find.value='';
    nav.hidden=false;
    results.hidden=true;
    results.replaceChildren();
    $('#settings-match').textContent='';
    for(const b of nav.querySelectorAll('button'))b.setAttribute('aria-current',b.dataset.category===name?'page':'false');
    for(const b of blocks)b.hidden=b.dataset.group!==name;
    sample.hidden=!['Notes','Appearance','Accessibility'].includes(name);
    if(name==='Appearance')form.elements.font.closest('.font-choice').after(sample);
    else form.append(sample);
    $('#settings-title').textContent=name;
    $('#settings-status').textContent='';
    $('.settings-panel').scrollTop=0;
    $('.settings-panel .setting-match')?.classList.remove('setting-match');
    sync();
    nav.dispatchEvent(new Event('categorychange'));
    if(!$('#settings').hidden)enter(form);
  }
  nav.onclick=e=>{const b=e.target.closest('button');if(b)show(b.dataset.category);};
  find.oninput=()=>{
    const query=find.value.toLowerCase().trim().replace(/\s*\+\s*/g,'+');
    nav.hidden=!!query;
    results.hidden=!query;
    results.replaceChildren();
    $('#settings-match').textContent='';
    if(!query)return;
    const terms=query.split(/\s+/);
    const match=text=>terms.every(w=>text.toLowerCase().includes(w));
    const rank=r=>r.label.toLowerCase()===query?0:r.label.toLowerCase().includes(query)?1:match(r.words)?2:3;
    const rows=index().filter(r=>match(r.name+' '+r.words)&&!match(r.name)).sort((a,b)=>rank(a)-rank(b));
    for(const [name] of categories)if(match(name))rows.unshift({name,label:name});
    const seen=new Set();
    for(const {name,label,node} of rows){
      if(seen.has(name+label))continue;
      seen.add(name+label);
      const b=document.createElement('button');
      b.textContent=label;
      if(name!==label){
        const sub=document.createElement('small');
        sub.textContent=name;
        b.append(sub);
      }
      b.onclick=()=>{
        show(name);
        const target=node||blocks.find(block=>block.dataset.group===name);
        const details=target.closest('details');
        if(details)details.open=true;
        const visible=target.getClientRects().length?target:target.closest('[data-group]');
        visible.classList.add('setting-match');
        const focus=visible.querySelector('select,input:enabled,button:enabled')||visible;
        if(focus.tabIndex<0)focus.tabIndex=-1;
        focus.focus({preventScroll:true});
        visible.scrollIntoView({block:'nearest'});
      };
      results.append(b);
    }
    $('#settings-match').textContent=seen.size?'':'No matching settings';
  };
  find.onkeydown=e=>{
    if(e.key==='Escape'){find.value='';find.oninput();e.preventDefault();}
    if(e.key==='Enter'||e.key==='ArrowDown'){
      e.preventDefault();
      const b=(results.hidden?nav:results).querySelector('button');
      if(e.key==='Enter')b?.click();else b?.focus();
    }
  };
  for(const list of [nav,results])list.onkeydown=e=>{
    if(!['ArrowUp','ArrowDown'].includes(e.key))return;
    e.preventDefault();
    const buttons=[...list.querySelectorAll('button')];
    const next=buttons.indexOf(e.target)+(e.key==='ArrowUp'?-1:1);
    (next<0?find:buttons[next])?.focus();
  };
  const help=document.createElement('dialog');
  help.id='key-help';
  help.setAttribute('aria-label','Keyboard shortcuts');
  help.innerHTML='<form method="dialog"><header class="dialog-heading"><h2>Keyboard shortcuts</h2><button class="quiet">Close</button></header>'+
    shortcutList()+'</form>';
  document.body.append(help);
  $('#show-keys').onclick=()=>show('Keyboard shortcuts');
  function paint(){
    sync();
    for(const key of ['navigation','density','width','motion','contrast','tips']) root.dataset[key]=prefs[key];
    if(prefs.motion==='on')stopMotion();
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
    root.style.setProperty('--journal-grain',prefs.texture+'%');
    for(const out of form.querySelectorAll('[data-range]')){
      const k=out.dataset.range;
      out.value=k==='size'?prefs.size+' px':k==='spacing'?(prefs.spacing/10).toFixed(1):prefs[k]+'%';
    }
  }
  function load(raw,texture=defaults.texture,motion=defaults.motion){
    Object.assign(prefs,defaults,{texture,motion},raw?JSON.parse(raw):{});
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
    if(key==='agenda'&&v==='off')animate($('.calendar-panel'),[{clipPath:'inset(0 12% 0 0)'},{clipPath:'inset(0)'}],170);
    if(key==='clientPanel'&&v==='off')animate($('.editor-panel'),[{clipPath:'inset(0 0 0 9%)'},{clipPath:'inset(0)'}],170);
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
  show('Quick settings');
  return {show,entries,prefs,change,load,help,paint,sync};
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
