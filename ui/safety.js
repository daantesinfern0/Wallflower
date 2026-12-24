import { cleanNote } from './editor.js';

const time=value=>value?new Date(value).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'medium'}):'—';

export function safetyControls({$,api,escape,notify,showFormError,submitDialog,flushNote,documentInfo,reopen,refresh,navigate}) {
  const bin=$('#bin-dialog'),versions=$('#version-dialog'),resume=$('#resume-dialog');
  let state,warning,doc;
  async function health(start=false) {
    state=await api('safety');
    $('#space-warning').hidden=!state.drive?.low;
    const {enabled,desktop,busy,success,verified,next,count,failure,retention,folder}=state;
    $('#bin-days').value=retention;
    $('#backup-health').hidden=!desktop;
    const summary=$('#quick-backup');
    summary.classList.toggle('danger',!!failure);
    summary.textContent=failure?'Automatic backup failed':busy?'Checking…':verified?'Verified '+time(verified):
      desktop?(enabled?'Awaiting verification':'Automatic backups off'):'Backup and restore';
    $('#backup-state').textContent=busy?'Checking workspace data…':enabled?'Automatic backups on':'Automatic backups off';
    $('#backup-folder').textContent=folder?
      folder+' · '+({1:'Hourly',24:'Daily',168:'Weekly'})[state.options.interval]+' · Keep '+state.options.daily+' daily, '+state.options.weekly+' weekly and '+state.options.monthly+' monthly':
      'Set up automatic backups to protect changes while Wallflower is unlocked.';
    $('#backup-dates').innerHTML=[['Last backup',time(success)],['Last verified',time(verified)],
      ['Next backup check',time(next)],['Automatic copies',count],['Last database check',time(state.checked)],
      ['Encryption','AES-256-GCM']].map(([label,value])=>`<div><dt>${label}</dt><dd>${escape(value)}</dd></div>`).join('');
    const error=$('#backup-error');
    error.hidden=!failure;
    error.textContent='Automatic backup failed. Check the drive and free space. Wallflower will retry while unlocked.';
    if (failure && warning!==failure) notify(error.textContent);
    warning=failure;
    for (const name of ['schedule','verify','run-backup','stop-backups']) {
      const button=$('[data-transfer="'+name+'"]');
      button.hidden=!desktop || (!enabled && !['schedule','verify'].includes(name));
      if (name==='schedule') button.textContent=enabled?'Change automatic backups':'Set up automatic backups';
    }
    if (start && state.resume) {
      const {target,client,updated}=state.resume;
      $('#resume-text').textContent='Wallflower saved your '+(target?'session note':'treatment plan')+' at '+time(updated)+' before the workspace closed.';
      $('#resume-open').onclick=()=>{
        resume.close();
        navigate('notes',target||undefined,target?undefined:client);
      };
      resume.onclose=()=>api('safety','PUT',{dismiss:true}).catch(()=>{});
      resume.showModal();
    }
  }
  $('#check-integrity').onclick=async event=>{
    const button=event.currentTarget;
    button.disabled=true;
    button.textContent='Checking…';
    try {
      await api('integrity','POST',{});
      await health();
      notify('Database and linked records passed the integrity check.');
    } catch(error) {notify(error.message);}
    finally {button.disabled=false;button.textContent='Check database';}
  };
  $('#bin-days').onchange=async event=>{
    const days=Number(event.target.value);
    try {
      if (days>=state.retention || confirm('Items older than '+days+' days will be permanently removed now. Continue?'))
        await api('safety','PUT',{days});
      await health();
      event.target.dispatchEvent(new Event('retentionupdated'));
    } catch(error) {event.target.value=state.retention;notify(error.message);}
  };
  async function list() {
    const items=await api('bin');
    $('#bin-help').textContent=items.length?'Items expire after '+state.retention+' days. Restore a client to see their previously removed items.':'The recycle bin is empty.';
    $('#bin-items').innerHTML=items.map(item=>`<div class="bin-row">
      <div><strong>${escape(item.kind)} · ${escape(item.name||item.title)}</strong>
        ${item.name?'<p>'+escape(item.title)+'</p>':''}
        <p class="muted">Expires ${escape(time(item.deleted+state.retention*86400000))}</p>
      </div>
      <button class="quiet" data-recover="${escape(item.id)}">Restore</button>
      <button class="danger" data-purge="${escape(item.id)}">Delete forever</button>
    </div>`).join('');
  }
  $('#open-bin').onclick=async()=>{
    try {showFormError(bin);await list();bin.showModal();}
    catch(error) {notify(error.message);}
  };
  $('#bin-items').onclick=event=>{
    const button=event.target.closest('button');
    if (!button) return;
    const {recover,purge}=button.dataset;
    if (purge && !confirm('Permanently discard this item and any linked contents from the bin? Existing backups stay unchanged. For a removed appointment, saved notes and payments remain in history.')) return;
    submitDialog(bin,async()=>{
      await api('bin','POST',{id:recover||purge,permanent:!!purge});
      if (recover) await refresh();
      await list();
    });
  };
  bin.onclose=()=>$('#bin-items').replaceChildren();
  const selector=$('#version-select');
  const request=(action,id)=>api('versions','POST',{...doc,action,id});
  function preview(selector,html) {
    const el=$(selector);
    el.innerHTML=cleanNote(html,!doc.target)||'<p class="muted">Empty document</p>';
    for (const input of el.querySelectorAll('input')) input.disabled=true;
    el.scrollTop=0;
  }
  async function compare() {
    const id=Number(selector.value);
    $('#restore-version').disabled=true;
    const previous=await request('preview',id);
    if (!versions.open || id!==Number(selector.value)) return;
    if (!previous) throw new Error('This version is unavailable.');
    preview('#previous-version',previous.html);
    $('#restore-version').disabled=false;
  }
  selector.onchange=()=>compare().catch(error=>showFormError(versions,error.message));
  $('#versions').onclick=async()=>{
    if (!await flushNote()) return;
    try {
      doc=documentInfo();
      const rows=await request('list');
      showFormError(versions);
      $('#version-help').textContent=rows.length?'Compare earlier saves with the current document. Restoring keeps your current version in history.':
        'No earlier versions yet. Wallflower groups nearby edits and keeps up to 20 versions per document.';
      $('#version-picker').hidden=$('#comparison').hidden=$('#restore-version').hidden=!rows.length;
      $('#remove-document').hidden=!doc.updated||doc.finalized;
      if (doc.finalized) $('#restore-version').hidden=true;
      selector.replaceChildren(...rows.map((row,i)=>new Option(time(row.updated)+' · Version '+(rows.length-i),row.id)));
      versions.showModal();
      if (rows.length) {
        preview('#current-version',$('#editor').innerHTML);
        await compare();
      }
    } catch(error) {if (versions.open) showFormError(versions,error.message);else notify(error.message);}
  };
  versions.onclose=()=>{
    $('#current-version').replaceChildren();
    $('#previous-version').replaceChildren();
  };
  function change(action) {
    if (action==='remove' && !confirm('Move the current document and all saved versions to the recycle bin?')) return;
    submitDialog(versions,async()=>{
      await request(action,Number(selector.value));
      versions.close();
      await reopen(doc);
      notify(action==='restore'?'Version restored.':'Document moved to the recycle bin.');
    });
  }
  $('#restore-version').onclick=()=>change('restore');
  $('#remove-document').onclick=()=>change('remove');
  return {health,get status(){return state;}};
}
