const {contextBridge,ipcRenderer}=require('electron');

contextBridge.exposeInMainWorld('wallflower',{
  copy:text=>{ if (typeof text==='string') ipcRenderer.send('clipboard',text); },
  clear:()=>ipcRenderer.send('clipboard',null)
});
for (const event of ['copy','cut']) window.addEventListener(event,()=>{
  setTimeout(()=>ipcRenderer.send('clipboard'),0);
},true);
ipcRenderer.on('shortcut',(_,action)=>window.dispatchEvent(new CustomEvent('workspace-'+action)));
