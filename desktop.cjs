const {app,BrowserWindow,ipcMain,powerMonitor,session,shell,clipboard,dialog}=require('electron');
const {join}=require('node:path');
const protectedClipboard=require('./clipboard.cjs')(clipboard);

app.setName('Wallflower');
app.commandLine.appendSwitch('disable-background-networking');
app.commandLine.appendSwitch('host-resolver-rules','MAP localhost 127.0.0.1');
app.commandLine.appendSwitch('disable-component-update');
let win,options,url,locking=false;
function lock() {
  if (!win || locking) return;
  locking=true;
  protectedClipboard.clear();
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
  const windows=process.platform==='win32';
  win=new BrowserWindow({width:1360,height:850,minWidth:windows?640:970,minHeight:windows?400:630,backgroundColor:'#15181d',
    ...(windows && {titleBarStyle:'hidden',titleBarOverlay:{height:60,color:'#15181d',symbolColor:'#f0f2f6'}}),
    icon:join(__dirname,'branding','wallflower.ico'),autoHideMenuBar:true,show:false,title:'Wallflower',webPreferences:{session:local,
      sandbox:true,contextIsolation:true,nodeIntegration:false,webSecurity:true,spellcheck:false,
      devTools:false,preload:join(__dirname,'preload.cjs')}});
  win.removeMenu();
  win.setContentProtection(options.capture);
  const contents=win.webContents;
  if (windows) ipcMain.on('caption-colors',(event,color,symbolColor)=>{
    if (event.senderFrame!==contents.mainFrame || !event.senderFrame.url.startsWith(url)) return;
    if ([color,symbolColor].every(c=>typeof c==='string' && /^#[0-9a-f]{6}$/i.test(c)))
      win.setTitleBarOverlay({color,symbolColor});
  });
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
  ipcMain.handle('clipboard',(event,text)=>{
    if (event.senderFrame!==contents.mainFrame || !event.senderFrame.url.startsWith(url) || locking) return false;
    if (typeof text==='string') return protectedClipboard.copy(text,options.clipboard);
    if (text===null) return protectedClipboard.clear();
    return protectedClipboard.watch(options.clipboard);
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
  win.on('closed',()=>{if (process.connected) process.send('closed');win=null;app.quit();});
  contents.loadURL(url);
}
let quitting=false;
app.on('before-quit',event=>{
  if (quitting) return;
  event.preventDefault();
  quitting=true;
  Promise.race([protectedClipboard.clear(),new Promise(resolve=>setTimeout(resolve,1500))])
    .then(()=>app.quit());
});
process.on('disconnect',()=>app.quit());
process.on('message',message=>{
  if (message.picker && win && !locking) {
    const options=message.kind==='folder'
      ? {title:'Choose a backup folder',properties:['openDirectory','createDirectory']}
      : {title:'Choose a Wallflower backup',properties:['openFile'],filters:[{name:'Wallflower',extensions:['wallflower']}]};
    dialog.showOpenDialog(win,options).then(result=>result.filePaths[0]).catch(()=>undefined)
      .then(path=>{if (process.connected) process.send({picker:message.picker,path});});
  }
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
