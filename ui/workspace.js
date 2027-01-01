import {amount,parseFee} from './money.js';
import {accentKey} from './preferences.js';
import {renderIcon} from './icons.js';

const setupSteps=['Welcome','Your practice','Security','Appearance','Sessions','Backups','Finish'];
export function setupProgress(dialog,step){
  dialog.querySelector('.setup-progress')?.remove();
  dialog.classList.toggle('guided',!!step);
  if(!step)return;
  const rail=document.createElement('aside');
  rail.className='setup-progress';
  rail.innerHTML='<strong>Workspace setup</strong><ol>'+setupSteps.map((name,i)=>
    `<li ${step===i+1?'aria-current="step"':''}><span>${i+1<step?renderIcon('check'):i+1}</span>${name}</li>`
  ).join('')+'</ol><small>Stored on this device</small>';
  dialog.prepend(rail);
  const heading=dialog.querySelector('.dialog-heading');
  if(!heading.querySelector('small'))heading.insertAdjacentHTML('beforeend','<small></small>');
  heading.querySelector('small').textContent='Step '+step+' of '+setupSteps.length;
}

function setupTour($){
  const dialog=$('#workspace-tour'), example=$('#tour-example');
  const chapters=[
    ['Clients','Start with a client','Use New client in Clients to create a profile. Open it to find sessions, contact details and resources.',
      'Alex Reed','Client directory · 1 profile','View profile','Alex Reed · they/them<br>Next session · Tuesday at 10:00'],
    ['Calendar','Plan the session','Choose a time in Week view. Drag the card to move a session or drag its bottom edge to change the duration.',
      'Tuesday · 10:00 – 10:50','Alex Reed · Individual session','Move 30 minutes later','Tuesday · 10:30 – 11:20<br>50 minutes · Individual session'],
    ['Notes','Keep the plan close','Open the session in Notes. Use the pinned Treatment Plan to review goals. Hide the history panel when you want more writing space.',
      'Session notes · Alex Reed','Discussed a short walk before work.','View Treatment Plan','Treatment Plan · Alex Reed<br>Build a morning routine one small step at a time.'],
    ['Payments','Check the balance','Record a payment against the session. The remaining balance appears in the client’s payment history.',
      'Session fee · $80','Paid $30 · $50 remaining','Apply sample payment of $50','Paid in full · $80<br>Balance $0'],
    ['Tasks','Follow up','Pin a task to keep it at the top of Today. Review reminders in Notifications. Use Ctrl+K to search or F1 for shortcuts.',
      'Today · Follow up','Prepare a worksheet for Tuesday','Complete task','Completed · Prepare a worksheet for Tuesday']
  ];
  let index;
  const nav=dialog.querySelector('nav');
  chapters.forEach(([name],i)=>{
    const button=document.createElement('button');
    button.className='quiet';
    const icon=name.toLowerCase();
    button.innerHTML=`<svg aria-hidden="true" viewBox="0 0 24 24"><use href="branding/navigation.svg#${icon}"/></svg>${name}`;
    button.onclick=()=>show(i);
    nav.append(button);
  });
  function show(i){
    index=i;
    const [,title,copy,label,detail,action,result]=chapters[i];
    [...nav.children].forEach((button,j)=>button.setAttribute('aria-current',i===j?'step':'false'));
    $('#tour-count').textContent='Tour · '+(i+1)+' of '+chapters.length;
    $('#tour-title').textContent=title;
    $('#tour-copy').textContent=copy;
    example.innerHTML='<strong>'+label+'</strong><p>'+detail+'</p><button class="quiet compact">'+action+'</button>';
    const button=example.querySelector('button');
    button.onclick=()=>{
      const reset=button.textContent==='Reset example';
      example.querySelector('strong').hidden=!reset;
      example.querySelector('p').innerHTML=reset?detail:result;
      button.textContent=reset?action:'Reset example';
    };
    $('#tour-back').hidden=i===0;
    $('#tour-next').textContent=i===chapters.length-1?'Finish tour':'Next';
    dialog.scrollTop=0;
  }
  $('#start-tour').onclick=$('#replay-tour').onclick=()=>{
    show(0);
    $('#tour-exit').textContent=$('#welcome-dialog').open?'Return to setup':'Close tour';
    dialog.showModal();
  };
  $('#tour-exit').onclick=()=>dialog.close();
  $('#tour-back').onclick=()=>show(index-1);
  $('#tour-next').onclick=()=>index===chapters.length-1?dialog.close():show(index+1);
}

function size(bytes){
  if(bytes==null)return 'Unavailable';
  const units=['B','KiB','MiB','GiB','TiB'];
  const i=Math.min(units.length-1,Math.floor(Math.log(Math.max(1,bytes))/Math.log(1024)));
  return (bytes/1024**i).toLocaleString(undefined,{maximumFractionDigits:i?1:0})+' '+units[i];
}

export function createWorkspaceTools({$,api,escape,notify,practice,studio,settings,safety,navigate,
  submitDialog,showFormError,applyPreferences,getData,refresh}){
  const dialog=$('#welcome-dialog'), form=$('#welcome-form'), fields=form.elements;
  setupTour($);
  const steps=['appearance','practice','backup','ready'];
  const titles=['Personalize your workspace','Set your session defaults','Protect your records','You’re ready to begin'];
  const alt=$('#welcome-alt'), next=$('#welcome-next');
  let step,previewPrefs;
  function preview(event){
    if(step!==4)return;
    const key=accentKey(fields.theme.value);
    if(event?.target.name==='theme')fields.accent.value=previewPrefs[key];
    if(event?.target.name==='accent')previewPrefs[key]=fields.accent.value;
    applyPreferences(fields.theme.value,fields.accent.value,fields.font.value);
  }
  function backupStatus(){
    const {desktop,enabled}=safety.status;
    $('#welcome-backup-status').textContent=enabled?'Automatic backups are enabled. Your first copy has been verified.':
      desktop?'Choose OneDrive or another synced folder and a separate backup passphrase. Wallflower verifies the first copy before enabling the schedule.':
      'You can set up automatic backups in the desktop app under Settings → Backup & recovery.';
    $('#welcome-schedule').hidden=!desktop||enabled;
    next.textContent=enabled?'Continue':'Set up later';
  }
  function display(n){
    step=n;
    showFormError(form);
    setupProgress(dialog,step);
    $('#welcome-back').hidden=n===4;
    $('#welcome-title').textContent=titles[n-4];
    steps.forEach((name,i)=>{
      const part=$('#welcome-'+name);
      part.hidden=i!==n-4;
      for(const el of part.querySelectorAll('input,select'))el.disabled=part.hidden;
    });
    alt.hidden=n===6;
    alt.textContent=n===7?'New client':'Skip for now';
    next.textContent=n===7?'Open calendar':'Continue';
    if(n===6)backupStatus();
    dialog.scrollTop=0;
    if(dialog.open)$('#welcome-title').focus();
  }
  function welcome(n){
    previewPrefs={...studio.prefs};
    const {schedule,clientSettings}=getData();
    for(const choice of ['theme','accent']){
      $('#choose-'+choice).replaceChildren(settings.querySelector('.'+choice+'-options').cloneNode(true));
      fields[choice].value=settings.elements[choice].value;
    }
    fields.font.replaceChildren(...Array.from(settings.elements.font.options,o=>o.cloneNode(true)));
    fields.font.value=settings.elements.font.value;
    fields.currency.value=clientSettings.currency;
    fields.fee.value=amount(clientSettings.fee,clientSettings.currency);
    for(const k of ['from','to','duration','buffer'])fields[k].value=schedule[k];
    display(n);
    if(!dialog.open)dialog.showModal();
  }
  function advance(alternative){
    submitDialog(form,async()=>{
      let values;
      if(!alternative&&step===4)values={theme:fields.theme.value,accent:fields.accent.value,font:fields.font.value,workspace:previewPrefs};
      if(!alternative&&step===5){
        const currency=fields.currency.value;
        values={currency,fee:parseFee(fields.fee.value.trim(),currency),from:fields.from.value,to:fields.to.value,
          duration:Number(fields.duration.value),buffer:Number(fields.buffer.value)};
      }
      await api('welcome','POST',{step,values});
      if(step===7){
        dialog.close();
        await navigate(alternative?'clients':'calendar');
        if(alternative)$('#new-client').click();
        return;
      }
      if(step<=5){
        try { await refresh(); }
        catch { location.reload();return; }
      }
      display(step+1);
    });
  }
  $('#welcome-title').tabIndex=-1;
  form.onchange=preview;
  form.onsubmit=e=>{e.preventDefault();advance(false);};
  alt.onclick=()=>advance(true);
  $('#welcome-back').onclick=()=>submitDialog(form,async()=>{
    await api('welcome','POST',{step,back:true});
    welcome(step-1);
  });
  dialog.oncancel=e=>e.preventDefault();
  $('#welcome-schedule').onclick=()=>$('[data-transfer="schedule"]').click();

  const panel=$('#space-panel'),report=$('#space-report'),status=$('#space-status');
  const visible=()=>!$('#settings').hidden&&!panel.hidden&&!$('.workspace').hidden;
  let request=0;
  function render(info){
    const {database,reusable,categories,largest,clients,privacy,free,low,trackedBackups,backupCount}=info;
    const rows=Object.entries(categories).sort((a,b)=>b[1]-a[1]);
    const total=rows.reduce((s,[,bytes])=>s+bytes,0);
    const metric=(label,value)=>`<div><dt>${label}</dt><dd>${size(value)}</dd></div>`;
    status.textContent=low?'Less than 1 GiB is available on your workspace drive. Free up space before importing or attaching files.':free===null?
      'Drive space is unavailable. You can still review stored records.':'';
    status.classList.toggle('space-low',low);
    $('#space-warning').hidden=!low;
    report.innerHTML=`<dl class="space-overview">
      ${metric('Database and journals',database)}
      ${metric('Available on this drive',free)}
      ${metric('Reusable database space',reusable)}
      ${metric('Tracked automatic backups ('+backupCount+')',trackedBackups)}
      </dl>
      <p class="muted">Backup sizes are recorded when created and may be on another drive. Manual backups and exports are excluded.</p>
      <h3>Stored content</h3>
      <div class="space-bars">${rows.map(([label,bytes])=>`<div><span>${label}</span><progress aria-label="${label}" max="${total||1}" value="${bytes}"></progress><strong>${size(bytes)}</strong></div>`).join('')}</div>
      <p class="muted">Estimated record sizes exclude database overhead. Removing records can leave space for reuse inside the database. Low space never triggers automatic cleanup.</p>
      ${privacy?'<p>Privacy mode hides client and attachment lists.</p>':`
        <details open><summary>Largest attachments</summary>
        <p class="muted">Up to ten files by stored size. File sizes shown here are the original sizes.</p>
        ${largest.map((row,i)=>`<button class="space-row" data-attachment="${i}"><span>${escape(row.filename)}<small>${escape(row.owner)}</small></span><strong>${size(row.size)}</strong></button>`).join('')||'<p>No attachments yet.</p>'}
        </details>
        <details><summary>Storage by client (${clients.length})</summary>
        <p class="muted">Open a client’s resource folder to review files. Totals include current records and earlier versions. Shared files and recycled items are counted separately.</p>
        <div class="space-clients"></div></details>`}`;
    const list=report.querySelector('.space-clients');
    if(list)list.parentElement.ontoggle=()=>{
      if(!list.parentElement.open||list.childElementCount)return;
      list.innerHTML=clients.map((c,i)=>`<button class="space-row" data-owner="${i}"><span>${escape(c.name)}<small>${escape(c.id)}</small></span><strong>${size(c.bytes)}</strong></button>`).join('')||'<p>No clients yet.</p>';
    };
    report.onclick=e=>{
      const b=e.target.closest('button');
      if(!b||privacy)return;
      if(b.dataset.owner!==undefined)return practice.openResources(clients[b.dataset.owner].id);
      const file=largest[b.dataset.attachment];
      if(file)practice.openResources(file.client,file.id,file.client===null);
    };
  }
  async function storage(){
    const token=++request;
    report.onclick=null;
    report.replaceChildren();
    if(!visible())return;
    status.textContent='Measuring storage…';
    status.classList.remove('space-low');
    try{
      const info=await api('storage');
      if(token===request&&visible())render(info);
    }catch(error){
      if(token===request)status.textContent='Storage could not be measured. '+error.message;
    }
  }
  $('.settings-menu nav').addEventListener('categorychange',storage);
  $('#space-refresh').onclick=storage;
  $('#space-warning').onclick=async()=>{
    await navigate('settings');
    if(!$('#settings').hidden)studio.show('Storage');
  };
  $('#space-backups').onclick=()=>studio.show('Backup & recovery');
  $('#space-check').onclick=()=>{studio.show('Backup & recovery');$('#check-integrity').click();};
  $('#space-shared').onclick=()=>practice.openResources(null,undefined,true);
  for(const selector of ['#bin-dialog','#resources-dialog','#resource-dialog']){
    $(selector).addEventListener('close',()=>{if(visible())storage();});
  }
  $('#bin-days').addEventListener('retentionupdated',storage);
  return {storage,welcome,preview,backupStatus};
}
