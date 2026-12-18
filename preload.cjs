const {contextBridge,ipcRenderer}=require('electron');

const requestClipboard=text=>ipcRenderer.invoke('clipboard',text).catch(()=>false);
contextBridge.exposeInMainWorld('wallflower',{
  copy:text=>typeof text==='string' && requestClipboard(text),
  clear:()=>requestClipboard(null)
});
for (const event of ['copy','cut']) window.addEventListener(event,()=>{
  setTimeout(()=>requestClipboard(),0);
},true);
ipcRenderer.on('shortcut',(_,action)=>window.dispatchEvent(new CustomEvent('workspace-'+action)));
