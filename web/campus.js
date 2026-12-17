// Campus Events: campus events (moved from Notion), the master calendar from
// Planning Center, room guides, and requests in the app.
// Signed-in pages:
//   #/campus[/YYYY-MM]  the month: campus events, master events, Planning Center bookings, blockouts
//   #/ceevent/<id>      one event: answers, team answers, questions, decision, Planning Center, reset sign-off
//   #/cerequest         ask for a room            #/cemine       my requests
//   #/cequeue[/team]    team queues               #/cemeeting    the Thursday meeting
//   #/cepco             Planning Center hand-off  #/ceguides, #/ceguide/<slug>  guides
//   #/cerooms, #/ceroom/<id>  rooms               #/cesettings   admin settings
// Public pages (no login, through the ce-public Edge Function):
//   #/request           the request form          #/r/<private link>  follow a request
// Fort Worth only for now.

const TZ = 'America/Chicago';
const todayCT = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());
const dayOf = (iso) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date(iso));
const tm = (iso) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', timeZone: TZ });
const hmCT = (iso) => new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso));
const dayLong = (d) => new Date(`${d}T12:00:00`).toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });
const dayShort = (d) => new Date(`${d}T12:00:00`).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
const dayMid = (d) => new Date(`${d}T12:00:00`).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
const when = (iso) => new Date(iso).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: TZ });
const monthName = (m) => new Date(`${m}-15T12:00:00`).toLocaleDateString([], { month: 'long', year: 'numeric' });
const addMonths = (m, n) => { const d = new Date(`${m}-15T12:00:00`); d.setMonth(d.getMonth() + n); return d.toISOString().slice(0, 7); };
const lastDay = (m) => { const d = new Date(`${addMonths(m, 1)}-01T12:00:00`); d.setDate(0); return d.toISOString().slice(0, 10); };
const addDays = (d, n) => { const x = new Date(`${d}T12:00:00`); x.setDate(x.getDate() + n); return x.toISOString().slice(0, 10); };
const norm = (s) => String(s || '').toLowerCase().replace(/\(\d+\)/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const money = (n) => (n == null || n === '' ? '' : `$${Number(n).toLocaleString(undefined, { maximumFractionDigits: 2 })}`);

// Central time wall clock → UTC ISO (handles daylight saving).
function ctIso(day, hm) {
  const guess = new Date(`${day}T${hm}:00Z`);
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(guess);
  const g = (t) => Number(parts.find((p) => p.type === t).value);
  const asCt = Date.UTC(g('year'), g('month') - 1, g('day'), g('hour') % 24, g('minute'));
  return new Date(guess.getTime() + (guess.getTime() - asCt)).toISOString();
}
// The dates a repeating request books (same rule as the database).
function repeatDates(day, repeat, count) {
  const out = [];
  const n = repeat === 'none' ? 1 : Math.min(26, Math.max(1, Number(count) || 1));
  for (let i = 0; i < n; i++) {
    const d = new Date(`${day}T12:00:00Z`);
    if (repeat === 'weekly') d.setUTCDate(d.getUTCDate() + 7 * i);
    if (repeat === 'biweekly') d.setUTCDate(d.getUTCDate() + 14 * i);
    if (repeat === 'monthly') { const want = d.getUTCDate(); d.setUTCMonth(d.getUTCMonth() + i); if (d.getUTCDate() !== want) d.setUTCDate(0); }
    out.push(d.toISOString().slice(0, 10));
  }
  return out;
}

export const CAMPUS_PAGES = ['campus', 'ceevent', 'cerooms', 'ceroom', 'cerequest', 'cemine', 'cequeue', 'cemeeting', 'cepco', 'ceguides', 'ceguide'];
export const CAMPUS_ADMIN_PAGES = ['cesettings'];
// The public pages work without a login.
export const isCampusPublic = (hash) => /^#\/(request|r\/[0-9a-f]{48})\/?$/.test(hash || '');

const STATUS = {
  waiting: ['Waiting for approval', 'low'], approved: ['Approved', 'good'], approved_changes: ['Approved with changes', 'good'],
  declined: ['Declined', 'closed'], cancelled: ['Cancelled', 'closed'], moved: ['Moved to another campus', 'closed'],
  date_moved: ['Date moved', 'closed'], duplicate: ['Duplicate', 'closed'], master: ['Master event', 'planned'],
};
const CLOSED = new Set(['declined', 'cancelled', 'moved', 'date_moved', 'duplicate']);
const APPROVED = new Set(['approved', 'approved_changes']);
const KINDS = [['event', 'Event spaces'], ['shared', 'Lobbies and halls'], ['kitchen', 'Kitchens'], ['kids', 'Kids rooms'], ['outdoor', 'Parking lots'], ['storage', 'Storage'], ['other', 'Other']];
const PCO_APPROVAL = { P: ['Pending in Planning Center', 'low'], R: ['Rejected in Planning Center', 'closed'] };
const TEAMS = [['facilities', 'Facilities'], ['production', 'Production'], ['hospitality', 'Hospitality'], ['security', 'Security']];
const TEAM_HINT = {
  facilities: 'Tables, chairs, room setup, keys or closet access, cleaning',
  production: 'Sound, lights, screens, stage, livestream',
  hospitality: 'Food, coffee, greeters, guest experience',
  security: 'Door fobs, unlocked doors, a security team member',
};
const ANSWER = { supported: ['We’ll support it', 'good'], dept_handles: ['Department handles it', 'planned'], not_supported: ['Can’t support it', 'lost'] };
const REPEAT = [['none', 'Just once'], ['weekly', 'Every week'], ['biweekly', 'Every 2 weeks'], ['monthly', 'Every month']];

export function campusPages(ctx) {
  const { sb, q, rpc, esc, toast, errMsg, pageHead, isAdmin, me, callPublic, askText, askConfirm } = ctx;
  const app = document.getElementById('app');
  const pill = (status) => { const [t, c] = STATUS[status] || [status, '']; return `<span class="pill ${c}">${esc(t)}</span>`; };
  const answerPill = (a) => (a ? `<span class="pill ${ANSWER[a][1]}">${esc(ANSWER[a][0])}</span>` : '<span class="pill low">No answer yet</span>');
  const busy = async (btn, fn) => { btn.disabled = true; try { await fn(); } catch (e) { toast(errMsg(e), true); } finally { btn.disabled = false; } };

  // Filters stay on this device only.
  const FKEY = 'campus-filters';
  const filters = () => { try { return { campus: true, master: true, pco: true, closed: false, room: '', ...JSON.parse(localStorage.getItem(FKEY) || '{}') }; } catch { return { campus: true, master: true, pco: true, closed: false, room: '' }; } };
  const saveFilters = (f) => { try { localStorage.setItem(FKEY, JSON.stringify(f)); } catch { /* private mode */ } };

  let roomsP = null;
  const loadRooms = () => (roomsP ||= Promise.all([
    q(sb.from('ce_rooms').select('id, campus, name, kind, capacity_text, cap_max, verified_on, pco_resource_id, sort, guide_md, checklists, fee, fee_note, requestable').eq('active', true).order('sort').order('name')),
    q(sb.from('pco_rooms').select('id, name, campus, room_id')),
  ]).catch((e) => { roomsP = null; throw e; }));
  const roomLink = (r) => `<a href="#/ceroom/${r.id}">${esc(r.name)}</a>`;
  let cfgP = null;
  const loadCfg = () => (cfgP ||= q(sb.from('ce_config').select('pco_member').eq('id', 1).maybeSingle()).catch(() => null));
  let pcoMember = null;
  const isPcoPerson = () => !!pcoMember && pcoMember === me()?.id;
  let teamsP = null;
  const loadTeams = () => (teamsP ||= q(sb.from('ce_teams').select('*').order('sort')).catch((e) => { teamsP = null; throw e; }));
  const canAnswer = (teams, team) => isAdmin() || !!teams.find((t) => t.team === team)?.member_ids?.includes(me()?.id);

  // Planning Center bookings → one entry per event occurrence (all its rooms together).
  function pcoEntries(bookings, pcoRooms) {
    const byId = new Map(pcoRooms.map((r) => [r.id, r]));
    const groups = new Map();
    for (const b of bookings) {
      const k = b.instance_id || b.id;
      const g = groups.get(k) || { name: b.name || 'Planning Center booking', starts_at: b.starts_at, ends_at: b.ends_at, rooms: [], roomIds: new Set(), approval: 'A' };
      if (b.starts_at < g.starts_at) g.starts_at = b.starts_at;
      if (b.ends_at > g.ends_at) g.ends_at = b.ends_at;
      const pr = byId.get(b.resource_id);
      if (pr && !g.rooms.includes(pr.name)) g.rooms.push(pr.name.replace(/\s*\|\s*MC (FW|EAST FW)\s*$/i, ''));
      if (pr?.room_id) g.roomIds.add(pr.room_id);
      if (b.approval === 'P' && g.approval === 'A') g.approval = 'P';
      if (b.approval === 'R') g.approval = 'R';
      groups.set(k, g);
    }
    return [...groups.values()];
  }

  // A campus event and a Planning Center booking in the same room at the same time.
  // Same name → it's in Planning Center; a different name → a clash to look at.
  // Same event, different spelling: one name's words are all in the other ("SLS | Classes" = "SLS | Y1 + Y2 Classes").
  const STOP = new Set(['the', 'and', 'a', 'of', 'mc', 'for', 'at', 'in']);
  const words = (t) => new Set(norm(t).split(' ').filter((w) => w && !STOP.has(w)));
  function sameName(x, y) {
    const a = norm(x), b = norm(y);
    if (!a || !b) return false;
    if (a === b || a.includes(b) || b.includes(a)) return true;
    const A = words(x), B = words(y); if (!A.size || !B.size) return false;
    const [small, big] = A.size <= B.size ? [A, B] : [B, A];
    return [...small].every((w) => big.has(w));
  }
  function matchPco(ev, pco) {
    if (CLOSED.has(ev.status) || !ev.room_ids.length) return { found: null, clashes: [] };
    const s = ev.starts_at ? new Date(ev.starts_at).getTime() : new Date(`${ev.day}T00:00:00-06:00`).getTime();
    const e = ev.ends_at ? new Date(ev.ends_at).getTime() : ev.starts_at ? s + 2 * 36e5 : new Date(`${ev.end_day || ev.day}T23:59:00-06:00`).getTime();
    let found = null; const clashes = [];
    for (const p of pco) {
      if (!ev.room_ids.some((id) => p.roomIds.has(id))) continue;
      if (new Date(p.starts_at).getTime() >= e || new Date(p.ends_at).getTime() <= s) continue;
      if (sameName(ev.title, p.name)) found = p; else clashes.push(p);
    }
    return { found, clashes };
  }

  // The site menus already list these pages (Facilities: Campus sub-tabs; Events: the main and More menus).
  const campusTabs = () => '';
  const campusTabsUnused = (cur) => {
    const tabs = [['campus', 'Calendar'], ['cerequest', 'Ask for a room'], ['cemine', 'My requests'], ['cemeeting', 'Meeting'], ['cequeue', 'Team queues'], ['cepco', 'Planning Center'], ['ceguides', 'Guides'], ['cerooms', 'Rooms']];
    if (isAdmin()) tabs.push(['cesettings', 'Settings']);
    return `<nav class="seg ce-tabs">${tabs.map(([k, t]) => `<a href="#/${k}" class="${k === cur ? 'on' : ''}">${esc(t)}</a>`).join('')}</nav>`;
  };

  // ---- the month ----------------------------------------------------------
  async function renderCalendar(month) {
    if (!/^\d{4}-\d{2}$/.test(month || '')) month = todayCT().slice(0, 7);
    const f = filters();
    const start = `${month}-01`, end = lastDay(month);
    const [[rooms, pcoRooms], events, bookings, cfg, blockouts, hasFeed] = await Promise.all([
      loadRooms(),
      q(sb.from('ce_events').select('id, kind, title, status, starts_at, ends_at, all_day, day, end_day, room_ids, department_name, source')
        .lte('day', end).or(`end_day.gte.${start},and(end_day.is.null,day.gte.${start})`).order('day').order('starts_at').limit(1500)),
      q(sb.from('pco_bookings').select('id, instance_id, name, resource_id, starts_at, ends_at, approval')
        .gte('ends_at', `${addDays(start, -1)}T00:00:00Z`).lte('starts_at', `${addDays(end, 1)}T23:59:59Z`).order('starts_at').limit(5000)),
      q(sb.from('ce_config').select('pco_last_sync, pco_error').eq('id', 1).maybeSingle()),
      q(sb.from('ce_blockouts').select('*').lte('starts_on', end).gte('ends_on', start)).catch(() => []),
      ctx.inClaude ? false : rpc('ce_has_feed').catch(() => false),
    ]);
    const roomById = new Map(rooms.map((r) => [r.id, r]));
    const pco = pcoEntries(bookings, pcoRooms);
    const roomOk = (ids) => !f.room || ids.includes(Number(f.room));
    const days = new Map();
    const put = (d, item) => { if (d < start || d > end) return; if (!days.has(d)) days.set(d, []); days.get(d).push(item); };
    // One thing, one row: a Planning Center booking that matches an event shows as "✓ In Planning Center" on the event,
    // and a master-calendar copy of a campus event is left out.
    const usedPco = new Set();
    const shown = events.filter((ev) => (ev.kind === 'campus' ? f.campus : f.master) && (f.closed || !CLOSED.has(ev.status)) && roomOk(ev.room_ids));
    const campusShown = shown.filter((ev) => ev.kind === 'campus' && !CLOSED.has(ev.status));
    const overlaps = (a, b) => a.day === b.day && (!a.starts_at || !b.starts_at || (a.starts_at < (b.ends_at || b.starts_at) && b.starts_at < (a.ends_at || a.starts_at)) || a.starts_at === b.starts_at);
    const isCopy = (ev) => ev.kind === 'master' && campusShown.some((c) => overlaps(ev, c) && sameName(ev.title, c.title) && (!ev.room_ids.length || !c.room_ids.length || ev.room_ids.some((id) => c.room_ids.includes(id))));
    for (const ev of shown) {
      if (isCopy(ev)) continue;
      const m = matchPco(ev, pco);
      if (m.found) usedPco.add(m.found);
      const last = ev.end_day && ev.end_day > ev.day ? ev.end_day : ev.day;
      for (let d = ev.day, n = 0; d <= last && n < 40; d = addDays(d, 1), n++) put(d, { type: 'ev', ev, m, at: ev.starts_at && d === ev.day ? ev.starts_at : null, cont: d !== ev.day });
    }
    if (f.pco) for (const p of pco) if (!usedPco.has(p) && roomOk([...p.roomIds])) put(dayOf(p.starts_at), { type: 'pco', p, at: p.starts_at });
    for (const b of blockouts) for (let d = b.starts_on, n = 0; d <= b.ends_on && n < 70; d = addDays(d, 1), n++) put(d, { type: 'block', b, at: null });
    const order = (x) => (x.type === 'block' ? -1 : x.at ? new Date(x.at).getTime() : 0);
    const today = todayCT();
    for (const list of days.values()) list.sort((a, b) => order(a) - order(b));
    const rowOf = (x) => (x.type === 'ev' ? evRow(x, roomById) : x.type === 'pco' ? pcoRow(x.p) : blockRow(x.b));
    const GROUPS = [['block', 'Blockouts'], ['campus', 'Campus events'], ['master', 'Master calendar'], ['pco', 'Only in Planning Center']];
    const groupOf = (x) => (x.type === 'ev' ? x.ev.kind : x.type);
    const dayBody = (d) => (days.has(d) ? GROUPS.map(([g, label]) => {
      const list = days.get(d).filter((x) => groupOf(x) === g);
      return list.length ? `<h4 class="ce-group ${g}">${esc(label)} <span>${list.length}</span></h4><ul class="ce-list">${list.map(rowOf).join('')}</ul>` : '';
    }).join('') : '<div class="card muted">Nothing on this day.</div>');
    const daySection = (d) => `<section class="ce-day ${d === today ? 'today' : ''}" ${d === today ? 'id="ce-today"' : ''}><h3>${esc(dayLong(d))}${d === today ? ' <span class="pill planned">Today</span>' : ''}</h3>${dayBody(d)}</section>`;
    const view = f.view === 'list' ? 'list' : 'month';
    // List view: this month starts at today; earlier days fold away instead of the page jumping down.
    const listDays = [...days.keys()].sort();
    const past = month === today.slice(0, 7) ? listDays.filter((d) => d < today) : [];
    const dayHtml = view === 'list' ? `${past.length ? `<details class="card ce-past"><summary><b>Earlier this month</b> <span class="muted">(${past.length} ${past.length === 1 ? 'day' : 'days'})</span></summary>${past.map(daySection).join('')}</details>` : ''}${listDays.filter((d) => !past.includes(d)).map(daySection).join('')}` : '';
    const gridHtml = view === 'month' ? monthGrid(month, days, today) : '';
    const sync = cfg?.pco_last_sync ? `Planning Center copied ${new Date(cfg.pco_last_sync).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}` : 'Planning Center not copied yet';
    const box = (k, t) => `<label class="chip"><input type="checkbox" data-f="${k}" ${f[k] ? 'checked' : ''}> ${t}</label>`;
    app.innerHTML = `
      ${pageHead('Campus events', `${esc(monthName(month))}`, 'Campus events and the master calendar from Planning Center. Need a room? Use “Ask for a room”.')}
      ${campusTabs('campus')}
      <div class="card ce-bar">
        <div class="ce-month"><a class="btn small" href="#/campus/${addMonths(month, -1)}" aria-label="Previous month">‹</a>
          <a class="btn small" href="#/campus/${today.slice(0, 7)}">Today</a>
          <a class="btn small" href="#/campus/${addMonths(month, 1)}" aria-label="Next month">›</a>
          <a class="btn small primary" href="#/cerequest">Ask for a room</a>
          <span class="ce-view" role="group" aria-label="View"><button class="btn small ${view === 'month' ? 'on' : ''}" data-view="month">Month</button><button class="btn small ${view === 'list' ? 'on' : ''}" data-view="list">List</button></span></div>
        <div class="ce-filters">${box('campus', 'Campus events')}${box('master', 'Master events')}${box('pco', 'Planning Center')}${box('closed', 'Cancelled & declined')}
          <label class="ce-room">Room <select id="ce-room" data-native><option value="">All rooms</option>${KINDS.map(([k, t]) => {
            const list = rooms.filter((r) => r.kind === k && r.campus === 'Fort Worth');
            return list.length ? `<optgroup label="${esc(t)}">${list.map((r) => `<option value="${r.id}" ${String(r.id) === String(f.room) ? 'selected' : ''}>${esc(r.name)}</option>`).join('')}</optgroup>` : '';
          }).join('')}</select></label></div>
        <p class="muted ce-sync">${esc(sync)}${cfg?.pco_error ? ' · <span class="pill lost">Last copy failed</span>' : ''}${isAdmin() ? ' <button class="btn small" id="ce-refresh">Refresh</button>' : ''}</p>
      </div>
      ${view === 'month' ? gridHtml : dayHtml || '<div class="card muted">Nothing on the calendar this month with these filters.</div>'}
      ${ctx.inClaude ? '' : `<details class="card" id="ce-feed-card"><summary><b>Add this calendar to your phone or computer</b></summary><div id="ce-feed"></div></details>`}`;
    app.querySelectorAll('[data-f]').forEach((c) => c.addEventListener('change', () => { saveFilters({ ...filters(), [c.dataset.f]: c.checked }); renderCalendar(month); }));
    app.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => { saveFilters({ ...filters(), view: b.dataset.view }); renderCalendar(month); }));
    // Tap a day: it opens on top of the calendar. Close it and you're right where you were.
    const openDay = (d, cell) => {
      document.querySelector('.ce-daypop')?.remove();
      const back = document.createElement('div');
      back.className = 'modal-back ce-daypop';
      back.innerHTML = `<div class="modal sheet" role="dialog" aria-modal="true" aria-label="${esc(dayLong(d))}">
        <div class="ce-pophead"><h3>${esc(dayLong(d))}${d === today ? ' <span class="pill planned">Today</span>' : ''}</h3>
          <div class="ce-popnav"><button class="btn small" data-step="-1" aria-label="Day before">‹</button><button class="btn small" data-step="1" aria-label="Day after">›</button><button class="btn small" data-close aria-label="Close">✕</button></div></div>
        ${dayBody(d)}
        <div class="modal-actions"><a class="btn" href="#/cerequest">Ask for a room</a><button class="btn primary" data-close>Close</button></div></div>`;
      const close = () => { back.remove(); document.removeEventListener('keydown', key); cell?.focus({ preventScroll: true }); };
      const key = (e) => { if (e.key === 'Escape') close(); };
      back.addEventListener('click', (e) => {
        if (e.target === back || e.target.closest('[data-close]')) return close();
        const st = e.target.closest('[data-step]');
        if (st) { const nd = addDays(d, Number(st.dataset.step)); if (nd.slice(0, 7) !== month) { close(); location.hash = `#/campus/${nd.slice(0, 7)}`; return; } back.remove(); document.removeEventListener('keydown', key); openDay(nd, app.querySelector(`.ce-cell[data-day="${nd}"]`)); return; }
        if (e.target.closest('a[href^="#"]')) { back.remove(); document.removeEventListener('keydown', key); }
      });
      document.addEventListener('keydown', key);
      document.body.appendChild(back);
      back.querySelector('[data-close]').focus({ preventScroll: true });
    };
    app.querySelectorAll('.ce-cell[data-day]').forEach((c) => c.addEventListener('click', () => openDay(c.dataset.day, c)));
    app.querySelector('#ce-room').addEventListener('change', (e) => { saveFilters({ ...filters(), room: e.target.value }); renderCalendar(month); });
    app.querySelector('#ce-refresh')?.addEventListener('click', async (e) => {
      e.target.disabled = true;
      try { await rpc('ce_pco_refresh'); toast('Copying Planning Center… give it a minute, then reopen this page'); } catch (err) { toast(errMsg(err), true); e.target.disabled = false; }
    });
    if (app.querySelector('#ce-feed')) feedBox(app.querySelector('#ce-feed'), hasFeed);
    window.scrollTo(0, 0);
  }

  // The personal calendar link is shown once, right after it's made, and never again.
  function feedBox(box, has) {
    box.innerHTML = `<p class="muted">Campus events and master events show up in Google, Apple or Outlook calendars and update on their own (calendars check about every few hours).</p>
      ${has ? '<p><span class="pill good">Your calendar link is on</span></p><p class="muted">For safety the link can’t be shown again. Lost it? Make a new one; the old one stops working.</p><div class="row"><button class="btn" id="feed-new">Make a new link</button><button class="btn" id="feed-off">Turn it off</button></div>'
        : '<button class="btn primary" id="feed-new">Get my calendar link</button>'}`;
    box.querySelector('#feed-new')?.addEventListener('click', (e) => busy(e.currentTarget, async () => {
      const key = await rpc('ce_feed_key');
      const url = `${ctx.supabaseUrl}/functions/v1/ce-feed?k=${key}`;
      box.innerHTML = `<p><b>Your private calendar link.</b> It works like a password: don’t share it. It’s shown only this once.</p>
        <p class="ce-secret"><code>${esc(url)}</code></p>
        <div class="row"><button class="btn primary" id="feed-copy">Copy link</button><a class="btn" href="${esc(url.replace(/^https:/, 'webcal:'))}">Open in my calendar app</a></div>
        <p class="muted">Google Calendar: Other calendars → + → From URL, paste the link. iPhone: tap “Open in my calendar app”.</p>`;
      box.querySelector('#feed-copy').addEventListener('click', () => navigator.clipboard.writeText(url).then(() => toast('Copied'), () => toast('Copy it by hand', true)));
    }));
    box.querySelector('#feed-off')?.addEventListener('click', (e) => busy(e.currentTarget, async () => { await rpc('ce_feed_off'); toast('Calendar link turned off'); feedBox(box, false); }));
  }

    const tmShort = (iso) => tm(iso).replace(':00', '').replace(/\s?AM$/i, 'a').replace(/\s?PM$/i, 'p');
  // A real month grid (Sunday first). Each day shows a few events; tap a day to see all of it below.
  function monthGrid(month, days, today) {
    const first = `${month}-01`, last = lastDay(month);
    const lead = new Date(`${first}T12:00:00Z`).getUTCDay();
    const cells = [];
    for (let i = 0; i < lead; i++) cells.push('<div class="ce-cell out" aria-hidden="true"></div>');
    for (let d = first; d <= last; d = addDays(d, 1)) {
      const items = days.get(d) || [];
      const chips = items.slice(0, 3).map((x) => {
        if (x.type === 'block') return `<span class="ce-chip block">⛔ ${esc(x.b.reason)}</span>`;
        if (x.type === 'pco') return `<span class="ce-chip pco"><i>${esc(tmShort(x.p.starts_at))}</i> ${esc(x.p.name)}</span>`;
        const ev = x.ev, t = ev.all_day || !ev.starts_at || x.cont ? '' : `<i>${esc(tmShort(x.at || ev.starts_at))}</i> `;
        return `<span class="ce-chip ${ev.kind} ${CLOSED.has(ev.status) ? 'closed' : ''} ${ev.status === 'waiting' || ev.status === 'info' ? 'wait' : ''}">${t}${esc(ev.title)}</span>`;
      }).join('');
      const more = items.length > 3 ? `<span class="ce-more">+${items.length - 3} more</span>` : '';
      const n = Number(d.slice(8));
      cells.push(`<button type="button" class="ce-cell ${d === today ? 'today' : ''} ${d < today ? 'past' : ''}" data-day="${d}" aria-pressed="false" aria-label="${esc(dayLong(d))}, ${items.length} ${items.length === 1 ? 'item' : 'items'}">
        <span class="ce-num">${n}</span>${items.length ? `<span class="ce-count">${items.length}</span>` : ''}<span class="ce-chips">${chips}${more}</span></button>`);
    }
    while (cells.length % 7) cells.push('<div class="ce-cell out" aria-hidden="true"></div>');
    return `<div class="card ce-grid-card"><div class="ce-grid ce-wk">${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((w) => `<span>${w}</span>`).join('')}</div>
      <div class="ce-grid">${cells.join('')}</div>
      <p class="ce-key muted"><span class="ce-chip campus">Campus event</span><span class="ce-chip campus wait">Waiting</span><span class="ce-chip master">Master</span><span class="ce-chip pco">Planning Center</span><span class="ce-chip block">Blockout</span></p></div>`;
  }

  function evRow({ ev, m, at, cont }, roomById) {
    const rooms = ev.room_ids.map((id) => roomById.get(id)?.name).filter(Boolean);
    const w = ev.all_day || !ev.starts_at ? 'All day' : cont ? 'continues' : `${tm(at || ev.starts_at)}${ev.ends_at ? `–${tm(ev.ends_at)}` : ''}`;
    const flag = m.clashes.length ? `<span class="ce-flag bad" title="${esc(m.clashes.map((p) => p.name).join(', '))}">⚠ Same room in Planning Center: ${esc(m.clashes[0].name)}${m.clashes.length > 1 ? ` +${m.clashes.length - 1}` : ''}</span>`
      : m.found ? '<span class="ce-flag ok">✓ In Planning Center</span>' : '';
    return `<li class="ce-item ${ev.kind} ${CLOSED.has(ev.status) ? 'closed' : ''}"><a href="#/ceevent/${ev.id}">
      <span class="ce-when">${esc(w)}</span>
      <span class="ce-what"><b>${esc(ev.title)}</b><small>${esc([rooms.join(', '), ev.department_name].filter(Boolean).join(' · '))}</small>${flag}</span>
      ${pill(ev.status)}</a></li>`;
  }
  function pcoRow(p) {
    const [t, c] = PCO_APPROVAL[p.approval] || ['Planning Center', 'pco'];
    return `<li class="ce-item pco"><div>
      <span class="ce-when">${esc(tm(p.starts_at))}–${esc(tm(p.ends_at))}</span>
      <span class="ce-what"><b>${esc(p.name)}</b><small>${esc(p.rooms.join(', '))}</small></span>
      <span class="pill ${c}">${esc(t)}</span></div></li>`;
  }
  const blockRow = (b) => `<li class="ce-item block"><div><span class="ce-when">All day</span><span class="ce-what"><b>Blockout: ${esc(b.reason)}</b><small>No campus events these days</small></span><span class="pill lost">Blockout</span></div></li>`;

  // Conflicts for one event (or one date of a request).
  const conflictList = (items) => items.map((c) => `<li>${c.type === 'blockout' ? '⛔' : '⚠'} <b>${esc(c.title)}</b> <span class="muted">${esc(c.type === 'blockout' ? 'Blockout' : `${tm(c.starts_at)}–${tm(c.ends_at)}`)}${c.type === 'pco' ? ' · Planning Center' : c.type === 'campus' && STATUS[c.status] ? ` · ${esc(STATUS[c.status][0])}` : ''}</span></li>`).join('');

  // ---- one event ----------------------------------------------------------
  async function renderEvent(id) {
    const eid = Number(id);
    const [[rooms, pcoRooms], ev, contact, reviews, messages, log, reset, teams] = await Promise.all([
      loadRooms(),
      q(sb.from('ce_events').select('*').eq('id', eid).maybeSingle()),
      isAdmin() ? q(sb.from('ce_event_contacts').select('*').eq('event_id', eid).maybeSingle()).catch(() => null) : null,
      q(sb.from('ce_reviews').select('*').eq('event_id', eid)).catch(() => []),
      q(sb.from('ce_messages').select('*').eq('event_id', eid).order('created_at')).catch(() => []),
      q(sb.from('ce_log').select('*').eq('event_id', eid).order('at')).catch(() => []),
      q(sb.from('ce_resets').select('*').eq('event_id', eid).maybeSingle()).catch(() => null),
      loadTeams().catch(() => []),
      loadCfg().then((c) => { pcoMember = c?.pco_member || null; }),
    ]);
    if (!ev) { app.innerHTML = '<div class="card muted">That event isn’t here.</div>'; return; }
    window.scrollTo(0, 0);
    const mine = !!ev.requester_member && ev.requester_member === me()?.id;
    const staff = ctx.canView();
    const roomById = new Map(rooms.map((r) => [r.id, r]));
    const evRooms = ev.room_ids.map((rid) => roomById.get(rid)).filter(Boolean);
    const [bookings, conflicts, series] = await Promise.all([
      staff && ev.room_ids.length && ev.day >= addDays(todayCT(), -31) ? q(sb.from('pco_bookings').select('id, instance_id, name, resource_id, starts_at, ends_at, approval')
        .gte('ends_at', `${addDays(ev.day, -1)}T00:00:00Z`).lte('starts_at', `${addDays(ev.end_day || ev.day, 1)}T23:59:59Z`).limit(1000)) : [],
      ev.kind === 'campus' && ev.starts_at && ev.ends_at && !CLOSED.has(ev.status) && ev.day >= todayCT()
        ? rpc('ce_conflicts', { p_rooms: ev.room_ids, p_start: ev.starts_at, p_end: ev.ends_at, p_event: eid }).then((x) => x || [], () => []) : [],
      ev.series_id ? q(sb.from('ce_events').select('id, day, status, title').eq('series_id', ev.series_id).order('day')) : [],
    ]);
    const m = matchPco(ev, pcoEntries(bookings, pcoRooms));
    const others = (conflicts || []).filter((c) => !(c.type === 'pco' && m.found && norm(c.title) === norm(m.found.name)));
    const w = `${dayLong(ev.day)}${ev.end_day ? ` – ${dayLong(ev.end_day)}` : ''}${ev.starts_at && !ev.all_day ? `, ${tm(ev.starts_at)}${ev.ends_at ? `–${tm(ev.ends_at)}` : ''}` : ''}`;
    const yes = (v) => (v === true ? 'Yes' : v === false ? 'No' : v);
    const val = (v) => (Array.isArray(v) ? v.join(', ') : typeof v === 'object' && v ? JSON.stringify(v) : String(yes(v) ?? ''));
    const row = (k, v) => (v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length) ? '' : `<tr><th>${esc(k)}</th><td>${esc(val(v))}</td></tr>`);
    const answers = Object.entries(ev.details || {}).filter(([k]) => !/^date:/.test(k));
    const pcoLine = m.clashes.length
      ? `<p class="ce-flag bad">⚠ Planning Center has something else in the same room at the same time: ${m.clashes.map((p) => `<b>${esc(p.name)}</b> (${esc(tm(p.starts_at))}–${esc(tm(p.ends_at))})`).join(', ')}</p>`
      : m.found ? `<p class="ce-flag ok">✓ In Planning Center as “${esc(m.found.name)}”</p>` : '';
    const isCampus = ev.kind === 'campus';
    const past = ev.day < todayCT();
    const canCancel = mine && ['waiting', 'approved', 'approved_changes'].includes(ev.status) && !past;
    const laterDates = series.filter((s) => s.day > ev.day && !CLOSED.has(s.status)).length;
    const resetDue = isCampus && APPROVED.has(ev.status) && ev.day <= todayCT();

    app.innerHTML = `
      ${pageHead(ev.kind === 'master' ? 'Master event' : 'Campus event', esc(ev.title), esc(w))}
      <p><a href="#/campus/${ev.day.slice(0, 7)}">‹ ${esc(monthName(ev.day.slice(0, 7)))}</a>${mine ? ' · <a href="#/cemine">My requests</a>' : ''}${staff ? ' · <a href="#/cemeeting">Meeting</a>' : ''}</p>
      <div class="card">
        <p>${pill(ev.status)} ${ev.pco_entered === true ? '<span class="pill good">In Planning Center</span>' : ev.pco_entered === false && APPROVED.has(ev.status) ? '<span class="pill low">Planning Center needs updating</span>' : ''}</p>
        ${ev.decision_note ? `<p><b>Note:</b> ${esc(ev.decision_note)}${ev.decided_by ? ` <span class="muted">— ${esc(ev.decided_by)}</span>` : ''}</p>` : ''}
        ${pcoLine}
        <table class="ce-facts"><tbody>
          ${row('Rooms', evRooms.map((r) => r.name))}
          ${row('Department', ev.department_name)}
          ${row('Setup time', ev.setup_time)}
          ${row('People attending', ev.attendance)}
          ${row('Open to the public', ev.open_to_public)}
          ${row('Request type', ev.request_types)}
          ${row('Support asked for', ev.support)}
          ${row('Room fee', ev.fee != null ? money(ev.fee) : null)}
          ${row('Notes', ev.notes)}
          ${row('Submitted', ev.submitted_on ? dayShort(ev.submitted_on) : null)}
          ${contact ? row('Contact', [contact.contact_name, contact.contact_email, contact.contact_phone].filter(Boolean).join(' · ')) + row('Stakeholder', contact.stakeholder) : ''}
        </tbody></table>
        ${evRooms.length ? `<p class="muted">Room guides: ${evRooms.map(roomLink).join(', ')}</p>` : ''}
        ${series.length > 1 ? `<details><summary class="muted">${series.length} dates in this request</summary><ul class="ce-dates">${series.map((s) => `<li>${s.id === ev.id ? '<b>' : `<a href="#/ceevent/${s.id}">`}${esc(dayMid(s.day))}${s.id === ev.id ? '</b>' : '</a>'} ${pill(s.status)}</li>`).join('')}</ul></details>` : ''}
        ${canCancel ? `<div class="row"><button class="btn" id="ce-cancel">Cancel this date</button>${laterDates ? '<button class="btn" id="ce-cancel-all">Cancel this and later dates</button>' : ''}</div>` : ''}
      </div>
      ${others.length ? `<div class="card"><h2>Also booked then</h2><ul class="ce-conf">${conflictList(others)}</ul></div>` : ''}
      ${isCampus && staff && isAdmin() ? decideCard(ev, laterDates) : ''}
      ${isCampus && (reviews.length || staff) ? reviewCard(ev, reviews, teams) : ''}
      ${isCampus && (staff || mine) ? `<div class="card" id="ce-thread"><h2>Questions and messages</h2>${threadHtml(messages, staff)}
        <form id="ce-msg" class="ce-msg"><textarea name="body" rows="3" maxlength="2000" placeholder="${staff ? 'Ask the requester a question or send a note' : 'Answer a question or send a note to Facilities'}" required></textarea>
        <div class="row">${staff ? '<label class="chip"><input type="radio" name="kind" value="question" checked> Question (needs an answer)</label><label class="chip"><input type="radio" name="kind" value="message"> Note</label>'
          : '<label class="chip"><input type="radio" name="kind" value="message" checked> Message</label><label class="chip"><input type="radio" name="kind" value="change"> Ask for a change</label>'}
          <button class="btn primary">Send</button></div>
        <p class="muted">${staff ? 'The requester gets a phone alert (if they use the app) or an email.' : 'Facilities gets an alert.'}</p></form></div>` : ''}
      ${isCampus && staff && APPROVED.has(ev.status) && (isAdmin() || isPcoPerson()) ? pcoCard(ev) : ''}
      ${resetDue && (staff || mine || reset) ? `<div class="card" id="ce-reset"><h2>Room reset</h2><div class="ce-reset-body"></div></div>` : ''}
      ${answers.length ? `<div class="card"><h2>Answers on the request</h2><table class="ce-facts"><tbody>${answers.map(([k, v]) => row(k, v)).join('')}</tbody></table></div>` : ''}
      ${isCampus && isAdmin() ? editCard(ev, rooms) : ''}
      ${log.length ? `<details class="card"><summary><b>History</b></summary><ul class="ce-log">${log.map((l) => `<li><span class="muted">${esc(when(l.at))}</span> <b>${esc(l.who)}</b> ${esc(l.what)}</li>`).join('')}</ul></details>` : ''}
      ${ev.notion_id ? `<p class="muted">From Notion${ev.source === 'notion-master-2027' ? ' (2027 Master Events Calendar)' : ''} · <a href="https://www.notion.so/${esc(ev.notion_id)}" target="_blank" rel="noopener">Open in Notion ↗</a></p>` : ''}`;

    const again = () => renderEvent(eid);
    app.querySelector('#ce-cancel')?.addEventListener('click', (e) => busy(e.currentTarget, async () => {
      if (!(await askConfirm('Cancel this date?', { message: 'Facilities will be told. This can’t be undone here.', ok: 'Cancel it', danger: true }))) return;
      await rpc('ce_cancel_mine', { p_event: eid, p_whole_series: false }); toast('Cancelled'); again();
    }));
    app.querySelector('#ce-cancel-all')?.addEventListener('click', (e) => busy(e.currentTarget, async () => {
      if (!(await askConfirm('Cancel this and every later date?', { ok: 'Cancel them', danger: true }))) return;
      const n = await rpc('ce_cancel_mine', { p_event: eid, p_whole_series: true }); toast(`Cancelled ${n} date${n === 1 ? '' : 's'}`); again();
    }));
    app.querySelector('#ce-msg')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      busy(e.target.querySelector('button'), async () => { await rpc('ce_post', { p_event: eid, p_body: fd.get('body'), p_kind: fd.get('kind') }); toast('Sent'); again(); });
    });
    app.querySelectorAll('[data-decide]').forEach((b) => b.addEventListener('click', () => busy(b, async () => {
      const st = b.dataset.decide;
      const needNote = ['approved_changes', 'declined', 'date_moved', 'moved'].includes(st);
      const note = app.querySelector('#ce-note').value.trim();
      if (needNote && !note) { toast('Add a note so the requester knows why', true); app.querySelector('#ce-note').focus(); return; }
      const all = app.querySelector('#ce-all')?.checked || false;
      const n = await rpc('ce_decide', { p_event: eid, p_status: st, p_note: note, p_whole_series: all });
      toast(n ? `${STATUS[st][0]}${n > 1 ? ` (${n} dates)` : ''}. The requester has been told.` : 'Nothing changed'); again();
    })));
    wireReviews(app, eid, teams, again);
    app.querySelector('#ce-pco-done')?.addEventListener('click', (e) => busy(e.currentTarget, async () => { await rpc('ce_mark_pco', { p_event: eid, p_done: true }); toast('Marked entered'); again(); }));
    app.querySelector('#ce-pco-undo')?.addEventListener('click', (e) => busy(e.currentTarget, async () => { await rpc('ce_mark_pco', { p_event: eid, p_done: false }); again(); }));
    wirePcoButtons(app, [ev], () => pcoText(ev, evRooms, pcoRooms));
    wireEdit(app, ev, again);
    const rb = app.querySelector('.ce-reset-body');
    if (rb) resetBox(rb, { ev, reset, rooms: evRooms, canSubmit: staff || mine, canReview: isAdmin() || canAnswer(teams, 'facilities'), again });
  }

  const threadHtml = (messages, staff) => (messages.length ? `<ul class="ce-thread">${messages.map((m) => `<li class="${m.from_team ? 'team' : 'req'}">
      <div class="ce-bubble"><span class="muted">${esc(m.from_team ? (staff ? m.author_name : 'Facilities team') : m.author_name)}${m.from_team ? ' (team)' : ''} · ${esc(when(m.created_at))}${m.kind === 'question' ? ' · <b>Question</b>' : m.kind === 'change' ? ' · <b>Change asked for</b>' : ''}</span>
      <p>${esc(m.body)}</p></div></li>`).join('')}</ul>` : '<p class="muted">No messages yet.</p>');

  function decideCard(ev, laterDates) {
    return `<div class="card ce-decide"><h2>Decision</h2>
      <p class="muted">Approval reserves the date and room. The requester is told right away${ev.status !== 'waiting' ? `. Now: ${esc(STATUS[ev.status]?.[0] || ev.status)}` : ''}.</p>
      <label>Note to the requester (needed for changes, declines and moves)<textarea id="ce-note" rows="2" maxlength="1000"></textarea></label>
      ${laterDates ? `<label class="chip"><input type="checkbox" id="ce-all"> Also the ${laterDates} later date${laterDates > 1 ? 's' : ''}</label>` : ''}
      <div class="row ce-btns">
        <button class="btn primary" data-decide="approved">Approve</button>
        <button class="btn" data-decide="approved_changes">Approve with changes</button>
        <button class="btn" data-decide="declined">Decline</button>
        <details class="ce-more"><summary class="muted">More</summary><div class="row">
          <button class="btn small" data-decide="date_moved">Date moved</button><button class="btn small" data-decide="moved">Moved campus</button>
          <button class="btn small" data-decide="cancelled">Cancelled</button><button class="btn small" data-decide="duplicate">Duplicate</button>
          <button class="btn small" data-decide="waiting">Back to waiting</button></div></details>
      </div></div>`;
  }

  function reviewCard(ev, reviews, teams) {
    const byTeam = new Map(reviews.map((r) => [r.team, r]));
    const asked = TEAMS.filter(([t]) => byTeam.has(t));
    const rows = asked.map(([t, label]) => {
      const r = byTeam.get(t);
      const can = canAnswer(teams, t);
      return `<li class="ce-review" data-team="${t}"><div><b>${esc(label)}</b> ${answerPill(r.answer)}${r.steward ? ` <span class="muted">Steward: ${esc(r.steward)}</span>` : ''}
        ${r.note ? `<p class="muted">${esc(r.note)}</p>` : ''}${r.by_name && r.at ? `<small class="muted">${esc(r.by_name)} · ${esc(when(r.at))}</small>` : ''}</div>
        ${can ? `<details><summary class="btn small">Answer</summary><div class="ce-review-form">
          <div class="row">${Object.entries(ANSWER).map(([k, [txt]]) => `<label class="chip"><input type="radio" name="a-${t}" value="${k}" ${r.answer === k ? 'checked' : ''}> ${esc(txt)}</label>`).join('')}</div>
          <div class="row"><label>Steward (who’s on it)<input name="steward" maxlength="80" value="${esc(r.steward || '')}"></label><label class="grow">Note<input name="note" maxlength="1000" value="${esc(r.note || '')}"></label>
          <button class="btn primary" data-save="${t}">Save</button></div></div></details>` : ''}</li>`;
    }).join('');
    return `<div class="card"><h2>Team answers</h2>${asked.length ? `<ul class="ce-reviews">${rows}</ul>` : '<p class="muted">No support teams were asked for.</p>'}</div>`;
  }
  function wireReviews(root, eid, teams, again) {
    root.querySelectorAll('[data-save]').forEach((b) => b.addEventListener('click', () => busy(b, async () => {
      const li = b.closest('.ce-review'); const t = b.dataset.save;
      const a = li.querySelector(`input[name="a-${t}"]:checked`)?.value || null;
      await rpc('ce_review', { p_event: eid, p_team: t, p_answer: a, p_steward: li.querySelector('[name=steward]').value, p_note: li.querySelector('[name=note]').value });
      toast('Saved'); again();
    })));
  }

  const pcoText = (ev, evRooms, pcoRooms) => {
    const pcoNames = evRooms.map((r) => pcoRooms.find((p) => p.room_id === r.id)?.name || `${r.name} (not in Planning Center)`);
    return [`Event: ${ev.title}`, `Date: ${dayLong(ev.day)}`, ev.starts_at ? `Time: ${tm(ev.starts_at)}–${ev.ends_at ? tm(ev.ends_at) : ''}` : 'All day',
      ev.setup_time ? `Setup: ${ev.setup_time}` : '', `Rooms: ${pcoNames.join(', ')}`, ev.department_name ? `Department: ${ev.department_name}` : '',
      ev.attendance ? `People: ${ev.attendance}` : '', ev.support?.length ? `Support: ${ev.support.join(', ')}` : '', ev.notes ? `Notes: ${ev.notes}` : '',
      `Campus event: ${ctx.siteUrl}/#/ceevent/${ev.id}`].filter(Boolean).join('\n');
  };
  const copyText = (t, what = 'Copied') => navigator.clipboard.writeText(t).then(() => toast(`${what}. Paste it into Planning Center.`), () => toast('Couldn’t copy. Select the text by hand.', true));
  const PCO_NEW = 'https://calendar.planningcenteronline.com/events/new';
  // The description box in Planning Center: everything except name, date, time and rooms (those have their own boxes).
  const pcoDesc = (ev) => [ev.department_name ? `Department: ${ev.department_name}` : '', ev.setup_time ? `Setup: ${ev.setup_time}` : '',
    ev.attendance ? `People: ${ev.attendance}` : '', ev.support?.length ? `Support: ${ev.support.join(', ')}` : '', ev.notes ? `Notes: ${ev.notes}` : '',
    `Campus event: ${ctx.siteUrl}/#/ceevent/${ev.id}`].filter(Boolean).join('\n');
  const pcoButtons = (id) => `<div class="row ce-pco-btns"><a class="btn primary" href="${PCO_NEW}" target="_blank" rel="noopener" data-open="${id}">Open Planning Center</a>
    <button class="btn" data-copyname="${id}">Copy name</button><button class="btn" data-copydesc="${id}">Copy description</button><button class="btn" data-copy="${id}">Copy all</button></div>`;
  function wirePcoButtons(root, events, allText) {
    const byId = new Map(events.map((e) => [String(e.id), e]));
    root.querySelectorAll('[data-copyname]').forEach((b) => b.addEventListener('click', () => copyText(byId.get(b.dataset.copyname).title, 'Name copied')));
    root.querySelectorAll('[data-copydesc]').forEach((b) => b.addEventListener('click', () => copyText(pcoDesc(byId.get(b.dataset.copydesc)), 'Description copied')));
    root.querySelectorAll('[data-copy]').forEach((b) => b.addEventListener('click', () => copyText(allText(b.dataset.copy))));
  }
  function pcoCard(ev) {
    return `<div class="card"><h2>Planning Center</h2>
      ${ev.pco_entered === true ? `<p><span class="pill good">In Planning Center</span>${ev.pco_name ? ` as “${esc(ev.pco_name)}” (found by the hourly check)` : ''}</p><button class="btn small" id="ce-pco-undo">It needs updating</button>`
        : `<p class="muted">Not in Planning Center yet${ev.pco_entered === false ? ' (or it changed since it was entered)' : ''}. The hourly check ticks it once it finds a booking with the same name, room and time.</p>
          ${pcoButtons(ev.id)}<div class="row"><button class="btn" id="ce-pco-done">Mark entered</button></div>`}</div>`;
  }

  function editCard(ev, rooms) {
    const pick = rooms.filter((r) => r.campus === 'Fort Worth' && r.requestable !== false);
    return `<details class="card" id="ce-edit"><summary><b>Change the details</b></summary>
      <p class="muted">The requester is told. If it’s already in Planning Center, it goes back on the Planning Center list.</p>
      <label>Name<input name="title" maxlength="120" value="${esc(ev.title)}"></label>
      <div class="row"><label>Day<input type="date" name="day" value="${esc(ev.day)}"></label>
        <label>Starts<input type="time" name="start" value="${ev.starts_at ? hmCT(ev.starts_at) : '09:00'}"></label>
        <label>Ends<input type="time" name="end" value="${ev.ends_at ? hmCT(ev.ends_at) : '10:00'}"></label></div>
      <fieldset class="ce-pick"><legend>Rooms</legend>${pick.map((r) => `<label class="chip"><input type="checkbox" name="room" value="${r.id}" ${ev.room_ids.includes(r.id) ? 'checked' : ''}> ${esc(r.name)}</label>`).join('')}</fieldset>
      <button class="btn primary" id="ce-edit-save">Save changes</button></details>`;
  }
  function wireEdit(root, ev, again) {
    root.querySelector('#ce-edit-save')?.addEventListener('click', (e) => busy(e.currentTarget, async () => {
      const box = root.querySelector('#ce-edit');
      const p = { title: box.querySelector('[name=title]').value, rooms: [...box.querySelectorAll('[name=room]:checked')].map((x) => Number(x.value)) };
      const day = box.querySelector('[name=day]').value, start = box.querySelector('[name=start]').value, end = box.querySelector('[name=end]').value;
      if (day !== ev.day || !ev.starts_at || start !== hmCT(ev.starts_at) || !ev.ends_at || end !== hmCT(ev.ends_at)) Object.assign(p, { day, start, end });
      await rpc('ce_edit', { p_event: ev.id, p });
      toast('Saved'); again();
    }));
  }

  // Reset sign-off: tick the room's checklists, add photos, Facilities confirms or flags.
  async function resetBox(box, { ev, reset, rooms, canSubmit, canReview, again, publicSubmit }) {
    const lists = rooms.flatMap((r) => (r.checklists || []).map((c) => ({ ...c, room: r.name })));
    const steps = lists.flatMap((c) => (c.steps || []).map((s) => `${c.room}: ${s}`));
    const fallback = ['Tables and chairs back where they were', 'Trash taken out', 'Floors clear and swept', 'Lights and A/V off', 'Doors locked'];
    const all = steps.length ? steps : fallback;
    let shown = '';
    if (reset) {
      const urls = !publicSubmit && reset.photos?.length ? await sb.storage.from('ce-photos').createSignedUrls(reset.photos, 3600).then((r) => r.data || []).catch(() => []) : [];
      const st = { submitted: ['Waiting for Facilities to check', 'low'], confirmed: ['Confirmed by Facilities', 'good'], flagged: ['Facilities flagged a problem', 'lost'] }[reset.status];
      shown = `<p><span class="pill ${st[1]}">${esc(st[0])}</span> <span class="muted">Signed off by ${esc(reset.by_name)} · ${esc(when(reset.at))}</span></p>
        ${reset.review_note ? `<p><b>Facilities:</b> ${esc(reset.review_note)}</p>` : ''}
        <p class="muted">${(reset.ticks || []).length} of ${all.length} checked${reset.note ? ` · “${esc(reset.note)}”` : ''}${publicSubmit && reset.photos ? ` · ${reset.photos} photo${reset.photos === 1 ? '' : 's'}` : ''}</p>
        ${urls.length ? `<div class="ce-photos">${urls.filter((u) => u.signedUrl).map((u) => `<a href="${esc(u.signedUrl)}" target="_blank" rel="noopener"><img src="${esc(u.signedUrl)}" alt="Room after the event"></a>`).join('')}</div>` : ''}
        ${canReview && reset.status === 'submitted' ? `<div class="row"><button class="btn primary" id="rs-ok">Looks good</button><button class="btn" id="rs-flag">Flag a problem</button></div>` : ''}`;
    }
    const form = canSubmit && (!reset || reset.status === 'flagged') ? `
      <p class="muted">${reset ? 'Fix what Facilities flagged, then sign off again.' : 'After your event, leave the room Sunday Ready: tick each step and add a photo or two.'}</p>
      <ul class="ce-ticks">${all.map((s, i) => `<li><label class="ce-tick"><input type="checkbox" value="${i}"> ${esc(s)}</label></li>`).join('')}</ul>
      <label>Photos (up to 4)<input type="file" accept="image/*" multiple id="rs-photos"></label>
      <label>Anything to know? (damage, missing items)<textarea id="rs-note" rows="2" maxlength="1000"></textarea></label>
      <button class="btn primary" id="rs-send">Sign off the reset</button>` : '';
    box.innerHTML = shown + form || '<p class="muted">Not signed off yet.</p>';
    box.querySelector('#rs-ok')?.addEventListener('click', (e) => busy(e.currentTarget, async () => { await rpc('ce_reset_review', { p_event: ev.id, p_status: 'confirmed', p_note: '' }); toast('Confirmed'); again(); }));
    box.querySelector('#rs-flag')?.addEventListener('click', async () => {
      const note = await askText('What was wrong?', { required: true, ok: 'Flag it', placeholder: 'e.g. Chairs left out, trash not taken' });
      if (!note) return;
      try { await rpc('ce_reset_review', { p_event: ev.id, p_status: 'flagged', p_note: note }); toast('Flagged. The requester has been told.'); again(); } catch (err) { toast(errMsg(err), true); }
    });
    box.querySelector('#rs-send')?.addEventListener('click', (e) => busy(e.currentTarget, async () => {
      const ticks = [...box.querySelectorAll('.ce-ticks input:checked')].map((x) => all[Number(x.value)]);
      if (ticks.length < all.length && !(await askConfirm('Not every step is ticked. Sign off anyway?', { ok: 'Sign off' }))) return;
      const files = [...(box.querySelector('#rs-photos').files || [])].slice(0, 4);
      const blobs = await Promise.all(files.map((f) => shrinkImage(f)));
      const note = box.querySelector('#rs-note').value;
      if (publicSubmit) {
        const photos = await Promise.all(blobs.map((b) => new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(b); })));
        await publicSubmit({ ticks, note, photos });
      } else {
        const paths = [];
        for (const b of blobs) {
          const path = `${ev.id}/${crypto.randomUUID()}.jpg`;
          const { error } = await sb.storage.from('ce-photos').upload(path, b, { contentType: 'image/jpeg' });
          if (error) throw new Error(error.message);
          paths.push(path);
        }
        await rpc('ce_reset', { p_event: ev.id, p_ticks: ticks, p_photos: paths, p_note: note });
      }
      toast('Thanks! Facilities will check the room.'); again();
    }));
  }

  // ---- the request form (signed in and public) ------------------------------
  // data: { rooms, setups, departments, blockouts }; opts: { publicForm, check(dates...), send(form) }
  function requestForm(box, data, opts) {
    const rooms = data.rooms.filter((r) => r.requestable !== false && (r.campus || 'Fort Worth') === 'Fort Worth' && r.kind !== 'storage');
    const min = todayCT();
    box.innerHTML = `<form class="ce-form" novalidate>
      <input type="text" name="website" class="ce-hp" tabindex="-1" autocomplete="off" aria-hidden="true">
      <div class="card"><h2>The event</h2>
        <label>Event name<input name="title" maxlength="120" required placeholder="e.g. Young Adults Night"></label>
        <div class="row"><label class="grow">Department<select name="department_id" data-native required><option value="">Pick one…</option>${data.departments.map((d) => `<option value="${d.id}">${esc(d.name)}</option>`).join('')}<option value="other">Other / not listed</option></select></label>
          <label class="grow ce-other" hidden>Department name<input name="department_name" maxlength="80"></label></div>
        ${opts.publicForm ? `<div class="row"><label class="grow">Your name<input name="name" maxlength="80" required autocomplete="name"></label>
          <label class="grow">Email<input type="email" name="email" maxlength="200" required autocomplete="email"></label>
          <label>Phone (optional)<input type="tel" name="phone" maxlength="25" autocomplete="tel"></label></div>` : ''}
      </div>
      <div class="card"><h2>When</h2>
        <div class="row"><label>Day<input type="date" name="day" min="${min}" required></label>
          <label>Starts<input type="time" name="start" required value="18:00"></label>
          <label>Ends<input type="time" name="end" required value="20:00"></label>
          <label class="grow">Setup or access time (optional)<input name="setup_time" maxlength="60" placeholder="e.g. Need in at 4:30 PM"></label></div>
        <div class="row"><label>Repeats<select name="repeat" data-native>${REPEAT.map(([k, t]) => `<option value="${k}">${t}</option>`).join('')}</select></label>
          <label class="ce-count" hidden>How many times<input type="number" name="count" min="2" max="26" value="4"></label></div>
        ${data.blockouts?.length ? `<p class="muted">Blockout dates (no campus events): ${data.blockouts.map((b) => `${esc(dayShort(b.starts_on))}${b.ends_on !== b.starts_on ? `–${esc(dayShort(b.ends_on))}` : ''} (${esc(b.reason)})`).join('; ')}</p>` : ''}
      </div>
      <div class="card"><h2>Where</h2>
        <p class="muted">Pick every room you need. Open a room’s guide to see what’s there and how to leave it.</p>
        ${KINDS.map(([k, t]) => {
          const list = rooms.filter((r) => r.kind === k);
          return list.length ? `<h3 class="ce-h">${esc(t)}</h3><ul class="ce-pickrooms">${list.map((r) => `<li><label class="ce-tick"><input type="checkbox" name="room" value="${r.id}">
            <span><b>${esc(r.name)}</b><small>${esc([r.capacity_text ? `Holds ${r.capacity_text}` : '', r.fee != null ? `Fee ${money(r.fee)}` : '', r.fee_note || ''].filter(Boolean).join(' · '))}</small></span></label>
            ${r.guide_md || r.has_guide ? (opts.publicForm ? `<button type="button" class="btn small" data-guide="${r.id}">Guide</button>` : `<a class="btn small" href="#/ceroom/${r.id}" target="_blank" rel="noopener">Guide</a>`) : ''}</li>`).join('')}</ul>` : '';
        }).join('')}
        <label class="ce-setup" hidden>Setup<select name="setup_id" data-native><option value="">No preference</option></select></label>
        <div class="ce-guidebox" hidden></div>
      </div>
      <div class="card"><h2>People and support</h2>
        <div class="row"><label>People attending<input type="number" name="attendance" min="1" max="20000" required></label>
          <label>Open to the public?<select name="open_to_public" data-native><option value="false">No</option><option value="true">Yes</option></select></label></div>
        <p class="muted">Which teams do you need? Each team answers before the Thursday meeting.</p>
        ${TEAMS.map(([k, t]) => `<div class="ce-support"><label class="ce-tick"><input type="checkbox" name="support" value="${k}"> <span><b>${t}</b><small>${esc(TEAM_HINT[k])}</small></span></label>
          <label class="ce-support-q" hidden>What do you need from ${t}?<textarea name="ans-${k}" rows="2" maxlength="1500"></textarea></label></div>`).join('')}
        <label>Anything else? (optional)<textarea name="notes" rows="3" maxlength="2000"></textarea></label>
      </div>
      <div class="card ce-check"><h2>Check and send</h2><div class="ce-conflicts"><p class="muted">Pick a day, times and rooms to check what else is booked.</p></div>
        <p class="ce-fee"></p>
        <p class="muted">Approval reserves the date and room. Staffing isn’t promised unless a team says so. Requests are decided at the Thursday 1 PM meeting or sooner.</p>
        <button class="btn primary big" type="submit">Send request</button></div>
    </form>`;
    const form = box.querySelector('form');
    const $ = (n) => form.querySelector(`[name="${n}"]`);
    $('department_id').addEventListener('change', () => { form.querySelector('.ce-other').hidden = $('department_id').value !== 'other'; });
    $('repeat').addEventListener('change', () => { form.querySelector('.ce-count').hidden = $('repeat').value === 'none'; check(); });
    form.querySelectorAll('[name=support]').forEach((c) => c.addEventListener('change', () => { c.closest('.ce-support').querySelector('.ce-support-q').hidden = !c.checked; }));
    const picked = () => [...form.querySelectorAll('[name=room]:checked')].map((x) => Number(x.value));
    const setups = () => {
      const ids = picked(); const list = data.setups.filter((s) => ids.includes(s.room_id));
      const sel = $('setup_id'); const cur = sel.value;
      sel.innerHTML = `<option value="">No preference</option>${list.map((s) => `<option value="${s.id}" ${String(s.id) === cur ? 'selected' : ''}>${esc(s.name)}${s.fee != null ? ` (${money(s.fee)})` : ''}</option>`).join('')}`;
      form.querySelector('.ce-setup').hidden = !list.length;
      const fee = rooms.filter((r) => ids.includes(r.id)).reduce((a, r) => a + Number(r.fee || 0), 0) + Number(data.setups.find((s) => String(s.id) === sel.value)?.fee || 0);
      form.querySelector('.ce-fee').innerHTML = fee ? `<b>Room fee: ${money(fee)}</b>${$('repeat').value !== 'none' ? ' per date' : ''}` : '';
    };
    form.querySelectorAll('[name=room]').forEach((c) => c.addEventListener('change', () => { setups(); check(); }));
    $('setup_id').addEventListener('change', setups);
    ['day', 'start', 'end', 'count'].forEach((n) => $(n).addEventListener('change', check));
    form.querySelectorAll('[data-guide]').forEach((b) => b.addEventListener('click', async () => {
      const g = form.querySelector('.ce-guidebox'); g.hidden = false; g.innerHTML = '<p class="muted">Loading the guide…</p>';
      try { const r = await opts.guide(Number(b.dataset.guide)); g.innerHTML = `<div class="ce-guide"><h3>${esc(r.room.name)}</h3>${r.room.guide_md ? md(r.room.guide_md) : '<p class="muted">No guide yet.</p>'}</div><button type="button" class="btn small" id="g-close">Close the guide</button>`; g.querySelector('#g-close').addEventListener('click', () => { g.hidden = true; }); g.scrollIntoView({ block: 'nearest' }); } catch (e) { g.innerHTML = `<p class="muted">${esc(errMsg(e))}</p>`; }
    }));
    let seq = 0;
    async function check() {
      const out = form.querySelector('.ce-conflicts');
      const ids = picked(), day = $('day').value, s = $('start').value, e = $('end').value;
      if (!ids.length || !day || !s || !e) return;
      if (e <= s) { out.innerHTML = '<p class="ce-flag bad">The end time must be after the start time.</p>'; return; }
      const my = ++seq;
      out.innerHTML = '<p class="muted">Checking…</p>';
      try {
        const res = await opts.check({ rooms: ids, day, start: s, end: e, repeat: $('repeat').value, count: Number($('count').value) || 1 });
        if (my !== seq) return;
        const bad = res.filter((d) => d.items.length);
        out.innerHTML = !bad.length ? `<p class="ce-flag ok">✓ Nothing else booked in ${ids.length > 1 ? 'those rooms' : 'that room'} ${res.length > 1 ? `on all ${res.length} dates` : 'then'}.</p>`
          : `<p class="ce-flag bad">⚠ ${bad.length === res.length && res.length === 1 ? 'Something else is booked then' : `${bad.length} of ${res.length} dates have something else booked`}. You can still send it; Facilities will sort it out with you.</p>
            <ul class="ce-conf">${bad.map((d) => `<li><b>${esc(dayMid(d.day))}</b><ul>${conflictList(d.items)}</ul></li>`).join('')}</ul>`;
      } catch (err) { if (my === seq) out.innerHTML = `<p class="muted">Couldn’t check: ${esc(errMsg(err))}</p>`; }
    }
    form.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const fd = new FormData(form);
      const support = fd.getAll('support');
      const dep = fd.get('department_id');
      const f = {
        title: fd.get('title'), department_id: dep && dep !== 'other' ? Number(dep) : null, department_name: dep === 'other' ? fd.get('department_name') : null,
        rooms: picked(), setup_id: fd.get('setup_id') ? Number(fd.get('setup_id')) : null,
        day: fd.get('day'), start: fd.get('start'), end: fd.get('end'), setup_time: fd.get('setup_time'),
        repeat: fd.get('repeat'), count: Number(fd.get('count')) || 1,
        attendance: String(fd.get('attendance') || ''), open_to_public: fd.get('open_to_public') === 'true',
        support, answers: Object.fromEntries(support.map((k) => [k, fd.get(`ans-${k}`) || ''])), notes: fd.get('notes'),
      };
      if (opts.publicForm) Object.assign(f, { name: fd.get('name'), email: fd.get('email'), phone: fd.get('phone') });
      const miss = !f.title?.trim() ? 'Give the event a name' : !dep ? 'Pick your department' : dep === 'other' && !f.department_name?.trim() ? 'Add your department' : (opts.publicForm && (!f.name?.trim() || !/^\S+@\S+\.\S+$/.test(f.email || ''))) ? 'Add your name and email'
        : !f.day ? 'Pick the day' : !f.rooms.length ? 'Pick at least one room' : !/^\d+$/.test(f.attendance) ? 'How many people are coming?' : '';
      if (miss) { toast(miss, true); return; }
      const btn = form.querySelector('button[type=submit]');
      busy(btn, () => opts.send(f, fd.get('website')));
    });
  }

  async function renderRequest() {
    const [[rooms], setups, departments, blockouts] = await Promise.all([
      loadRooms(), q(sb.from('ce_setups').select('id, room_id, name, fee').order('name')),
      q(sb.from('ce_departments').select('id, name').order('name')),
      q(sb.from('ce_blockouts').select('*').gte('ends_on', todayCT()).order('starts_on')).catch(() => []),
    ]);
    app.innerHTML = `${pageHead('Campus events', 'Ask for a room', `You’re asking as <b>${esc(me()?.name || '')}</b>. Not on the team? Share the public form: <a href="${esc(ctx.siteUrl)}/#/request">${esc(ctx.siteUrl.replace(/^https:\/\//, ''))}/#/request</a>`)}
      ${campusTabs('cerequest')}<div id="ce-form"></div>`;
    window.scrollTo(0, 0);
    requestForm(app.querySelector('#ce-form'), { rooms, setups, departments, blockouts }, {
      check: async ({ rooms: ids, day, start, end, repeat, count }) => Promise.all(repeatDates(day, repeat, count).map(async (d) => ({
        day: d, items: (await rpc('ce_conflicts', { p_rooms: ids, p_start: ctIso(d, start), p_end: ctIso(d, end), p_event: null })) || [],
      }))),
      send: async (f) => {
        const r = await rpc('ce_request', { p: f });
        const ids = r?.ids || [];
        toast(ids.length > 1 ? `Sent: ${ids.length} dates` : 'Sent. Facilities has been told.');
        location.hash = ids.length ? `#/ceevent/${ids[0]}` : '#/cemine';
      },
    });
  }

  // ---- my requests ----------------------------------------------------------
  async function renderMine() {
    const id = me()?.id;
    const events = id ? await q(sb.from('ce_events').select('id, title, status, day, starts_at, ends_at, room_names, series_id, updated_at').eq('requester_member', id).order('day', { ascending: false }).limit(300)) : [];
    const ids = events.map((e) => e.id);
    const msgs = ids.length ? await q(sb.from('ce_messages').select('event_id, from_team, kind, created_at').in('event_id', ids).order('created_at')) : [];
    const lastTeam = new Map();
    for (const m of msgs) lastTeam.set(m.event_id, m.from_team ? m : null);
    const today = todayCT();
    const row = (e) => {
      const q2 = lastTeam.get(e.id);
      return `<li class="ce-item campus ${CLOSED.has(e.status) ? 'closed' : ''}"><a href="#/ceevent/${e.id}"><span class="ce-when">${esc(dayMid(e.day))}${e.starts_at ? `<br>${esc(tm(e.starts_at))}` : ''}</span>
        <span class="ce-what"><b>${esc(e.title)}</b><small>${esc((e.room_names || []).join(', '))}</small>${q2?.kind === 'question' ? '<span class="ce-flag bad">Facilities asked you a question</span>' : q2 ? '<span class="ce-flag ok">New message from Facilities</span>' : ''}</span>${pill(e.status)}</a></li>`;
    };
    const up = events.filter((e) => e.day >= today).reverse(), past = events.filter((e) => e.day < today);
    app.innerHTML = `${pageHead('Campus events', 'My requests', 'Rooms you asked for, where each one stands, and questions from Facilities.')}
      ${campusTabs('cemine')}
      <p><a class="btn primary" href="#/cerequest">Ask for a room</a></p>
      ${up.length ? `<h2 class="ce-h">Coming up</h2><ul class="ce-list">${up.map(row).join('')}</ul>` : '<div class="card muted">Nothing coming up. Ask for a room to get started.</div>'}
      ${past.length ? `<details class="card"><summary><b>Past (${past.length})</b></summary><ul class="ce-list">${past.map(row).join('')}</ul></details>` : ''}`;
    window.scrollTo(0, 0);
  }

  // ---- team queues ------------------------------------------------------------
  async function renderQueue(team) {
    if (!TEAMS.some(([k]) => k === team)) team = 'facilities';
    const [teams, reviews] = await Promise.all([
      loadTeams(),
      q(sb.from('ce_reviews').select('event_id, team, answer, steward, note').eq('team', team)),
    ]);
    const ids = reviews.map((r) => r.event_id);
    const events = ids.length ? await q(sb.from('ce_events').select('id, title, status, day, starts_at, ends_at, room_names, department_name, attendance, details')
      .in('id', ids.slice(0, 900)).gte('day', addDays(todayCT(), -1)).not('status', 'in', '(declined,cancelled,moved,date_moved,duplicate)').order('day')) : [];
    const rv = new Map(reviews.map((r) => [r.event_id, r]));
    const open = events.filter((e) => !rv.get(e.id)?.answer), done = events.filter((e) => rv.get(e.id)?.answer);
    const can = canAnswer(teams, team);
    const label = TEAMS.find(([k]) => k === team)[1];
    const members = teams.find((t) => t.team === team)?.member_ids?.length || 0;
    const card = (e) => {
      const r = rv.get(e.id); const need = e.details?.[`${label} needs`];
      return `<li class="card ce-qcard ce-review" data-team="${team}" data-ev="${e.id}"><div class="ce-qhead"><a href="#/ceevent/${e.id}"><b>${esc(e.title)}</b></a> ${pill(e.status)}</div>
        <p class="muted">${esc(dayMid(e.day))}${e.starts_at ? `, ${esc(tm(e.starts_at))}–${esc(tm(e.ends_at))}` : ''} · ${esc((e.room_names || []).join(', '))}${e.department_name ? ` · ${esc(e.department_name)}` : ''}${e.attendance ? ` · ${esc(e.attendance)} people` : ''}</p>
        ${need ? `<p><b>They need:</b> ${esc(need)}</p>` : ''}
        <p>${answerPill(r.answer)}${r.steward ? ` <span class="muted">Steward: ${esc(r.steward)}</span>` : ''}${r.note ? ` <span class="muted">· ${esc(r.note)}</span>` : ''}</p>
        ${can ? `<div class="row">${Object.entries(ANSWER).map(([k, [txt]]) => `<label class="chip"><input type="radio" name="a-${team}-${e.id}" value="${k}" ${r.answer === k ? 'checked' : ''}> ${esc(txt)}</label>`).join('')}</div>
          <div class="row"><label>Steward<input name="steward" maxlength="80" value="${esc(r.steward || '')}"></label><label class="grow">Note<input name="note" maxlength="1000" value="${esc(r.note || '')}"></label><button class="btn primary" data-q="${e.id}">Save</button></div>` : ''}</li>`;
    };
    app.innerHTML = `${pageHead('Campus events', 'Team queues', 'Each team says if it will support a request, if the department handles it, or if it can’t. Answers show at the Thursday meeting.')}
      ${campusTabs('cequeue')}
      <nav class="seg">${TEAMS.map(([k, t]) => `<a href="#/cequeue/${k}" class="${k === team ? 'on' : ''}">${t}</a>`).join('')}</nav>
      ${!can ? `<p class="muted">Only the ${esc(label)} team${isAdmin() ? '' : ' or an admin'} can answer here.${!members ? ' No one is on this team yet (admins set it in Settings).' : ''}</p>` : ''}
      <h2 class="ce-h">Needs an answer (${open.length})</h2>
      ${open.length ? `<ul class="ce-qlist">${open.map(card).join('')}</ul>` : '<div class="card muted">All caught up.</div>'}
      ${done.length ? `<details class="card"><summary><b>Answered, coming up (${done.length})</b></summary><ul class="ce-qlist">${done.map(card).join('')}</ul></details>` : ''}`;
    window.scrollTo(0, 0);
    app.querySelectorAll('[data-q]').forEach((b) => b.addEventListener('click', () => busy(b, async () => {
      const li = b.closest('.ce-qcard'); const id = Number(b.dataset.q);
      const a = li.querySelector(`input[name="a-${team}-${id}"]:checked`)?.value || null;
      if (!a) { toast('Pick an answer', true); return; }
      await rpc('ce_review', { p_event: id, p_team: team, p_answer: a, p_steward: li.querySelector('[name=steward]').value, p_note: li.querySelector('[name=note]').value });
      toast('Saved'); renderQueue(team);
    })));
  }

  // ---- the Thursday meeting ----------------------------------------------------
  async function renderMeeting() {
    const [[rooms], events] = await Promise.all([
      loadRooms(),
      q(sb.from('ce_events').select('id, title, status, day, starts_at, ends_at, room_ids, room_names, department_name, attendance, open_to_public, support, series_id, fee, notes, source')
        .eq('kind', 'campus').eq('status', 'waiting').order('day').limit(400)),
    ]);
    // A repeating request shows once (its first waiting date).
    const seen = new Set(); const items = [];
    for (const e of events) {
      if (e.series_id && seen.has(e.series_id)) { items.find((x) => x.series_id === e.series_id).more++; continue; }
      if (e.series_id) seen.add(e.series_id);
      items.push({ ...e, more: 0 });
    }
    const ids = items.map((e) => e.id);
    const [reviews, msgs] = ids.length ? await Promise.all([
      q(sb.from('ce_reviews').select('*').in('event_id', ids)),
      q(sb.from('ce_messages').select('event_id, from_team, kind, created_at').in('event_id', ids).order('created_at')),
    ]) : [[], []];
    const conf = new Map(await Promise.all(items.filter((e) => e.starts_at && e.ends_at && e.day >= todayCT()).slice(0, 60)
      .map(async (e) => [e.id, await rpc('ce_conflicts', { p_rooms: e.room_ids, p_start: e.starts_at, p_end: e.ends_at, p_event: e.id }).then((x) => x || [], () => [])])));
    const lastMsg = new Map(); for (const m of msgs) lastMsg.set(m.event_id, m);
    const roomById = new Map(rooms.map((r) => [r.id, r]));
    const past = items.filter((e) => e.day < todayCT());
    // Two waiting requests with the same name, start and a shared room are almost always the same request sent twice.
    const repeatOf = new Map();
    items.forEach((e, i) => {
      const first = items.slice(0, i).find((o) => !repeatOf.has(o.id) && o.starts_at && o.starts_at === e.starts_at && norm(o.title) === norm(e.title) && o.room_ids.some((id) => e.room_ids.includes(id)));
      if (first) repeatOf.set(e.id, first.id);
    });
    const card = (e) => {
      const rv = reviews.filter((r) => r.event_id === e.id);
      const c = conf.get(e.id) || [];
      const lm = lastMsg.get(e.id);
      return `<li class="card ce-meet" data-ev="${e.id}">
        <div class="ce-qhead"><a href="#/ceevent/${e.id}"><b>${esc(e.title)}</b></a>${e.more ? ` <span class="pill planned">+${e.more} more date${e.more > 1 ? 's' : ''}</span>` : ''}${repeatOf.has(e.id) ? ' <span class="pill lost">Looks like a repeat</span>' : ''}</div>
        ${repeatOf.has(e.id) ? `<p class="ce-flag bad">Same name, time and room as the request above. ${isAdmin() ? `<button class="btn small" data-dup="${e.id}" data-of="${repeatOf.get(e.id)}">Remove this copy</button>` : ''}</p>` : ''}
        <p class="muted">${esc(dayLong(e.day))}${e.starts_at ? `, ${esc(tm(e.starts_at))}–${esc(tm(e.ends_at))}` : ''} · ${esc(e.room_ids.map((id) => roomById.get(id)?.name).filter(Boolean).join(', ') || (e.room_names || []).join(', '))}</p>
        <p class="muted">${esc([e.department_name, e.attendance ? `${e.attendance} people` : '', e.open_to_public === 'Yes' ? 'Open to the public' : '', e.fee != null ? `Fee ${money(e.fee)}` : ''].filter(Boolean).join(' · '))}</p>
        ${rv.length ? `<p class="ce-answers">${rv.map((r) => `<span>${esc(TEAMS.find(([k]) => k === r.team)?.[1] || r.team)}: ${answerPill(r.answer)}</span>`).join(' ')}</p>` : '<p class="muted">No team support asked for.</p>'}
        ${c.length ? `<details><summary class="ce-flag bad">⚠ ${c.length} other booking${c.length > 1 ? 's' : ''} then</summary><ul class="ce-conf">${conflictList(c)}</ul></details>` : e.starts_at ? '<p class="ce-flag ok">✓ No clashes</p>' : ''}
        ${lm ? `<p class="${lm.from_team && lm.kind === 'question' ? 'ce-flag bad' : 'muted'}">${lm.from_team ? (lm.kind === 'question' ? 'Waiting on the requester’s answer' : 'Team sent a note') : 'Requester wrote last'} · ${esc(when(lm.created_at))}</p>` : ''}
        ${e.notes ? `<p><b>Notes:</b> ${esc(e.notes)}</p>` : ''}
        ${isAdmin() ? `<div class="row ce-btns"><button class="btn primary" data-d="approved">Approve${e.more ? ' all' : ''}</button><button class="btn" data-d="approved_changes">With changes…</button><button class="btn" data-d="declined">Decline…</button><a class="btn" href="#/ceevent/${e.id}">Open</a></div>` : ''}
      </li>`;
    };
    const coming = items.filter((e) => e.day >= todayCT());
    app.innerHTML = `${pageHead('Campus events', 'Thursday meeting', 'Everything waiting for approval, with each team’s answer and any clashes. Decide here or on the request; the requester is told right away.')}
      ${campusTabs('cemeeting')}
      ${coming.length ? `<ul class="ce-qlist">${coming.map(card).join('')}</ul>` : '<div class="card muted">Nothing is waiting. 🎉</div>'}
      ${past.length ? `<details class="card"><summary><b>Past dates still waiting (${past.length})</b></summary><p class="muted">These dates have passed. Mark them cancelled or approved so the record is right.</p><ul class="ce-qlist">${past.map(card).join('')}</ul></details>` : ''}`;
    window.scrollTo(0, 0);
    app.querySelectorAll('[data-dup]').forEach((b) => b.addEventListener('click', () => busy(b, async () => {
      await rpc('ce_mark_duplicate', { p_event: Number(b.dataset.dup), p_of: Number(b.dataset.of) }); toast('Copy removed'); renderMeeting();
    })));
    app.querySelectorAll('[data-d]').forEach((b) => b.addEventListener('click', async () => {
      const id = Number(b.closest('.ce-meet').dataset.ev); const st = b.dataset.d;
      let note = '';
      if (st !== 'approved') { note = await askText(st === 'declined' ? 'Why is it declined?' : 'What changes?', { required: true, ok: STATUS[st][0] }); if (!note) return; }
      busy(b, async () => { const item = items.find((x) => x.id === id); const n = await rpc('ce_decide', { p_event: id, p_status: st, p_note: note, p_whole_series: !!item.more }); toast(`${STATUS[st][0]}${n > 1 ? ` (${n} dates)` : ''}`); renderMeeting(); });
    }));
  }

  // ---- Planning Center hand-off -------------------------------------------------
  async function renderPco() {
    const [[rooms, pcoRooms], events, cfg] = await Promise.all([
      loadRooms(),
      q(sb.from('ce_events').select('id, title, status, day, starts_at, ends_at, room_ids, department_name, attendance, setup_time, support, notes, pco_entered, pco_name, source')
        .eq('kind', 'campus').in('status', ['approved', 'approved_changes']).gte('day', addDays(todayCT(), -7)).order('day').limit(500)),
      q(sb.from('ce_config').select('pco_last_sync, pco_matched_at, pco_member').eq('id', 1).maybeSingle()),
    ]);
    pcoMember = cfg?.pco_member || null;
    const roomById = new Map(rooms.map((r) => [r.id, r]));
    const need = events.filter((e) => e.pco_entered !== true);
    const done = events.filter((e) => e.pco_entered === true);
    const canMark = isAdmin() || isPcoPerson();
    const card = (e) => {
      const evRooms = e.room_ids.map((id) => roomById.get(id)).filter(Boolean);
      return `<li class="card ce-qcard" data-ev="${e.id}"><div class="ce-qhead"><a href="#/ceevent/${e.id}"><b>${esc(e.title)}</b></a> ${e.pco_entered === false ? '<span class="pill low">Changed since entered</span>' : ''}</div>
        <pre class="ce-copy" data-for="${e.id}">${esc(pcoText(e, evRooms, pcoRooms))}</pre>
        ${canMark ? `${pcoButtons(e.id)}<div class="row"><button class="btn" data-done="${e.id}">Mark entered</button></div>` : ''}</li>`;
    };
    app.innerHTML = `${pageHead('Campus events', 'Planning Center', 'Approved campus events that still need entering in Planning Center (the master calendar). The hourly check ticks them by itself once it finds them there.')}
      ${campusTabs('cepco')}
      <p class="muted">${cfg?.pco_matched_at ? `Last checked ${esc(when(cfg.pco_matched_at))}.` : 'Not checked yet.'} Planning Center doesn’t let apps add events, so entering stays by hand.</p>
      <div class="card muted"><b>Fast way:</b> 1) Open Planning Center. 2) Copy name, paste. 3) Set the date, time and rooms shown below. 4) Copy description, paste. Save. The hourly check ticks it off.</div>
      <h2 class="ce-h">To enter (${need.length})</h2>
      ${need.length ? `<ul class="ce-qlist">${need.map(card).join('')}</ul>` : '<div class="card muted">Everything approved is in Planning Center.</div>'}
      ${done.length ? `<details class="card"><summary><b>In Planning Center (${done.length})</b></summary><ul class="ce-list">${done.map((e) => `<li class="ce-item campus"><a href="#/ceevent/${e.id}"><span class="ce-when">${esc(dayMid(e.day))}</span><span class="ce-what"><b>${esc(e.title)}</b>${e.pco_name ? `<small>Found as “${esc(e.pco_name)}”</small>` : '<small>Marked by hand</small>'}</span><span class="pill good">Entered</span></a></li>`).join('')}</ul></details>` : ''}`;
    window.scrollTo(0, 0);
    wirePcoButtons(app, need, (id) => app.querySelector(`.ce-copy[data-for="${id}"]`).textContent);
    app.querySelectorAll('[data-done]').forEach((b) => b.addEventListener('click', () => busy(b, async () => { await rpc('ce_mark_pco', { p_event: Number(b.dataset.done), p_done: true }); toast('Marked entered'); renderPco(); })));
  }

  // ---- guides ------------------------------------------------------------------
  const kindLabel = (k) => ({ event: 'Event space', shared: 'Lobby or hall', kitchen: 'Kitchen', kids: 'Kids room', outdoor: 'Parking lot', storage: 'Storage' })[k] || 'Room';
  // Each kind of guide gets its own color and label.
  function guideType(g) {
    const t = `${g.slug} ${g.title}`.toLowerCase();
    if (/template/.test(t)) return ['template', 'Template'];
    if (/checklist/.test(t)) return ['checklist', 'Checklist'];
    if (/playbook/.test(t)) return ['playbook', 'Playbook'];
    if (/sop|best-practice|start-to-finish/.test(t)) return ['sop', 'How-to (SOP)'];
    if (/room/.test(t)) return ['roomguide', 'Rooms'];
    return ['other', 'Guide'];
  }
  async function renderGuides() {
    const [[rooms], guides, asks] = await Promise.all([
      loadRooms(), q(sb.from('ce_guides').select('id, slug, title, updated_at, updated_by').order('sort')),
      isAdmin() ? q(sb.from('ce_guide_requests').select('*').eq('done', false).order('at', { ascending: false })) : [],
    ]);
    const withGuide = rooms.filter((r) => r.guide_md && r.campus === 'Fort Worth');
    app.innerHTML = `${pageHead('Campus events', 'Guides', 'How we plan and run events, and a guide for every room.')}
      ${campusTabs('ceguides')}
      <h2 class="ce-h">How we do events</h2>
      ${guides.length ? `<ul class="ce-rooms ce-gcards">${guides.map((g) => { const [k, t] = guideType(g); return `<li><a class="ce-room-card ce-gcard ${k}" href="#/ceguide/${esc(g.slug)}"><span class="ce-gtag">${esc(t)}</span><b>${esc(g.title)}</b><small>Updated ${esc(dayShort(dayOf(g.updated_at)))}</small></a></li>`; }).join('')}</ul>` : '<div class="card muted">No guides yet.</div>'}
      ${isAdmin() ? '<p><button class="btn" id="g-new">New guide</button></p>' : ''}
      <h2 class="ce-h">Room guides</h2>
      <ul class="ce-rooms ce-gcards">${withGuide.map((r) => `<li><a class="ce-room-card ce-gcard k-${esc(r.kind || 'other')}" href="#/ceroom/${r.id}"><span class="ce-gtag">${esc(kindLabel(r.kind))}</span><b>${esc(r.name)}</b><small>${r.verified_on ? `Checked ${esc(dayShort(r.verified_on))}` : 'Room guide'}</small></a></li>`).join('')}</ul>
      <div class="card ce-gask"><div><h2>Missing a guide?</h2><p class="muted">Ask for one and Facilities will write it.</p></div>
        <form id="g-ask" class="ce-gask-form"><label><span>Room <span class="muted">(optional)</span></span><select name="room"><option value="">Not about one room</option>${rooms.filter((r) => r.campus === 'Fort Worth').map((r) => `<option value="${r.id}">${esc(r.name)}</option>`).join('')}</select></label>
        <label><span>What do you need to know?</span><input name="topic" maxlength="300" required placeholder="e.g. How to set up the Chapel for a wedding"></label><button class="btn primary">Ask for a guide</button></form></div>
      ${asks.length ? `<div class="card ce-gasked"><h2>Guides people asked for</h2><ul class="ce-log">${asks.map((a) => `<li><b>${esc(a.by_name)}</b> ${esc(a.topic)}${a.room_id ? ` <span class="muted">(${esc(rooms.find((r) => r.id === a.room_id)?.name || 'a room')})</span>` : ''} <span class="muted">${esc(when(a.at))}</span> <button class="btn small" data-gdone="${a.id}">Done</button></li>`).join('')}</ul></div>` : ''}`;
    window.scrollTo(0, 0);
    app.querySelector('#g-ask').addEventListener('submit', (e) => {
      e.preventDefault(); const fd = new FormData(e.target);
      busy(e.target.querySelector('button'), async () => { await rpc('ce_ask_guide', { p_room: fd.get('room') ? Number(fd.get('room')) : null, p_topic: fd.get('topic') }); toast('Asked. Facilities has been told.'); e.target.reset(); });
    });
    app.querySelectorAll('[data-gdone]').forEach((b) => b.addEventListener('click', () => busy(b, async () => { await rpc('ce_guide_done', { p_id: Number(b.dataset.gdone) }); renderGuides(); })));
    app.querySelector('#g-new')?.addEventListener('click', async () => {
      const title = await askText('Name of the new guide', { required: true, ok: 'Create' });
      if (!title) return;
      try { await rpc('ce_save_guide', { p_kind: 'guide', p_id: null, p_title: title, p_body: `# ${title}\n\n` }); const g = await q(sb.from('ce_guides').select('slug').order('id', { ascending: false }).limit(1)); location.hash = `#/ceguide/${g[0].slug}`; } catch (err) { toast(errMsg(err), true); }
    });
  }

  async function renderGuide(slug) {
    const g = await q(sb.from('ce_guides').select('*').eq('slug', slug).maybeSingle());
    if (!g) { app.innerHTML = '<div class="card muted">That guide isn’t here.</div>'; return; }
    window.scrollTo(0, 0);
    app.innerHTML = `${pageHead('Guide', esc(g.title), esc(`Updated ${dayShort(dayOf(g.updated_at))}${g.updated_by ? ` by ${g.updated_by}` : ''}`))}
      <p><a href="#/ceguides">‹ All guides</a></p>
      <div class="card ce-guide">${md(g.body_md)}</div>
      ${isAdmin() ? editorHtml(g.body_md, g.title) : ''}`;
    wireEditor(app, async (title, body) => { await rpc('ce_save_guide', { p_kind: 'guide', p_id: g.id, p_title: title, p_body: body }); toast('Saved'); renderGuide(slug); });
  }

  const editorHtml = (body, title) => `<details class="card" id="ce-editor"><summary><b>Edit this guide</b></summary>
    <p class="muted">Simple text: <code># Heading</code>, <code>- bullet</code>, <code>1. step</code>, <code>**bold**</code>. A blank line starts a new paragraph.</p>
    ${title != null ? `<label>Title<input id="ed-title" maxlength="100" value="${esc(title)}"></label>` : ''}
    <label>Guide<textarea id="ed-body" rows="18">${esc(body || '')}</textarea></label>
    <button class="btn primary" id="ed-save">Save</button></details>`;
  const wireEditor = (root, save) => root.querySelector('#ed-save')?.addEventListener('click', (e) => busy(e.currentTarget, () => save(root.querySelector('#ed-title')?.value ?? null, root.querySelector('#ed-body').value)));

  // ---- rooms --------------------------------------------------------------
  async function renderRooms() {
    const [[rooms], upcoming] = await Promise.all([
      loadRooms(),
      q(sb.from('ce_events').select('room_ids, status').gte('day', todayCT()).lte('day', addDays(todayCT(), 60)).limit(1500)),
    ]);
    const soon = new Map();
    for (const e of upcoming) if (!CLOSED.has(e.status)) for (const id of e.room_ids) soon.set(id, (soon.get(id) || 0) + 1);
    const card = (r) => `<li><a href="#/ceroom/${r.id}" class="ce-room-card ce-gcard k-${esc(r.kind || 'other')}">
      <span class="ce-gtag">${esc(kindLabel(r.kind))}</span>
      <b>${esc(r.name)}</b>
      <small>${esc([r.capacity_text ? `Holds ${r.capacity_text}` : '', r.guide_md ? 'Guide' : 'No guide yet', r.fee != null ? `Fee ${money(r.fee)}` : ''].filter(Boolean).join(' · '))}${soon.get(r.id) || r.pco_resource_id ? `<br>${esc([soon.get(r.id) ? `${soon.get(r.id)} campus event${soon.get(r.id) > 1 ? 's' : ''} in 60 days` : '', r.pco_resource_id ? 'In Planning Center' : ''].filter(Boolean).join(' · '))}` : ''}</small></a></li>`;
    app.innerHTML = `
      ${pageHead('Campus events', 'Rooms', 'Fort Worth rooms and spaces. Each guide says what’s there, how to set it up, and how to leave it Sunday Ready.')}
      ${campusTabs('cerooms')}
      ${KINDS.map(([k, t]) => {
        const list = rooms.filter((r) => r.kind === k && r.campus === 'Fort Worth');
        return list.length ? `<h2 class="ce-h">${esc(t)}</h2><ul class="ce-rooms ce-gcards">${list.map(card).join('')}</ul>` : '';
      }).join('')}`;
    window.scrollTo(0, 0);
  }

  async function renderRoom(id) {
    const rid = Number(id);
    const [room, setups, events, [, pcoRooms]] = await Promise.all([
      q(sb.from('ce_rooms').select('*').eq('id', rid).maybeSingle()),
      q(sb.from('ce_setups').select('*').eq('room_id', rid).order('name')),
      q(sb.from('ce_events').select('id, title, status, day, starts_at, kind').contains('room_ids', [rid]).gte('day', todayCT()).order('day').limit(15)),
      loadRooms(),
    ]);
    if (!room) { app.innerHTML = '<div class="card muted">That room isn’t here.</div>'; return; }
    window.scrollTo(0, 0);
    const pcoIds = pcoRooms.filter((p) => p.room_id === rid).map((p) => p.id);
    const bookings = pcoIds.length ? await q(sb.from('pco_bookings').select('id, instance_id, name, resource_id, starts_at, ends_at, approval')
      .in('resource_id', pcoIds).gte('ends_at', new Date().toISOString()).order('starts_at').limit(40)) : [];
    const pco = pcoEntries(bookings, pcoRooms).slice(0, 15);
    const furniture = Object.entries(room.furniture || {});
    app.innerHTML = `
      ${pageHead('Room guide', esc(room.name), esc([room.capacity_text ? `Holds ${room.capacity_text}` : '', room.verified_on ? `Checked by Facilities ${dayShort(room.verified_on)}` : ''].filter(Boolean).join(' · ')))}
      <p><a href="#/cerooms">‹ All rooms</a> · <a href="#/cerequest">Ask for this room</a></p>
      ${room.supplies_location || room.notes || furniture.length || room.fee != null ? `<div class="card"><table class="ce-facts"><tbody>
        ${room.fee != null || room.fee_note ? `<tr><th>Room fee</th><td>${esc([money(room.fee), room.fee_note].filter(Boolean).join(' · '))}</td></tr>` : ''}
        ${room.supplies_location ? `<tr><th>Supplies</th><td>${esc(room.supplies_location)}</td></tr>` : ''}
        ${room.notes ? `<tr><th>Facilities notes</th><td>${esc(room.notes)}</td></tr>` : ''}
        ${furniture.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join('')}
      </tbody></table></div>` : ''}
      ${setups.length ? `<div class="card"><h2>Setups</h2><ul class="ce-setups">${setups.map((s) => `<li>${esc(s.name.replace(/^[^:]+:\s*/, ''))}${s.fee != null ? ` <span class="pill">${esc(money(s.fee))}</span>` : ''}</li>`).join('')}</ul></div>` : ''}
      ${room.guide_md ? `<div class="card ce-guide">${md(room.guide_md)}</div>` : `<div class="card muted">No guide for this space yet. <button class="btn small" id="r-ask">Ask for one</button></div>`}
      ${!room.guide_md && (room.checklists || []).length ? `<div class="card"><h2>Leave it Sunday Ready</h2>${room.checklists.map((c) => `<h3>${esc(c.title)}</h3><ol class="ce-steps">${(c.steps || []).map((s) => `<li>${esc(s)}</li>`).join('')}</ol>`).join('')}</div>` : ''}
      <div class="card"><h2>Coming up here</h2>
        ${events.length ? `<ul class="ce-list">${events.map((e) => `<li class="ce-item ${e.kind}"><a href="#/ceevent/${e.id}"><span class="ce-when">${esc(dayShort(e.day))}</span><span class="ce-what"><b>${esc(e.title)}</b></span>${pill(e.status)}</a></li>`).join('')}</ul>` : '<p class="muted">No campus events booked here.</p>'}
        ${pco.length ? `<h3>In Planning Center</h3><ul class="ce-list">${pco.map((p) => `<li class="ce-item pco"><div><span class="ce-when">${esc(dayShort(dayOf(p.starts_at)))}</span><span class="ce-what"><b>${esc(p.name)}</b><small>${esc(tm(p.starts_at))}–${esc(tm(p.ends_at))}</small></span></div></li>`).join('')}</ul>` : ''}
      </div>
      ${isAdmin() ? `<details class="card" id="r-fees"><summary><b>Fees</b></summary>
        <div class="row"><label>Room fee ($)<input type="number" min="0" step="0.01" id="r-fee" value="${room.fee ?? ''}"></label><label class="grow">Fee note<input id="r-fee-note" maxlength="200" value="${esc(room.fee_note || '')}" placeholder="e.g. Per event; waived for church departments"></label></div>
        ${setups.map((s) => `<div class="row"><label class="grow">${esc(s.name)} ($)<input type="number" min="0" step="0.01" data-setup="${s.id}" value="${s.fee ?? ''}"></label></div>`).join('')}
        <button class="btn primary" id="r-fee-save">Save fees</button></details>
        ${editorHtml(room.guide_md || '', null)}` : ''}`;
    app.querySelector('#r-ask')?.addEventListener('click', async () => {
      const topic = await askText(`What should the ${room.name} guide cover?`, { required: true, ok: 'Ask' });
      if (!topic) return;
      try { await rpc('ce_ask_guide', { p_room: rid, p_topic: topic }); toast('Asked. Facilities has been told.'); } catch (err) { toast(errMsg(err), true); }
    });
    app.querySelector('#r-fee-save')?.addEventListener('click', (e) => busy(e.currentTarget, async () => {
      const num = (v) => (v === '' ? null : Number(v));
      await rpc('ce_set_fee', { p_kind: 'room', p_id: rid, p_fee: num(app.querySelector('#r-fee').value), p_note: app.querySelector('#r-fee-note').value });
      for (const inp of app.querySelectorAll('[data-setup]')) await rpc('ce_set_fee', { p_kind: 'setup', p_id: Number(inp.dataset.setup), p_fee: num(inp.value), p_note: null });
      roomsP = null; toast('Fees saved'); renderRoom(rid);
    }));
    wireEditor(app, async (_t, body) => { await rpc('ce_save_guide', { p_kind: 'room', p_id: rid, p_title: null, p_body: body }); roomsP = null; toast('Guide saved'); renderRoom(rid); });
  }

  // ---- settings (admins) -----------------------------------------------------------
  async function renderSettings() {
    if (!isAdmin()) { app.innerHTML = '<div class="card muted">Admins only.</div>'; return; }
    const [teams, people, cfg, blockouts] = await Promise.all([
      loadTeams().then((x) => x || []), rpc('ce_people').then((x) => x || []), q(sb.from('ce_config').select('*').eq('id', 1).maybeSingle()),
      q(sb.from('ce_blockouts').select('*').gte('ends_on', addDays(todayCT(), -30)).order('starts_on')).then((x) => x || []),
    ]);
    const publicUrl = `${ctx.siteUrl}/#/request`;
    app.innerHTML = `${pageHead('Campus events', 'Settings', 'Who answers for each team, blockout dates, alerts and the public form.')}
      ${campusTabs('cesettings')}
      <div class="card"><h2>Public request form</h2><p class="muted">Anyone with this link can ask for a room without logging in. They get a private link to follow their request.</p>
        <p class="ce-secret"><code>${esc(publicUrl)}</code></p><button class="btn" id="s-copy">Copy link</button></div>
      <div class="card"><h2>Teams</h2><p class="muted">These people see their team’s queue, can answer for it, and get alerts for new requests that need them.</p>
        ${teams.map((t) => `<details class="ce-team" data-team="${t.team}"><summary><b>${esc(t.label)}</b> <span class="muted">${esc(people.filter((p) => (t.member_ids || []).includes(p.id)).map((p) => p.name).join(', ') || 'No one yet')}</span></summary>
          <div class="ce-pick">${people.map((p) => `<label class="chip"><input type="checkbox" value="${p.id}" ${(t.member_ids || []).includes(p.id) ? 'checked' : ''}> ${esc(p.name)}</label>`).join('')}</div>
          <button class="btn primary small" data-team-save="${t.team}">Save ${esc(t.label)}</button></details>`).join('')}</div>
      <div class="card"><h2>Alerts</h2>
        <div class="row"><label class="grow">Who enters events in Planning Center<select id="s-pco" data-native><option value="">No one</option>${people.map((p) => `<option value="${p.id}" ${cfg?.pco_member === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>
          <label class="grow">Slack channel ID (optional)<input id="s-slack" maxlength="20" value="${esc(cfg?.slack_channel || '')}" placeholder="C0123ABCD"></label></div>
        <p class="muted">Admins get a phone alert for every new request, reply and reset. Email to requesters starts once email sending is set up; Slack once the Slack bot key is added in Supabase.</p>
        <button class="btn primary" id="s-save">Save</button></div>
      <div class="card"><h2>Blockout dates</h2><p class="muted">No campus events on these days. They show on the calendar and the request form.</p>
        ${blockouts.length ? `<ul class="ce-log">${blockouts.map((b) => `<li><b>${esc(dayShort(b.starts_on))}${b.ends_on !== b.starts_on ? ` – ${esc(dayShort(b.ends_on))}` : ''}</b> ${esc(b.reason)} <button class="btn small" data-unblock="${b.id}">Remove</button></li>`).join('')}</ul>` : '<p class="muted">None.</p>'}
        <form id="s-block" class="row"><label>From<input type="date" name="from" required></label><label>To<input type="date" name="to" required></label><label class="grow">Why<input name="reason" maxlength="120" required placeholder="e.g. Christmas services"></label><button class="btn">Add</button></form></div>`;
    window.scrollTo(0, 0);
    app.querySelector('#s-copy').addEventListener('click', () => navigator.clipboard.writeText(publicUrl).then(() => toast('Copied')));
    app.querySelectorAll('[data-team-save]').forEach((b) => b.addEventListener('click', () => busy(b, async () => {
      const box = b.closest('.ce-team');
      await rpc('ce_set_team', { p_team: b.dataset.teamSave, p_members: [...box.querySelectorAll('input:checked')].map((x) => x.value) });
      teamsP = null; toast('Saved'); renderSettings();
    })));
    app.querySelector('#s-save').addEventListener('click', (e) => busy(e.currentTarget, async () => {
      await rpc('ce_set_config', { p_slack: app.querySelector('#s-slack').value.trim(), p_pco_member: app.querySelector('#s-pco').value || null });
      cfgP = null; toast('Saved');
    }));
    app.querySelector('#s-block').addEventListener('submit', (e) => {
      e.preventDefault(); const fd = new FormData(e.target);
      busy(e.target.querySelector('button'), async () => { await rpc('ce_blockout', { p_id: null, p_start: fd.get('from'), p_end: fd.get('to'), p_reason: fd.get('reason') }); renderSettings(); });
    });
    app.querySelectorAll('[data-unblock]').forEach((b) => b.addEventListener('click', () => busy(b, async () => { await rpc('ce_blockout', { p_id: Number(b.dataset.unblock), p_start: null, p_end: null, p_reason: null }); renderSettings(); })));
  }

  // ---- public pages (no login) ---------------------------------------------------
  async function renderPublic(hash) {
    const m = hash.match(/^#\/r\/([0-9a-f]{48})\/?$/);
    if (m) return renderPublicStatus(m[1]);
    app.innerHTML = '<div class="loader" role="status" aria-label="Loading"><span></span><span></span><span></span></div>';
    let data;
    try { data = await callPublic({ action: 'setup' }); } catch (e) { app.innerHTML = `<div class="card"><b>Couldn’t load the form.</b><p class="muted">${esc(errMsg(e))}</p></div>`; return; }
    app.innerHTML = `${pageHead('Mercy Culture · Fort Worth', 'Ask for a room', 'For campus events run by a department or ministry. Approval reserves the date and room; decisions are made at the Thursday meeting.')}<div id="ce-form"></div>`;
    window.scrollTo(0, 0);
    requestForm(app.querySelector('#ce-form'), data, {
      publicForm: true,
      guide: (id) => callPublic({ action: 'room', id }),
      check: async (p) => (await callPublic({ action: 'conflicts', ...p })).dates,
      send: async (f, website) => {
        const r = await callPublic({ action: 'submit', form: f, website });
        showLinkOnce(r.token, r.ids.length);
      },
    });
  }

  // The private link appears here once. It isn't stored in this browser or sent anywhere else.
  function showLinkOnce(token, n) {
    const url = `${location.origin}${location.pathname}#/r/${token}`;
    app.innerHTML = `${pageHead('Request sent', 'Thanks! It’s waiting for approval.', n > 1 ? `${n} dates were sent.` : '')}
      <div class="card ce-once"><h2>Save your private link</h2>
        <p>This link is the only way to see where your request stands, answer questions and sign off the room afterwards. <b>It works like a password: keep it and don’t share it.</b> We can’t show it again or send it to you.</p>
        <p class="ce-secret"><code>${esc(url)}</code></p>
        <div class="row"><button class="btn primary" id="lk-copy">Copy link</button><a class="btn" href="#/r/${token}">Open my request</a></div>
        <p class="muted">Tip: bookmark the page after you open it. We’ll email you when it’s decided or if we have a question.</p></div>`;
    window.scrollTo(0, 0);
    app.querySelector('#lk-copy').addEventListener('click', () => navigator.clipboard.writeText(url).then(() => toast('Copied. Paste it somewhere safe.'), () => toast('Select the link and copy it by hand', true)));
  }

  async function renderPublicStatus(token) {
    app.innerHTML = '<div class="loader" role="status" aria-label="Loading"><span></span><span></span><span></span></div>';
    let d;
    try { d = await callPublic({ action: 'mine', token }); } catch (e) { app.innerHTML = `<div class="card"><b>Couldn’t open this request.</b><p class="muted">${esc(errMsg(e))}</p><p><a href="#/request">Ask for a room</a></p></div>`; return; }
    const again = () => renderPublicStatus(token);
    const roomById = new Map(d.rooms.map((r) => [r.id, r]));
    const today = todayCT();
    const first = d.events[0];
    const upcoming = d.events.filter((e) => e.day >= today && ['waiting', 'approved', 'approved_changes'].includes(e.status));
    app.innerHTML = `${pageHead('Your campus event request', esc(first?.title?.replace(/ \(\d+\)$/, '') || 'Request'), `Asked by ${esc(d.name)}`)}
      ${d.events.map((e) => {
        const rv = d.reviews.filter((r) => r.event_id === e.id);
        const msgs = d.messages.filter((x) => x.event_id === e.id);
        const reset = d.resets.find((r) => r.event_id === e.id);
        const resetDue = APPROVED.has(e.status) && e.day <= today;
        return `<div class="card ce-pub" data-ev="${e.id}">
          <div class="ce-qhead"><b>${esc(dayLong(e.day))}</b> ${pill(e.status)}</div>
          <p class="muted">${e.starts_at ? `${esc(tm(e.starts_at))}–${esc(tm(e.ends_at))} · ` : ''}${esc(e.room_ids.map((id) => roomById.get(id)?.name).filter(Boolean).join(', '))}${e.fee != null ? ` · Fee ${esc(money(e.fee))}` : ''}</p>
          ${e.decision_note ? `<p><b>Facilities:</b> ${esc(e.decision_note)}</p>` : ''}
          ${rv.length ? `<p class="ce-answers">${rv.map((r) => `<span>${esc(TEAMS.find(([k]) => k === r.team)?.[1] || r.team)}: ${answerPill(r.answer)}</span>`).join(' ')}</p>` : ''}
          ${msgs.length ? threadHtml(msgs, false) : ''}
          ${['waiting', 'approved', 'approved_changes'].includes(e.status) || msgs.length ? `<form class="ce-msg" data-msg="${e.id}"><textarea name="body" rows="2" maxlength="2000" placeholder="Answer a question or write to Facilities" required></textarea>
            <div class="row"><label class="chip"><input type="radio" name="kind" value="message" checked> Message</label><label class="chip"><input type="radio" name="kind" value="change"> Ask for a change</label><button class="btn primary">Send</button></div></form>` : ''}
          ${e.day >= today && ['waiting', 'approved', 'approved_changes'].includes(e.status) ? `<button class="btn small" data-cancel="${e.id}">Cancel this date</button>` : ''}
          ${resetDue ? '<div class="ce-reset"><h3>Room reset</h3><div class="ce-reset-body"></div></div>' : ''}
        </div>`;
      }).join('')}
      ${upcoming.length > 1 ? '<p><button class="btn" id="pub-cancel-all">Cancel every upcoming date</button></p>' : ''}
      <p class="muted">Keep this page’s link private. <a href="#/request">Ask for another room</a></p>`;
    window.scrollTo(0, 0);
    app.querySelectorAll('[data-msg]').forEach((f) => f.addEventListener('submit', (e) => {
      e.preventDefault(); const fd = new FormData(f);
      busy(f.querySelector('button'), async () => { await callPublic({ action: 'post', token, event_id: Number(f.dataset.msg), body: fd.get('body'), kind: fd.get('kind') }); toast('Sent to Facilities'); again(); });
    }));
    app.querySelectorAll('[data-cancel]').forEach((b) => b.addEventListener('click', () => busy(b, async () => {
      if (!(await askConfirm('Cancel this date?', { ok: 'Cancel it', danger: true }))) return;
      await callPublic({ action: 'cancel', token, event_id: Number(b.dataset.cancel), series: false }); toast('Cancelled'); again();
    })));
    app.querySelector('#pub-cancel-all')?.addEventListener('click', (e) => busy(e.currentTarget, async () => {
      if (!(await askConfirm('Cancel every upcoming date?', { ok: 'Cancel them', danger: true }))) return;
      await callPublic({ action: 'cancel', token, event_id: upcoming[0].id, series: true }); toast('Cancelled'); again();
    }));
    for (const card of app.querySelectorAll('.ce-pub')) {
      const rb = card.querySelector('.ce-reset-body'); if (!rb) continue;
      const e = d.events.find((x) => x.id === Number(card.dataset.ev));
      resetBox(rb, { ev: e, reset: d.resets.find((r) => r.event_id === e.id), rooms: e.room_ids.map((id) => roomById.get(id)).filter(Boolean), canSubmit: true, canReview: false, again,
        publicSubmit: (p) => callPublic({ action: 'reset', token, event_id: e.id, ...p }) });
    }
  }

  // Phone photos are several MB; shrink to a sharp ~1280px JPEG first.
  async function shrinkImage(file, max = 1280) {
    const src = URL.createObjectURL(file);
    try {
      const img = new Image(); img.src = src;
      await img.decode().catch(() => { throw new Error('That file isn’t a photo this browser can read. Try a JPEG or PNG.'); });
      const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * scale); c.height = Math.round(img.naturalHeight * scale);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      return await new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Could not process the photo'))), 'image/jpeg', 0.82));
    } finally { URL.revokeObjectURL(src); }
  }

  // Guide text → HTML. Everything is escaped first; only headings, lists, bold and paragraphs.
  function md(text) {
    const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/(^|[^*])\*([^*]+)\*/g, '$1<i>$2</i>');
    const out = []; let list = null; let para = [];
    const flushP = () => { if (para.length) out.push(`<p>${para.map(inline).join(' ')}</p>`); para = []; };
    const flushL = () => { if (list) out.push(`</${list}>`); list = null; };
    for (const raw of String(text).split('\n')) {
      const line = raw.trimEnd();
      let mm;
      if (!line.trim()) { flushP(); flushL(); continue; }
      if ((mm = line.match(/^(#{1,4})\s+(.*)$/))) { flushP(); flushL(); out.push(`<h${Math.min(mm[1].length + 1, 4)}>${inline(mm[2])}</h${Math.min(mm[1].length + 1, 4)}>`); continue; }
      if ((mm = line.match(/^\s*[-*•]\s+(.*)$/)) || (mm = line.match(/^\s*\d+[.)]\s+(.*)$/))) {
        flushP(); const kind = /^\s*\d/.test(line) ? 'ol' : 'ul';
        if (list !== kind) { flushL(); out.push(`<${kind}>`); list = kind; }
        out.push(`<li>${inline(mm[1])}</li>`); continue;
      }
      if (/^\s*(---|\*\*\*)\s*$/.test(line)) { flushP(); flushL(); continue; }
      flushL(); para.push(line.replace(/^>\s?/, ''));
    }
    flushP(); flushL();
    return out.join('');
  }

  return {
    renderCalendar, renderEvent, renderRooms, renderRoom, renderRequest, renderMine, renderQueue, renderMeeting, renderPco,
    renderGuides, renderGuide, renderSettings, renderPublic,
  };
}
