import {cleanNote} from './editor.js';

export function setupDesk({$,api,studio,current,getData,sessionDate,planRoute,insert,notify}) {
  const editor=$('#editor'),ref=$('#note-reference'),select=$('#reference-select'),content=$('#reference-content');
  const query=$('#history-query'),float=$('#selection-tools'),start=$('#draft-start');
  const compare=$('#compare-note'),planButton=$('#reference-plan');
  let request=0,search=0,clientId,searchText,blank=false;
  const client=()=>current().plan??current().s?.patient_id;
  const locked=()=>!current().plan && current().s?.visit.finalized;
  function references(){
    const {s,plan}=current();
    return getData().appointments.filter(a=>a.patient_id===client() && a.note_updated && (plan || a.id!==s?.id))
      .sort((a,b)=>(b.day+b.start).localeCompare(a.day+a.start));
  }
  function previous(list){
    const {s,plan}=current();
    return list.find(a=>plan || a.day+a.start<s.day+s.start);
  }
  function close(){
    request++;
    ref.hidden=true;
    select.replaceChildren();
    content.replaceChildren();
    compare.setAttribute('aria-expanded','false');
    planButton.setAttribute('aria-pressed','false');
    studio.paint();
  }
  async function read(){
    const token=++request,id=client(),value=select.value,plan=value==='plan';
    planButton.setAttribute('aria-pressed',String(plan));
    content.textContent='Loading…';
    try{
      if(!plan && !references().some(a=>String(a.id)===value))throw new Error('This session is unavailable.');
      const note=await api(plan?planRoute(id):'notes/'+value);
      if(token!==request || id!==client())return;
      content.innerHTML=cleanNote(note?.html||'',plan);
      for(const field of content.querySelectorAll('input'))field.disabled=true;
      if(!content.textContent.trim()&&!content.children.length)
        content.textContent=plan?'No treatment plan saved yet.':'This note is empty.';
      content.scrollTop=0;
    }catch(error){if(token===request)content.textContent=error.message;}
  }
  function show(plan=false){
    const list=references();
    select.replaceChildren(...list.map(a=>new Option(sessionDate(a)+(a.cancelled?' · Removed':''),a.id)));
    if(!current().plan)select.add(new Option('Treatment Plan','plan'));
    if(!select.length)return;
    select.value=plan?'plan':String((previous(list)??list[0])?.id??'plan');
    ref.hidden=false;
    compare.setAttribute('aria-expanded','true');
    studio.paint();
    read();
  }
  compare.onclick=()=>ref.hidden?show():close();
  planButton.onclick=()=>!ref.hidden && select.value==='plan'?close():show(true);
  select.onchange=read;
  $('#close-reference').onclick=()=>{close();compare.focus();};
  $('#start-previous').onclick=()=>show();
  $('#blank-note').onclick=()=>{blank=true;start.hidden=true;editor.focus();};

  function filter(){
    const word=query.value.trim().toLowerCase();
    const rows=$('#note-history').querySelectorAll('[data-note]');
    let visible=0;
    for(const row of rows){
      const body=searchText?.get(row.dataset.note)??'';
      row.hidden=!!word && !row.textContent.toLowerCase().includes(word) && !body.includes(word);
      if(!row.hidden)visible++;
    }
    $('#history-empty').hidden=!word || !!visible;
  }
  function hideSearch(){
    search++;
    searchText=null;
    query.value='';
    query.hidden=true;
    $('#history-toggle').setAttribute('aria-expanded','false');
    filter();
  }
  $('#history-toggle').onclick=async()=>{
    if(!query.hidden)return hideSearch();
    const token=++search,id=client();
    query.hidden=false;
    $('#history-toggle').setAttribute('aria-expanded','true');
    query.focus();
    $('#history-empty').textContent='Searching…';
    try{
      const {notes}=await api('preparation','POST',{clientId:id});
      if(token!==search || id!==client())return;
      const div=document.createElement('div');
      searchText=new Map(notes.map(row=>{
        div.innerHTML=cleanNote(row.html);
        return [String(row.appointment_id),div.textContent.toLowerCase()];
      }));
      $('#history-empty').textContent='No matching notes';
      history();
    }catch(error){
      if(token===search){
        $('#history-empty').textContent='Full notes unavailable. Searching titles only.';
        notify(error.message);
      }
    }
  };
  query.oninput=filter;
  function history(){
    if(clientId!==client()){clientId=client();hideSearch();}
    $('#history-toggle').disabled=!clientId;
    if(searchText && !current().plan)searchText.set(String(current().s?.id),editor.textContent.toLowerCase());
    filter();
  }
  function draft(){
    start.hidden=blank || !!current().plan || !!locked() || !!editor.textContent.trim();
  }
  function render(){
    const {s,plan}=current();
    $('#template-toggle').hidden=planButton.hidden=!!plan || !!locked();
    $('.editor-toolbar').hidden=!!locked();
    compare.disabled=!!plan && !references().length;
    $('#start-previous').hidden=!s || !previous(references());
    editor.setAttribute('aria-label',plan?'Treatment plan':'Session note');
    draft();
  }
  const menus=[$('#note-actions'),$('#note-templates')];
  const hide=node=>{if(node.matches(':popover-open'))node.hidePopover();};
  function reset(){
    if(!ref.hidden)close();
    menus.forEach(hide);
    hide(float);
    hideSearch();
    blank=false;
  }

  function position(node,rect,above=false){
    const {offsetWidth:w,offsetHeight:h}=node;
    const top=(above || rect.bottom+h+8>innerHeight) && rect.top>=h+8 ? rect.top-h-6 : rect.bottom+6;
    node.style.top=Math.max(4,Math.min(top,innerHeight-h-4))+'px';
    node.style.left=Math.max(4,Math.min(above?rect.left+(rect.width-w)/2:rect.right-w,innerWidth-w-4))+'px';
  }
  for(const menu of menus){
    menu.addEventListener('beforetoggle',e=>{
      if(e.newState!=='open')return;
      hide(float);
      if(menu.id==='note-templates'){
        $('#saved-templates').replaceChildren(...getData().schedule.templates.map(t=>{
          const button=document.createElement('button');
          button.textContent=t.name;
          button.onclick=()=>{if(!locked()&&!current().plan)insert(t.name);};
          return button;
        }));
      }
    });
    menu.ontoggle=e=>{
      if(e.newState==='open')position(menu,(e.source??document.activeElement).getBoundingClientRect());
    };
    menu.addEventListener('click',event=>{if(event.target.closest('button'))hide(menu);},true);
  }
  function selection(){
    const sel=getSelection();
    if(studio.prefs.selectionTools!=='on' || $('#notes').hidden || !editor.getClientRects().length || locked() || !sel.rangeCount || sel.isCollapsed ||
       !editor.contains(sel.anchorNode)||!editor.contains(sel.focusNode)||$('dialog[open]')||
       menus.some(m=>m.matches(':popover-open')))return hide(float);
    const rect=sel.getRangeAt(0).getBoundingClientRect(),bounds=editor.getBoundingClientRect();
    if(rect.top<bounds.top || rect.bottom>bounds.bottom)return hide(float);
    if(!float.matches(':popover-open'))float.showPopover();
    position(float,rect,true);
  }
  document.addEventListener('selectionchange',selection);
  document.addEventListener('beforetoggle',e=>{
    if(e.target!==float && e.newState==='open')hide(float);
  },true);
  editor.addEventListener('scroll',()=>hide(float));
  window.addEventListener('resize',()=>{hide(float);menus.forEach(hide);});
  document.addEventListener('pointerdown',e=>{if(!float.contains(e.target))hide(float);},true);
  document.addEventListener('keydown',e=>{
    if(e.key!=='Escape'||$('#notes').hidden||$('dialog[open]'))return;
    const menu=menus.find(m=>m.matches(':popover-open'));
    if(menu)hide(menu);
    else if(float.matches(':popover-open'))hide(float);
    else if(!ref.hidden)close();
    else if(!query.hidden)hideSearch();
    else return;
    e.preventDefault();
  },true);
  return {reset,render,history,draft};
}
