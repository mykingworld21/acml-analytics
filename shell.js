// Shell for the web app and the Mac app. It does the same job as MainActivity.java and Store.java
// in the Android app: everything visible comes from layout.html and data.json. A new pair is drawn
// in a hidden frame first, and only replaces the page on screen, and the saved copy, once the
// layout reports that it drew the data.
'use strict';
(() => {
  const SHELL_VERSION = 1;
  const APP = location.protocol === 'acml:' ? '1.0 for Mac' : '1.0 for web';
  const BASE = 'https://raw.githubusercontent.com/mykingworld21/acml-analytics/main/';
  const MAX_CHARS = 8 * 1024 * 1024, DOWNLOAD_MS = 20000, LOAD_MS = 60000, ANSWER_MS = 5000;
  const RECHECK_MS = 5 * 60000, OPEN_ALL_DAY_MS = 60 * 60000;
  const SAVED = 'acml.lastGood', LAST_LIVE = 'acml.lastLiveAt', UI = 'acml.ui';
  const pages = document.getElementById('pages'), message = document.getElementById('message');

  // Storage can be switched off or full. The app still works then, only without an offline copy.
  const read = (box, key) => { try { return window[box].getItem(key); } catch (e) { return null; } };
  const write = (box, key, value) => { try { window[box].setItem(key, value); } catch (e) { console.warn('not saved: ' + key, e); } };

  let shown = null, current = null, checking = false;
  let status = 'checking', detail = '', lastLiveAt = Number(read('localStorage', LAST_LIVE)) || 0;
  let lastTryAt = 0, ui = read('sessionStorage', UI) || '{}';

  // ---- downloading and checking ----
  class BadContent extends Error {}

  async function download(url, name) {
    const stop = new AbortController(), timer = setTimeout(() => stop.abort(), DOWNLOAD_MS);
    try {
      const r = await fetch(url, { cache: 'no-store', credentials: 'omit', signal: stop.signal });
      if (r.status !== 200) throw new BadContent(name + ': server answered ' + r.status);
      const bytes = await r.arrayBuffer();
      if (bytes.byteLength > MAX_CHARS) throw new BadContent(name + ': file too large');
      try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
      catch (e) { throw new BadContent(name + ': not valid text'); }
    } finally { clearTimeout(timer); }
  }
  function checkData(text) {
    let d;
    try { d = JSON.parse(text); } catch (e) { throw new BadContent('data.json: damaged or incomplete'); }
    if (!d || !d.company || !Array.isArray(d.risks) || !d.risks.length || isNaN(Date.parse(d.updatedOn)))
      throw new BadContent('data.json: damaged or incomplete');
  }
  function checkLayout(text) {
    const m = /<meta name="acml-min-shell" content="(\d+)">/.exec(text);
    if (!m || !/<head>/.test(text) || !text.trim().endsWith('</html>')) throw new BadContent('layout.html: damaged or incomplete');
    if (Number(m[1]) > SHELL_VERSION) throw new BadContent('A newer version of the app is needed for the latest layout');
  }
  // A lagging server cache can hand out an older edition than the one we already have.
  function isOlder(fetched, mine) {
    const at = t => Date.parse(JSON.parse(t).updatedOn);
    return at(fetched) < at(mine) && at(mine) <= Date.now();
  }

  // ---- trying a pair in a hidden frame ----
  function tryPair(pair) {
    return new Promise(resolve => {
      const frame = document.createElement('iframe');
      frame.title = 'ACML-Analytics';
      let decided = false, timer;
      const page = { pair, frame };
      const wait = ms => { clearTimeout(timer); timer = setTimeout(() => verdict(false, 'no answer from layout'), ms); };
      const verdict = (ok, why) => {
        if (decided) return;
        decided = true;
        clearTimeout(timer);
        if (!ok) { console.warn('update rejected: ' + why); frame.remove(); resolve(false); return; }
        // Let the layout finish its own start-up before it goes on screen.
        setTimeout(() => {
          const old = shown;
          shown = page; current = pair;
          frame.classList.add('shown');
          message.hidden = true;
          if (old) old.frame.remove();
          frame.contentDocument.addEventListener('keydown', onKey);
          pushStatus();
          resolve(true);
        }, 0);
      };
      const mine = () => page === shown;
      window.acmlBridge = {
        data: () => pair.data,
        status: statusJson,
        state: () => ui,
        saveState: s => { if (mine()) { ui = s; write('sessionStorage', UI, s); trackBack(); } },
        recall: key => read('localStorage', 'acml.layout.' + key) || '',
        remember: (key, value) => { if (mine()) write('localStorage', 'acml.layout.' + key, value); },
        rendered: verdict,
        refresh: () => { if (mine()) refresh(); },
        open: url => { if (mine() && /^https?:\/\//.test(url)) window.open(url, '_blank', 'noopener'); }
      };
      frame.addEventListener('load', () => { if (!decided) wait(ANSWER_MS); });
      wait(LOAD_MS);
      frame.srcdoc = pair.layout.replace('<head>', '<head><script>window.Shell = parent.acmlBridge;<\/script>');
      pages.appendChild(frame);
    });
  }

  // ---- refresh ----
  async function fetchPair() {
    const out = { problem: '', reached: false };
    const names = ['layout.html', 'data.json'], checks = [checkLayout, checkData];
    const got = await Promise.allSettled(names.map(n => download(BASE + n + '?t=' + Date.now(), n)));
    out.reached = got.some(g => g.status === 'fulfilled' || g.reason instanceof BadContent);
    got.forEach((g, i) => {
      try {
        if (g.status === 'rejected') throw g.reason;
        checks[i](g.value);
        out[i ? 'data' : 'layout'] = g.value;
      } catch (e) {
        if (e instanceof BadContent) out.problem = e.message;
        else if (out.reached) out.problem = names[i] + ': download did not finish';
      }
    });
    return out;
  }

  async function refresh() {
    if (checking) return;
    checking = true;
    lastTryAt = Date.now();
    setStatus('checking', '');
    let result = ['problem', 'The update check failed'];
    try { result = await update(); } catch (e) { console.error(e); }
    checking = false;
    if (result[0] === 'live') { lastLiveAt = Date.now(); write('localStorage', LAST_LIVE, String(lastLiveAt)); }
    setStatus(result[0], result[1]);
  }

  async function update() {
    const got = await fetchPair();
    if (!got.reached) return ['offline', ''];
    let { layout, data } = got;
    if (current && data && isOlder(data, current.data)) data = current.data;
    const newLayout = !!layout && (!current || layout !== current.layout);
    const newData = !!data && (!current || data !== current.data);
    if (current && !newLayout && !newData) return got.problem ? ['problem', got.problem] : ['live', ''];
    const tries = [];
    if (newLayout && newData) tries.push({ layout, data });
    if (current && newLayout) tries.push({ layout, data: current.data });
    if (current && newData) tries.push({ layout: current.layout, data });
    for (const pair of tries) {
      if (!await tryPair(pair)) continue;
      write('localStorage', SAVED, JSON.stringify(pair));
      if (pair === tries[0] && !got.problem) return ['live', ''];
      break;
    }
    return ['problem', got.problem || 'The latest update could not be displayed'];
  }

  // ---- status ----
  function statusJson() { return JSON.stringify({ status, detail, lastLiveAt, shell: SHELL_VERSION, app: APP }); }
  function pushStatus() {
    const w = shown && shown.frame.contentWindow;
    if (w && w.onShellStatus) w.onShellStatus(JSON.parse(statusJson()));
  }
  function setStatus(s, d) {
    status = s; detail = d;
    pushStatus();
    if (shown || s === 'checking') return;
    message.innerHTML = 'ACML-Analytics could not be loaded. Check your internet connection.<br><button>Try again</button>';
    message.querySelector('button').onclick = () => { message.textContent = 'Loading…'; refresh(); };
  }

  // ---- keyboard and the browser's Back button ----
  const goBack = () => !!(shown && shown.frame.contentWindow.onShellBack && shown.frame.contentWindow.onShellBack());
  function onKey(ev) {
    if (ev.key === 'Escape' && JSON.parse(ui).risk) { ev.preventDefault(); goBack(); }
  }
  // One extra history entry while away from the dashboard, so Back moves inside the app first.
  const away = () => { try { const s = JSON.parse(ui); return !!s.risk || (!!s.tab && s.tab !== 'dashboard'); } catch (e) { return false; } };
  function trackBack() {
    if (away() && !(history.state && history.state.acml)) history.pushState({ acml: 1 }, '');
  }
  window.addEventListener('popstate', () => { if (away()) goBack(); });

  // ---- start ----
  async function start() {
    let saved = null;
    try { saved = JSON.parse(read('localStorage', SAVED)); } catch (e) { /* damaged: use the packaged copy */ }
    const ok = saved && saved.layout && saved.data && await tryPair(saved);
    if (!ok) {
      // The copy published next to this file, or packed inside the Mac app.
      try {
        const [layout, data] = await Promise.all(['layout.html', 'data.json'].map(n => download(n, n)));
        checkLayout(layout); checkData(data);
        // Saved too: when the live files are the same as these, nothing newer would ever be saved.
        const pair = { layout, data };
        if (await tryPair(pair)) write('localStorage', SAVED, JSON.stringify(pair));
      } catch (e) { console.warn('no packaged copy', e); }
    }
    await refresh();
  }
  const recheck = () => {
    if (document.visibilityState === 'visible' && Date.now() - Math.max(lastLiveAt, lastTryAt) > RECHECK_MS) refresh();
  };
  document.addEventListener('visibilitychange', recheck);
  window.addEventListener('focus', recheck);
  setInterval(() => { if (Date.now() - lastTryAt > OPEN_ALL_DAY_MS) recheck(); }, 60000);
  window.addEventListener('online', () => { if (status !== 'live') refresh(); });
  window.addEventListener('offline', () => { if (!checking) setStatus('offline', ''); });
  window.acmlRefresh = refresh;  // the Mac app's View > Refresh menu
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) navigator.serviceWorker.register('sw.js').catch(e => console.warn(e));
  start();
})();
