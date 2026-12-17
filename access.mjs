import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const derive = promisify(scrypt);
const idleMs = 5 * 60 * 1000;
const cookieName = 'wallflower_session';
const randomToken = () => randomBytes(24).toString('hex');
const hash = (password, salt) => derive(password, salt, 64, { N: 32768, maxmem: 64 * 1024 * 1024 });

async function verify(password, stored) {
  const [salt, digest] = stored.split(':');
  const actual = await hash(password, salt);
  return timingSafeEqual(actual, Buffer.from(digest, 'hex'));
}

export function workspaceAccess(store, base) {
  let session;
  let failures = 0;
  let retryAfter = 0;
  let verifying = false;
  const cookie = (value, suffix = '') => cookieName + '=' + value +
    '; Path=' + base + '/; HttpOnly; SameSite=Strict' + suffix;
  const requestToken = request => request.headers.cookie?.split(/;\s*/)
    .find(value => value.startsWith(cookieName + '='))?.slice(cookieName.length + 1);
  function getSession(request) {
    if (!session || requestToken(request) !== session.token) return null;
    if (Date.now() >= session.activeAt + idleMs || session.credential !== store.getPassword()) {
      session = undefined;
      return null;
    }
    return session;
  }
  function startSession(response, credential) {
    session = { token: randomToken(), activeAt: Date.now(), credential };
    response.setHeader('Set-Cookie', cookie(session.token));
  }

  return {
    getSession,
    async authorizeTransfer(request, password) {
      const active = getSession(request);
      if (!active?.credential) throw new Error('Set a workspace password in Settings first.');
      if (verifying || Date.now() < retryAfter) throw new Error('Wait briefly before trying again.');
      verifying = true;
      try {
        if (typeof password !== 'string' || password.length > 256 || !(await verify(password, active.credential))) {
          if (++failures >= 5) { retryAfter = Date.now() + 15000; failures = 0; }
          throw new Error('Incorrect workspace password.');
        }
        failures = 0;
        return active === getSession(request);
      } finally { verifying = false; }
    },
    status(request) {
      const active = getSession(request);
      return { hasPassword: Boolean(store.getPassword()), unlocked: Boolean(active), idleMs, activeAt: active?.activeAt };
    },
    async unlock(password, response) {
      if (typeof password !== 'string' || password.length > 256) throw new Error('Enter a valid password.');
      const credential = store.getPassword();
      if (credential) {
        if (Date.now() < retryAfter || verifying) throw new Error('Wait briefly before trying again.');
        verifying = true;
        try {
          if (!(await verify(password, credential))) {
            failures++;
            if (failures >= 5) {
              retryAfter = Date.now() + 15000;
              failures = 0;
            }
            throw new Error('Incorrect password.');
          }
        } finally {
          verifying = false;
        }
      }
      if (credential !== store.getPassword()) throw new Error('The password changed. Try again.');
      failures = 0;
      retryAfter = 0;
      startSession(response, credential);
      return { hasPassword: Boolean(credential), unlocked: true, idleMs, activeAt: session.activeAt };
    },
    lock(request, response) {
      if (session && requestToken(request) === session.token) session = undefined;
      response.setHeader('Set-Cookie', cookie('', '; Max-Age=0'));
    },
    activity(current, ageMs) {
      if (!Number.isInteger(ageMs) || ageMs < 0 || ageMs >= idleMs) throw new Error('Invalid activity time.');
      current.activeAt = Math.max(current.activeAt, Date.now() - ageMs);
    },
    async updatePassword(request, response, { current, next, confirmation }, initialProfile) {
      const active = getSession(request);
      if (!active) return false;
      if ([current, next, confirmation].some(value => typeof value !== 'string' || value.length > 256)) {
        throw new Error('Passwords must contain at most 256 characters.');
      }
      if (next !== confirmation) throw new Error('The new passwords do not match.');
      if (next && next.length < 8) throw new Error('Use at least 8 characters for the new password.');
      const old = active.credential;
      if (old && !(await verify(current, old))) throw new Error('The current password is incorrect.');
      let digest = '';
      if (next) {
        const salt = randomToken();
        digest = salt + ':' + (await hash(next, salt)).toString('hex');
      }
      if (getSession(request) !== active) return false;
      store.setPassword(old, digest, initialProfile);
      startSession(response, digest);
      return true;
    }
  };
}
