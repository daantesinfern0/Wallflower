const {app,BrowserWindow,ipcMain,powerMonitor,session,shell,clipboard,dialog}=require('electron');
const {join}=require('node:path');
const {createHash}=require('node:crypto');

app.setName('Wallflower');
app.commandLine.appendSwitch('disable-background-networking');
app.commandLine.appendSwitch('host-resolver-rules','MAP localhost 127.0.0.1');
app.commandLine.appendSwitch('disable-component-update');
let win,options,url,clearTimer,copied,locking=false;
function fingerprint() {
  return createHash('sha256').update(clipboard.readText()).digest('hex');
}
function clearCopy() {
  clearTimeout(clearTimer);
  if (copied && copied===fingerprint()) clipboard.clear();
  copied=null;
}
function watchCopy() {
  clearTimeout(clearTimer);
  copied=options.clipboard && clipboard.readText() ? fingerprint() : null;
  if (copied) clearTimer=setTimeout(clearCopy,options.clipboard*1000);
}
function lock() {
  if (!win || locking) return;
  locking=true;
  clearCopy();
  win.setOpacity(0);
  process.send('lock');
}
function open() {
  const local=session.fromPartition('wallflower',{cache:false});
  local.setPermissionRequestHandler((_,__,callback)=>callback(false));
  local.setPermissionCheckHandler(()=>false);
  local.webRequest.onBeforeRequest(({url:address},done)=>{
    done({cancel:!address.startsWith(url) && !address.startsWith('blob:'+new URL(url).origin+'/') && !address.startsWith('data:')});
  });
  win=new BrowserWindow({width:1360,height:850,minWidth:970,minHeight:630,backgroundColor:'#191b19',
    autoHideMenuBar:true,show:false,title:'Wallflower',webPreferences:{session:local,
      sandbox:true,contextIsolation:true,nodeIntegration:false,webSecurity:true,spellcheck:false,
      devTools:false,preload:join(__dirname,'preload.cjs')}});
  win.removeMenu();
  win.setContentProtection(options.capture);
  const contents=win.webContents;
  contents.on('will-navigate',(event,next)=>{if (!next.startsWith(url)) event.preventDefault();});
  contents.setWindowOpenHandler(({url:target})=>{
    if (/^https?:\/\//i.test(target)) {
      const address=new URL(target);
      dialog.showMessageBox(win,{type:'question',title:'External link',message:'Open '+address.hostname+' in your browser?',
        detail:'This website is outside Wallflower and may receive network information.',buttons:['Cancel','Open website'],defaultId:0,cancelId:0})
        .then(({response})=>{if(response===1) shell.openExternal(address.href).catch(()=>{});});
    }
    return {action:'deny'};
  });
  ipcMain.on('clipboard',(event,text)=>{
    if (event.senderFrame!==contents.mainFrame || !event.senderFrame.url.startsWith(url) || locking) return;
    if (typeof text==='string') {clipboard.writeText(text);watchCopy();}
    else if (text===null) clearCopy();
    else watchCopy();
  });
  contents.on('before-input-event',(event,input)=>{
    if (!input.control || input.alt || input.type!=='keyDown') return;
    if (input.code==='KeyL' || input.shift && input.code==='KeyH') {
      event.preventDefault();
      if (!input.isAutoRepeat) contents.send('shortcut',input.code==='KeyL'?'lock':'shield');
    }
  });
  win.on('minimize',()=>{if (options.minimize) lock();});
  powerMonitor.on('lock-screen',lock);
  powerMonitor.on('suspend',lock);
  contents.on('render-process-gone',lock);
  contents.on('will-prevent-unload',event=>{ if (locking) event.preventDefault(); });
  contents.on('did-finish-load',()=>{
    if (!locking && contents.getURL().startsWith(url)) win.setOpacity(1);
  });
  win.once('ready-to-show',()=>win.show());
  win.on('closed',()=>{win=null;app.quit();});
  contents.loadURL(url);
}
app.on('before-quit',clearCopy);
process.on('disconnect',()=>app.quit());
process.on('message',message=>{
  if (message.quit) return app.quit();
  if (message.options) {
    options=message.options;
    win?.setContentProtection(options.capture);
  }
  if (message.url && !win) {
    url=message.url;
    open();
  }
  if (message.locked && win) {
    const contents=win.webContents;
    contents.loadURL('about:blank').then(()=>{
      locking=false;
      return contents.loadURL(url);
    }).catch(()=>app.quit());
  }
});
app.whenReady().then(()=>process.send('ready'));
