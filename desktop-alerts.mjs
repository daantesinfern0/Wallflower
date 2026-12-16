import { execFile } from 'node:child_process';
import { join } from 'node:path';

export function desktopMessage(feed,now=new Date()) {
  if (!feed.settings.desktop || feed.muted) return;
  const pending=feed.items.filter(i=>i.due && !i.status && !i.delivered);
  if (!pending.length) return;
  const next=pending.find(i=>i.kind==='session');
  const minutes=next && Math.max(1,Math.ceil((next.stamp-now)/60000));
  const text=next ? 'A session starts in '+minutes+(minutes===1?' minute.':' minutes.') :
    'You have reminders to review in Wallflower.';
  return {text,keys:pending.map(i=>i.key)};
}

export function windowsAlert(text) {
  const shell=join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
  const script=`
    $ErrorActionPreference='Stop'
    Add-Type -AssemblyName System.Windows.Forms
    Add-Type -AssemblyName System.Drawing
    $icon=New-Object System.Windows.Forms.NotifyIcon
    try {
      $icon.Icon=[System.Drawing.SystemIcons]::Information
      $icon.Text='Wallflower'
      $icon.Visible=$true
      $icon.ShowBalloonTip(8000,'Wallflower',[Console]::ReadLine(),[System.Windows.Forms.ToolTipIcon]::Info)
      [Console]::WriteLine('sent')
      for ($i=0; $i -lt 100; $i++) {
        [System.Windows.Forms.Application]::DoEvents()
        Start-Sleep -Milliseconds 100
      }
    } finally {
      $icon.Dispose()
    }`;
  return new Promise((resolve,reject)=>{
    const child=execFile(shell,['-NoProfile','-NonInteractive','-Command',script],
      {windowsHide:true,timeout:20000},()=>reject(new Error('Windows notification unavailable.')));
    child.stdin.on('error',reject);
    child.stdout.on('data',chunk=>{ if (String(chunk).includes('sent')) resolve(); });
    child.stdin.end(text+'\n');
  });
}

export function startDesktopAlerts(reminders,send=windowsAlert) {
  let timer, sending=false, failure=false, retryAfter=0;
  async function tick() {
    if (sending || Date.now()<retryAfter) return;
    try {
      if (!reminders.desktopEnabled()) return;
      const message=desktopMessage(reminders.get());
      if (!message) return;
      sending=true;
      await send(message.text);
      reminders.delivered(message.keys);
      failure=false;
    } catch {
      failure=true;
      retryAfter=Date.now()+300000;
    } finally { sending=false; }
  }
  return {
    start() { timer ??= setInterval(tick,10000).unref(); },
    stop() { clearInterval(timer); timer=undefined; },
    error:()=>failure,
    tick
  };
}
