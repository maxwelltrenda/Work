// "Report a problem" (the way TrendaRS does it): one sentence from the person; everything else
// comes along by itself: the page they're on, a picture of the screen, the last things they
// tapped, errors the app hit, and their device. Leads see reports on the Feedback page.
//
// Only labels and page names are kept: never what anyone typed, no request bodies, no query
// strings. Emails and phone numbers are taken out here, and emails again on the server.

const MAX = 40;
const crumbs = [];
const scrub = (t) => String(t || '')
  .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[email]')
  .replace(/\+?\d[\d ().-]{8,}\d/g, '[phone]')
  .replace(/\s+/g, ' ').trim().slice(0, 240);
function push(kind, text) {
  const t = scrub(text);
  if (!t) return;
  const last = crumbs.at(-1);
  if (last && last.kind === kind && last.text === t && Date.now() - last.at < 1500) return;
  crumbs.push({ at: Date.now(), kind, text: t });
  if (crumbs.length > MAX) crumbs.splice(0, crumbs.length - MAX);
}

// What was tapped, in words: a button's label, a link's text, a field's label. Never what was typed.
function describe(el) {
  const t = el?.closest?.('button, a, [role="button"], [role="tab"], label, input, select, textarea, summary');
  if (!t || t.closest('[data-capture-ignore]')) return null;
  const tag = t.tagName.toLowerCase();
  const aria = t.getAttribute('aria-label');
  if (/^(input|select|textarea)$/.test(tag)) {
    const label = (t.id && document.querySelector(`label[for="${CSS.escape(t.id)}"]`)?.textContent) || t.closest('label')?.childNodes[0]?.textContent || aria || t.placeholder || t.name || t.type;
    return `${tag === 'input' ? (/checkbox|radio/.test(t.type) ? t.type : 'field') : tag} "${String(label).trim().slice(0, 60)}"`;
  }
  const text = (aria || t.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 60);
  return text ? `${tag === 'a' ? 'link' : 'button'} "${text}"` : null;
}
const pathOf = (url) => { try { const u = new URL(url, location.origin); return (u.origin === location.origin ? '' : u.host) + u.pathname; } catch { return String(url).split('?')[0].slice(0, 120); } };

let installed = false;
function installCapture() {
  if (installed) return;
  installed = true;
  document.addEventListener('click', (e) => { const d = describe(e.target); if (d) push('click', d); }, { capture: true, passive: true });
  window.addEventListener('error', (e) => push('error', e.error ? `${e.error.name}: ${e.error.message}` : e.message));
  window.addEventListener('unhandledrejection', (e) => push('error', e.reason instanceof Error ? `${e.reason.name}: ${e.reason.message}` : `Unhandled: ${e.reason}`));
  window.addEventListener('hashchange', () => push('navigate', location.hash.split('?')[0] || '#/'));
  const orig = console.error.bind(console);
  console.error = (...a) => { try { push('console', `error: ${a.map((x) => (x instanceof Error ? `${x.name}: ${x.message}` : typeof x === 'string' ? x : '')).join(' ')}`); } catch { /* keep going */ } orig(...a); };
  // Failed requests and slow ones (successful reads are left out: the app polls).
  const f = window.fetch;
  window.fetch = function (input, init) {
    const started = Date.now();
    const url = typeof input === 'string' ? input : input?.url || String(input);
    const method = (init?.method || input?.method || 'GET').toUpperCase();
    return f.call(window, input, init).then((r) => {
      const ms = Date.now() - started;
      if (!r.ok || ms > 4000) push('request', `${method} ${pathOf(url)} ${r.status} ${ms}ms`);
      return r;
    }, (err) => { push('request', `${method} ${pathOf(url)} failed (${err?.message || 'network error'})`); throw err; });
  };
}

function context() {
  return {
    url: location.pathname + location.hash.split('?')[0],
    breadcrumbs: crumbs.map((c) => ({ ...c })),
    device: {
      userAgent: navigator.userAgent.slice(0, 300),
      viewport: `${innerWidth}x${innerHeight}`,
      pixelRatio: devicePixelRatio || 1,
      online: navigator.onLine,
      installed: matchMedia('(display-mode: standalone)').matches,
      timeZone: (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { return null; } })(),
    },
  };
}

// A picture of the screen as it is now, minus the report sheet. JPEG under ~1.5 MB, or null.
export async function captureScreen(timeoutMs = 6000) {
  const root = document.documentElement;
  root.classList.add('capturing');
  try {
    const { toJpeg } = await import('https://cdn.jsdelivr.net/npm/html-to-image@1.11.11/+esm');
    const shot = toJpeg(document.body, {
      quality: 0.72,
      pixelRatio: Math.min(devicePixelRatio || 1, 1.5),
      width: innerWidth, height: innerHeight,
      style: { transform: `translateY(-${scrollY}px)` },
      backgroundColor: getComputedStyle(document.body).backgroundColor || '#ffffff',
      skipFonts: true,
      imagePlaceholder: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',
      filter: (n) => !(n instanceof HTMLElement && n.dataset && n.dataset.captureIgnore !== undefined),
    });
    const url = await Promise.race([shot, new Promise((r) => setTimeout(() => r(null), timeoutMs))]);
    return url && url.length < 2_000_000 ? url : null;
  } catch { return null; } finally { root.classList.remove('capturing'); }
}

export function reportKit({ sb, rpc, toast, errMsg, enabled, canUpload }) {
  installCapture();
  let open = false;

  async function start() {
    if (open) return;
    open = true;
    const ctx = context();   // what led here, before the sheet adds its own taps
    tab.hidden = true;
    const back = document.createElement('div');
    back.className = 'modal-back report-back';
    back.dataset.captureIgnore = '';
    back.innerHTML = `<form class="modal report-sheet" role="dialog" aria-modal="true" aria-labelledby="rp-title">
        <h3 id="rp-title">Report a problem</h3>
        <p class="muted">Say what went wrong. The screen you’re on and what you just did come along with it, so a sentence is enough.</p>
        <label>What went wrong?<textarea name="body" rows="4" maxlength="2000" placeholder="e.g. I tapped Done and nothing happened"></textarea></label>
        <p class="report-err" hidden></p>
        <details><summary>Add what you expected to happen</summary>
          <label>What did you expect?<textarea name="expected" rows="2" maxlength="2000" placeholder="e.g. The task to show as done"></textarea></label></details>
        <div class="report-shot"><p class="muted">${canUpload() ? 'Taking a picture of the screen…' : ''}</p></div>
        <p class="muted small">Also sent: the page you’re on, the last few buttons you tapped, any errors the app hit, and your device. Nothing you typed into other boxes.</p>
        <div class="modal-actions"><button type="button" class="btn" data-cancel>Cancel</button><button class="btn primary">Send report</button></div>
      </form>`;
    document.body.appendChild(back);
    const form = back.querySelector('form');
    const box = back.querySelector('.report-shot');
    let shot = null;
    const close = () => { open = false; back.remove(); tab.hidden = !enabled(); document.removeEventListener('keydown', onKey, true); };
    const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); close(); } };
    document.addEventListener('keydown', onKey, true);
    back.querySelector('[data-cancel]').addEventListener('click', close);
    back.addEventListener('mousedown', (e) => { if (e.target === back) close(); });
    form.body.focus();
    if (canUpload()) {
      // Two frames so the sheet is drawn before the picture is taken (it's left out of the picture).
      back.style.visibility = 'hidden';
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      shot = await captureScreen();
      back.style.visibility = '';
      form.body.focus();
      box.innerHTML = shot ? `<img src="${shot}" alt="The screen you were on"><label class="chip"><input type="checkbox" name="withShot" checked> Include this picture</label><small class="muted">Untick it if the screen shows something private.</small>` : '';
      box.querySelector('[name=withShot]')?.addEventListener('change', (e) => box.querySelector('img').classList.toggle('off', !e.target.checked));
    }
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const err = back.querySelector('.report-err');
      const body = form.body.value.trim();
      if (body.length < 3) { err.textContent = 'Say in a few words what went wrong.'; err.hidden = false; form.body.focus(); return; }
      const btn = form.querySelector('.btn.primary'); btn.disabled = true; btn.textContent = 'Sending…';
      try {
        let path = null;
        if (shot && form.withShot?.checked) {
          try {
            const { data: { user } } = await sb.auth.getUser();
            const blob = await (await fetch(shot)).blob();
            const p = `${user.id}/${Date.now()}.jpg`;
            const { error } = await sb.storage.from('sunday-reports').upload(p, blob, { contentType: 'image/jpeg', upsert: false });
            if (!error) path = p;
          } catch { /* send without the picture */ }
        }
        await rpc('sunday_feedback_send', { p_body: body, p_expected: form.expected.value.trim() || null, p_context: ctx, p_shot: path });
        form.innerHTML = `<h3>Thanks, we’ve got it</h3><p class="muted">The leads will look at it. You’ll get an alert when it’s fixed.</p>
          <div class="modal-actions"><button type="button" class="btn" data-again>Report something else</button><button type="button" class="btn primary" data-done>Done</button></div>`;
        form.querySelector('[data-done]').addEventListener('click', close);
        form.querySelector('[data-again]').addEventListener('click', () => { close(); setTimeout(start, 0); });
        form.querySelector('[data-done]').focus();
      } catch (ex) {
        err.textContent = errMsg(ex) || 'Couldn’t send the report. Try again in a moment.'; err.hidden = false;
        btn.disabled = false; btn.textContent = 'Send report';
      }
    });
  }

  // The tab on the right edge of every screen.
  const tab = document.createElement('button');
  tab.type = 'button';
  tab.className = 'report-tab no-print';
  tab.dataset.captureIgnore = '';
  tab.setAttribute('aria-label', 'Report a problem');
  tab.title = 'Report a problem';
  tab.innerHTML = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 7V5a4 4 0 0 1 8 0v2"/><rect x="6" y="7" width="12" height="13" rx="6"/><path d="M12 11v5M3 13h3M18 13h3M4 7l2 2M20 7l-2 2M4 20l2-2M20 20l-2-2"/></svg><span>Report a problem</span>';
  tab.hidden = true;
  tab.addEventListener('click', start);
  document.body.appendChild(tab);
  const refresh = () => { if (!open) tab.hidden = !enabled(); };
  window.addEventListener('hashchange', refresh);
  window.addEventListener('report-problem', start);
  return { refresh, start };
}
