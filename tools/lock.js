// Locks and unlocks data.json. The same format is read by layout.html.
// Set or change the passphrase:  node tools/lock.js <private folder>
//   reads passphrase.txt in that folder and writes key.json beside it.
// The private folder must never be inside this repository.
'use strict';
const fs = require('fs'), path = require('path');
const { webcrypto: { subtle }, randomBytes } = require('crypto');
const ITERATIONS = 600000;
const b64 = b => Buffer.from(b).toString('base64');
const aad = on => Buffer.from('acml-1|' + on);

async function makeKey(passphrase, salt = randomBytes(16)) {
  const words = passphrase.normalize('NFKC').toLowerCase().replace(/[\s-]+/g, ' ').trim();
  const base = await subtle.importKey('raw', Buffer.from(words), 'PBKDF2', false, ['deriveBits']);
  const raw = await subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ITERATIONS }, base, 256);
  return { iterations: ITERATIONS, salt: b64(salt), keyId: Buffer.from(await subtle.digest('SHA-256', raw)).subarray(0, 8).toString('hex'), key: b64(raw) };
}
async function lock(data, k) {
  const iv = randomBytes(12);  // new for every edition
  const key = await subtle.importKey('raw', Buffer.from(k.key, 'base64'), 'AES-GCM', false, ['encrypt']);
  const sealed = await subtle.encrypt({ name: 'AES-GCM', iv, additionalData: aad(data.updatedOn) }, key, Buffer.from(JSON.stringify(data)));
  // The app shell needs company, updatedOn and a non-empty risks list in clear.
  return { schemaVersion: 1, company: 'ACML', updatedOn: data.updatedOn, risks: [{ locked: true }],
    locked: { v: 1, kdf: 'PBKDF2-SHA256', iterations: k.iterations, salt: k.salt, keyId: k.keyId, iv: b64(iv), data: b64(sealed) } };
}
async function unlock(file, k) {
  const key = await subtle.importKey('raw', Buffer.from(k.key, 'base64'), 'AES-GCM', false, ['decrypt']);
  const plain = await subtle.decrypt({ name: 'AES-GCM', iv: Buffer.from(file.locked.iv, 'base64'), additionalData: aad(file.updatedOn) }, key, Buffer.from(file.locked.data, 'base64'));
  return JSON.parse(Buffer.from(plain).toString());
}
module.exports = { makeKey, lock, unlock };

if (require.main === module) (async () => {
  const dir = path.resolve(process.argv[2] || '');
  if (!process.argv[2] || !path.relative(path.join(__dirname, '..'), dir).startsWith('..')) throw new Error('Give a private folder outside this repository');
  const k = await makeKey(fs.readFileSync(path.join(dir, 'passphrase.txt'), 'utf8'));
  fs.writeFileSync(path.join(dir, 'key.json'), JSON.stringify(k, null, 1));
  console.log('key.json written, key id ' + k.keyId);
})().catch(e => { console.error(e.message); process.exit(1); });
