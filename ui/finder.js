import { sections } from './preferences.js';
import { renderIcon } from './icons.js';

const scopes=['Clients','Appointments','Notes','Plans','Resources','Tasks','Payments','Templates','Settings','Notifications'];
const scoped={notes:'Notes',tasks:'Tasks',payments:'Payments',notifications:'Notifications'};

function ranges(text,words) {
  const lower=text.toLowerCase(), spans=[];
  for(const word of words) {
    let i=0;
    while((i=lower.indexOf(word,i))!==-1) {
      spans.push([i,i+word.length]);
      i+=word.length;
    }
  }
  return spans.sort((a,b)=>a[0]-b[0]||b[1]-a[1]);
}
function highlighted(text,words) {
  const fragment=document.createDocumentFragment();
  let cursor=0;
  for(const [a,b] of ranges(text,words)){
    if(a<cursor)continue;
    const mark=document.createElement('mark');
    mark.textContent=text.slice(a,b);
    fragment.append(text.slice(cursor,a),mark);
    cursor=b;
  }
  fragment.append(text.slice(cursor));
  return fragment;
}
function pointToText(node,words) {
  if(!node || !CSS.highlights)return;
  const walker=document.createTreeWalker(node,NodeFilter.SHOW_TEXT);
  const marks=new Highlight();
  let part,first;
  while((part=walker.nextNode()) && marks.size<500){
    for(const [a,b] of ranges(part.data,words)){
      if(b>part.length)continue;
      const range=new Range();
      range.setStart(part,a);
      range.setEnd(part,b);
      marks.add(range);
      first??=range;
    }
  }
  CSS.highlights.set('found',marks);
  if(first) {
    const delta=first.getBoundingClientRect().top-node.getBoundingClientRect().top;
    node.scrollTop+=delta-node.clientHeight/3;
  }
}

export function installFinder({$,api,studio,notify,notifications,taskPanels,current,ready,prepare,navigate,follow}) {
  const modal=document.createElement('dialog');
  modal.id='finder';
  modal.setAttribute('aria-label','Search workspace');
  modal.innerHTML=`<header class="dialog-heading">${renderIcon('search')}
    <input type="search" maxlength="150" autocomplete="off" spellcheck="false" placeholder="Search workspace" aria-label="Keywords" autofocus>
    <select aria-label="Search in"><option value="">All sections</option>${scopes.map(s=>'<option>'+s+'</option>').join('')}</select>
    <button class="icon-button" data-close-dialog aria-label="Close search">${renderIcon('close')}</button></header>
    <p class="muted" role="status"></p><div class="matches"></div>
    <footer class="dialog-footer"><button class="quiet" id="earlier">Previous</button><button class="quiet" id="later">Next</button></footer>`;
  document.body.append(modal);
  const input=modal.querySelector('input'), filter=modal.querySelector('select'), status=modal.querySelector('p');
  const results=modal.querySelector('.matches'), footer=modal.querySelector('footer');
  let ticket=0,timer,hits=[],index=0,offset=0;
  function choose(i) {
    if(!hits.length)return;
    index=(i+hits.length)%hits.length;
    for(const [n,b] of [...results.children].entries())b.setAttribute('aria-selected',String(n===index));
    input.setAttribute('aria-activedescendant',results.children[index].id);
    results.children[index].scrollIntoView({block:'nearest'});
  }
  async function jump(hit,words) {
    modal.close();
    try {
      await follow(hit);
      if(ready()&&current()==='notes'&&['Notes','Plans'].includes(hit.kind)&&!document.body.classList.contains('private'))pointToText($('#editor'),words);
    } catch(error){notify(error.message);}
  }
  function update(page=0){
    offset=page;
    const query=input.value.trim(), scope=filter.value, token=++ticket;
    const words=[...new Set(query.toLowerCase().split(/\s+/))];
    clearTimeout(timer);
    hits=[];
    input.removeAttribute('aria-activedescendant');
    results.replaceChildren();
    footer.hidden=true;
    status.textContent=query?'Searching…':'Enter keywords to search on this device.';
    if(!query)return;
    timer=setTimeout(async()=>{
      try {
        const extra=[];
        if(!scope||scope==='Settings')for(const {name,text,labels} of studio.entries()){
          if(!words.every(w=>text.toLowerCase().includes(w)))continue;
          const matches=labels.filter(label=>words.some(w=>label.toLowerCase().includes(w)));
          const snippet=(matches.length?matches:labels).slice(0,4).join(' · ');
          extra.push({kind:'Settings',title:name,snippet});
        }
        if(!scope||scope==='Notifications')for(const item of notifications.searchable()){
          if(words.every(w=>item.snippet.toLowerCase().includes(w)))extra.push(item);
        }
        const remote=scope==='Notifications'?[]:await api('search','POST',{query,scope,offset:Math.max(0,offset-extra.length)});
        if(!modal.open||token!==ticket||!ready())return;
        const combined=[...extra.slice(offset),...remote];
        hits=combined.slice(0,50).sort((a,b)=>Number(a.kind==='Notifications')-Number(b.kind==='Notifications'));
        hits.forEach((hit,i)=>{
          const b=document.createElement('button');
          b.id='match-'+i;
          b.setAttribute('role','option');
          const heading=document.createElement('strong'), detail=document.createElement('span');
          const section=document.createElement('small');
          section.textContent=hit.kind;
          heading.append(highlighted(hit.title,words));
          const pos=hit.snippet.toLowerCase().indexOf(words[0]);
          const start=Math.max(0,pos-48);
          const snippet=hit.snippet.startsWith(hit.title+' ')?hit.snippet.slice(hit.title.length+1):hit.snippet.slice(start,start+200);
          detail.append(highlighted(snippet.slice(0,200),words));
          b.append(heading,section,detail);
          b.onclick=()=>jump(hit,words);
          results.append(b);
        });
        footer.hidden=!offset&&combined.length<=50;
        $('#earlier').disabled=!offset;
        $('#later').disabled=combined.length<=50;
        status.textContent=hits.length?'Results '+(offset+1)+'–'+(offset+hits.length)+' · ↑ ↓ to select · Enter to open':'No matches. Try another word or section.';
        choose(0);
      } catch(error){if(token===ticket)status.textContent=error.message;}
    },170);
  }
  $('#earlier').onclick=()=>update(Math.max(0,offset-50));
  $('#later').onclick=()=>update(offset+50);
  input.oninput=filter.onchange=()=>update();
  modal.onclose=()=>{clearTimeout(timer);ticket++;hits=[];input.value='';results.replaceChildren();};
  input.setAttribute("role","combobox");
  input.setAttribute("aria-controls","search-list");
  input.setAttribute('aria-expanded','true');
  results.id="search-list";
  results.setAttribute("role","listbox");
  input.onkeydown=e=>{
    if(e.isComposing||!hits.length)return;
    if(e.key==='Enter'){e.preventDefault();results.children[index].click();}
    if(['ArrowDown','ArrowUp'].includes(e.key)){e.preventDefault();choose(index+(e.key==='ArrowDown'?1:-1));}
  };
  const bar=$('#global-find');
  let opening=false;
  window.addEventListener('workspace-lock',()=>{bar.value='';});
  async function open(scope=''){
    if(opening)return;
    opening=true;
    try{
      if(!await prepare()||!ready()||$('dialog[open]'))return;
      input.value=bar.value;
      bar.value='';
      filter.value=scope;
      update();
      modal.showModal();
      input.setSelectionRange(input.value.length,input.value.length);
    } catch(error){notify(error.message);}
    finally{opening=false;}
  }
  bar.onclick=bar.oncompositionend=()=>open();
  bar.oninput=e=>{if(!e.isComposing)open();};
  bar.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)open();};
  document.addEventListener('input',()=>CSS.highlights?.delete('found'));
  document.addEventListener('keydown',async e=>{
    if(e.isComposing||e.altKey||e.defaultPrevented||!ready()||$('dialog[open]'))return;
    if(e.key==='Escape')CSS.highlights?.delete('found');
    if(e.key==='F1'){e.preventDefault();studio.help.showModal();return;}
    if(!e.ctrlKey)return;
    const key=e.key.toLowerCase(),view=current();
    if(!['k','f','n','t',',','+','=','-','0'].includes(key)&&!/^[1-7]$/.test(key))return;
    e.preventDefault();
    if(e.repeat)return;
    if(key==='k')return open();
    if(key==='f'){
      if(e.shiftKey){if(view==='notes')$('#toggle-client-panel').click();return;}
      const field={calendar:'#search',clients:'#client-search',settings:'#settings-find'}[view];
      if(field){$(field).focus();$(field).select();return;}
      return open(view==='notes'&&!$('#pinned-plan').hidden&&$('#pinned-plan').getAttribute('aria-pressed')==='true'?'Plans':scoped[view]);
    }
    if(key==='n'){
      const target=e.shiftKey?'clients':'calendar';
      await navigate(target);
      if(current()===target)$(e.shiftKey?'#new-client':'#new-appointment').click();
      return;
    }
    if(key==='t'){
      await navigate('tasks');
      if(current()==='tasks')await taskPanels[0].compose();
      return;
    }
    if(key===',')return navigate('settings');
    if(/^[1-7]$/.test(key))return navigate(sections[Number(key)-1]);
    const scale=key==='0'?100:studio.prefs.scale+(key==='-'?-5:5);
    studio.change('scale',Math.min(150,Math.max(85,scale)));
  });
}
