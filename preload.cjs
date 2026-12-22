const {contextBridge,ipcRenderer}=require('electron');

// Mirror the resolved theme, including live System and onboarding previews.
if (process.platform==='win32' && process.isMainFrame) window.addEventListener('DOMContentLoaded',()=>{
  const root=document.documentElement;
  root.classList.add('windows-overlay');
  function syncCaption(){
    const style=getComputedStyle(root);
    ipcRenderer.send('caption-colors',toHex(style.backgroundColor),toHex(style.color));
  }
  function toHex(rgb){
    return '#'+rgb.match(/\d+/g).slice(0,3).map(v=>Number(v).toString(16).padStart(2,'0')).join('');
  }
  new MutationObserver(syncCaption).observe(root,{attributes:true,attributeFilter:['data-theme','data-contrast']});
  syncCaption();
});

const requestClipboard=text=>ipcRenderer.invoke('clipboard',text).catch(()=>false);
contextBridge.exposeInMainWorld('wallflower',{
  copy:text=>typeof text==='string' && requestClipboard(text),
  clear:()=>requestClipboard(null)
});
for (const event of ['copy','cut']) window.addEventListener(event,()=>{
  setTimeout(()=>requestClipboard(),0);
},true);
ipcRenderer.on('shortcut',(_,action)=>window.dispatchEvent(new CustomEvent('workspace-'+action)));
