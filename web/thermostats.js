// Thermostats (Facilities app, Work → Thermostats): the building's Honeywell Wi-Fi thermostats.
//   #/thermostats             every thermostat: room temperature, what it's set to, + / −, mode
//   #/thermostats/connected   where Honeywell sends an admin back after connecting
// All talking to Honeywell goes through the "honeywell" Edge Function (0103). Everyone on the
// Facilities team can see them; admins, Facilities admins and maintenance can change them.

export function thermostatPages(ctx) {
  const { sb, q, esc, toast, askConfirm, pageHead, supabaseUrl, supabaseKey, demo } = ctx;
  const app = document.getElementById('app');
  let poll = null;
  window.addEventListener('hashchange', () => { clearInterval(poll); poll = null; });

  // ---- Talking to the Edge Function (or practice data in demo) ----
  const DEMO = demo ? demoServer() : null;
  async function call(action, extra = {}) {
    if (DEMO) return DEMO(action, extra);
    const { data } = await sb.auth.getSession();
    const token = data?.session?.access_token;
    if (!token) throw new Error('Sign in again, then try.');
    const r = await fetch(`${supabaseUrl}/functions/v1/honeywell`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, apikey: supabaseKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, ...extra }),
    });
    const body = await r.json().catch(() => ({}));
    if (r.status === 404) throw new Error('Thermostats aren’t set up yet.');
    if (!r.ok || body.error) throw new Error(body.error || `Couldn’t reach the thermostats (${r.status}).`);
    return body;
  }

  const deg = (v) => (v === null || v === undefined ? '–' : `${Math.round(Number(v))}°`);
  const target = (t) => (t.mode === 'Cool' ? t.cool_sp : t.mode === 'Heat' ? t.heat_sp : t.mode === 'Auto' ? t.cool_sp : null);
  const doing = (t) => {
    if (!t.alive) return 'Offline';
    if (t.mode === 'Off') return 'Off';
    if (t.mode === 'Auto') return `Auto: ${deg(t.heat_sp)} to ${deg(t.cool_sp)}`;
    return `${t.mode === 'Cool' ? 'Cooling' : 'Heating'} to ${deg(target(t))}`;
  };
  const holdLabel = (h) => (h === 'PermanentHold' ? 'Holding until changed' : h === 'TemporaryHold' || h === 'HoldUntil' ? 'Holding for now' : 'On its schedule');
  const ago = (iso) => { const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : new Date(iso).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' }); };

  async function render(arg) {
    clearInterval(poll);
    if (arg === 'connected') toast('Honeywell is connected');
    if (arg === 'expired') toast('That took too long. Tap Connect Honeywell again.', true);
    if (arg === 'failed') toast('Honeywell didn’t connect. Try again.', true);
    if (arg) history.replaceState(null, '', '#/thermostats');
    app.innerHTML = `${pageHead('Facilities', '<span class="accent">Thermostats</span>', 'Every thermostat in the building, live from Honeywell.')}<div class="card"><p class="muted">Loading…</p></div>`;
    let st;
    try { st = await call('status'); } catch (e) { app.querySelector('.card').innerHTML = `<p class="bad-text">${esc(e.message)}</p>`; return; }
    if (!st.configured || !st.connected) return renderSetup(st);
    await renderList(st);
  }

  function renderSetup(st) {
    const steps = `<ol class="th-steps">
        <li>Go to <b>developer.honeywellhome.com</b>, make a free account, then <b>Create new app</b>.</li>
        <li>For the callback link, paste: <code>${esc(`${supabaseUrl}/functions/v1/honeywell/callback`)}</code></li>
        <li>In Supabase, open <b>Edge Functions › Secrets</b> and add the app’s <b>Consumer Key</b> as <code>HONEYWELL_KEY</code> and its <b>Consumer Secret</b> as <code>HONEYWELL_SECRET</code>. Never paste them anywhere else.</li>
        <li>Come back here and tap <b>Connect Honeywell</b>. Sign in with the Honeywell Home account that has the thermostats.</li></ol>`;
    app.innerHTML = `${pageHead('Facilities', '<span class="accent">Thermostats</span>', 'Every thermostat in the building, live from Honeywell.')}
      <div class="card">${!st.configured
        ? (st.is_admin ? `<h3>Set up Honeywell (one time)</h3>${steps}` : '<p class="muted">Thermostats aren’t set up yet. An admin needs to connect Honeywell.</p>')
        : (st.is_admin ? '<h3>Connect Honeywell</h3><p class="muted">Sign in with the Honeywell Home account that has the thermostats. You only do this once.</p><button class="btn primary" id="th-connect">Connect Honeywell</button>'
          : '<p class="muted">Thermostats aren’t connected yet. An admin needs to tap Connect Honeywell.</p>')}</div>`;
    app.querySelector('#th-connect')?.addEventListener('click', async (e) => {
      e.target.disabled = true;
      try { const { url } = await call('connect'); if (!/^https:\/\/api\.honeywell\.com\//.test(url)) throw new Error('Bad link from the server.'); location.href = url; } catch (err) { toast(err.message, true); e.target.disabled = false; }
    });
  }

  async function renderList(st, given) {
    let list = given;
    if (!list) {
      try { list = (await call('refresh')).thermostats || []; } catch (e) { app.innerHTML = `${pageHead('Facilities', '<span class="accent">Thermostats</span>')}<div class="card"><p class="bad-text">${esc(e.message)}</p><button class="btn" id="th-retry">Try again</button></div>`; app.querySelector('#th-retry').onclick = () => render(); return; }
    }
    const logRows = DEMO ? DEMO.log : await q(sb.from('thermostat_log').select('*').order('at', { ascending: false }).limit(12)).catch(() => []);
    const ctl = st.can_control;
    const seen = list[0]?.updated_at;
    const modeBtns = (t) => (t.modes?.length ? t.modes : ['Cool', 'Heat', 'Off']).filter((m) => ['Cool', 'Heat', 'Auto', 'Off'].includes(m))
      .map((m) => `<button type="button" class="chip-btn ${t.mode === m ? 'on' : ''}" data-mode="${m}" data-id="${esc(t.device_id)}" ${t.alive ? '' : 'disabled'}>${m}</button>`).join('');
    const card = (t) => `<li class="card th-card ${t.alive ? '' : 'off'} ${t.mode === 'Cool' ? 'cool' : t.mode === 'Heat' ? 'heat' : ''}">
        <div class="th-top"><b>${esc(t.name)}</b><span class="th-now" title="Room temperature"><small>Room</small>${deg(t.indoor)}</span></div>
        <div class="th-doing">${esc(doing(t))}${t.alive && t.mode !== 'Off' ? ` <small class="muted">· ${holdLabel(t.hold)}</small>` : ''}</div>
        ${ctl && t.alive ? `${t.mode !== 'Off' ? `<div class="th-set"><button type="button" class="btn th-step" data-step="-1" data-id="${esc(t.device_id)}" aria-label="Cooler">−</button>
            <span class="th-target" data-target="${esc(t.device_id)}">${deg(target(t))}</span>
            <button type="button" class="btn th-step" data-step="1" data-id="${esc(t.device_id)}" aria-label="Warmer">+</button></div>` : ''}
          <div class="th-modes">${modeBtns(t)}</div>
          ${t.mode !== 'Off' && t.hold && t.hold !== 'NoHold' ? `<button type="button" class="btn small th-sched" data-sched="${esc(t.device_id)}">Back to its schedule</button>` : ''}` : ''}
      </li>`;
    app.innerHTML = `${pageHead('Facilities', '<span class="accent">Thermostats</span>', 'Every thermostat in the building, live from Honeywell.')}
      ${ctl && list.length ? `<form class="card th-all" id="th-all"><h3>Set every thermostat</h3>
          <div class="row"><label>Temperature<input type="number" name="sp" value="68" min="50" max="90" inputmode="numeric" required></label>
          <label>Mode<select name="mode"><option value="">Keep each one’s mode</option><option value="Cool">Cool</option><option value="Heat">Heat</option></select></label>
          <button class="btn primary">Set all</button></div></form>` : ''}
      ${list.length ? `<ul class="th-grid">${list.map(card).join('')}</ul>` : '<div class="card"><p class="muted">No thermostats came back from Honeywell. Check they show in the Honeywell Home app.</p></div>'}
      <p class="muted small th-foot">${seen ? `Updated ${ago(seen)}` : ''} <button type="button" class="btn small" id="th-refresh">Refresh</button></p>
      <div class="card"><h3>Recent changes</h3>${logRows.length ? `<ul class="th-log">${logRows.map((l) => `<li><b>${esc(l.who || 'Someone')}</b> ${esc(l.change)}${l.name ? ` · ${esc(l.name)}` : ''} <small class="muted">${ago(l.at)}</small></li>`).join('')}</ul>` : '<p class="muted">No changes yet.</p>'}</div>
      ${st.is_admin ? '<p class="th-foot"><button type="button" class="btn small bad" id="th-disconnect">Disconnect Honeywell</button></p>' : ''}`;

    const busy = (on) => app.querySelectorAll('button, input, select').forEach((b) => { b.disabled = on || (b.dataset.mode && b.closest('.th-card.off')) || false; });
    const apply = async (action, extra, ok) => {
      busy(true);
      try { const r = await call(action, extra); toast(ok); if (r.failed?.length) toast(`Not changed: ${r.failed.join(', ')}`, true); renderList(st, r.thermostats); } catch (e) { toast(e.message, true); renderList(st); }
    };

    // + / − : wait a moment so a few taps send one change.
    const pending = {};
    app.querySelectorAll('[data-step]').forEach((b) => b.addEventListener('click', () => {
      const id = b.dataset.id; const t = list.find((x) => x.device_id === id);
      const cur = pending[id]?.v ?? Number(target(t));
      const v = Math.max(50, Math.min(90, cur + Number(b.dataset.step)));
      app.querySelector(`[data-target="${CSS.escape(id)}"]`).textContent = `${v}°`;
      clearTimeout(pending[id]?.timer);
      pending[id] = { v, timer: setTimeout(() => { delete pending[id]; apply('set', { device_id: id, setpoint: v }, `${t.name} set to ${v}°`); }, 1200) };
    }));
    app.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', async () => {
      const t = list.find((x) => x.device_id === b.dataset.id);
      if (t.mode === b.dataset.mode) return;
      if (b.dataset.mode === 'Off' && !(await askConfirm(`Turn ${t.name} off?`, { ok: 'Turn off', danger: true }))) return;
      apply('set', { device_id: t.device_id, mode: b.dataset.mode }, `${t.name}: ${b.dataset.mode}`);
    }));
    app.querySelectorAll('[data-sched]').forEach((b) => b.addEventListener('click', () => {
      const t = list.find((x) => x.device_id === b.dataset.sched);
      apply('schedule', { device_id: t.device_id }, `${t.name} is back on its schedule`);
    }));
    app.querySelector('#th-all')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const sp = Number(e.target.sp.value); const mode = e.target.mode.value;
      if (!(await askConfirm(`Set all ${list.length} thermostats to ${sp}°${mode ? ` (${mode})` : ''}?`, { message: 'They hold there until someone changes them or taps “Back to its schedule.”', ok: 'Set all' }))) return;
      apply('set_all', { setpoint: sp, ...(mode ? { mode } : {}) }, `All set to ${sp}°`);
    });
    app.querySelector('#th-refresh').addEventListener('click', async (e) => {
      e.target.disabled = true;
      try { renderList(st, (await call('refresh', { force: true })).thermostats); } catch (err) { toast(err.message, true); e.target.disabled = false; }
    });
    app.querySelector('#th-disconnect')?.addEventListener('click', async () => {
      if (!(await askConfirm('Disconnect Honeywell?', { message: 'The app stops showing and changing thermostats until an admin connects it again.', ok: 'Disconnect', danger: true }))) return;
      try { await call('disconnect'); render(); } catch (e) { toast(e.message, true); }
    });

    // Keep it fresh while the page is open (not while someone is mid-change).
    clearInterval(poll);
    poll = setInterval(async () => {
      if (document.hidden || Object.keys(pending).length || document.querySelector('.modal, dialog[open]') || app.querySelector('#th-all')?.contains(document.activeElement)) return;
      try { const r = await call('refresh'); renderList(st, r.thermostats); } catch { /* try again next time */ }
    }, 60_000);
  }

  return { render };
}

// Practice data for ?demo (no Honeywell).
function demoServer() {
  const now = () => new Date().toISOString();
  const T = [
    ['Sanctuary', 70, 'Cool', 68, 72], ['Grand Lobby', 69, 'Cool', 68, 70], ['MC Central', 71, 'Cool', 72, 72], ['Kids Wing', 70, 'Heat', 70, 70],
    ['North Wing', 73, 'Cool', 74, 74], ['South Hall', 68, 'Off', 66, 74],
  ].map(([name, indoor, mode, sp, cool], i) => ({ device_id: `LCC-${i + 1}`, location_id: '1', name, indoor, units: 'Fahrenheit', mode, heat_sp: mode === 'Heat' ? sp : 66, cool_sp: mode === 'Cool' ? sp : cool,
    hold: i === 0 ? 'PermanentHold' : 'NoHold', alive: i !== 5 || true, modes: ['Heat', 'Cool', 'Off'], updated_at: now() }));
  T[4].alive = false;
  const log = [{ who: 'Rick Labastida', change: 'Set to 68°', name: 'Sanctuary', at: new Date(Date.now() - 3600_000).toISOString() }];
  const srv = async (action, x) => {
    await new Promise((r) => setTimeout(r, 250));
    const add = (c, n) => log.unshift({ who: 'Skyler', change: c, name: n || null, at: now() });
    if (action === 'status') return { configured: true, connected: true, can_control: true, is_admin: true };
    if (action === 'refresh') return { thermostats: T.map((t) => ({ ...t, updated_at: now() })) };
    const t = T.find((d) => d.device_id === x.device_id);
    const setTo = (d, sp, mode) => { if (mode) d.mode = mode; if (sp !== undefined) { if (d.mode === 'Heat') d.heat_sp = sp; else d.cool_sp = sp; } d.hold = 'PermanentHold'; };
    if (action === 'set') { setTo(t, x.setpoint, x.mode); add([x.mode ? `Mode ${x.mode}` : '', x.setpoint !== undefined ? `Set to ${x.setpoint}°` : ''].filter(Boolean).join(', '), t.name); }
    if (action === 'schedule') { t.hold = 'NoHold'; add('Back to its schedule', t.name); }
    const failed = [];
    if (action === 'set_all') { T.forEach((d) => (d.alive ? setTo(d, x.setpoint, x.mode) : failed.push(`${d.name} (offline)`))); add(`Set all to ${x.setpoint}°${x.mode ? ` ${x.mode}` : ''}`); }
    return { thermostats: T.map((d) => ({ ...d })), failed };
  };
  srv.log = log;
  return srv;
}
