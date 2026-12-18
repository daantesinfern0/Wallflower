import { randomBytes } from 'node:crypto';

export function workspaceAccess(vault, base, onLock=()=>{}) {
  let session, timer, busy=false, failures=0, retryAfter=0, generation=0;
  const idleMs=()=>vault.options.idle*60000;
  const cookieName='wallflower_session';
  const cookie=(value,suffix='')=>cookieName+'='+value+'; Path='+base+'/; HttpOnly; SameSite=Strict'+suffix;
  const requestToken=request=>request.headers.cookie?.split(/;\s*/)
    .find(value=>value.startsWith(cookieName+'='))?.slice(cookieName.length+1);
  function forceLock() {
    generation++;
    clearTimeout(timer);
    session=undefined;
    vault.lock();
    onLock();
  }
  function expire() {
    if (session && Date.now() >= session.activeAt+idleMs()) forceLock();
  }
  function schedule() {
    clearTimeout(timer);
    if (!session) return;
    timer=setTimeout(()=>{expire();schedule();},Math.max(1,session.activeAt+idleMs()-Date.now())).unref();
  }
  function getSession(request) {
    expire();
    return session && requestToken(request)===session.token ? session : null;
  }
  function status(request) {
    const active=getSession(request);
    return {...vault.status(),unlocked:!!active,idleMs:idleMs(),activeAt:active?.activeAt,options:active?vault.options:undefined};
  }
  function start(response) {
    session={token:randomBytes(32).toString('hex'),activeAt:Date.now()};
    response.setHeader('Set-Cookie',cookie(session.token));
    schedule();
    return {...vault.status(),unlocked:true,idleMs:idleMs(),activeAt:session.activeAt,options:vault.options};
  }
  async function attempt(work) {
    if (busy || Date.now()<retryAfter) throw new Error('Wait briefly before trying again.');
    busy=true;
    const epoch=generation;
    try {
      const result=await work(()=>generation===epoch);
      failures=0;
      return result;
    } catch(error) {
      if (++failures>=5) retryAfter=Date.now()+Math.min(300000,15000*2**(failures-5));
      throw error;
    } finally {busy=false;}
  }
  const verify=async password=>{
    if (!await vault.verify(password)) throw new Error('Incorrect workspace password.');
  };
  return {
    getSession,status,forceLock,
    async enter(action,body,response) {
      expire();
      if (session) throw new Error('A workspace is already open. Lock it before continuing.');
      return attempt(async valid=>{
        if (action==='setup') return {code:await vault.setup(body,valid)};
        if (!vault.ready) throw new Error('Complete workspace setup first.');
        if (action==='recover') return {code:await vault.recover(body,valid)};
        if (action==='hello') vault.hello(body.secret);
        else await vault.unlock(body.password,valid);
        return start(response);
      });
    },
    authorizeTransfer(request,password) {
      const active=getSession(request);
      if (!active) return false;
      return attempt(async()=>{await verify(password);return getSession(request)===active;});
    },
    manage(request,response,action,body) {
      const active=getSession(request);
      if (!active) return false;
      return attempt(async()=>{
        await verify(body.current);
        const valid=()=>getSession(request)===active;
        if (!valid()) return false;
        if (action==='rotate') return {code:vault.rotate()};
        if (action==='hello') {
          vault.enrollHello(body.id,body.secret);
          return status(request);
        }
        await vault.change(body,valid);
        return start(response);
      });
    },
    activity(current,ageMs) {
      if (!Number.isInteger(ageMs) || ageMs<0 || ageMs>=idleMs()) throw new Error('Invalid activity time.');
      current.activeAt=Math.max(current.activeAt,Date.now()-ageMs);
      schedule();
    },
    lock(request,response) {
      if (getSession(request)) forceLock();
      response.setHeader('Set-Cookie',cookie('','; Max-Age=0'));
    }
  };
}
