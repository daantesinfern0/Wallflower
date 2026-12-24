import { renderIcon } from './icons.js';
import { setupProgress } from './workspace.js';
export function createPractice({ $, api, byClient, escape, submitDialog, showFormError, notify, copy, changed }) {
  const setup = $('#therapist-dialog'), form = $('#therapist-form'), fields = form.elements;
  function practiceType() {
    const organization = fields.practice.value === 'Organization';
    $('#organization-field').hidden = !organization;
    fields.organization.required = organization;
    fields.organization.disabled = !organization;
  }
  fields.practice.onchange = practiceType;
  setup.onclose = ()=>form.reset();
  form.addEventListener('invalid',event=>{
    const details=event.target.closest('details');
    if(details)details.open=true;
  },true);
  function editProfile(profile, createPassword, onComplete) {
    form.reset();
    showFormError(form);
    for (const [key,value] of Object.entries(profile ?? {})) fields.namedItem(key).value = value;
    practiceType();
    $('#cancel-therapist').hidden = !profile;
    let step;
    function showStep(n) {
      step=n;
      showFormError(form);
      $('#welcome-intro').hidden=n!==1;
      $('#profile-fields').hidden=n!==2;
      $('#profile-fields').disabled=n===1;
      $('#profile-back').hidden=!createPassword||n===1;
      $('#setup-password').hidden=n!==3;
      setupProgress(setup,createPassword?n:0);
      $('#therapist-heading').textContent=createPassword
        ? ['Welcome to Wallflower','Your practice','Workspace security'][n-1] : 'Therapist profile';
      $('#save-therapist').textContent=createPassword?['Get started','Continue','Create workspace'][n-1]:profile?'Save profile':'Open workspace';
      for (const input of [fields.next,fields.confirmation]) {
        input.required=n===3;
        input.disabled=n!==3;
        if(n!==3){
          input.value='';
          if(input.type==='text')input.parentElement.querySelector('button').click();
          input.dispatchEvent(new Event('input'));
        }
      }
      setup.scrollTop=0;
      if(setup.open)(n===3?fields.next:n===2?fields.namedItem('name'):$('#save-therapist')).focus();
    }
    showStep(createPassword?1:2);
    $('#profile-back').onclick=()=>showStep(step-1);
    form.querySelector('details').open = false;
    setup.oncancel = event => { if (!profile) event.preventDefault(); };
    form.onsubmit = event=>{
      event.preventDefault();
      if(createPassword&&step<3){
        if(step===2 && (!fields.namedItem('name').value.trim()||fields.organization.required&&!fields.organization.value.trim()))
          return showFormError(form,'Enter your professional name and, if applicable, your organization.');
        showStep(step+1);
        return;
      }
      submitDialog(form,async ()=>{
        const {next,confirmation,...values} = Object.fromEntries(new FormData(form));
        const result = createPassword ? await api('setup','POST',{profile:values,next,confirmation})
          : await api('therapist','PUT',{profile:values});
        form.reset();
        setup.close();
        if (onComplete) onComplete(result);
        else notify('Therapist profile updated.');
      });
    };
    setup.showModal();
    setup.scrollTop = 0;
  }
  $('#edit-therapist').onclick = async ()=>{
    try { editProfile(await api('therapist'),false); }
    catch (error) { notify(error.message); }
  };

  const templates = $('#templates-dialog'), editor = $('#template-source'), preview = $('#template-preview');
  const tabs = [...templates.querySelectorAll('[data-kind]')];
  let templateClient, kind, doc;
  function editing(active) {
    $('#template-editor').hidden = !active;
    preview.hidden = active;
    for (const tab of tabs) {
      tab.setAttribute('aria-pressed',String(tab.dataset.kind === kind));
      tab.hidden = active && tab.dataset.kind !== kind;
    }
    $('#reset-template').hidden = active || !doc.custom;
    $('#edit-template').hidden = active;
    $('#copy-email').hidden = active || kind !== 'email';
    $('[data-transfer="template-pdf"]').hidden = active;
    $('#cancel-template').hidden = $('#save-template').hidden = !active;
    $('#template-help').textContent = active
      ? 'Keep {{fields}} for automatic updates. Use # for a title, ## for headings and - for list items. Changes apply only to this client.'
      : kind === 'email' ? 'Review before copying. Wallflower does not send email.'
      : 'Review qualifications, fees, blank fields and India-specific terms before use. Save returned copies as signed forms in Resources.';
    if (!active && doc.privateMode && doc.source.includes('{{fee}}'))
      $('#template-help').textContent += ' Privacy mode hides the fee in this preview only.';
    showFormError(templates);
    if (active) {
      editor.value = doc.source;
      editor.focus();
      editor.setSelectionRange(0,0);
    } else {
      preview.innerHTML = doc.html;
      preview.scrollTop = 0;
      $('#template-fields').innerHTML = doc.fields.map(field=>
        '<button class="quiet compact" data-field="'+field+'">'+field+'</button>').join('');
    }
  }
  async function loadTemplate(next,action='read',id=templateClient) {
    const opening = !templates.open;
    const result = await api('templates','POST',{clientId:id,kind:next,action,
      source:action === 'save' ? editor.value : undefined});
    if (opening && templates.open) return;
    templateClient = id;
    $('#templates-heading').textContent = 'Templates · '+byClient(id).name;
    kind = next;
    doc = result;
    editing(false);
    if (opening) templates.showModal();
  }
  async function openTemplates(id,which='email') {
    try {
      await loadTemplate(which,'read',id);
    } catch (error) { notify(error.message); }
  }
  for (const tab of tabs) tab.onclick = ()=>{
    if ($('#template-editor').hidden) submitDialog(templates,()=>loadTemplate(tab.dataset.kind));
  };
  $('#edit-template').onclick = ()=>editing(true);
  $('#cancel-template').onclick = ()=>editing(false);
  $('#save-template').onclick = ()=>submitDialog(templates,()=>loadTemplate(kind,'save'));
  $('#reset-template').onclick = ()=>{
    if (confirm('Replace this client’s edits with the default template?')) submitDialog(templates,()=>loadTemplate(kind,'reset'));
  };
  $('#template-fields').onclick = event=>{
    const field = event.target.dataset.field;
    if (!field) return;
    const token = '{{'+field+'}}';
    editor.setRangeText(field==='signatures' ? '\n\n'+token+'\n\n' : token,editor.selectionStart,editor.selectionEnd,'end');
    editor.focus();
  };
  let copyTimer;
  $('#copy-email').onclick = async ()=>{
    try {
      await copy(doc.plain);
      $('#copy-email').textContent='✓ Copied';
      clearTimeout(copyTimer);
      copyTimer=setTimeout(()=>{$('#copy-email').textContent='Copy email';},1300);
      $('#template-help').textContent = 'Email copied to your clipboard.';
    } catch { showFormError(templates,'Select the email text and use Ctrl+C to copy it.'); }
  };
  templates.onclose = ()=>{
    clearTimeout(copyTimer);
    $('#copy-email').textContent='Copy email';
    editor.value = preview.textContent = '';
    doc = null;
  };

  const folder = $('#resources-dialog'), list = $('#resource-list'), search = $('#resource-search');
  const entry = $('#resource-dialog'), resourceForm = $('#resource-form'), controls = resourceForm.elements;
  let clientId, items = [], selected;
  let shared=false;
  const type=$('#resource-type'),folders=$('#resource-folder');
  const size=n=>n>=1048576?(n/1048576).toFixed(1)+' MiB':Math.ceil(n/1024)+' KiB';
  const paths=item=>(item.folder||'').split('/').map(s=>s.trim()).filter(Boolean);
  const category = item=>item.signed ? 'Signed consent form' : item.filename ? 'File' : item.url ? 'Article' : 'Note';
  function render() {
    const query = search.value.trim().toLowerCase();
    const old=folders.value;
    const all=new Set(items.flatMap(item=>paths(item).map((_,i,parts)=>parts.slice(0,i+1).join('/'))));
    folders.replaceChildren(new Option('All folders',''),...[...all].sort().map(v=>new Option(v,v)));
    if (all.has(old)) folders.value=old;
    $('#storage-used').textContent=size(items.reduce((sum,i)=>sum+(!shared&&i.shared?0:i.size||0),0))+' stored';
    $('#library-switch').hidden=clientId===null;
    $('#library-switch').textContent=shared?'Client folder':'Shared library';
    $('#shared-help').hidden=!shared;
    $('#resources-heading').textContent=clientId===null?'Shared library':shared?'Shared library · '+byClient(clientId).name:'Resources · '+byClient(clientId).name;
    const matches = items.filter(item=>(!type.value||type.value===category(item))&&
      (!folders.value||(paths(item).join('/')+'/').startsWith(folders.value+'/'))&&
      [category(item),item.title,item.notes,item.filename,item.url,item.folder,item.tags]
      .join(' ').toLowerCase().includes(query));
    list.innerHTML = matches.map(item=>`<div class="resource-row">
      <button class="resource-item" data-resource="${item.id}">
        <span class="resource-tag">${item.pinned?'Pinned · ':''}${item.shared?'Shared · ':''}${category(item)} ${item.size?size(item.size):''}</span>
        <strong>${escape(item.title)}</strong>
        <small>${escape([item.folder,item.tags,item.received,item.version].filter(Boolean).join(' · '))}</small>
        <span class="muted">${escape([item.filename !== item.title && item.filename,item.notes.slice(0,160)].filter(Boolean).join(' · ') || item.url || 'Open to download')}</span>
      </button>
      ${shared&&clientId!==null?'<button class="quiet compact" data-link="'+item.id+'">'+(item.linked?'Unlink':'Link to client')+'</button>':''}
      ${item.url ? '<a href="'+escape(item.url)+'" target="_blank" rel="noopener noreferrer" title="'+escape(item.url)+'">Open article ↗</a>' : ''}
    </div>`).join('') || '<p class="resource-empty muted">'+renderIcon('folder')+
      (query ? 'No matching resources.' : 'Add a research note, an article link, a file or a signed consent form.')+'</p>';
  }
  async function openResources(id,resource,common=false) {
    try {
      const result = await api('resources','POST',{clientId:id,action:'list',shared:common});
      if (folder.open) return;
      clientId = id;
      shared=common;
      type.value=folders.value='';
      items = result;
      search.value = '';
      render();
      folder.showModal();
      const item=items.find(i=>i.id===resource);
      if(item)openEntry(item);
    } catch (error) { notify(error.message); }
  }
  search.oninput = render;
  type.onchange=folders.onchange=render;
  $('#library-switch').onclick=async()=>{
    try {
      const next=!shared;
      items=await api('resources','POST',{action:'list',clientId,shared:next});
      shared=next;
      type.value=folders.value=search.value='';
      render();
    } catch(error){notify(error.message);}
  };
  folder.onclose = ()=>{ list.textContent = ''; items = []; };
  function openEntry(item) {
    selected = item;
    resourceForm.reset();
    showFormError(resourceForm);
    $('#resource-heading').textContent = item ? 'Edit resource' : 'Add resource';
    for (const field of ['title','notes','url']) controls[field].value = item?.[field] ?? '';
    controls.signed.checked = !!item?.signed;
    for(const name of ['folder','tags','received','version']) controls[name].value=item?.[name]??'';
    if (!item) controls.folder.value=folders.value;
    controls.pinned.checked=!!item?.pinned;
    $('#resource-signed').hidden = shared||!!item?.shared||!!item && !item.filename;
    controls.signed.onchange=()=>$('#consent-info').hidden=!controls.signed.checked;
    controls.signed.onchange();
    $('#consent-copy').hidden=!item?.consentSource;
    $('#consent-copy pre').textContent=item?.consentSource||'';
    $('#preview-file').hidden=!/\.(pdf|jpe?g|gif|png|webp)$/i.test(item?.filename);
    const linked=item?.shared&&!shared;
    for(const el of resourceForm.querySelectorAll('input,textarea')) el.disabled=!!linked;
    resourceForm.querySelector('.dialog-footer .primary').hidden=!!linked;
    $('#resource-upload').hidden = !!item;
    $('#resource-file').textContent = item?.filename ? 'Download '+item.filename : '';
    $('[data-transfer="resource-download"]').hidden = !item?.filename;
    $('#delete-resource').hidden = !item||linked;
    entry.showModal();
  }
  entry.onclose = ()=>{ resourceForm.reset(); selected = null; };
  $('#add-resource').onclick = ()=>openEntry();
  list.onclick = async event=>{
    const link=event.target.closest('[data-link]');
    if (link) {
      const item=items.find(i=>i.id===link.dataset.link);
      try {
        await api('resources','POST',{action:'link',clientId,id:item.id,linked:!item.linked});
        item.linked=!item.linked;
        render();
      } catch(error){notify(error.message);}
      return;
    }
    const button = event.target.closest('[data-resource]');
    if (button) openEntry(items.find(i=>i.id===button.dataset.resource));
  };
  controls.file.onchange = ()=>{
    const file = controls.file.files[0];
    if (file && !controls.title.value) controls.title.value = file.name.slice(0,180);
  };
  async function change(input) {
    items = await api('resources','POST',{...input,clientId,shared,id:selected?.id});
    await changed(clientId);
    search.value = '';
    render();
    entry.close();
  }
  $('#delete-resource').onclick = ()=>{
    if (confirm(shared?'Move this shared resource to the recycle bin for all linked clients?':'Move this resource and any attached file to the recycle bin?'))
      submitDialog(resourceForm,()=>change({action:'remove'}));
  };
  resourceForm.onsubmit = event=>{
    event.preventDefault();
    submitDialog(resourceForm,async ()=>{
      const {file,...input} = Object.fromEntries(new FormData(resourceForm));
      if (!selected && file.name) {
        if (!file.size || file.size > 10*1024*1024) throw new Error('Choose a non-empty file up to 10 MiB.');
        input.filename = file.name;
        input.content = await new Promise((resolve,reject)=>{
          const reader = new FileReader();
          reader.onload = ()=>resolve(reader.result.split(',')[1]);
          reader.onerror = ()=>reject(new Error('Could not read this file.'));
          reader.readAsDataURL(file);
        });
      }
      await change({...input,pinned:controls.pinned.checked,signed:controls.signed.checked,action:selected?'edit':'add'});
    });
  };
  const viewer=$('#preview-dialog'),body=$('#preview-body');
  let pdf,page,objectUrl,generation=0;
  async function showPage(number) {
    const run=++generation;
    try {
      const current=await pdf.getPage(number);
      if (run!==generation) return;
      const canvas=document.createElement('canvas');
      const original=current.getViewport({scale:1});
      const viewport=current.getViewport({scale:Math.min(2,1600/original.width,2400/original.height)});
      canvas.width=viewport.width;
      canvas.height=viewport.height;
      page=number;
      $('#pdf-page').textContent=number+' / '+pdf.numPages;
      $('#pdf-back').disabled=number===1;
      $('#pdf-next').disabled=number===pdf.numPages;
      body.replaceChildren(canvas);
      await current.render({canvasContext:canvas.getContext('2d'),viewport}).promise;
    } catch {if (viewer.open) body.textContent='Could not display this page.';}
  }
  $('#pdf-back').onclick=()=>showPage(page-1);
  $('#pdf-next').onclick=()=>showPage(page+1);
  viewer.onclose=()=>{
    generation++;
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    pdf?.destroy();pdf=null;body.replaceChildren();
  };
  $('#preview-file').onclick=()=>{
    submitDialog(resourceForm,async()=>{
      const item=selected;
      const response=await fetch('api/resources',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({action:'preview',clientId,id:item.id,shared:item.shared})});
      if (!response.ok) throw new Error('Preview unavailable.');
      const bytes=new Uint8Array(await response.arrayBuffer());
      if (item!==selected) return;
      const isPDF=/\.pdf$/i.test(item.filename);
      $('#pdf-page').parentElement.hidden=!isPDF;
      if (isPDF) {
        const lib=await import('./pdf.mjs');
        lib.GlobalWorkerOptions.workerSrc=new URL('./pdf.worker.mjs',location.href).href;
        const loaded=await lib.getDocument({data:bytes,isEvalSupported:false,useWasm:false,useSystemFonts:true}).promise;
        if (!entry.open||selected!==item) return loaded.destroy();
        pdf=loaded;
        viewer.showModal();await showPage(1);
      } else {
        const image=new Image();
        objectUrl=URL.createObjectURL(new Blob([bytes],{type:'image/'+item.filename.split('.').pop().toLowerCase().replace('jpg','jpeg')}));
        image.src=objectUrl;body.replaceChildren(image);viewer.showModal();
      }
    });
  };
  return {
    openTemplates,openResources,
    selection:mode=>mode === 'template-pdf' ? {clientId:templateClient,kind} : {clientId,id:selected.id,shared:selected.shared},
    setup:(createPassword,done)=>editProfile(null,createPassword,done)
  };
}
