#!/usr/bin/env node
// Publish check. Phones load whatever is on main, so run this before every push.
//   node tools/check.js <private folder>   checks the readable data.json in that folder, and only if
//                                          it passes writes the locked data.json into this repository
//   node tools/check.js                    checks only that this repository's data.json is locked
// The private folder holds data.json (the readable master copy) and key.json (see tools/lock.js).
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const { execFileSync } = require('child_process');
const { lock, unlock } = require('./lock');
const root = path.join(__dirname, '..'), out = path.join(root, 'data.json');
const layout = fs.readFileSync(path.join(root, 'layout.html'), 'utf8');
const errors = [], warnings = [];

// Runs the real layout the way the app does and returns why it refused, or '' if it drew everything.
function tryLayout(fileText, savedKey) {
  return new Promise(resolve => {
    const element = () => ({ hidden: false, style: {}, dataset: {}, scrollTop: 0, classList: { add() {}, remove() {}, contains: () => false }, addEventListener() {}, insertAdjacentHTML() {}, remove() {}, focus() {} });
    const elements = {};
    const get = id => (elements[id] = elements[id] || element());
    const window = {
      crypto: require('crypto').webcrypto,
      Shell: { data: () => fileText, state: () => '{}', status: () => '{"status":"live"}', saveState() {}, recall: () => savedKey, remember() {},
        rendered: (ok, m) => resolve(ok ? (/id="lock"/.test(get('view').innerHTML) ? 'locked' : '') : m) }
    };
    setTimeout(() => resolve('layout gave no answer'), 10000).unref();
    try {
      vm.runInNewContext(layout.match(/<script>([\s\S]*)<\/script>/)[1], { window, document: { getElementById: get, body: element(), addEventListener() {}, querySelector: () => null },
        Intl, Date, console, setTimeout, clearTimeout, atob, btoa, TextEncoder, TextDecoder, Uint8Array });
    } catch (e) { resolve(e.message); }
  });
}
function isLocked(f) {
  return f.locked && f.locked.v === 1 && f.locked.data && f.risks.length === 1 && Object.keys(f.risks[0]).join() === 'locked' &&
    Object.keys(f).sort().join() === 'company,locked,risks,schemaVersion,updatedOn';
}
function finish() {
  warnings.forEach(w => console.log('warning: ' + w));
  errors.forEach(e => console.log('ERROR: ' + e));
  console.log(errors.length ? 'FAILED: do not publish' : 'OK to publish');
  process.exit(errors.length ? 1 : 0);
}

(async () => {
if (!/<meta name="acml-min-shell" content="\d+">/.test(layout)) errors.push('layout.html: acml-min-shell tag missing');
if (!layout.trim().endsWith('</html>')) errors.push('layout.html: does not end with </html>');
if (!process.argv[2]) {
  const f = JSON.parse(fs.readFileSync(out, 'utf8'));
  if (!isLocked(f)) errors.push('data.json is readable by anyone. Publish only the locked form');
  else if (await tryLayout(JSON.stringify(f), '') !== 'locked') errors.push('layout.html does not show the unlock screen');
  finish();
}

const dir = path.resolve(process.argv[2]);
if (!path.relative(root, dir).startsWith('..')) { errors.push('the private folder must be outside this repository'); finish(); }
const text = fs.readFileSync(path.join(dir, 'data.json'), 'utf8');
const key = JSON.parse(fs.readFileSync(path.join(dir, 'key.json'), 'utf8'));
const file = await lock(JSON.parse(text), key);

// 1. The layout must unlock, accept and draw the data, and stay shut without the key.
const verdict = await tryLayout(JSON.stringify(file), key.keyId + ':' + key.key);
if (verdict) errors.push('layout rejected the data: ' + verdict);
if (await tryLayout(JSON.stringify(file), '') !== 'locked') errors.push('layout.html does not ask for the passphrase');

// 2. Publishing rules.
if (!verdict) {
  const d = JSON.parse(text);
  const today = new Date(Date.now() + 5.5 * 36e5).toISOString().slice(0, 10);
  const future = (s, at) => { if (s && s.slice(0, 10) > today.slice(0, s.length)) errors.push(at + ': date is in the future: ' + s); };
  if (!/\+05:30$/.test(d.updatedOn)) errors.push('updatedOn must be India time, ending +05:30');
  if (Date.parse(d.updatedOn) > Date.now() + 6e4) errors.push('updatedOn is in the future');
  if (Object.keys(d).some(k => !['schemaVersion', 'company', 'updatedOn', 'notes', 'risks', 'news', 'financials', 'whatsNew', 'sources', 'pendingActivities', 'decisions'].includes(k))) warnings.push('unknown top-level field');
  const used = new Set();
  d.risks.forEach(r => r.evidence.forEach(e => {
    future(e.asOf, r.id); e.sourceIds.forEach(i => used.add(i));
    if (!e.sourceIds.length) errors.push(r.id + ': evidence without a source');
    if (!['fact', 'inference'].includes(e.type)) errors.push(r.id + ': evidence type must be fact or inference');
  }));
  // Older data must be marked so the app can highlight it.
  const yearAgo = new Date(Date.now() - 365 * 864e5).toISOString().slice(0, 10);
  d.risks.forEach(r => r.evidence.forEach(e => {
    if (!e.outdated && e.type === 'fact' && e.asOf < yearAgo.slice(0, e.asOf.length)) warnings.push(r.id + ': fact as of ' + e.asOf + ' is over a year old but not marked outdated');
  }));
  d.financials.forEach(f => {
    f.sourceIds.forEach(i => used.add(i));
    if (!f.outdated && f.values[f.values.length - 1].value === null) warnings.push(f.metric + ': latest period not disclosed but not marked outdated');
  });
  const links = {}, ids = {};
  d.news.forEach(n => {
    future(n.date, n.id); used.add(n.sourceId);
    if (links[n.url]) warnings.push(n.id + ': same link as ' + links[n.url]);
    if (ids[n.id]) errors.push('repeated news id ' + n.id);
    links[n.url] = n.id; ids[n.id] = 1;
  });
  (d.pendingActivities || []).forEach(p => { future(p.addedOn, p.id); future(p.doneOn, p.id); });
  d.whatsNew.forEach(w => future(w.date, 'whatsNew'));
  d.sources.forEach(s => { future(s.date, s.id); if (!used.has(s.id)) warnings.push(s.id + ': source is not used'); });
  if (/\bsample\b|\blorem\b|\bTODO\b|\bTBD\b/i.test(text)) warnings.push('placeholder-looking text in data.json');

  // 3. Compare with what is published now.
  try {
    let old = JSON.parse(execFileSync('git', ['show', 'origin/main:data.json'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 1 << 26 }));
    if (old.locked) old = await unlock(old, key);
    if (Date.parse(d.updatedOn) < Date.parse(old.updatedOn)) errors.push('updatedOn is older than the published copy, so phones would ignore it');
    old.risks.filter(r => !d.risks.some(x => x.id === r.id)).forEach(r => warnings.push('risk removed: ' + r.id + ' ' + r.title));
    d.risks.forEach(r => { const o = old.risks.find(x => x.id === r.id); if (o && o.score !== r.score) warnings.push(r.id + ' score ' + o.score + ' -> ' + r.score + ' (say why in whatsNew)'); });
    (old.pendingActivities || []).filter(p => !(d.pendingActivities || []).some(x => x.id === p.id)).forEach(p => errors.push('tracked activity removed: ' + p.id + ' (mark it done instead)'));
    (old.decisions || []).filter(x => !(d.decisions || []).some(y => y.id === x.id)).forEach(x => errors.push('decision removed: ' + x.id));
    if (d.news.length < old.news.length * 0.7) errors.push('more than 30% of the news items disappeared');
    if (d.sources.length < old.sources.length * 0.7) errors.push('more than 30% of the sources disappeared');
  } catch (e) { warnings.push('could not compare with the published data.json: ' + e.message); }
}
if (!errors.length) { fs.writeFileSync(out, JSON.stringify(file, null, 1) + '\n'); console.log('locked data.json written'); }
finish();
})();
