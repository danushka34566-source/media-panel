const { randomBytes, scryptSync, timingSafeEqual, createHmac, createHash } = require('node:crypto');
const { readFile, writeFile, rename } = require('node:fs/promises');
const defaults = { retainSessions: true, reauthDays: 30, autoRegister: true, processorEnabled: false, lockOnLaunch: true, idleMinutes: 15 };
const digest = value => createHash('sha256').update(value).digest('hex');
const same = (a, b) => typeof a === 'string' && typeof b === 'string' && a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
function totp(secret, counter) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const char of secret) bits += alphabet.indexOf(char).toString(2).padStart(5, '0');
  const bytes = Buffer.from((bits.match(/.{8}/g) ?? []).map(byte => parseInt(byte, 2)));
  const moving = Buffer.alloc(8); moving.writeBigUInt64BE(BigInt(counter));
  const hash = createHmac('sha1', bytes).update(moving).digest();
  const offset = hash.at(-1) & 15;
  return String((hash.readUInt32BE(offset) & 0x7fffffff) % 1000000).padStart(6, '0');
}
function newTotpSecret() {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const bits = [...randomBytes(20)].map(byte => byte.toString(2).padStart(8, '0')).join('');
  return bits.match(/.{5}/g).map(part => alphabet[parseInt(part, 2)]).join('');
}
function validatedPreferences(input) {
  const value = { ...defaults };
  for (const key of ['retainSessions', 'autoRegister', 'processorEnabled', 'lockOnLaunch']) if (typeof input?.[key] === 'boolean') value[key] = input[key];
  if ([1,7,30].includes(input?.reauthDays)) value.reauthDays = input.reauthDays;
  if ([0,5,15,30,60].includes(input?.idleMinutes)) value.idleMinutes = input.idleMinutes;
  return value;
}
function createAppSettings({ safeStorage, file, now = Date.now, passkeys }) {
  let prefs = { ...defaults }, security = {}, locked = false, pendingTotp;
  let operations = Promise.resolve();
  let lockRevision = 0;
  async function save() {
    if (!await safeStorage.isAsyncEncryptionAvailable()) throw new Error('Windows secure storage is unavailable.');
    await writeFile(file + '.tmp', await safeStorage.encryptStringAsync(JSON.stringify({ prefs, security })));
    await rename(file + '.tmp', file);
  }
  function methods() { return ['passkey','authenticator','pin','password'].filter(method => method === 'passkey' ? security.passkeys?.length : method === 'authenticator' ? security.totpSecret : security[method+'Hash']); }
  function snapshot() { return { ...prefs, locked, lockEnabled: methods().length > 0, methods: methods(), passwordEnabled: Boolean(security.passwordHash), pinEnabled: Boolean(security.pinHash), passkeys: (security.passkeys ?? []).map(({id,name})=>({id,name})), authenticatorEnabled: Boolean(security.totpSecret) }; }
  function requireUnlocked() { if (locked) throw new Error('Unlock Nileframe first.'); }
  function recoveryIfNeeded() { if (security.recoveryHash) return; const recovery = randomBytes(24).toString('base64url'); security.recoveryHash = digest(recovery); return recovery; }
  function checkRevision(revision) { if (revision !== lockRevision) throw new Error('The app was locked again. Please try unlocking again.'); }
  async function load() {
    let encrypted;
    try { encrypted = await readFile(file); } catch (error) { if (error.code === 'ENOENT') return snapshot(); throw error; }
    if (!await safeStorage.isAsyncEncryptionAvailable()) throw new Error('Windows secure storage is unavailable.');
    const { result } = await safeStorage.decryptStringAsync(encrypted);
    const value = JSON.parse(result);
    prefs = validatedPreferences(value.prefs); security = value.security ?? {};
    locked = Boolean(methods().length && prefs.lockOnLaunch);
    return snapshot();
  }
  async function authorize(proof, legacyCode) {
    const revision = lockRevision;
    if (!methods().length) return;
    if ((security.retryAt ?? 0) > now()) throw new Error('Too many attempts. Please wait before trying again.');
    const legacy = typeof proof === 'string';
    const method = legacy ? 'password' : proof?.method;
    const value = legacy ? proof : proof?.value;
    let valid = false, counter;
    if (method === 'passkey' && security.passkeys?.length && passkeys) {
      const result = await passkeys.authenticate(security.passkeys);
      checkRevision(revision);
      const key = security.passkeys.find(key=>key.id === result.id);
      if (key) { key.counter = result.counter; valid = true; }
    } else if (['password','pin'].includes(method) && security[method+'Hash']) {
      valid = typeof value === 'string' && value.length <= 1024 && same(scryptSync(value,security[method+'Salt'] ?? security.salt,64).toString('hex'),security[method+'Hash']);
    } else if (method === 'authenticator' && security.totpSecret && /^\d{6}$/.test(value ?? '')) {
      const current = Math.floor(now()/30000);
      counter = [current-1,current,current+1].find(step=>step > (security.lastCounter ?? -1) && same(totp(security.totpSecret,step),value));
      valid = counter !== undefined;
    }
    // Older clients keep their original password plus authenticator contract.
    if (legacy && security.totpSecret) {
      const current = Math.floor(now()/30000);
      counter = /^\d{6}$/.test(legacyCode ?? '') ? [current-1,current,current+1].find(step=>step > (security.lastCounter ?? -1) && same(totp(security.totpSecret,step),legacyCode)) : undefined;
      valid = valid && counter !== undefined;
    }
    if (!valid) {
      security.failures = (security.failures ?? 0)+1;
      security.retryAt = now() + (security.failures >= 5 ? Math.min(300000,1000 * 2 ** Math.min(security.failures-5,9)) : 0);
      await save(); throw new Error('The app unlock method is incorrect.');
    }
    security.failures = 0; security.retryAt = 0;
    if (counter !== undefined) security.lastCounter = counter;
    await save();
  }
  const api = {
    async setPin({pin,confirmPin,proof}) {
      requireUnlocked(); await authorize(proof); requireUnlocked();
      if (typeof pin !== 'string' || !/^\d{6,12}$/.test(pin) || pin !== confirmPin) throw new Error('Use a matching PIN of 6 to 12 digits.');
      const previous = {...security};
      const salt = randomBytes(16).toString('hex');
      security = {...security,pinSalt:salt,pinHash:scryptSync(pin,salt,64).toString('hex')};
      const recovery = recoveryIfNeeded();
      try { await save(); } catch(error) { security=previous;throw error; }
      return {...snapshot(),recovery};
    },
    async addPasskey(proof) {
      requireUnlocked(); await authorize(proof); requireUnlocked();
      if (!passkeys) throw new Error('Passkeys are unavailable on this device.');
      if ((security.passkeys?.length ?? 0) >= 3) throw new Error('This app already has three passkeys.');
      const revision = lockRevision;
      const userId = security.passkeyUser ?? randomBytes(32).toString('base64url');
      const credential = await passkeys.register(security.passkeys ?? [],userId);
      checkRevision(revision); requireUnlocked();
      if ((security.passkeys ?? []).some(key=>key.id===credential.id)) throw new Error('This passkey is already added.');
      const previous = security;
      let nameIndex = 1;
      while ((security.passkeys ?? []).some(key=>key.name==='Passkey '+nameIndex)) nameIndex++;
      security = {...security,passkeyUser:userId,passkeys:[...(security.passkeys ?? []),{...credential,name:'Passkey '+nameIndex}]};
      const recovery = recoveryIfNeeded();
      try { await save(); } catch(error) { security=previous;throw error; }
      return {...snapshot(),recovery};
    },
    async removeMethod(method, id, proof) {
      requireUnlocked(); await authorize(proof); requireUnlocked();
      if (!methods().includes(method)) throw new Error('This unlock method is not configured.');
      const previous = security;
      security = {...security};
      if (method==='passkey') security.passkeys=(security.passkeys ?? []).filter(key=>key.id!==id);
      else if (method==='authenticator') { delete security.totpSecret; delete security.lastCounter; }
      else { delete security[method+'Hash']; delete security[method+'Salt']; }
      if (!methods().length) {security=previous;throw new Error('Add another unlock method first, or disable app lock.');}
      try { await save(); } catch(error) {security=previous;throw error;}
      pendingTotp=undefined;return snapshot();
    },
    load, snapshot,
    isLocked: () => locked,
    lock() { if (methods().length) { lockRevision++; locked = true; pendingTotp = undefined; } return snapshot(); },
    async unlock(password, code, revision) {
      if (revision !== lockRevision) throw new Error('The app was locked again. Please try unlocking again.');
      await authorize(password, code);
      if (revision !== lockRevision) throw new Error('The app was locked again. Please try unlocking again.');
      locked = false; return snapshot();
    },
    async update(input) {
      if (locked) throw new Error('Unlock Nileframe first.');
      const previous = prefs; prefs = validatedPreferences({ ...prefs, ...input });
      try { await save(); } catch (error) { prefs = previous; throw error; }
      return snapshot();
    },
    async setPassword({ currentPassword, currentCode, password, confirmPassword, proof }) {
      if (locked) throw new Error('Unlock Nileframe first.');
      await authorize(proof ?? currentPassword, currentCode);
      if (locked) throw new Error('Unlock Nileframe first.');
      if (typeof password !== 'string' || password.length < 8 || password.length > 1024 || password !== confirmPassword) throw new Error('Use a matching app password of at least eight characters.');
      const salt = randomBytes(16).toString('hex');
      const recovery = randomBytes(24).toString('base64url');
      const previous = security;
      security = { ...security, salt, passwordHash: scryptSync(password,salt,64).toString('hex'), recoveryHash: digest(recovery), failures: 0, retryAt: 0 };
      try { await save(); } catch (error) { security = previous; throw error; }
      return { ...snapshot(), recovery };
    },
    async disableLock(password, code) {
      if (locked) throw new Error('Unlock Nileframe first.');
      await authorize(password,code);
      if (locked) throw new Error('Unlock Nileframe first.');
      const previous = security; security = {};
      try { await save(); } catch (error) { security = previous; throw error; }
      pendingTotp = undefined; return snapshot();
    },
    async beginAuthenticator(password, code) {
      requireUnlocked();
      await authorize(password,code);
      pendingTotp = { secret: newTotpSecret(), expires: now()+300000, revision: lockRevision };
      if (locked) { pendingTotp = undefined; throw new Error('Unlock Nileframe first.'); }
      return { secret: pendingTotp.secret, uri: 'otpauth://totp/Nileframe:Desktop?secret='+pendingTotp.secret+'&issuer=Nileframe&digits=6&period=30' };
    },
    async disableAuthenticator(password, code) {
      if (methods().length === 1 && security.totpSecret) throw new Error('Add another unlock method first, or disable app lock.');
      if (locked) throw new Error('Unlock Nileframe first.');
      await authorize(password,code);
      const previous = security;
      if (locked) throw new Error('Unlock Nileframe first.');
      security = { ...security, totpSecret: undefined, lastCounter: undefined };
      try { await save(); } catch (error) { security = previous; throw error; }
      pendingTotp = undefined; return snapshot();
    },
    async confirmAuthenticator(code) {
      if (locked || !pendingTotp || pendingTotp.revision !== lockRevision || pendingTotp.expires < now()) throw new Error('Start authenticator setup again.');
      pendingTotp.attempts = (pendingTotp.attempts ?? 0)+1;
      if (pendingTotp.attempts > 5) { pendingTotp = undefined; throw new Error('Start authenticator setup again.'); }
      const current = Math.floor(now()/30000);
      const counter = [current-1,current,current+1].find(step => same(totp(pendingTotp.secret,step),code));
      if (counter === undefined) throw new Error('Enter the six-digit code from your authenticator.');
      const previous = security;
      security = { ...security, totpSecret: pendingTotp.secret, lastCounter: counter };
      const recovery = recoveryIfNeeded();
      try { await save(); } catch (error) { security = previous; throw error; }
      pendingTotp = undefined; return { ...snapshot(), recovery };
    },
    async recover(code) {
      if (!security.recoveryHash || typeof code !== 'string' || !same(digest(code.trim()),security.recoveryHash)) throw new Error('The app recovery code is incorrect.');
      const previous = security; security = {};
      try { await save(); } catch (error) { security = previous; throw error; }
      locked = false; pendingTotp = undefined; return snapshot();
    },
  };
  // Serialize the state change and atomic write together, including security
  // attempts, so overlapping renderer actions cannot lose updates or bypass
  // persisted retry limits.
  for (const key of ['setPin','addPasskey','removeMethod','load','unlock','update','setPassword','disableLock','beginAuthenticator','disableAuthenticator','confirmAuthenticator','recover']) {
    const operation = api[key];
    api[key] = (...args) => {
      if (key === 'unlock') args = [args[0], args[1], lockRevision];
      const result = operations.then(() => operation(...args));
      operations = result.catch(() => undefined);
      return result;
    };
  }
  api.flush = () => operations;
  return api;
}
module.exports = { createAppSettings, validatedPreferences, totp };
