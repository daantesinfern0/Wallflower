import { renderIcon } from './icons.js';
import { stopMotion } from './motion.js';

export async function copyText(text) {
  if (!window.wallflower) return navigator.clipboard.writeText(text);
  if (!await window.wallflower.copy(text)) throw new Error('Could not copy to the clipboard.');
}

function encode(bytes) {
  return btoa(String.fromCharCode(...new Uint8Array(bytes))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
}
const challenge=()=>crypto.getRandomValues(new Uint8Array(32));
async function hello(id) {
  const rpId=location.hostname;
  if (!id) {
    const result=await navigator.credentials.create({publicKey:{
      rp:{id:rpId,name:'Wallflower'},user:{id:challenge(),name:'Wallflower',displayName:'Local workspace'},
      challenge:challenge(),pubKeyCredParams:[{type:'public-key',alg:-7},{type:'public-key',alg:-257}],
      authenticatorSelection:{authenticatorAttachment:'platform',userVerification:'required',residentKey:'discouraged'},
      extensions:{prf:{}},timeout:60000
    }});
    if (!result?.getClientExtensionResults().prf?.enabled)
      throw new Error('This authenticator does not support local key encryption. Use your password.');
    id=result.id;
  }
  const raw=Uint8Array.from(atob(id.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0));
  const credential=await navigator.credentials.get({publicKey:{rpId,challenge:challenge(),timeout:60000,
    allowCredentials:[{id:raw,type:'public-key',transports:['internal']}],userVerification:'required',
    extensions:{prf:{eval:{first:new TextEncoder().encode('Wallflower local database v1')}}}
  }});
  const output=credential?.getClientExtensionResults().prf?.results?.first;
  if (!output || credential.id!==id || credential.authenticatorAttachment!=='platform')
    throw new Error('Use the enrolled local Windows Hello credential or your password.');
  const secret=encode(output);
  new Uint8Array(output).fill(0);
  return {id,secret};
}

function passwordTools(input) {
  const wrapper=document.createElement('span'),button=document.createElement('button');
  wrapper.className='secret-entry';
  input.replaceWith(wrapper);
  button.type='button';
  button.className='quiet icon-button';
  function visible(show) {
    input.type=show?'text':'password';
    button.innerHTML=renderIcon(show?'hidden':'eye');
    const label=['passphrase','repeat'].includes(input.name)?'backup passphrase':'password';
    button.title=(show?'Hide ':'Show ')+label;
    button.setAttribute('aria-label',button.title);
  }
  visible(false);
  button.onclick=()=>visible(input.type==='password');
  wrapper.append(input,button);
  const meter=document.createElement('span');
  input.form.addEventListener('reset',()=>{visible(false);meter.textContent='';});
  if (input.name!=='next') return;
  input.minLength=15;
  meter.className='password-meter muted';
  meter.setAttribute('aria-live','polite');
  wrapper.after(meter);
  input.addEventListener('input',()=>{
    const value=input.value.trim(),n=[...value].length;
    const repetitive=new Set(value.toLowerCase()).size<6 || /^(?:password|123456|qwerty)/i.test(value);
    meter.textContent=!n?'':n<15?'Too short · '+n+' of 15 characters':repetitive?'Weak · Try unrelated words':
      n>=22?'Long passphrase · Keep it unique':'Fair · Add another unrelated word for strength';
  });
}

export function createProtection({$,api,submitDialog,notify,getStatus,setStatus,unlock,lock,isOpen}) {
  const form=$('#password-form'), dialog=$('#password-dialog'), controls=$('#protection-form');
  const saved=$('#saved-key'), recovery=$('#recovery-dialog'), shield=$('#screen-shield');
  let mode, afterRecovery, native=false;
  for (const input of document.querySelectorAll('input[type=password]')) passwordTools(input);
  function reveal(code,after) {
    afterRecovery=after;
    $('#recovery-code').textContent=code;
    saved.checked=false;
    $('#finish-recovery').disabled=true;
    $('#copy-key').textContent='Copy key';
    recovery.showModal();
  }
  recovery.oncancel=event=>event.preventDefault();
  recovery.onclose=()=>{$('#recovery-code').textContent='';};
  saved.onchange=()=>{$('#finish-recovery').disabled=!saved.checked;};
  $('#copy-key').onclick=async()=>{
    try { await copyText($('#recovery-code').textContent);$('#copy-key').textContent='✓ Copied'; }
    catch { $('#copy-key').textContent='Select key manually'; }
  };
  $('#finish-recovery').onclick=()=>{
    if (!saved.checked) return;
    recovery.close();
    $('#recovery-code').textContent='';
    afterRecovery?.();
  };
  function finish({code},firstRun=false) {
    if(firstRun)$('#finish-recovery').textContent='Continue to unlock';
    reveal(code,()=>{history.replaceState(null,'',location.pathname+(firstRun?'#setup':''));location.reload();});
  }
  const actions={
    setup:['Protect existing workspace','Enter a new passphrase of at least 15 characters. The original workspace will be replaced only after verification.','Encrypt workspace'],
    recover:['Reset password','Use your recovery key and a new passphrase of at least 15 characters. Your recovery key will be replaced and Windows Hello disabled.','Reset password'],
    password:['Change password','Use at least 15 characters. Your recovery key stays valid. Enrol Windows Hello again after changing your password.','Change password'],
    rotate:['Replace recovery key','The previous key will stop working immediately. Keep the new one somewhere safe.','Replace key'],
    hello:['Windows Hello','Confirm your password to change Windows Hello. Enabling it may require two verification prompts.','Continue']
  };
  function manage(action) {
    mode=action;
    const status=getStatus();
    form.reset();
    form.querySelector('.form-error').hidden=true;
    const [title,help,button]=actions[mode];
    $('#password-heading').textContent=title;
    $('#password-help').textContent=help;
    $('#save-password').textContent=button;
    const next=!['rotate','hello'].includes(mode);
    for (const [name,show] of Object.entries({current:status.hasPassword && mode!=='recover',next,confirmation:next,code:mode==='recover'})) {
      const input=form.elements[name];
      input.disabled=!show;
      input.required=show;
      input.closest('label').hidden=!show;
    }
    dialog.showModal();
  }
  dialog.onclose=()=>form.reset();
  form.onsubmit=event=>{
    event.preventDefault();
    submitDialog(form,async()=>{
      const body=Object.fromEntries(new FormData(form));
      if (mode==='hello' && !getStatus().hello) Object.assign(body,await hello());
      const initial=['setup','recover'].includes(mode);
      const result=await api(mode,initial?'POST':'PUT',body);
      dialog.close();
      if (initial) finish(result);
      else if (mode==='rotate') reveal(result.code);
      else {setStatus(result);render();notify('Security settings updated.');}
    });
  };
  $('#forgot-password').onclick=()=>manage('recover');
  $('#manage-password').onclick=()=>manage('password');
  $('#rotate-key').onclick=()=>manage('rotate');
  $('#upgrade').onclick=()=>manage('setup');
  $('#manage-hello').onclick=()=>manage('hello');
  $('#unlock-hello').onclick=()=>submitDialog($('#unlock-form'),async()=>{
    await unlock('hello',await hello(getStatus().hello));
  });
  function render() {
    const {options,hello:enrolled}=getStatus();
    for (const field of controls.elements) {
      if (field.type==='checkbox') field.checked=options[field.name];
      else field.value=options[field.name];
    }
    for (const label of controls.querySelectorAll('.native-control')) label.hidden=!native;
    controls.dispatchEvent(new Event('protection-render'));
    $('#desktop-help').hidden=!native;
    $('#manage-hello').hidden=!native || !enrolled;
    $('#manage-hello').textContent=enrolled?'Disable Windows Hello':'Enable Windows Hello';
    $('#hello-help').textContent=native?'Optional on devices with a compatible Windows Hello passkey (PRF). Exports still require your password.':'Use the desktop app for Windows locking, capture protection, clipboard clearing and Windows Hello.';
    if (native && !enrolled) {
      Promise.resolve(window.PublicKeyCredential?.isUserVerifyingPlatformAuthenticatorAvailable?.())
        .catch(()=>false).then(available=>{
          $('#manage-hello').hidden=!available;
          if (!available) $('#hello-help').textContent='Windows Hello is unavailable on this device. Use your workspace password.';
        });
    }
  }
  controls.onchange=async()=>{
    const {idle,clipboard,minimize,capture}=controls.elements;
    const error=$('#protection-error');
    error.hidden=true;
    controls.inert=true;
    try {
      setStatus(await api('protection','PUT',{idle:+idle.value,clipboard:+clipboard.value,minimize:minimize.checked,capture:capture.checked}));
      notify('Protection settings saved.');
    } catch(e) {error.textContent=e.message;error.hidden=false;notify(e.message);}
    finally {controls.inert=false;render();}
  };
  function toggle() {
    if (!isOpen()) return;
    if (shield.open) shield.close();
    else {stopMotion();shield.showModal();}
  }
  shield.oncancel=event=>event.preventDefault();
  $('#shield-now').onclick=$('#unshield').onclick=toggle;
  $('#quick-lock').onclick=$('#shield-lock').onclick=lock;
  window.addEventListener('workspace-lock',lock);
  window.addEventListener('workspace-shield',toggle);
  window.addEventListener('keydown',event=>{
    if (!event.ctrlKey || !isOpen() || event.altKey) return;
    if (event.code==='KeyL' || event.code==='KeyH' && event.shiftKey) {
      event.preventDefault();
      if (!event.repeat) (event.code==='KeyL'?lock:toggle)();
    }
  },true);
  function start(status) {
    native=!!status.desktop && !!window.wallflower;
    if(native && status.hello){
      Promise.resolve(window.PublicKeyCredential?.isUserVerifyingPlatformAuthenticatorAvailable?.())
        .catch(()=>false).then(available=>{$('#unlock-hello').hidden=!available;});
    }
    if (status.setup!=='upgrade') return;
    $('#lock-title').textContent='Protect your workspace';
    $('#lock-subtitle').hidden=true;
    $('#lock-guidance').hidden=false;
    $('#lock-guidance').textContent='Close older Wallflower windows before upgrading. Set a password to encrypt existing data and receive an offline recovery key.';
    $('#upgrade').hidden=false;
    $('#unlock-form').hidden=true;
  }
  return {render,start,finish};
}
