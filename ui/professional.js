import { minutes } from './schedule.js';
import { money, received } from './money.js';
import { localDay,shiftMonth } from './payment-report.js';
import { cleanNote } from './editor.js';

export function professionalUI({$,api,escape:e,notify,submitDialog,showFormError,getData,current,flushNote,reloadData,navigate,reopen,insert,practice,clients,payments}) {
  const modal=$('#pro-dialog'),form=$('#pro-form'),content=$('#pro-content');
  const settings=()=>getData().schedule;
  const safe=fn=>async(...args)=>{try {await fn(...args);}catch(error){if(modal.open) showFormError(form,error.message);else notify(error.message);}};
  function dialog(title,body,action,label='Save') {
    showFormError(form);
    $('#pro-title').textContent=title;
    content.innerHTML=body;
    $('#pro-save').hidden=!action;
    $('#pro-save').textContent=label;
    form.onsubmit=event=>{
      event.preventDefault();
      if (action) submitDialog(form,async()=>{
        await action(Object.fromEntries(new FormData(form)));
        modal.close();
      });
    };
    if (!modal.open) modal.showModal();
  }
  modal.onclose=()=>{if (!modal.open) {content.replaceChildren();content.oninput=null;form.onsubmit=null;}};
  async function prefs(changes) {
    getData().schedule=await api('schedule','PUT',{...settings(),...changes});
    notify('Preferences saved.');
  }
  $('#hours').onclick=()=>{
    const s=settings();
    dialog('Working hours and scheduling',`<div class="form-row">
      <label>Start of day<input type="time" name="from" value="${e(s.from)}" required></label>
      <label>End of day<input type="time" name="to" value="${e(s.to)}" required></label>
      <label>Default duration (minutes)<input name="duration" type="number" min="1" max="720" value="${s.duration}" required></label>
      <label>Minimum gap (minutes)<input name="buffer" type="number" min="0" max="180" value="${s.buffer}" required></label>
      <label>Start week on<select name="first"><option value="1">Monday</option><option value="0">Sunday</option></select></label>
      <label>Display times<select name="clock"><option value="24">24-hour</option><option value="12">12-hour</option></select></label>
      </div><label>Blocked dates · one per line<textarea name="blocked" rows="4" placeholder="YYYY-MM-DD">${e(s.blocked)}</textarea></label>
      <p class="muted">Working hours guide availability. Blocked dates and minimum gaps apply to new and moved bookings. Existing bookings stay in place.</p>`,
      values=>prefs({...values,...Object.fromEntries(['duration','buffer','first','clock'].map(k=>[k,+values[k]]))}));
    form.elements.first.value=s.first;
    form.elements.clock.value=s.clock;
  };
  function templates(use,index) {
    const {templates,preferred}=settings();
    const names=['','SOAP','DAP',...templates.map(t=>t.name)];
    dialog('Note templates',`<label>Default for new notes<select name="preferred">${names.map(name=>'<option value="'+e(name)+'">'+e(name||'Free-form')+'</option>').join('')}</select></label>
      <button class="quiet" id="create-pattern" type="button">New template</button>
      ${templates.map((t,i)=>`<div class="pro-line"><strong>${e(t.name)}</strong><button type="button" class="quiet" data-pattern="${i}">Edit</button>
      ${use?'<button type="button" class="primary" data-use="'+i+'">Insert</button>':''}</div>`).join('')}`,
      v=>prefs({preferred:v.preferred}),'Save default');
    form.elements.preferred.value=preferred;
    function edit(index) {
      const t=templates[index];
      dialog(t?'Edit template':'New template',`<label>Name<input required name="title" maxlength="80" value="${e(t?.name)}"></label>
        <label>Template text<textarea name="body" rows="10" required maxlength="10000" placeholder="Start a heading with # ">${e(t?.body)}</textarea></label>
        ${t?'<button type="button" class="danger" id="delete-pattern">Delete template</button>':''}`,async v=>{
        const name=v.title.trim();
        if (name!==t?.name && names.some(x=>x.toLowerCase()===name.toLowerCase())) throw new Error('Choose a unique name.');
        const next=templates.slice();
        next[index]={name,body:v.body};
        await prefs({templates:next,preferred:t?.name===preferred?name:preferred});
      });
      if (t) $('#delete-pattern').onclick=safe(async()=>{
        if (!confirm('Delete this template? Saved notes stay unchanged.')) return;
        await prefs({templates:templates.filter(x=>x!==t),preferred:t.name===preferred?'':preferred});
        modal.close();
      });
    }
    if(index!==undefined&&templates[index])return edit(index);
    $('#create-pattern').onclick=()=>edit(templates.length);
    for(const b of content.querySelectorAll('[data-pattern]')) b.onclick=()=>edit(+b.dataset.pattern);
    for(const b of content.querySelectorAll('[data-use]')) b.onclick=()=>{modal.close();insert(templates[b.dataset.use].name);};
  }
  $('#custom-note').onclick=()=>templates(true);
  $('#manage-notes').onclick=()=>templates(false);
  function focus(value) {
    $('#notes').classList.toggle('writing',value);
    $('#focus-mode').setAttribute('aria-pressed',String(value));
  }
  $('#focus-mode').onclick=()=>focus(!$('#notes').classList.contains('writing'));
  document.addEventListener('keydown',event=>{if(event.key==='Escape'&&!document.querySelector('dialog[open]')) focus(false);});
  function status(s) {return s?.visit?.amended?.length?'Amended':s?.visit?.finalized?'Finalized':'Draft';}
  const date=value=>new Date(value).toLocaleString();
  const client=id=>getData().patients.find(c=>c.id===id);
  const sessions=id=>getData().appointments.filter(a=>a.patient_id===id);
  const running=()=>getData().appointments.find(a=>a.id===getData().timer);
  function timer() {
    const s=running(),el=$('#elapsed');
    const back=$('#return-session');
    back.hidden=!s||(!$('#notes').hidden&&current().s===s&&!current().plan);
    if (!s) {el.textContent='';el.classList.remove('ending');return;}
    const total=minutes(s.end)-minutes(s.start);
    const seconds=Math.max(0,Math.floor((Date.now()-Date.parse(s.visit.started))/1000));
    el.textContent=Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0')+' / '+total+':00';
    el.classList.toggle('ending',seconds>=(total-5)*60);
    back.textContent='Return to session · '+el.textContent;
  }
  $('#return-session').onclick=()=>navigate('notes',running()?.id);
  setInterval(()=>{if (!$('.workspace').hidden) timer();},1000);
  for (const button of document.querySelectorAll('.task-history')) button.onclick=safe(()=>completed(button.closest('[data-period]').dataset.period));
  async function completed(period,id){
    const rows=await api('tasks/history/'+period);
    dialog('Completed '+period+' tasks',rows.map(row=>'<div class="pro-line"><strong>'+e(row.completed_on||'Undated')+'</strong><span>'+e(row.text)+'</span></div>').join('')||'No completed tasks yet.');
    const target=content.children[rows.findIndex(row=>row.id===id)];
    if(target){target.classList.add('found-task');target.scrollIntoView({block:'center'});}
  }
  function render() {
    const {s,plan}=current();
    const locked=!!s?.visit.finalized&&!plan;
    $('#editor').contentEditable=String(!locked);
    $('#save-note').hidden=locked;
    $('#sign-note').hidden=!!plan;
    $('#sign-note').textContent=locked?'Amend':'Finalize';
    $('#document-state').textContent=plan?'Plan':status(s);
    $('#document-state').title=locked?'Finalized '+date(s.visit.finalized):'';
    $('#custom-note').hidden=!!plan||locked||!s;
    for (const b of document.querySelectorAll('[data-format],[data-template]')) b.disabled=locked||(!s&&!plan);
    $('#session-toggle').hidden=!running()&&(!s||s.cancelled||!!plan);
    $('#session-toggle').textContent=running()?(running()===s&&!plan?'End session':'Return to session'):'Start session';
    timer();
  }
  $('#sign-note').onclick=safe(async()=>{
    if (!await flushNote()) return;
    const {s}=current(),locked=s.visit.finalized;
    if (!s.note_updated) return notify('Write and save your note first.');
    dialog(locked?'Add dated amendment':'Finalize note?',locked?
      '<p>The original note stays unchanged. Your amendment will be dated and appended.</p><label>Amendment<textarea name="text" rows="6" maxlength="10000" required></textarea></label>':
      '<p>This permanently makes the note read-only. Future corrections must be recorded as dated amendments.</p>',async v=>{
      await api('session','POST',{id:s.id,action:locked?'amend':'finalize',text:v.text,updated:s.note_updated});
      await reopen(s.id);
    },locked?'Append amendment':'Finalize');
  });
  async function toggle() {
    if (!await flushNote()) return;
    const {s,plan}=current(),active=running();
    if (active && (active!==s||plan)) return navigate('notes',active.id);
    s.visit=await api('session','POST',{id:s.id,action:active?'end':'start'});
    getData().timer=active?null:s.id;
    render();
    if (active) {
      dialog('Session ended',`<p>${s.note_updated?'Note saved':'No note recorded yet'}. Review follow-ups or record a payment.</p><div class="pro-actions">
        <button type="button" class="quiet" id="follow">Add follow-up</button>
        <button type="button" class="quiet sensitive" id="review-payment">Review payment</button></div>`);
      $('#review-payment').onclick=async()=>{modal.close();await navigate('clients',s.patient_id);clients.reviewBill(s.id);};
      $('#follow').onclick=()=>dialog('Follow-up task','<label>Task<input name="text" required maxlength="500"></label>',async v=>{
        const task=await api('tasks/daily/'+localDay(),'POST',{text:v.text});
        await api('tasks/'+task.id+'/deadline','PUT',{client:s.patient_id,repeat:'',priority:'',deadline:null});
        await reloadData();notify('Follow-up added to daily tasks.');
      });
    } else notify('Session started. Reminders are muted.');
  }
  $('#session-toggle').onclick=safe(toggle);
  function noteLink(s) {return `<button type="button" class="quiet" data-open-note="${s.id}">${e(s.day+' · '+s.title+' · '+status(s))}</button>`;}
  content.onclick=event=>{
    const id=event.target.closest('[data-open-note]')?.dataset.openNote;
    if (id) {modal.close();navigate('notes',Number(id));}
  };
  async function history(search) {
    if (!await flushNote()) return;
    const {s,plan}=current(),id=plan||s.patient_id;
    const info=await api('preparation','POST',{clientId:id});
    const notes=info.notes.map(row=>{
      const a=getData().appointments.find(item=>item.id===row.appointment_id);
      const node=document.createElement('article');
      node.innerHTML=cleanNote(row.html);
      return {a,html:node.innerHTML,body:node.textContent,marks:[...node.querySelectorAll('mark')].map(m=>m.textContent).join(' ')};
    }).sort((x,y)=>(y.a.day+y.a.start).localeCompare(x.a.day+x.a.start));
    if (search) {
      dialog('Search client history',`<input name="query" type="search" aria-label="Keywords" placeholder="Search full notes">
        <div class="form-row"><label>From<input type="date" name="from"></label><label>Through<input type="date" name="to"></label>
        <label>Session type<select name="type"><option value="">All types</option>${[...new Set(notes.map(n=>n.a.session_type).filter(Boolean))].map(t=>'<option>'+e(t)+'</option>').join('')}</select></label>
        <label>Status<select name="state"><option value="">All statuses</option><option>Draft</option><option>Finalized</option><option>Amended</option></select></label></div>
        <label class="inline-check"><input name="marked" type="checkbox">Highlighted text only</label><div id="matches" class="pro-stack"></div>`);
      const filter=()=>{
        const v=Object.fromEntries(new FormData(form));
        $('#matches').innerHTML=notes.filter(({a,marks,body})=>(!v.from||a.day>=v.from)&&(!v.to||a.day<=v.to)&&(!v.type||a.session_type===v.type)&&
          (!v.state||v.state===status(a))&&(!v.marked||marks)&&(v.marked?marks:body).toLowerCase().includes(v.query.toLowerCase()))
          .map(n=>noteLink(n.a)+'<small>'+e((v.marked?n.marks:n.body).slice(0,150))+'</small>').join('')||'No matching notes.';
      };
      content.oninput=filter;
      filter();
    } else {
      const prev=notes.find(n=>plan||n.a.day+n.a.start<s.day+s.start);
      const article=document.createElement('article');
      article.innerHTML=cleanNote(info.plan?.html||'',true);
      const heading=[...article.querySelectorAll('h2')].find(h=>h.textContent.trim().toLowerCase()==='treatment goals');
      const goals=[];
      for(let node=heading?.nextElementSibling;node&&node.tagName!=='H2';node=node.nextElementSibling) {
        if (node.tagName==='TABLE') {
          for (const row of [...node.rows].slice(1)) {
            const line=[...row.cells].slice(1).map(cell=>cell.textContent.trim()).filter(Boolean).join(' → ');
            if (line) goals.push(line);
          }
        } else if (node.textContent.trim()) goals.push(node.textContent);
      }
      dialog('Session preparation',`<h3>${e(client(id).name)} · Consent ${e(client(id).care.consent)}</h3>
        <p>${e([client(id).concerns,client(id).details,s?.summary].filter(Boolean).join(' · '))}</p>
        <h3>Previous note</h3>${prev?noteLink(prev.a)+'<div class="editor">'+prev.html+'</div>':'No previous note.'}
        <h3>Follow-ups</h3>${info.tasks.map(t=>'<p>'+e(t.text)+' '+e(t.deadline)+'</p>').join('')||'No open client tasks.'}
        <h3>Treatment goals</h3>${goals.map(g=>'<p>'+e(g)+'</p>').join('')||'No goals entered.'}
        <button type="button" class="quiet" id="prep-plan">Open treatment plan</button>
        <small>${e(info.resources.slice(0,5).map(r=>r.title).join(' · '))}</small>
        <button type="button" class="quiet" id="prep-resources">Resources · ${info.resources.length}</button>`);
      $('#prep-plan').onclick=()=>{modal.close();navigate('notes',undefined,id);};
      $('#prep-resources').onclick=()=>{modal.close();practice.openResources(id);};
    }
  }
  $('#prepare').onclick=safe(()=>history(false));
  $('#find-notes').onclick=safe(()=>history(true));

  function timeline(id) {
    const c=client(id),care=c.care,events=[];
    const add=(at,text)=>{if(at) events.push([at,text]);};
    add(care.created,'Profile created');
    add(c.plan_updated,'Treatment plan updated');
    add(care.withdrawnAt,'Consent withdrawn');
    add(care.review,'Consent review');
    for (const file of care.signed) add(file.received||file.updated,'Signed consent · '+file.title+' · '+(file.version||'Original'));
    for (const a of sessions(id)) {
      const v=a.visit;
      add(a.day+'T'+a.start,a.title+(a.cancelled?' · Removed':''));
      add(a.note_updated,'Session note saved');
      add(v.finalized,'Note finalized');
      add(v.ended,'Session ended');
      for (const at of v.amended??[]) add(at,'Amendment');
      for (const m of v.moves??[]) add(m.at,'Rescheduled from '+m.day+' '+m.start);
      if (getData().clientSettings.privacy!=='on') for (const p of a.bill?.payments??[])
        add(p.day,(p.refund?'Refund':p.day>localDay()?'Scheduled payment':'Received')+' · '+money(Math.abs(p.amount),a.bill.currency));
    }
    dialog('Client timeline',events.sort(([a],[b])=>b.localeCompare(a)).map(([at,label])=>
      '<div class="pro-line"><strong>'+e(at.slice(0,10))+'</strong><span>'+e(label)+'</span></div>').join('')||'No activity yet.');
  }
  document.addEventListener('click',event=>{
    const b=event.target.closest('[data-timeline]');
    if (b) timeline(b.dataset.timeline);
  });
  $('#annual').onclick=()=>{
    const {month,currency}=payments.selection();
    dialog('Annual summary · '+currency,`<div class="form-row"><label>Year starts<select name="basis"><option value="04">April · India</option><option value="01">January</option></select></label>
      <label>Starting year<input type="number" min="1" max="9998" name="year" value="${+month.slice(0,4)-(month.slice(5)<'04'?1:0)}"></label></div><div id="annual-body"></div>`);
    function draw() {
      const year=+form.elements.year.value;
      if (!year||year>9998) return;
      const first=String(year).padStart(4,'0')+'-'+form.elements.basis.value;
      const cash=n=>e(money(n,currency)),methods=new Map();
      let total=0,refund=0,due=0,waived=0,count=0;
      const rows=Array.from({length:12},(_,i)=>{
        const m=shiftMonth(first,i);
        let net=0,n=0,balance=0;
        for(const s of getData().appointments) {
          if ((s.bill?.currency??getData().clientSettings.currency)!==currency) continue;
          const bill=s.bill;
          if (s.day.startsWith(m)&&!s.cancelled&&new Date(s.day+'T'+s.end)<=new Date()) {
            n++;
            if (bill) {balance+=(bill.fee??0)-received(bill,localDay());waived+=bill.waiver||0;}
          }
          for (const p of bill?.payments??[]) if (p.day.startsWith(m)&&p.day<=localDay()) {
            net+=p.amount;
            if (p.refund) refund-=p.amount;
            methods.set(p.method,(methods.get(p.method)||0)+p.amount);
          }
        }
        total+=net;due+=balance;count+=n;
        return `<tr><td>${m}</td><td>${n}</td><td>${cash(net)}</td><td>${cash(balance)}</td></tr>`;
      });
      $('#annual-body').innerHTML=`<h3>Net received ${cash(total)} · ${count} sessions</h3>
        <p>Outstanding today ${cash(due)} · Refunded ${cash(refund)} · Waived ${cash(waived)}</p>
        <table><thead><tr><th>Month</th><th>Sessions</th><th>Net</th><th>Outstanding</th></tr></thead><tbody>${rows.join('')}</tbody></table>
        <p>${[...methods].map(([k,n])=>e(k||'Unspecified')+' '+cash(n)).join(' · ')}</p>`;
    }
    form.elements.year.oninput=form.elements.basis.onchange=draw;
    draw();
  };
  return {render,focus,running,completed,template:i=>templates(false,i),start:safe(async id=>{await navigate('notes',id);if (current().s?.id===id&&!running()) await toggle();})};
}
