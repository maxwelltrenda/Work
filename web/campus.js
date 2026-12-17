// Campus Events (phase 1, look only): campus events moved from Notion, the
// master calendar from Planning Center, and the room guides. Pages:
//   #/campus[/YYYY-MM]  the month: campus events, master events, Planning Center bookings
//   #/ceevent/<id>      one campus event and its answers
//   #/cerooms           rooms and spaces, with their guides
//   #/ceroom/<id>       one room: guide, "Leave it Sunday Ready" checklists, setups, what's booked
// Requests still go through Notion until phase 2. Fort Worth only for now.

const TZ = 'America/Chicago';
const todayCT = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());
const dayOf = (iso) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date(iso));
const tm = (iso) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', timeZone: TZ });
const dayLong = (d) => new Date(`${d}T12:00:00`).toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });
const dayShort = (d) => new Date(`${d}T12:00:00`).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
const monthName = (m) => new Date(`${m}-15T12:00:00`).toLocaleDateString([], { month: 'long', year: 'numeric' });
const addMonths = (m, n) => { const d = new Date(`${m}-15T12:00:00`); d.setMonth(d.getMonth() + n); return d.toISOString().slice(0, 7); };
const lastDay = (m) => { const d = new Date(`${addMonths(m, 1)}-01T12:00:00`); d.setDate(0); return d.toISOString().slice(0, 10); };
const addDays = (d, n) => { const x = new Date(`${d}T12:00:00`); x.setDate(x.getDate() + n); return x.toISOString().slice(0, 10); };
const norm = (s) => String(s || '').toLowerCase().replace(/\(\d+\)/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

export const CAMPUS_PAGES = ['campus', 'ceevent', 'cerooms', 'ceroom'];

const STATUS = {
  waiting: ['Waiting for approval', 'low'], approved: ['Approved', 'good'], approved_changes: ['Approved with changes', 'good'],
  declined: ['Declined', 'closed'], cancelled: ['Cancelled', 'closed'], moved: ['Moved to another campus', 'closed'],
  date_moved: ['Date moved', 'closed'], duplicate: ['Duplicate', 'closed'], master: ['Master event', 'planned'],
};
const CLOSED = new Set(['declined', 'cancelled', 'moved', 'date_moved', 'duplicate']);
const KINDS = [['event', 'Event spaces'], ['shared', 'Lobbies and halls'], ['kitchen', 'Kitchens'], ['kids', 'Kids rooms'], ['outdoor', 'Parking lots'], ['storage', 'Storage'], ['other', 'Other']];
const PCO_APPROVAL = { P: ['Pending in Planning Center', 'low'], R: ['Rejected in Planning Center', 'closed'] };

export function campusPages(ctx) {
  const { sb, q, rpc, esc, toast, errMsg, pageHead, isAdmin } = ctx;
  const app = document.getElementById('app');
  const pill = (status) => { const [t, c] = STATUS[status] || [status, '']; return `<span class="pill ${c}">${esc(t)}</span>`; };

  // Filters stay on this device only.
  const FKEY = 'campus-filters';
  const filters = () => { try { return { campus: true, master: true, pco: true, closed: false, room: '', ...JSON.parse(localStorage.getItem(FKEY) || '{}') }; } catch { return { campus: true, master: true, pco: true, closed: false, room: '' }; } };
  const saveFilters = (f) => { try { localStorage.setItem(FKEY, JSON.stringify(f)); } catch { /* private mode */ } };

  let roomsP = null;
  const loadRooms = () => (roomsP ||= Promise.all([
    q(sb.from('ce_rooms').select('id, campus, name, kind, capacity_text, cap_max, verified_on, pco_resource_id, sort, guide_md, checklists').eq('active', true).order('sort').order('name')),
    q(sb.from('pco_rooms').select('id, name, campus, room_id')),
  ]).catch((e) => { roomsP = null; throw e; }));
  const roomLink = (r) => `<a href="#/ceroom/${r.id}">${esc(r.name)}</a>`;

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
  function matchPco(ev, pco) {
    if (CLOSED.has(ev.status) || !ev.room_ids.length) return { found: null, clashes: [] };
    const s = ev.starts_at ? new Date(ev.starts_at).getTime() : new Date(`${ev.day}T00:00:00-06:00`).getTime();
    const e = ev.ends_at ? new Date(ev.ends_at).getTime() : ev.starts_at ? s + 2 * 36e5 : new Date(`${ev.end_day || ev.day}T23:59:00-06:00`).getTime();
    let found = null; const clashes = [];
    for (const p of pco) {
      if (!ev.room_ids.some((id) => p.roomIds.has(id))) continue;
      if (new Date(p.starts_at).getTime() >= e || new Date(p.ends_at).getTime() <= s) continue;
      const a = norm(ev.title), b = norm(p.name);
      if (a && b && (a === b || a.includes(b) || b.includes(a))) found = p; else clashes.push(p);
    }
    return { found, clashes };
  }

  // ---- the month ----------------------------------------------------------
  async function renderCalendar(month) {
    if (!/^\d{4}-\d{2}$/.test(month || '')) month = todayCT().slice(0, 7);
    const f = filters();
    const start = `${month}-01`, end = lastDay(month);
    const [[rooms, pcoRooms], events, bookings, cfg] = await Promise.all([
      loadRooms(),
      q(sb.from('ce_events').select('id, kind, title, status, starts_at, ends_at, all_day, day, end_day, room_ids, department_name, source')
        .lte('day', end).or(`end_day.gte.${start},and(end_day.is.null,day.gte.${start})`).order('day').order('starts_at').limit(1500)),
      q(sb.from('pco_bookings').select('id, instance_id, name, resource_id, starts_at, ends_at, approval')
        .gte('ends_at', `${addDays(start, -1)}T00:00:00Z`).lte('starts_at', `${addDays(end, 1)}T23:59:59Z`).order('starts_at').limit(5000)),
      q(sb.from('ce_config').select('pco_last_sync, pco_error').eq('id', 1).maybeSingle()),
    ]);
    const roomById = new Map(rooms.map((r) => [r.id, r]));
    const pco = pcoEntries(bookings, pcoRooms);
    const roomOk = (ids) => !f.room || ids.includes(Number(f.room));
    // Group by day.
    const days = new Map();
    const put = (d, item) => { if (d < start || d > end) return; if (!days.has(d)) days.set(d, []); days.get(d).push(item); };
    for (const ev of events) {
      if (ev.kind === 'campus' ? !f.campus : !f.master) continue;
      if (!f.closed && CLOSED.has(ev.status)) continue;
      if (!roomOk(ev.room_ids)) continue;
      const m = matchPco(ev, pco);
      const last = ev.end_day && ev.end_day > ev.day ? ev.end_day : ev.day;
      for (let d = ev.day, n = 0; d <= last && n < 40; d = addDays(d, 1), n++) put(d, { type: 'ev', ev, m, at: ev.starts_at && d === ev.day ? ev.starts_at : null, cont: d !== ev.day });
    }
    if (f.pco) for (const p of pco) if (roomOk([...p.roomIds])) put(dayOf(p.starts_at), { type: 'pco', p, at: p.starts_at });
    const order = (x) => (x.at ? new Date(x.at).getTime() : 0);
    const today = todayCT();
    const dayHtml = [...days.keys()].sort().map((d) => {
      const items = days.get(d).sort((a, b) => order(a) - order(b));
      return `<section class="ce-day ${d === today ? 'today' : ''}" ${d === today ? 'id="ce-today"' : ''}><h3>${esc(dayLong(d))}${d === today ? ' <span class="pill planned">Today</span>' : ''}</h3><ul class="ce-list">${items.map((x) => (x.type === 'ev' ? evRow(x, roomById) : pcoRow(x.p))).join('')}</ul></section>`;
    }).join('');
    const sync = cfg?.pco_last_sync ? `Planning Center copied ${new Date(cfg.pco_last_sync).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}` : 'Planning Center not copied yet';
    const box = (k, t) => `<label class="chip"><input type="checkbox" data-f="${k}" ${f[k] ? 'checked' : ''}> ${t}</label>`;
    app.innerHTML = `
      ${pageHead('Campus events', `${esc(monthName(month))}`, 'Campus events from Notion and the master calendar from Planning Center. Requests still go through Notion for now.')}
      <div class="card ce-bar">
        <div class="ce-month"><a class="btn small" href="#/campus/${addMonths(month, -1)}" aria-label="Previous month">‹</a>
          <a class="btn small" href="#/campus/${today.slice(0, 7)}">Today</a>
          <a class="btn small" href="#/campus/${addMonths(month, 1)}" aria-label="Next month">›</a></div>
        <div class="ce-filters">${box('campus', 'Campus events')}${box('master', 'Master events')}${box('pco', 'Planning Center')}${box('closed', 'Cancelled & declined')}
          <label class="ce-room">Room <select id="ce-room" data-native><option value="">All rooms</option>${KINDS.map(([k, t]) => {
            const list = rooms.filter((r) => r.kind === k && r.campus === 'Fort Worth');
            return list.length ? `<optgroup label="${esc(t)}">${list.map((r) => `<option value="${r.id}" ${String(r.id) === String(f.room) ? 'selected' : ''}>${esc(r.name)}</option>`).join('')}</optgroup>` : '';
          }).join('')}</select></label></div>
        <p class="muted ce-sync">${esc(sync)}${cfg?.pco_error ? ` · <span class="pill lost">Last copy failed</span>` : ''}${isAdmin() ? ' <button class="btn small" id="ce-refresh">Refresh</button>' : ''}</p>
      </div>
      ${dayHtml || '<div class="card muted">Nothing on the calendar this month with these filters.</div>'}`;
    app.querySelectorAll('[data-f]').forEach((c) => c.addEventListener('change', () => { saveFilters({ ...filters(), [c.dataset.f]: c.checked }); renderCalendar(month); }));
    app.querySelector('#ce-room').addEventListener('change', (e) => { saveFilters({ ...filters(), room: e.target.value }); renderCalendar(month); });
    app.querySelector('#ce-refresh')?.addEventListener('click', async (e) => {
      e.target.disabled = true;
      try { await rpc('ce_pco_refresh'); toast('Copying Planning Center… give it a minute, then reopen this page'); } catch (err) { toast(errMsg(err), true); e.target.disabled = false; }
    });
    if (month === today.slice(0, 7) && app.querySelector('#ce-today')) app.querySelector('#ce-today').scrollIntoView({ block: 'start' }); else window.scrollTo(0, 0);
  }

  function evRow({ ev, m, at, cont }, roomById) {
    const rooms = ev.room_ids.map((id) => roomById.get(id)?.name).filter(Boolean);
    const when = ev.all_day || !ev.starts_at ? 'All day' : cont ? 'continues' : `${tm(at || ev.starts_at)}${ev.ends_at ? `–${tm(ev.ends_at)}` : ''}`;
    const flag = m.clashes.length ? `<span class="ce-flag bad" title="${esc(m.clashes.map((p) => p.name).join(', '))}">⚠ Same room in Planning Center: ${esc(m.clashes[0].name)}${m.clashes.length > 1 ? ` +${m.clashes.length - 1}` : ''}</span>`
      : m.found ? '<span class="ce-flag ok">✓ In Planning Center</span>' : '';
    return `<li class="ce-item ${ev.kind} ${CLOSED.has(ev.status) ? 'closed' : ''}"><a href="#/ceevent/${ev.id}">
      <span class="ce-when">${esc(when)}</span>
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

  // ---- one event ----------------------------------------------------------
  async function renderEvent(id) {
    const [[rooms, pcoRooms], ev, contact] = await Promise.all([
      loadRooms(),
      q(sb.from('ce_events').select('*').eq('id', Number(id)).maybeSingle()),
      isAdmin() ? q(sb.from('ce_event_contacts').select('*').eq('event_id', Number(id)).maybeSingle()).catch(() => null) : null,
    ]);
    if (!ev) { app.innerHTML = '<div class="card muted">That event isn’t here.</div>'; return; }
    window.scrollTo(0, 0);
    const roomById = new Map(rooms.map((r) => [r.id, r]));
    const bookings = ev.room_ids.length && ev.day >= addDays(todayCT(), -31) ? await q(sb.from('pco_bookings').select('id, instance_id, name, resource_id, starts_at, ends_at, approval')
      .gte('ends_at', `${addDays(ev.day, -1)}T00:00:00Z`).lte('starts_at', `${addDays(ev.end_day || ev.day, 1)}T23:59:59Z`).limit(1000)) : [];
    const m = matchPco(ev, pcoEntries(bookings, pcoRooms));
    const when = `${dayLong(ev.day)}${ev.end_day ? ` – ${dayLong(ev.end_day)}` : ''}${ev.starts_at && !ev.all_day ? `, ${tm(ev.starts_at)}${ev.ends_at ? `–${tm(ev.ends_at)}` : ''}` : ''}`;
    const yes = (v) => (v === true ? 'Yes' : v === false ? 'No' : v);
    const val = (v) => (Array.isArray(v) ? v.join(', ') : typeof v === 'object' && v ? JSON.stringify(v) : String(yes(v) ?? ''));
    const row = (k, v) => (v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length) ? '' : `<tr><th>${esc(k)}</th><td>${esc(val(v))}</td></tr>`);
    const answers = Object.entries(ev.details || {}).filter(([k]) => !/^date:/.test(k));
    const pcoLine = m.clashes.length
      ? `<p class="ce-flag bad">⚠ Planning Center has something else in the same room at the same time: ${m.clashes.map((p) => `<b>${esc(p.name)}</b> (${esc(tm(p.starts_at))}–${esc(tm(p.ends_at))})`).join(', ')}</p>`
      : m.found ? `<p class="ce-flag ok">✓ In Planning Center as “${esc(m.found.name)}”</p>` : '';
    app.innerHTML = `
      ${pageHead(ev.kind === 'master' ? 'Master event' : 'Campus event', esc(ev.title), esc(when))}
      <p><a href="#/campus/${ev.day.slice(0, 7)}">‹ ${esc(monthName(ev.day.slice(0, 7)))}</a></p>
      <div class="card">
        <p>${pill(ev.status)} ${ev.pco_entered === true ? '<span class="pill good">Marked entered in Planning Center</span>' : ev.pco_entered === false ? '<span class="pill low">Planning Center needs updating</span>' : ''}</p>
        ${pcoLine}
        <table class="ce-facts"><tbody>
          ${row('Rooms', ev.room_ids.map((rid) => roomById.get(rid)).filter(Boolean).map((r) => r.name))}
          ${row('Department', ev.department_name)}
          ${row('Setup time', ev.setup_time)}
          ${row('People attending', ev.attendance)}
          ${row('Open to the public', ev.open_to_public)}
          ${row('Request type', ev.request_types)}
          ${row('Support asked for', ev.support)}
          ${row('Submitted', ev.submitted_on ? dayShort(ev.submitted_on) : null)}
          ${contact ? row('Contact', [contact.contact_name, contact.contact_email].filter(Boolean).join(' · ')) + row('Stakeholder', contact.stakeholder) : ''}
        </tbody></table>
        ${ev.room_ids.length ? `<p class="muted">Room guides: ${ev.room_ids.map((rid) => roomById.get(rid)).filter(Boolean).map(roomLink).join(', ')}</p>` : ''}
      </div>
      ${answers.length ? `<div class="card"><h2>Answers on the request</h2><table class="ce-facts"><tbody>${answers.map(([k, v]) => row(k, v)).join('')}</tbody></table></div>` : ''}
      ${ev.notion_id ? `<p class="muted">From Notion${ev.source === 'notion-master-2027' ? ' (2027 Master Events Calendar)' : ''} · <a href="https://www.notion.so/${esc(ev.notion_id)}" target="_blank" rel="noopener">Open in Notion ↗</a></p>` : ''}`;
  }

  // ---- rooms --------------------------------------------------------------
  async function renderRooms() {
    const [[rooms], upcoming] = await Promise.all([
      loadRooms(),
      q(sb.from('ce_events').select('room_ids, status').gte('day', todayCT()).lte('day', addDays(todayCT(), 60)).limit(1500)),
    ]);
    const soon = new Map();
    for (const e of upcoming) if (!CLOSED.has(e.status)) for (const id of e.room_ids) soon.set(id, (soon.get(id) || 0) + 1);
    const card = (r) => `<li><a href="#/ceroom/${r.id}" class="ce-room-card">
      <b>${esc(r.name)}</b>
      <small>${esc([r.capacity_text ? `Holds ${r.capacity_text}` : '', r.guide_md ? 'Guide' : 'No guide yet', r.checklists?.length ? `${r.checklists.length} checklists` : ''].filter(Boolean).join(' · '))}</small>
      ${soon.get(r.id) || r.pco_resource_id ? `<small>${esc([soon.get(r.id) ? `${soon.get(r.id)} campus event${soon.get(r.id) > 1 ? 's' : ''} in the next 60 days` : '', r.pco_resource_id ? 'In Planning Center' : ''].filter(Boolean).join(' · '))}</small>` : ''}</a></li>`;
    app.innerHTML = `
      ${pageHead('Campus events', 'Rooms', 'Fort Worth rooms and spaces. Each guide says what’s there, how to set it up, and how to leave it Sunday Ready.')}
      ${KINDS.map(([k, t]) => {
        const list = rooms.filter((r) => r.kind === k && r.campus === 'Fort Worth');
        return list.length ? `<h2 class="ce-h">${esc(t)}</h2><ul class="ce-rooms">${list.map(card).join('')}</ul>` : '';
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
      <p><a href="#/cerooms">‹ All rooms</a></p>
      ${room.supplies_location || room.notes || furniture.length ? `<div class="card"><table class="ce-facts"><tbody>
        ${room.supplies_location ? `<tr><th>Supplies</th><td>${esc(room.supplies_location)}</td></tr>` : ''}
        ${room.notes ? `<tr><th>Facilities notes</th><td>${esc(room.notes)}</td></tr>` : ''}
        ${furniture.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join('')}
      </tbody></table></div>` : ''}
      ${setups.length ? `<div class="card"><h2>Setups</h2><ul class="ce-setups">${setups.map((s) => `<li>${esc(s.name.replace(/^[^:]+:\s*/, ''))}${s.fee != null ? ` <span class="pill">$${esc(s.fee)}</span>` : ''}</li>`).join('')}</ul></div>` : ''}
      ${room.guide_md ? `<div class="card ce-guide">${md(room.guide_md)}</div>` : '<div class="card muted">No guide for this space yet.</div>'}
      ${!room.guide_md && (room.checklists || []).length ? `<div class="card"><h2>Leave it Sunday Ready</h2>${room.checklists.map((c) => `<h3>${esc(c.title)}</h3><ol class="ce-steps">${(c.steps || []).map((s) => `<li>${esc(s)}</li>`).join('')}</ol>`).join('')}</div>` : ''}
      <div class="card"><h2>Coming up here</h2>
        ${events.length ? `<ul class="ce-list">${events.map((e) => `<li class="ce-item ${e.kind}"><a href="#/ceevent/${e.id}"><span class="ce-when">${esc(dayShort(e.day))}</span><span class="ce-what"><b>${esc(e.title)}</b></span>${pill(e.status)}</a></li>`).join('')}</ul>` : '<p class="muted">No campus events booked here.</p>'}
        ${pco.length ? `<h3>In Planning Center</h3><ul class="ce-list">${pco.map((p) => `<li class="ce-item pco"><div><span class="ce-when">${esc(dayShort(dayOf(p.starts_at)))}</span><span class="ce-what"><b>${esc(p.name)}</b><small>${esc(tm(p.starts_at))}–${esc(tm(p.ends_at))}</small></span></div></li>`).join('')}</ul>` : ''}
      </div>`;
  }

  // Guide text → HTML. Everything is escaped first; only headings, lists, bold and paragraphs.
  function md(text) {
    const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/(^|[^*])\*([^*]+)\*/g, '$1<i>$2</i>');
    const out = []; let list = null; let para = [];
    const flushP = () => { if (para.length) out.push(`<p>${para.map(inline).join(' ')}</p>`); para = []; };
    const flushL = () => { if (list) out.push(`</${list}>`); list = null; };
    for (const raw of String(text).split('\n')) {
      const line = raw.trimEnd();
      let m;
      if (!line.trim()) { flushP(); flushL(); continue; }
      if ((m = line.match(/^(#{1,4})\s+(.*)$/))) { flushP(); flushL(); out.push(`<h${Math.min(m[1].length + 1, 4)}>${inline(m[2])}</h${Math.min(m[1].length + 1, 4)}>`); continue; }
      if ((m = line.match(/^\s*[-*•]\s+(.*)$/)) || (m = line.match(/^\s*\d+[.)]\s+(.*)$/))) {
        flushP(); const kind = /^\s*\d/.test(line) ? 'ol' : 'ul';
        if (list !== kind) { flushL(); out.push(`<${kind}>`); list = kind; }
        out.push(`<li>${inline(m[1])}</li>`); continue;
      }
      if (/^\s*(---|\*\*\*)\s*$/.test(line)) { flushP(); flushL(); continue; }
      flushL(); para.push(line.replace(/^>\s?/, ''));
    }
    flushP(); flushL();
    return out.join('');
  }

  return { renderCalendar, renderEvent, renderRooms, renderRoom };
}
