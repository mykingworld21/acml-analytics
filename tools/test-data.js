#!/usr/bin/env node
// Makes invented, locked test data, so tests never need the real data or its passphrase.
//   node tools/test-data.js <folder>   copies the web app there with that data beside it
'use strict';
const fs = require('fs'), path = require('path');
const { makeKey, lock } = require('./lock');
const PASSPHRASE = 'only for testing';
function readable() {
  const day = '2026-01-02', url = 'https://example.com/', ids = [1, 2, 3, 4, 5, 6, 7, 8];
  return {
    schemaVersion: 1, company: 'Test company', updatedOn: '2026-01-02T07:30:00+05:30', notes: 'Invented test data.',
    risks: ids.map(n => ({ id: 'R' + n, title: 'Test risk ' + n, category: n % 2 ? 'Safety' : 'Finance', summary: 'Invented summary.', impact: n % 5 + 1, likelihood: 4, score: (n % 5 + 1) * 4, trend: 'flat',
      evidence: [{ text: 'Invented fact.', asOf: day, type: 'fact', sourceIds: ['S1'], ...(n === 2 ? { outdated: { reason: 'Test reason.' } } : {}) }], actions: ['Test action'], indicators: ['Test indicator'] })),
    news: ids.map(n => ({ id: 'N' + n, title: 'Test news ' + n, date: day, scope: 'India', url, riskIds: ['R1'], sourceId: 'S1', summary: 'Invented news.' })),
    financials: [{ metric: 'Test income', unit: 'Rs crore', values: [{ period: 'FY1', value: 10 }, { period: 'FY2', value: -4 }], sourceIds: ['S1'] }],
    whatsNew: [{ date: day, text: 'Invented update.', riskIds: ['R1'] }], sources: [{ id: 'S1', title: 'Test source', url, publisher: 'Test publisher' }],
    pendingActivities: [{ id: 'P1', title: 'Test activity', rationale: 'Invented reason.', status: 'pending', addedOn: day }],
    decisions: [{ id: 'D1', title: 'Test decision', category: 'Test', decision: 'Invented.', rationale: 'Invented reason.', decidedOn: day }]
  };
}
module.exports = { PASSPHRASE, readable, key: () => makeKey(PASSPHRASE), lock };
if (require.main === module) (async () => {
  const to = path.resolve(process.argv[2]), root = path.join(__dirname, '..');
  if (!path.relative(root, to).startsWith('..')) throw new Error('Give a folder outside this repository');
  fs.mkdirSync(to, { recursive: true });
  for (const f of ['index.html', 'shell.js', 'sw.js', 'layout.html', 'manifest.webmanifest', 'icons']) fs.cpSync(path.join(root, f), path.join(to, f), { recursive: true });
  fs.writeFileSync(path.join(to, 'data.json'), JSON.stringify(await lock(readable(), await makeKey(PASSPHRASE))));
})();
