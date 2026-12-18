import { createCipheriv, createDecipheriv, randomBytes, hkdfSync } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

function windowsProtection(bytes, protect) {
  const shell = join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const operation = protect ? 'Protect' : 'Unprotect';
  const script = [
    "$ErrorActionPreference='Stop'",
    'Add-Type -AssemblyName System.Security',
    '$bytes=[Convert]::FromBase64String([Console]::ReadLine())',
    '$output=[Security.Cryptography.ProtectedData]::' + operation + "($bytes,$null,'CurrentUser')",
    '[Console]::Write([Convert]::ToBase64String($output))'
  ].join(';');
  try {
    const output = execFileSync(shell, ['-NoProfile', '-NonInteractive', '-Command', script], {
      input: bytes.toString('base64') + '\n', windowsHide: true, timeout: 15000,
      stdio: ['pipe', 'pipe', 'pipe'], encoding: 'utf8'
    });
    const result = Buffer.from(output, 'base64');
    if (protect ? result.length <= 32 : result.length !== 32) throw new Error();
    return result;
  } catch {
    throw new Error('Windows could not unlock encrypted data. Use the original Windows account or restore an encrypted backup.');
  }
}

export function billingVault(db, inMemory, workspaceKey) {
  db.exec('CREATE TABLE IF NOT EXISTS billing_key (singleton INTEGER PRIMARY KEY CHECK(singleton=1), wrapped BLOB NOT NULL)');
  let key = workspaceKey && Buffer.from(hkdfSync('sha256',workspaceKey,'','wallflower/records/v1',32));
  function getKey() {
    if (key) return key;
    const row = db.prepare('SELECT wrapped FROM billing_key WHERE singleton=1').get();
    if (row) return key = windowsProtection(Buffer.from(row.wrapped), false);
    const fresh = randomBytes(32);
    if (!inMemory) db.prepare('INSERT INTO billing_key VALUES (1,?)').run(windowsProtection(fresh, true));
    return key = fresh;
  }
  return {
    seal(id, value) {
      const nonce = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', getKey(), nonce);
      cipher.setAAD(Buffer.from('wallflower/billing/v1/' + id));
      const encrypted = Buffer.concat([cipher.update(JSON.stringify(value)), cipher.final()]);
      return Buffer.concat([nonce, cipher.getAuthTag(), encrypted]);
    },
    open(id, bytes) {
      const cipher = createDecipheriv('aes-256-gcm', getKey(), bytes.subarray(0, 12));
      cipher.setAAD(Buffer.from('wallflower/billing/v1/' + id));
      cipher.setAuthTag(bytes.subarray(12, 28));
      try {
        return JSON.parse(Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()]).toString());
      } catch {
        throw new Error('An encrypted record could not be verified.');
      }
    },
    clear() { key?.fill(0); key = undefined; }
  };
}
