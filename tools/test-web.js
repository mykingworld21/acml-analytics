#!/usr/bin/env node
// Tests the web app in Chromium with invented data: lock, live, offline, bad downloads, navigation. Needs Playwright.
// Usage: node tools/test-web.js [folder for screenshots]
'use strict';
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
const { chromium } = require('playwright');
const testData = require('./test-data');
const root = path.join(__dirname, '..'), shots = process.argv[2];
const layout = fs.readFileSync(path.join(root, 'layout.html'), 'utf8');
let data, key;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const plain = testData.readable();
const newer = async change => { const d = JSON.parse(JSON.stringify(plain)); d.updatedOn = new Date(Date.parse(d.updatedOn) + 6e4).toISOString(); if (change) change(d); return JSON.stringify(await testData.lock(d, key)); };

(async () => {
  key = await testData.key(); data = JSON.stringify(await testData.lock(plain, key));
  let siteUp = true;
  const server = http.createServer((q, r) => {
    if (!siteUp) return q.socket.destroy();
    let p = q.url.split('?')[0].replace('/acml-analytics', ''); if (p === '/') p = '/index.html';
    const f = path.join(root, p);
    if (!fs.existsSync(f)) { r.writeHead(404); return r.end(); }
    r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'text/plain' }); r.end(p === '/data.json' ? data : fs.readFileSync(f));
  }).listen(0);
  const url = 'http://localhost:' + server.address().port + '/acml-analytics/';
  const browser = await chromium.launch();
  const open = async (opts = {}) => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, ...opts });
    const live = { layout, data, down: false };
    await context.route('https://raw.githubusercontent.com/**', route => {
      if (live.down) return route.abort();
      const v = route.request().url().includes('layout.html') ? live.layout : live.data;
      return route.fulfill(typeof v === 'number' ? { status: v } : { status: 200, body: v, headers: { 'access-control-allow-origin': '*' } });
    });
    const page = await context.newPage(), errors = [];
    page.on('pageerror', e => { if (!/planted/.test(e)) errors.push(String(e)); });
    page.on('console', m => { if (/Content Security|Refused/.test(m.text())) errors.push(m.text()); });
    const f = page.frameLocator('iframe.shown');
    const status = s => f.locator('#status', { hasText: s }).waitFor({ timeout: 15000 });
    const unlock = async () => { await f.locator('#pass').fill(testData.PASSPHRASE); await f.locator('#unlock').click(); await f.locator('nav [aria-current]').waitFor({ timeout: 15000 }); };
    const ready = async () => { await page.goto(url); await status('Live'); await unlock(); };
    const settle = () => f.locator('#refresh:not([disabled])').waitFor({ timeout: 15000 });
    const refresh = async () => { await f.locator('#refresh').click(); await settle(); };
    return { context, page, f, live, status, unlock, ready, settle, refresh, errors, shot: n => shots && page.screenshot({ path: path.join(shots, n + '.png') }) };
  };
  const test = async (name, fn, opts) => { const t = await open(opts); try { await fn(t); assert.deepStrictEqual(t.errors, []); console.log('ok   ' + name); } catch (e) { console.log('FAIL ' + name + '\n' + e.stack); process.exitCode = 1; } siteUp = true; await t.context.close(); };

  await test('opens live and every tab draws', async t => {
    await t.ready(); await t.shot('dashboard');
    for (const tab of ['risks', 'heat', 'news', 'pending', 'decisions', 'sources']) { await t.f.locator(`nav [data-tab=${tab}]`).click(); await t.f.locator('#view h2').first().waitFor(); await t.shot(tab); }
  });
  await test('locked until the right passphrase, then remembered', async t => {
    await t.page.goto(url); await t.status('Live'); await t.shot('locked');
    assert.strictEqual(await t.f.locator('.riskrow').count(), 0);
    await t.f.locator('#pass').fill('wrong words'); await t.page.keyboard.press('Enter');
    await t.f.locator('#lockmsg', { hasText: 'not right' }).waitFor();
    await t.unlock();
    const kept = await t.page.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }));
    assert(!/Test risk|only for testing/.test(kept), 'readable data or passphrase was stored');
    await t.page.reload(); await t.status('Live'); assert(await t.f.locator('.riskrow').count() >= 5);
    await t.f.locator('nav [data-tab=sources]').click(); await t.f.locator('[data-forget]').click(); await t.f.locator('#pass').waitFor();
    await t.page.reload(); await t.f.locator('#pass').waitFor();
  });
  await test('new data and layout appear without a reload', async t => {
    await t.ready();
    t.live.data = await newer(d => { d.risks[0].title = 'Changed title'; }); t.live.layout = layout.replace('<h1>ACML-Analytics', '<h1>New look');
    await t.refresh(); await t.status('Live');
    await t.f.locator('h1', { hasText: 'New look' }).waitFor(); await t.f.locator('#view').getByText('Changed title').first().waitFor();
    assert.strictEqual(await t.page.locator('iframe').count(), 1);
  });
  await test('opens offline after one visit with nothing new to download', async t => {
    await t.ready(); await t.page.evaluate(() => navigator.serviceWorker.ready);
    await t.page.waitForFunction(async () => (await (await caches.open('acml-shell-1')).keys()).length >= 4);
    siteUp = false; t.live.down = true;
    await t.page.reload(); await t.status('Offline'); assert(await t.f.locator('.riskrow').count() >= 5);
  });
  await test('opens offline with the last good copy', async t => {
    t.live.data = await newer(d => { d.risks[0].title = 'Kept title'; });
    await t.ready(); await t.f.locator('#view').getByText('Kept title').first().waitFor();
    await t.page.evaluate(() => navigator.serviceWorker.ready);
    await t.page.waitForFunction(async () => (await (await caches.open('acml-shell-1')).keys()).length >= 4);
    siteUp = false; t.live.down = true;
    await t.page.reload(); await t.status('Offline'); await t.f.locator('#view').getByText('Kept title').first().waitFor();
    siteUp = true; t.live.down = false; await t.refresh(); await t.status('Live');
  });
  const bad = { 'cut-off data': { data: data.slice(0, 5000) }, 'server error': { data: 500 }, 'missing layout': { layout: 404 }, 'cut-off layout': { layout: layout.slice(0, 9000) },
    'layout that crashes': { layout: layout.replace("'use strict';", "'use strict'; throw new Error('planted');") }, 'data the layout rejects': { data: await newer(d => { d.risks[0].score = 99; }) },
    'layout for a newer app': { layout: layout.replace('acml-min-shell" content="1"', 'acml-min-shell" content="9"') } };
  for (const [name, change] of Object.entries(bad)) await test('bad download refused: ' + name, async t => {
    await t.ready();
    const saved = () => t.page.evaluate(() => localStorage.getItem('acml.lastGood')), before = await saved();
    Object.assign(t.live, change); await t.refresh(); await t.status('Saved copy');
    assert(await t.f.locator('.riskrow').count() >= 5); assert.strictEqual(await saved(), before);
    Object.assign(t.live, { layout, data }); await t.refresh(); await t.status('Live');
  });
  await test('good data still arrives beside a bad layout', async t => {
    await t.ready();
    t.live.layout = 500; t.live.data = await newer(d => { d.risks[0].title = 'Through title'; });
    await t.refresh(); await t.status('Saved copy'); await t.f.locator('#view').getByText('Through title').first().waitFor();
  });
  await test('older edition is ignored', async t => {
    await t.ready();
    t.live.data = await newer(d => { d.updatedOn = '2020-01-01T00:00:00+05:30'; });
    await t.refresh(); await t.status('Live'); assert(!(await t.f.locator('#updatedOn').textContent()).includes('2020'));
  });
  await test('details, Escape, Back button and links', async t => {
    await t.ready();
    await t.f.locator('nav [data-tab=risks]').click(); await t.f.locator('.riskrow').first().click();
    await t.f.locator('#sheet').waitFor(); await t.shot('detail');
    const popup = t.context.waitForEvent('page'); await t.context.route(/^https?:\/\/(?!localhost|raw\.)/, r => r.fulfill({ body: 'x' }));
    await t.f.locator('#detail .links a').first().click(); assert(/^https?:/.test((await popup).url())); await (await popup).close();
    await t.page.keyboard.press('Escape'); await t.f.locator('#sheet').waitFor({ state: 'hidden' });
    await t.f.locator('.riskrow').first().click(); await t.page.goBack(); await t.f.locator('#sheet').waitFor({ state: 'hidden' });
    await t.page.goBack(); await t.f.locator('#view h2', { hasText: 'Risks by severity' }).waitFor();
  });
  await test('phone size keeps the bottom tabs', async t => {
    await t.ready(); await t.shot('phone');
    assert((await t.f.locator('nav').boundingBox()).y > 700);
  }, { viewport: { width: 390, height: 844 } });
  await browser.close(); server.close();
})();
