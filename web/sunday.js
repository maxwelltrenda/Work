// Sunday Team app: the Sunday Facilities volunteers and their leads.
// The schedule comes from Planning Center (pco-sync). Pages:
//   #/sunday       this Sunday: my serve times, today's leads, announcements, the task list
//   #/sunchat      this Sunday's chat (opens the Friday before; only that Sunday's people)
//   #/sundm        direct messages (anyone to anyone)
//   #/sunschedule  upcoming Sundays and who is serving
//   #/suntasks     leads: the standard task list each Sunday starts with
//   #/sunguides    guides for serving (Open Up, each shift...): everyone reads, leads edit

const TZ = 'America/Chicago';
const todayCT = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());
const tm = (iso) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', timeZone: TZ });
const dayLong = (d) => new Date(`${d}T12:00:00`).toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });
const dayShort = (d) => new Date(`${d}T12:00:00`).toLocaleDateString([], { month: 'short', day: 'numeric' });
const addDays = (d, n) => { const x = new Date(`${d}T12:00:00`); x.setDate(x.getDate() + n); return x.toISOString().slice(0, 10); };
const initials = (n) => String(n || '?').trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
const hue = (n) => [...String(n || '')].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
const escA = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const badge = (n) => `<span class="sun-badge" style="background:hsl(${hue(n)} 55% 42%)" title="${escA(n)}">${escA(initials(n))}</span>`;
const atLabel = (at) => { if (!at) return ''; const [h, m] = at.split(':').map(Number); return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };
const nowCT = () => new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date());
const byTime = (a, b) => (a.at || '99').localeCompare(b.at || '99') || (a.sort - b.sort) || (a.id - b.id);
// Planning Center can list the same time more than once (one per room); show each time once.
const uniqTimes = (ts) => [...new Map(ts.map((t) => [tm(t.starts_at), t])).values()];
const isLead = (r) => /lead/i.test(r.position || '');
const STATUS = { confirmed: ['Confirmed', 'in'], unconfirmed: ['Pending', 'low'], declined: ['Declined', 'closed'] };

export function sundayPages(ctx) {
  const { sb, q, rpc, esc, toast, errMsg, askConfirm, pageHead, me, isStaff, isAdmin, pushBox, installBox } = ctx;
  const app = document.getElementById('app');
  let poll = null;
  window.addEventListener('hashchange', () => { clearInterval(poll); poll = null; });

  const loadPlans = () => q(sb.from('sunday_plans').select('*').gte('day', todayCT()).order('day').limit(8));
  const loadRoster = (ids) => (ids.length ? q(sb.from('sunday_roster').select('*').in('plan_id', ids).order('name')) : []);
  const myRow = (roster) => roster.find((r) => r.member_id === me().id);
  const myTimes = (plan, r) => uniqTimes((plan.times || []).filter((t) => !(r.declined_times || []).includes(String(t.id))));
  const empty = (msg) => `<div class="card"><p class="muted">${msg}</p></div>`;
  const noPlans = () => empty(`No Sundays on the schedule yet. It comes from Planning Center${isStaff() ? (location.hash === '#/sunschedule' ? ' — tap Sync now above' : ' — open <a href="#/sunschedule">Schedule</a> to sync it') : ''}.`);

  function leadsList(roster) {
    const leads = roster.filter((r) => isLead(r) && r.status !== 'declined');
    // Compact chips: first name + role, so all leads fit at a glance.
    const short = (pos) => (/maint/i.test(pos || '') ? 'Maintenance' : '');
    const chip = (r) => `${badge(r.name)}<span><b>${esc(r.name.split(' ')[0])} ${esc((r.name.split(' ')[1] || '').slice(0, 1))}</b>${short(r.position) ? `<small>${short(r.position)}</small>` : ''}</span>`;
    // Tap a lead to message them (when they have a profile).
    return leads.length ? `<ul class="sun-leads">${leads.map((r) => `<li title="${esc(r.name)} · ${esc(r.position || '')}">${r.member_id && r.member_id !== me().id
      ? `<a href="#/sundm/${esc(r.member_id)}" aria-label="Message ${esc(r.name)}">${chip(r)}</a>` : chip(r)}</li>`).join('')}</ul>`
      : '<p class="muted">No leads on the schedule yet.</p>';
  }

  // A task can point to a guide (Building Check → Open Up): one tap opens it.
  const guideBtn = (t) => (t.guide_id ? `<a class="sun-guide-btn" href="#/sunguides/${Number(t.guide_id)}">📖 Open the guide</a>` : '');

  function taskRows(tasks, canTick, today = false, roster = null, list = null) {
    const people = roster ? [...new Map(roster.filter((r) => r.member_id && r.status !== 'declined').map((r) => [r.member_id, r.name])).entries()].sort((a, b) => a[1].localeCompare(b[1])) : [];
    const nameOf = (id) => (roster || []).find((r) => r.member_id === id)?.name || '';
    const who = (t) => (t.assignees || []).filter((id) => id === me().id || nameOf(id));
    // "You're on this" / "You + Sarina, Rick" / "Sarina, Rick"
    const assigned = (t) => {
      const ids = who(t); if (!ids.length) return '';
      const mineToo = ids.includes(me().id);
      const others = ids.filter((id) => id !== me().id).map((id) => esc(nameOf(id).split(' ')[0]));
      return `<small class="sun-who ${mineToo ? 'me' : ''}">${mineToo ? (others.length ? `You + ${others.join(', ')}` : 'You’re on this') : others.join(', ')}</small>`;
    };
    const faces = (ids) => `<span class="sun-faces">${ids.slice(0, 3).map((id) => badge(nameOf(id) || me().name || '?')).join('')}${ids.length > 3 ? `<span class="sun-more">+${ids.length - 3}</span>` : ''}</span>`;
    // Pick a name to add them; pick a ✓ name to take them off.
    const picker = (t) => {
      if (!isStaff() || !roster) return '';
      const ids = who(t);
      return `<label class="sun-assign ${ids.length ? 'has' : ''}" title="Assign people">${ids.length ? faces(ids) : '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="10" cy="8" r="4"/><path d="M3 20c1-4 4-6 7-6s6 2 7 6M19 8v6M16 11h6"/></svg>'}
      <select data-native data-assign="${t.id}" aria-label="Assign people to ${esc(t.name)}"><option value="" selected>${ids.length ? 'Add or remove people…' : 'Assign…'}</option>${people.map(([id, n]) => `<option value="${esc(id)}" data-on="${ids.includes(id) ? 1 : 0}">${ids.includes(id) ? '✓ ' : ''}${esc(n)}</option>`).join('')}${ids.length ? '<option value="*clear">Take everyone off</option>' : ''}</select></label>`;
    };
    if (!tasks.length) return '<p class="muted">Nothing on the list for this Sunday.</p>';
    tasks = [...tasks].sort(byTime);
    // On the day, mark what's happening now (the last item whose time has come).
    const now = today ? tasks.filter((t) => t.at && t.at.slice(0, 5) <= nowCT()).at(-1) : null;
    // Auto items (PSP, All worship...) count as done once their time passes on the day.
    tasks = tasks.map((t) => (t.auto && !t.done && today && t.at && t.at.slice(0, 5) <= nowCT() ? { ...t, done: true, done_by: null } : t));
    return `<ul class="sun-tasks">${tasks.map((t) => `<li class="${t.done ? 'done' : ''} ${t === now ? 'now' : ''} ${t.show_list && list ? 'has-sl' : ''}">
      <button type="button" class="sun-tick" data-task="${t.id}" data-done="${t.done ? 1 : 0}" ${canTick ? '' : 'disabled'} aria-pressed="${t.done}" aria-label="${t.done ? 'Not done' : 'Done'}: ${esc(t.name)}">${t.done ? '✓' : ''}</button>
      <span class="sun-task-txt">${t.at ? `<span class="sun-at">${atLabel(t.at)}${t === now ? ' · NOW' : ''}</span>` : ''}<b>${esc(t.name)}</b>${t.note ? `<small>${esc(t.note)}</small>` : ''}${t.auto && !t.done && t.at ? `<small>Checks off by itself at ${atLabel(t.at)}</small>` : ''}${assigned(t)}${guideBtn(t)}${t.show_list && list ? serveList(list) : ''}</span>
      ${t.done && t.done_by ? badge(t.done_by) : t.done && t.auto ? '<span class="sun-auto">Auto</span>' : ''}${t.done ? '' : picker(t)}</li>`).join('')}</ul>`;
  }

  // ---- This Sunday ----
  async function renderHome() {
    const plans = await loadPlans();
    const plan = plans[0];
    if (!plan) { app.innerHTML = `${pageHead('Sunday team', 'This <span class="accent">Sunday</span>')}${noPlans()}<div class="card" id="push-box"></div>`; return pushBox(app.querySelector('#push-box')); }
    await rpc('sunday_ensure_tasks', { p_plan: plan.id }).catch(() => {});
    const [roster, tasks, notes, blist] = await Promise.all([
      loadRoster([plan.id]),
      q(sb.from('sunday_tasks').select('*').eq('plan_id', plan.id).order('sort').order('id')),
      q(sb.from('sunday_messages').select('*').eq('plan_id', plan.id).eq('kind', 'announcement').order('id', { ascending: false }).limit(3)),
      q(sb.from('sunday_list').select('*').is('done_at', null).order('created_at').order('id')),
    ]);
    const mine = myRow(roster);
    const serving = mine && mine.status !== 'declined';
    const times = serving ? myTimes(plan, mine) : [];
    const isToday = plan.day === todayCT();
    app.innerHTML = `
      ${pageHead(isToday ? 'Today' : dayLong(plan.day), `${isToday ? 'Today' : 'This'} <span class="accent">Sunday</span>`)}
      <div class="card" id="install-box" hidden></div>
      ${serving ? `<div class="card sun-me"><div class="eyebrow">You’re serving</div>
          <div class="sun-times">${times.map((t) => `<span>${tm(t.starts_at)}</span>`).join('') || '<span class="muted">No service times</span>'}</div>
          ${mine.status === 'unconfirmed' ? '<p class="muted">Pending — confirm in Planning Center.</p>' : ''}</div>`
        : `<p class="sun-note">${mine ? 'You declined this Sunday.' : 'You’re not on the schedule this Sunday.'}${isStaff() ? ' <a href="#/sunschedule">See the schedule</a>' : ''}</p>`}
      <div class="card"><h3>Leads ${isToday ? 'today' : 'this Sunday'}</h3>${leadsList(roster)}</div>
      ${notes.length ? `<div class="card"><h3>Announcements</h3><ul class="sun-notes">${notes.map((n) => `<li><p>${esc(n.body)}</p><small>${esc(n.author_name || '')} · ${new Date(n.created_at).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}</small></li>`).join('')}</ul></div>` : ''}
      <div class="card"><h3>The day</h3>${taskRows(tasks, serving || isStaff(), isToday, roster, blist)}</div>
      ${tasks.some((t) => t.show_list) || !blist.length ? '' : `<div class="card"><h3>Serve team list</h3>${serveList(blist, true)}</div>`}
      <div class="card" id="push-box"></div>`;
    pushBox(app.querySelector('#push-box'));
    installBox(app.querySelector('#install-box'));
    bindServeList(app);
    app.querySelectorAll('[data-assign]').forEach((sel) => sel.addEventListener('change', async () => {
      if (!sel.value) return;
      const clear = sel.value === '*clear';
      const on = !clear && sel.selectedOptions[0]?.dataset.on !== '1';
      try {
        await rpc('sunday_task_assign', { p_id: Number(sel.dataset.assign), p_member: clear ? null : sel.value, p_on: on });
        toast(clear ? 'Everyone taken off' : on ? 'Added. They’ll get an alert.' : 'Taken off');
      } catch (e) { toast(errMsg(e), true); }
      renderHome();
    }));
    app.querySelectorAll('.sun-tick:not([disabled])').forEach((b) => b.addEventListener('click', async () => {
      const done = b.dataset.done !== '1';
      b.disabled = true;
      b.closest('li').classList.toggle('done', done); b.textContent = done ? '✓' : '';
      try { await rpc('sunday_task_done', { p_id: Number(b.dataset.task), p_done: done }); } catch (e) { toast(errMsg(e), true); }
      renderHome();
    }));
  }

  // ---- Serve team list: one running list across Sundays. Leads keep it on The day page; on Sunday
  // it opens from the "Serve Team List" item. The team taps a thing when it's done and it goes away;
  // anything not done carries over to next Sunday.
  let slOpen = false;
  const slCount = (n) => (n ? `${n} to do` : 'all done');
  function serveList(items, alwaysOpen = false) {
    const rows = items.map((t) => `<li><button type="button" class="sun-sl-row" data-sl="${t.id}"><span class="sun-sl-box" aria-hidden="true"></span><span class="sun-sl-txt">${esc(t.body)}</span></button></li>`).join('');
    const body = `${items.length ? `<p class="sun-sl-help">Tap a thing when it’s done.</p><ul class="sun-sl-items">${rows}</ul>` : '<p class="sun-sl-help">All done. Nothing on the list.</p>'}
      ${isStaff() ? '<a class="sun-sl-edit" href="#/suntasks">Add or change things on the list</a>' : ''}`;
    if (alwaysOpen) return `<div class="sun-sl open">${body}</div>`;
    return `<details class="sun-sl" ${slOpen ? 'open' : ''}><summary>📋 <span class="sun-sl-open">Open the list</span><span class="sun-sl-hide">Hide the list</span> <span class="sun-sl-n">${slCount(items.length)}</span></summary>${body}</details>`;
  }
  function bindServeList(root) {
    root.querySelectorAll('details.sun-sl').forEach((d) => d.addEventListener('toggle', () => { slOpen = d.open; }));
    const recount = (box) => {
      const left = box.querySelectorAll('.sun-sl-row:not(.done)').length;
      const n = box.closest('.sun-sl')?.querySelector('.sun-sl-n'); if (n) n.textContent = slCount(left);
    };
    root.querySelectorAll('[data-sl]').forEach((b) => b.addEventListener('click', async () => {
      if (b.classList.contains('done')) return;
      const li = b.closest('li'); const box = b.closest('.sun-sl'); const id = Number(b.dataset.sl);
      b.classList.add('done'); b.disabled = true; recount(box);
      try { await rpc('sunday_list_done', { p_id: id, p_done: true }); }
      catch (err) { toast(errMsg(err), true); b.classList.remove('done'); b.disabled = false; recount(box); return; }
      // A few seconds to undo a wrong tap, then it leaves the list.
      const undo = document.createElement('button');
      undo.type = 'button'; undo.className = 'btn small sun-sl-undo'; undo.textContent = 'Undo';
      li.appendChild(undo);
      const t = setTimeout(() => { li.classList.add('gone'); setTimeout(() => li.remove(), 300); }, 5000);
      undo.addEventListener('click', async () => {
        clearTimeout(t); undo.disabled = true;
        try { await rpc('sunday_list_done', { p_id: id, p_done: false }); b.classList.remove('done'); b.disabled = false; undo.remove(); recount(box); }
        catch (err) { toast(errMsg(err), true); undo.disabled = false; }
      });
    }));
  }

  // ---- Chat ----
  async function renderChat() {
    const plans = await loadPlans();
    const plan = plans[0];
    const head = pageHead(plan ? dayLong(plan.day) : 'Sunday team', 'Team <span class="accent">chat</span>', plan ? 'Only the people serving this Sunday are in this chat, and only they get its alerts.' : '');
    if (!plan) { app.innerHTML = head + noPlans(); return; }
    const roster = await loadRoster([plan.id]);
    const mine = myRow(roster);
    const inIt = (mine && mine.status !== 'declined') || isStaff();
    const opens = addDays(plan.day, -2);
    if (!inIt) { app.innerHTML = head + empty('You’re not serving this Sunday, so you’re not in this chat.'); return; }
    if (todayCT() < opens) { app.innerHTML = head + empty(`This Sunday’s chat opens <b>${dayLong(opens)}</b>.`); return; }
    const canAnnounce = isStaff() || (mine && isLead(mine));
    app.innerHTML = `${head}
      <div class="card sun-chat"><ul class="sun-msgs" id="sun-msgs"><li class="muted">Loading…</li></ul>
        <form id="sun-send" class="sun-send">
          <textarea name="body" rows="2" maxlength="2000" placeholder="Message the team" required></textarea>
          <div class="row">${canAnnounce ? '<label class="chip"><input type="checkbox" name="ann"> Announcement</label>' : ''}<button class="btn primary">Send</button></div>
        </form></div>
      <p class="muted">${roster.filter((r) => r.status !== 'declined').length} people in this chat.</p>`;
    let last = 0;
    const list = app.querySelector('#sun-msgs');
    async function load() {
      const rows = await q(sb.from('sunday_messages').select('*').eq('plan_id', plan.id).order('id').limit(300)).catch(() => null);
      if (!rows || !document.body.contains(list)) return;
      const top = rows.length ? rows[rows.length - 1].id : 0;
      if (top === last && last) return;
      const atEnd = list.scrollHeight - list.scrollTop - list.clientHeight < 60;
      last = top;
      list.innerHTML = rows.length ? rows.map((m) => `<li class="${m.author_id === me().id ? 'me' : ''} ${m.kind}">
        ${m.author_id === me().id ? '' : badge(m.author_name)}<div><small>${m.kind === 'announcement' ? '📣 Announcement · ' : ''}${esc(m.author_name || '')}${m.source === 'slack' ? ' · via Slack' : ''} · ${new Date(m.created_at).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}</small><p>${esc(m.body)}</p></div></li>`).join('')
        : '<li class="muted">No messages yet. Say hi to the team.</li>';
      if (atEnd || !list.dataset.seen) { list.scrollTop = list.scrollHeight; list.dataset.seen = '1'; }
    }
    await load();
    clearInterval(poll);
    poll = setInterval(load, 10000);
    const form = app.querySelector('#sun-send');
    form.body.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && matchMedia('(pointer:fine)').matches) { e.preventDefault(); form.requestSubmit(); } });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const body = form.body.value.trim();
      if (!body) return;
      const btn = form.querySelector('button'); btn.disabled = true;
      try {
        await rpc('sunday_post', { p_plan: plan.id, p_body: body, p_kind: form.ann?.checked ? 'announcement' : 'chat' });
        form.reset(); list.dataset.seen = ''; await load();
      } catch (err) { toast(errMsg(err), true); }
      btn.disabled = false;
    });
  }

  // ---- Schedule ----
  async function renderSchedule() {
    const [plans, cfg] = await Promise.all([loadPlans(), isStaff() ? q(sb.from('sunday_config').select('*').eq('id', 1)).catch(() => []) : []]);
    const roster = await loadRoster(plans.map((p) => p.id));
    const c = cfg[0];
    app.innerHTML = `${pageHead('Sunday team', 'The <span class="accent">schedule</span>', 'From Planning Center. Change who is serving there; it shows up here within the hour.')}
      ${isStaff() ? `<div class="card sun-sync"><span class="muted">${c?.last_sync ? `Last pulled from Planning Center ${new Date(c.last_sync).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}.` : 'Not pulled from Planning Center yet.'}
        ${c?.last_error ? `<br><b style="color:var(--bad)">Last try failed:</b> ${esc(c.last_error)}` : ''}</span><button class="btn" id="sun-sync">Sync now</button></div>` : ''}
      ${isStaff() ? `<form class="card sun-slack" id="sun-slack"><span class="muted"><b>Slack</b> · Team chat and this Slack channel share messages both ways.${c?.slack_channel ? '' : ' Off for now.'}</span>
        <label>Channel ID<input name="ch" value="${esc(c?.slack_channel || '')}" placeholder="C0123ABCD" maxlength="22" autocomplete="off" spellcheck="false"></label><button class="btn">Save</button></form>` : ''}
      ${plans.length ? plans.map((p) => {
        const people = roster.filter((r) => r.plan_id === p.id).sort((a, b) => (isLead(b) - isLead(a)) || a.name.localeCompare(b.name));
        return `<details class="card" data-keep="p${p.id}" ${p === plans[0] ? 'open' : ''}><summary><b>${esc(dayLong(p.day))}</b> <span class="muted">· ${people.filter((r) => r.status !== 'declined').length} serving</span></summary>
          <p class="sun-times small">${uniqTimes(p.times || []).map((t) => `<span>${tm(t.starts_at)}</span>`).join('')}</p>
          <ul class="sun-people">${people.map((r) => {
            const [label, cls] = STATUS[r.status] || [r.status || '', 'closed'];
            // Their own serve times (the team is scheduled by time in Planning Center).
            const when = r.status === 'declined' ? [] : myTimes(p, r);
            return `<li class="${r.member_id === me().id ? 'me' : ''}">${badge(r.name)}<span><b>${esc(r.name)}</b><small>${esc(r.position || '')}</small>${when.length ? `<span class="sun-times small">${when.map((t) => `<span>${tm(t.starts_at)}</span>`).join('')}</span>` : ''}</span><span class="pill ${cls}">${label}</span></li>`;
          }).join('') || '<li class="muted">Nobody scheduled yet.</li>'}</ul></details>`;
      }).join('') : noPlans()}`;
    app.querySelector('#sun-slack')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const v = e.currentTarget.ch.value.trim().toUpperCase();
      if (v && !/^[CG][A-Z0-9]{6,20}$/.test(v)) return toast('That does not look like a channel ID. It starts with C, like C0123ABCD.', true);
      try { await rpc('sunday_set_slack', { p_channel: v }); toast(v ? 'Slack channel saved' : 'Slack turned off'); renderSchedule(); } catch (err) { toast(errMsg(err), true); }
    });
    app.querySelector('#sun-sync')?.addEventListener('click', async (e) => {
      const b = e.currentTarget; b.disabled = true; b.textContent = 'Syncing…';
      const before = `${c?.last_sync || ''}|${c?.last_error || ''}|${c?.last_try || ''}`;
      try {
        await rpc('sunday_sync_now');
        // Wait for the sync to finish (up to about 40 seconds), then show what happened.
        for (let i = 0; i < 20; i++) {
          await new Promise((ok) => setTimeout(ok, 2000));
          if (location.hash !== '#/sunschedule') return;
          const [n] = await q(sb.from('sunday_config').select('*').eq('id', 1)).catch(() => []);
          if (n && `${n.last_sync || ''}|${n.last_error || ''}|${n.last_try || ''}` !== before) {
            toast(n.last_error ? 'Sync failed — see the message on this page' : 'Schedule updated from Planning Center', !!n.last_error);
            return renderSchedule();
          }
        }
        toast('Still working on it. Check back in a minute.');
        renderSchedule();
      } catch (err) { toast(errMsg(err), true); b.disabled = false; b.textContent = 'Sync now'; }
    });
  }

  // ---- Standard task list (leads) ----
  async function renderTasks() {
    const [tasks, guides, list] = await Promise.all([
      q(sb.from('sunday_tasks').select('*').is('plan_id', null)).then((r) => r.sort(byTime)),
      q(sb.from('sunday_guides').select('id, title, icon').order('sort').order('id')),
      q(sb.from('sunday_list').select('*').is('done_at', null).order('created_at').order('id'))]);
    const listTask = tasks.find((t) => t.show_list);
    const ago = (iso) => {
      const weeks = Math.floor((Date.now() - new Date(iso)) / (7 * 86400000));
      return weeks >= 1 ? `waiting ${weeks + 1} Sundays` : `added ${dayShort(String(iso).slice(0, 10))}`;
    };
    const guideOpts = (sel) => `<option value="">No guide</option>${guides.map((g) => `<option value="${g.id}" ${Number(sel) === g.id ? 'selected' : ''}>${esc(`${g.icon ? `${g.icon} ` : ''}${g.title}`)}</option>`).join('')}`;
    const guideName = (id) => guides.find((g) => g.id === Number(id))?.title;
    app.innerHTML = `${pageHead('Sunday team', 'The <span class="accent">day</span>', 'Every Sunday runs on this list. Changes here show up on every upcoming Sunday too (items already checked off stay as they are).')}
      <div class="card"><ul class="sun-tasks edit">${tasks.map((t) => `<li><span class="sun-task-txt">${t.at ? `<span class="sun-at">${atLabel(t.at)}</span>` : ''}<b>${esc(t.name)}</b>${t.note ? `<small>${esc(t.note)}</small>` : ''}${guideName(t.guide_id) ? `<small class="sun-guide-tag">📖 ${esc(guideName(t.guide_id))}</small>` : ''}${t.show_list ? '<small class="sun-guide-tag">📋 Shows the serve team list</small>' : ''}</span><label class="chip sun-autochip" title="Checks itself off when its time passes"><input type="checkbox" data-auto="${t.id}" ${t.auto ? 'checked' : ''} ${t.at ? '' : 'disabled'}> Auto</label><button class="btn small" data-edit="${t.id}" aria-label="Edit ${esc(t.name)}">Edit</button><button class="btn small bad sun-del" data-del="${t.id}" aria-label="Remove ${esc(t.name)}" title="Remove">✕</button></li>`).join('') || '<li class="muted">No tasks yet.</li>'}</ul></div>
      <div class="card" id="sl-edit"><h3>📋 Serve team list</h3>
        <p class="muted sun-bl-help">${listTask ? `Shows under “${esc(listTask.name)}” on Sunday.` : 'Pick an item above and turn on “Show the serve team list” so the team can see it.'} The team taps things off as they get done. Anything not done carries over to next Sunday.</p>
        ${list.length ? `<ul class="sun-tasks edit sun-bl">${list.map((t) => `<li><span class="sun-task-txt"><b>${esc(t.body)}</b><small>${esc(t.added_name ? t.added_name.split(' ')[0] : 'Someone')} · ${ago(t.created_at)}</small></span><button type="button" class="btn small bad sun-del" data-sl-del="${t.id}" aria-label="Remove ${esc(t.body)}" title="Remove">✕</button></li>`).join('')}</ul>` : '<p class="muted">Nothing on the list right now.</p>'}
        <form class="row sun-bl-add" id="sl-add"><input name="body" maxlength="300" placeholder="Add a thing to do…" aria-label="Add to the serve team list" required><button class="btn primary">Add</button></form></div>
      <form class="card" id="sun-add"><h3>Add to the day</h3><div class="row">
        <label style="flex:0 1 130px">Time<input name="at" type="time"></label>
        <label style="flex:2 1 220px">What<input name="name" maxlength="200" required></label>
        <label style="flex:3 1 260px">Note (optional)<textarea name="note" maxlength="500" rows="2" placeholder="Press Enter for a new line"></textarea></label>
        <label style="flex:1 1 200px">Guide (optional)<select name="guide">${guideOpts(null)}</select></label>
        <label class="chip"><input type="checkbox" name="auto"> Checks off by itself at its time</label>
        <label class="chip"><input type="checkbox" name="showlist"> Show the serve team list here</label>
        <button class="btn primary">Add</button></div></form>
      <p class="muted">“Auto” items check themselves off when their time passes on Sunday (for things everyone does together, like worship and lunch).</p>`;
    const f = app.querySelector('#sun-add');
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await q(sb.from('sunday_tasks').insert({ plan_id: null, at: f.at.value || null, auto: !!(f.auto.checked && f.at.value), name: f.name.value.trim(), note: f.note.value.trim() || null, guide_id: Number(f.guide.value) || null, show_list: f.showlist.checked, sort: (tasks.at(-1)?.sort || 0) + 1 }));
        renderTasks();
      } catch (err) { toast(errMsg(err), true); }
    });
    app.querySelectorAll('[data-auto]').forEach((c) => c.addEventListener('change', async () => {
      try { await q(sb.from('sunday_tasks').update({ auto: c.checked }).eq('id', c.dataset.auto)); toast(c.checked ? 'Checks off by itself now' : 'Checked off by hand now'); }
      catch (err) { toast(errMsg(err), true); c.checked = !c.checked; }
    }));
    // Edit a task in place: time, what, note.
    app.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => {
      const t = tasks.find((x) => String(x.id) === b.dataset.edit);
      const li = b.closest('li');
      li.classList.add('sun-editing');
      li.innerHTML = `<form class="sun-edit row">
        <label style="flex:0 1 130px">Time<input name="at" type="time" value="${t.at ? escA(t.at.slice(0, 5)) : ''}"></label>
        <label style="flex:2 1 200px">What<input name="name" maxlength="200" required value="${escA(t.name)}"></label>
        <label style="flex:3 1 240px">Note (optional)<textarea name="note" maxlength="500" rows="3">${esc(t.note || '')}</textarea></label>
        <label style="flex:1 1 200px">Guide (optional)<select name="guide">${guideOpts(t.guide_id)}</select></label>
        <label class="chip"><input type="checkbox" name="showlist" ${t.show_list ? 'checked' : ''}> Show the serve team list here</label>
        <div class="sun-edit-btns"><button class="btn primary small">Save</button><button type="button" class="btn small" data-cancel>Cancel</button></div></form>`;
      const ef = li.querySelector('form');
      ef.name.focus();
      ef.querySelector('[data-cancel]').addEventListener('click', () => renderTasks());
      ef.addEventListener('submit', async (e) => {
        e.preventDefault();
        const at = ef.at.value || null;
        try {
          await q(sb.from('sunday_tasks').update({ at, name: ef.name.value.trim(), note: ef.note.value.trim() || null, guide_id: Number(ef.guide.value) || null, show_list: ef.showlist.checked, ...(at ? {} : { auto: false }) }).eq('id', t.id));
          toast('Saved');
          renderTasks();
        } catch (err) { toast(errMsg(err), true); }
      });
    }));
    const sa = app.querySelector('#sl-add');
    sa.addEventListener('submit', async (e) => {
      e.preventDefault();
      const v = sa.body.value.trim(); if (!v) return;
      sa.querySelector('button').disabled = true;
      try { await rpc('sunday_list_add', { p_body: v }); await renderTasks(); app.querySelector('#sl-add input')?.focus(); }
      catch (err) { toast(errMsg(err), true); sa.querySelector('button').disabled = false; }
    });
    app.querySelectorAll('[data-sl-del]').forEach((b) => b.addEventListener('click', async () => {
      if (!(await askConfirm('Take this off the list?', { message: 'If the team got it done, they can tap it off on Sunday instead.', ok: 'Take off', danger: true }))) return;
      try { await rpc('sunday_list_remove', { p_id: Number(b.dataset.slDel) }); renderTasks(); } catch (err) { toast(errMsg(err), true); }
    }));
    app.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => {
      if (!(await askConfirm('Remove this task?', { ok: 'Remove', danger: true }))) return;
      try { await q(sb.from('sunday_tasks').delete().eq('id', b.dataset.del)); renderTasks(); } catch (err) { toast(errMsg(err), true); }
    }));
  }

  // ---- Direct messages: anyone in the Sunday app can message anyone ----
  async function renderMessages(withId) {
    clearInterval(poll);
    const people = await rpc('sunday_people').catch(() => []) || [];
    const byId = new Map(people.map((p) => [p.id, p]));
    const when = (t) => new Date(t).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' });
    if (!withId) {
      const rows = await q(sb.from('sunday_dms').select('*').or(`from_id.eq.${me().id},to_id.eq.${me().id}`).order('id', { ascending: false }).limit(500));
      const convos = new Map();
      for (const m of rows) {
        const other = m.from_id === me().id ? m.to_id : m.from_id;
        const c = convos.get(other) || { last: m, unread: 0 };
        if (m.to_id === me().id && !m.read_at) c.unread++;
        convos.set(other, c);
      }
      const list = [...convos].filter(([id]) => byId.has(id));
      app.innerHTML = `${pageHead('Sunday team', 'Direct <span class="accent">messages</span>', 'Message anyone on the Sunday team. Messages are saved for the record, and admins can review them.')}
        <div class="card">
          <label class="sun-find">Message someone <input type="search" id="dm-find" placeholder="Type a name" autocomplete="off"></label>
          <ul class="sun-people" id="dm-pick" hidden></ul>
        </div>
        <div class="card"><ul class="sun-people sun-convos">${list.length ? list.map(([id, c]) => `<li><a href="#/sundm/${id}" class="sun-convo">${badge(byId.get(id).name)}<span><b>${esc(byId.get(id).name)}</b><small>${c.last.from_id === me().id ? 'You: ' : ''}${esc(c.last.body.slice(0, 80))}</small></span>${c.unread ? `<span class="sun-unread">${c.unread}</span>` : `<small class="muted">${when(c.last.created_at)}</small>`}</a></li>`).join('')
          : '<li class="muted">No messages yet. Find someone above to start.</li>'}</ul></div>`;
      const find = app.querySelector('#dm-find'), pick = app.querySelector('#dm-pick');
      find.addEventListener('input', () => {
        const t = find.value.trim().toLowerCase();
        const hits = t ? people.filter((p) => p.name.toLowerCase().includes(t)).slice(0, 8) : [];
        pick.hidden = !t;
        pick.innerHTML = hits.map((p) => `<li><a href="#/sundm/${p.id}" class="sun-convo">${badge(p.name)}<span><b>${esc(p.name)}</b>${p.lead ? '<small>Lead</small>' : ''}</span></a></li>`).join('') || '<li class="muted">Nobody by that name in the Sunday app yet.</li>';
      });
      return;
    }
    const who = byId.get(withId);
    if (!who) { app.innerHTML = pageHead('Sunday team', 'Direct <span class="accent">messages</span>') + empty('That person isn’t in the Sunday app. <a href="#/sundm">Back to messages</a>'); return; }
    app.innerHTML = `${pageHead('Direct message', esc(who.name))}
      <p><a href="#/sundm">← All messages</a></p>
      <div class="card sun-chat"><ul class="sun-msgs" id="sun-msgs"><li class="muted">Loading…</li></ul>
        <form id="sun-send" class="sun-send">
          <textarea name="body" rows="2" maxlength="2000" placeholder="Message ${esc(who.name.split(' ')[0])}" required></textarea>
          <div class="row"><button class="btn primary">Send</button></div>
        </form></div>`;
    const list = app.querySelector('#sun-msgs');
    let last = -1;
    async function load() {
      if (!document.body.contains(list)) return clearInterval(poll);
      const rows = await q(sb.from('sunday_dms').select('*')
        .or(`and(from_id.eq.${me().id},to_id.eq.${withId}),and(from_id.eq.${withId},to_id.eq.${me().id})`).order('id').limit(300)).catch(() => null);
      if (!rows) return;
      const top = rows.length ? rows[rows.length - 1].id : 0;
      if (top === last) return;
      last = top;
      const atEnd = list.scrollHeight - list.scrollTop - list.clientHeight < 60;
      list.innerHTML = rows.length ? rows.map((m) => `<li class="${m.from_id === me().id ? 'me' : ''}">${m.from_id === me().id ? '' : badge(who.name)}<div><small>${when(m.created_at)}</small><p>${esc(m.body)}</p></div></li>`).join('')
        : `<li class="muted">Say hi to ${esc(who.name.split(' ')[0])}.</li>`;
      if (atEnd || !list.dataset.seen) { list.scrollTop = list.scrollHeight; list.dataset.seen = '1'; }
      if (rows.some((m) => m.to_id === me().id && !m.read_at)) rpc('sunday_dm_read', { p_with: withId }).catch(() => {});
    }
    await load();
    poll = setInterval(load, 10000);
    const form = app.querySelector('#sun-send');
    form.body.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && matchMedia('(pointer:fine)').matches) { e.preventDefault(); form.requestSubmit(); } });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const body = form.body.value.trim();
      if (!body) return;
      const btn = form.querySelector('button'); btn.disabled = true;
      try { await rpc('sunday_dm_send', { p_to: withId, p_body: body }); form.reset(); list.dataset.seen = ''; await load(); } catch (err) { toast(errMsg(err), true); }
      btn.disabled = false;
    });
  }


  // ---- History: a lasting record of past Sundays (leads and admins) ----
  const stamp = (t) => new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: TZ });
  async function renderHistory(id) {
    clearInterval(poll);
    if (id) return renderRecord(id);
    const plans = await q(sb.from('sunday_plans').select('id, day').lt('day', todayCT()).order('day', { ascending: false }).limit(104));
    const roster = await loadRoster(plans.map((p) => p.id));
    app.innerHTML = `${pageHead('Sunday team', 'The <span class="accent">record</span>', 'Every past Sunday: who served, the run of the day, and the team chat. Past Sundays are locked and messages are never deleted.')}
      <div class="card"><h3>Past Sundays</h3><ul class="sun-people sun-convos">${plans.map((p) => {
        const n = roster.filter((r) => r.plan_id === p.id && r.status !== 'declined').length;
        return `<li><a class="sun-convo" href="#/sunhistory/${esc(p.id)}"><span><b>${esc(dayLong(p.day))}, ${p.day.slice(0, 4)}</b><small>${n} serving</small></span><small class="muted">Open →</small></a></li>`;
      }).join('') || '<li class="muted">No past Sundays yet. They show up here the Monday after.</li>'}</ul></div>
      ${isAdmin() ? `<div class="card"><h3>Direct messages</h3><p class="muted small">Admins only. Pick a person to see every direct message they sent or got.</p>
        <label class="sun-find">Person<select id="hist-dm" data-native><option value="">Choose…</option></select></label>
        <div id="hist-dm-out"></div></div>` : ''}`;
    if (!isAdmin()) return;
    const all = await q(sb.from('sunday_dms').select('*').order('id').limit(5000)).catch(() => []);
    const names = new Map();
    for (const m of all) { names.set(m.from_id || `n:${m.from_name}`, m.from_name || 'Removed profile'); names.set(m.to_id || `n:${m.to_name}`, m.to_name || 'Removed profile'); }
    const sel = app.querySelector('#hist-dm'), out = app.querySelector('#hist-dm-out');
    sel.insertAdjacentHTML('beforeend', [...names].sort((a, b) => a[1].localeCompare(b[1])).map(([k, n]) => `<option value="${esc(k)}">${esc(n)}</option>`).join(''));
    if (!names.size) sel.closest('label').insertAdjacentHTML('afterend', '<p class="muted">No direct messages yet.</p>');
    sel.addEventListener('change', () => {
      const k = sel.value;
      const key = (idv, nm) => idv || `n:${nm}`;
      const rows = k ? all.filter((m) => key(m.from_id, m.from_name) === k || key(m.to_id, m.to_name) === k) : [];
      out.innerHTML = rows.length ? `<ul class="sun-log">${rows.map((m) => `<li><small>${stamp(m.created_at)} · <b>${esc(m.from_name || '?')}</b> → ${esc(m.to_name || '?')}${m.read_at ? '' : ' · unread'}</small><p>${esc(m.body)}</p></li>`).join('')}</ul>` : '';
    });
  }

  async function renderRecord(id) {
    const [[plan], roster, tasks, msgs] = await Promise.all([
      q(sb.from('sunday_plans').select('*').eq('id', id)),
      loadRoster([id]),
      q(sb.from('sunday_tasks').select('*').eq('plan_id', id)),
      q(sb.from('sunday_messages').select('*').eq('plan_id', id).order('id').limit(2000)),
    ]);
    if (!plan) { app.innerHTML = pageHead('Sunday team', 'The <span class="accent">record</span>') + empty('That Sunday isn’t on file. <a href="#/sunhistory">Back</a>'); return; }
    const nameOf = (mid) => roster.find((r) => r.member_id === mid)?.name || 'Someone';
    const people = [...roster].sort((a, b) => (isLead(b) - isLead(a)) || a.name.localeCompare(b.name));
    const past = plan.day < todayCT();
    app.innerHTML = `${pageHead('Sunday record', esc(dayLong(plan.day)) + ', ' + plan.day.slice(0, 4))}
      <p class="row" style="justify-content:space-between"><a href="#/sunhistory">← All Sundays</a><button class="btn" id="rec-print">Print / save PDF</button></p>
      <div id="rec">
      <p class="muted small">${past ? 'Locked record' : 'This Sunday isn’t over yet, so it can still change'} · Planning Center plan ${esc(plan.id)}${plan.synced_at ? ` · last synced ${stamp(plan.synced_at)}` : ''}</p>
      <div class="card"><h3>Who served</h3><p class="sun-times small">${uniqTimes(plan.times || []).map((t) => `<span>${tm(t.starts_at)}</span>`).join('')}</p>
        <ul class="sun-people">${people.map((r) => {
          const [label, cls] = STATUS[r.status] || [r.status || '', 'closed'];
          const when = r.status === 'declined' ? [] : myTimes(plan, r);
          return `<li>${badge(r.name)}<span><b>${esc(r.name)}</b><small>${esc(r.position || '')}${when.length ? ' · ' + when.map((t) => tm(t.starts_at)).join(', ') : ''}</small></span><span class="pill ${cls}">${label}</span></li>`;
        }).join('') || '<li class="muted">Nobody was scheduled.</li>'}</ul></div>
      <div class="card"><h3>The day</h3><ul class="sun-log">${[...tasks].sort(byTime).map((t) => `<li><small>${t.at ? atLabel(t.at) + ' · ' : ''}${t.done ? `✓ Done${t.done_by ? ' by ' + esc(t.done_by) : t.auto ? ' (auto)' : ''}${t.done_at ? ' at ' + tm(t.done_at) : ''}` : '✗ Not checked off'}${(t.assignees || []).length ? ' · Assigned: ' + t.assignees.map((a) => esc(nameOf(a))).join(', ') : ''}</small><p>${esc(t.name)}${t.note ? ` <span class="muted">— ${esc(t.note)}</span>` : ''}</p></li>`).join('') || '<li class="muted">No run of the day was opened.</li>'}</ul></div>
      <div class="card"><h3>Team chat</h3><ul class="sun-log">${msgs.map((m) => `<li><small>${stamp(m.created_at)} · <b>${esc(m.author_name || '?')}</b>${m.kind === 'announcement' ? ' · 📣 Announcement' : ''}${m.source === 'slack' ? ' · via Slack' : ''}</small><p>${esc(m.body)}</p></li>`).join('') || '<li class="muted">No messages.</li>'}</ul></div>
      </div>`;
    app.querySelector('#rec-print').addEventListener('click', () => {
      const area = document.getElementById('print-area');
      area.innerHTML = `<div class="rec-print"><h1>Sunday Team record — ${esc(dayLong(plan.day))}, ${plan.day.slice(0, 4)}</h1>${app.querySelector('#rec').innerHTML}<p class="small">Printed ${stamp(new Date())} by ${esc(me().name || '')}</p></div>`;
      window.print();
      setTimeout(() => { area.innerHTML = ''; }, 1000);
    });
  }

  // ---- Guides: how-tos for serving on Sunday (everyone reads, leads edit) ----
  // Guide text → HTML. Everything is escaped first; then headings, bullets (indent two spaces
  // for a sub-bullet), numbered steps, **bold** and paragraphs.
  function guideHtml(text) {
    const inline = (x) => esc(x).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
    const out = []; const stack = []; let para = [];
    const flushP = () => { if (para.length) out.push(`<p>${para.map(inline).join('<br>')}</p>`); para = []; };
    const closeTo = (depth) => { while (stack.length > depth) out.push(`</li></${stack.pop()}>`); };
    for (const raw of String(text || '').split('\n')) {
      const line = raw.replace(/\s+$/, '');
      let m;
      if (!line.trim()) { flushP(); closeTo(0); continue; }
      if ((m = line.match(/^(#{1,4})\s+(.*)$/))) { flushP(); closeTo(0); const h = Math.max(2, Math.min(m[1].length, 4)); out.push(`<h${h}>${inline(m[2])}</h${h}>`); continue; }
      if ((m = line.match(/^(\s*)(?:[-*•]|(\d+)[.)])\s+(.*)$/))) {
        flushP();
        const depth = Math.min(Math.floor(m[1].replace(/\t/g, '  ').length / 2), 3) + 1;
        const kind = m[2] ? 'ol' : 'ul';
        if (stack.length >= depth) {
          closeTo(depth);                       // leave any deeper lists
          out.push('</li>');                    // end the previous item at this level
          if (stack[depth - 1] !== kind) { out.push(`</${stack.pop()}><${kind}>`); stack.push(kind); }
        }
        while (stack.length < depth) { out.push(`<${kind}>`); stack.push(kind); }
        out.push(`<li>${inline(m[3])}`);
        continue;
      }
      closeTo(0); para.push(line);
    }
    flushP(); closeTo(0);
    return out.join('');
  }

  // A line that says [[The day]] shows the run of the day from the app (leads change it on The day page),
  // so the guide and the app never disagree.
  const DAY_TAG = /^\s*\[\[\s*the day\s*\]\]\s*$/im;
  async function guideBody(text) {
    if (!DAY_TAG.test(text)) return guideHtml(text);
    const tasks = (await q(sb.from('sunday_tasks').select('at, name, note, sort, id, guide_id').is('plan_id', null))).sort(byTime);
    const day = tasks.length ? `<ul class="sun-tasks sun-guide-day">${tasks.map((t) => `<li><span class="sun-task-txt">${t.at ? `<span class="sun-at">${atLabel(t.at)}</span>` : ''}<b>${esc(t.name)}</b>${t.note ? `<small>${esc(t.note)}</small>` : ''}${guideBtn(t)}</span></li>`).join('')}</ul>`
      : '<p class="muted">The day has nothing on it yet.</p>';
    return String(text).split(new RegExp(DAY_TAG.source, 'im')).map(guideHtml).join(day);
  }

  async function renderGuides(id) {
    if (id) return renderGuide(id);
    const guides = await q(sb.from('sunday_guides').select('id, title, icon, sort, updated_at').order('sort').order('id'));
    app.innerHTML = `${pageHead('Sunday team', '<span class="accent">Guides</span>', 'Everything you need to serve on Sunday: where things are, what to do and when.')}
      ${guides.length ? `<div class="card"><ul class="sun-people sun-convos">${guides.map((g) => `<li><a class="sun-convo sun-guide-link" href="#/sunguides/${g.id}"><span class="sun-guide-ico" aria-hidden="true">${esc(g.icon || '📄')}</span><span><b>${esc(g.title)}</b><small>Updated ${esc(dayShort(String(g.updated_at).slice(0, 10)))}</small></span><small class="muted">Open →</small></a></li>`).join('')}</ul></div>` : empty('No guides yet.')}
      ${isStaff() ? `<form class="card" id="g-add"><h3>New guide</h3><div class="row">
        <label style="flex:0 1 90px">Icon<input name="icon" maxlength="8" placeholder="📄"></label>
        <label style="flex:1 1 240px">Title<input name="title" maxlength="100" required></label>
        <button class="btn primary">Add guide</button></div></form>` : ''}`;
    window.scrollTo(0, 0);
    const f = app.querySelector('#g-add');
    f?.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const [g] = await q(sb.from('sunday_guides').insert({ title: f.title.value.trim(), icon: f.icon.value.trim() || null, sort: (guides.at(-1)?.sort || 0) + 10, body_md: '' }).select('id'));
        location.hash = `#/sunguides/${g.id}`;
      } catch (err) { toast(errMsg(err), true); }
    });
  }

  async function renderGuide(id) {
    const g = await q(sb.from('sunday_guides').select('*').eq('id', id).maybeSingle());
    if (!g) { app.innerHTML = pageHead('Sunday team', '<span class="accent">Guides</span>') + empty('That guide isn’t here. <a href="#/sunguides">All guides</a>'); return; }
    window.scrollTo(0, 0);
    app.innerHTML = `${pageHead('Guide', `${g.icon ? `${esc(g.icon)} ` : ''}${esc(g.title)}`, esc(`Updated ${dayShort(String(g.updated_at).slice(0, 10))}${g.updated_by ? ` by ${g.updated_by}` : ''}`))}
      <p><a href="#/sunguides">‹ All guides</a></p>
      <div class="card sun-guide">${g.body_md.trim() ? await guideBody(g.body_md) : '<p class="muted">Nothing written yet.</p>'}</div>
      ${isStaff() ? `<details class="card" id="g-edit" ${g.body_md.trim() ? '' : 'open'}><summary><b>Edit this guide</b></summary>
        <p class="muted">Simple text: <code>## Heading</code>, <code>- bullet</code> (two spaces before it for a sub-bullet), <code>1. step</code>, <code>**bold**</code>. A blank line starts a new paragraph. A line with just <code>[[The day]]</code> shows the run of the day from the app.</p>
        <div class="row"><label style="flex:0 1 90px">Icon<input id="g-icon" maxlength="8" value="${escA(g.icon || '')}"></label>
        <label style="flex:1 1 200px">Title<input id="g-title" maxlength="100" value="${escA(g.title)}"></label>
        <label style="flex:0 1 110px">Order<input id="g-sort" type="number" step="1" value="${Number(g.sort) || 0}"></label></div>
        <label>Guide<textarea id="g-body" rows="20">${esc(g.body_md)}</textarea></label>
        <div class="row"><button class="btn primary" id="g-save">Save</button><button class="btn bad" id="g-del">Delete guide</button></div></details>` : ''}`;
    app.querySelector('#g-save')?.addEventListener('click', async (e) => {
      const b = e.currentTarget; b.disabled = true;
      try {
        await q(sb.from('sunday_guides').update({ title: app.querySelector('#g-title').value.trim() || g.title, icon: app.querySelector('#g-icon').value.trim() || null,
          sort: parseInt(app.querySelector('#g-sort').value, 10) || 0, body_md: app.querySelector('#g-body').value }).eq('id', g.id));
        toast('Saved'); renderGuide(g.id);
      } catch (err) { toast(errMsg(err), true); b.disabled = false; }
    });
    app.querySelector('#g-del')?.addEventListener('click', async () => {
      if (!(await askConfirm(`Delete “${g.title}”?`, { message: 'Everyone loses this guide. This can’t be undone.', ok: 'Delete', danger: true }))) return;
      try { await q(sb.from('sunday_guides').delete().eq('id', g.id)); location.hash = '#/sunguides'; } catch (err) { toast(errMsg(err), true); }
    });
  }

  // ---- Feedback: problems people report with the tab on the right edge (like TrendaRS).
  // Leads see every report with its picture and what led to it, mark it seen or fixed and can
  // reply; the sender gets an alert. Everyone else sees their own reports.
  const FB_STATUS = { new: ['New', 'planned'], seen: ['Seen', 'low'], done: ['Fixed', 'in'] };
  let fbFilter = 'open';
  async function renderFeedback() {
    const staff = isStaff();
    const rows = await q(sb.from('sunday_feedback').select('*').order('created_at', { ascending: false }).limit(200));
    const mine = rows.filter((r) => r.member_id === me().id);
    const list = staff ? rows.filter((r) => (fbFilter === 'open' ? r.status !== 'done' : fbFilter === 'done' ? r.status === 'done' : true)) : mine;
    const when = (iso) => new Date(iso).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    const clock = (ms) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' });
    const KIND = { click: 'Tapped', navigate: 'Went to', request: 'Request', error: 'Error', console: 'Error' };
    const details = (r) => {
      const c = r.context || {};
      const d = c.device || {};
      const trail = (c.breadcrumbs || []).slice(-15);
      return `<details class="sun-fb-more"><summary>What led to it</summary>
        <p><b>Page:</b> ${esc(r.page || c.url || '—')}</p>
        <p><b>Device:</b> ${esc([d.installed ? 'Installed app' : 'Browser', d.viewport, d.online === false ? 'offline' : ''].filter(Boolean).join(' · '))}<br><small class="muted">${esc(d.userAgent || '')}</small></p>
        ${trail.length ? `<ol class="sun-fb-trail">${trail.map((b) => `<li class="${b.kind === 'error' || b.kind === 'console' || (b.kind === 'request' && /failed| [45]\d\d /.test(b.text)) ? 'bad' : ''}"><small>${clock(b.at)}</small> ${esc(KIND[b.kind] || b.kind)}: ${esc(b.text)}</li>`).join('')}</ol>` : '<p class="muted">Nothing recorded.</p>'}
      </details>`;
    };
    const item = (r, actions) => `<li class="sun-fb ${r.status}">
        <div class="sun-fb-top">${staff ? badge(r.name) : ''}<span><b>${staff ? esc(r.name || 'Someone') : esc(when(r.created_at))}</b>
          ${staff ? `<small>${when(r.created_at)}</small>` : ''}</span>
          <span class="pill ${FB_STATUS[r.status][1]}">${FB_STATUS[r.status][0]}</span></div>
        <p class="sun-fb-body">${esc(r.body)}</p>
        ${r.expected ? `<p class="sun-fb-exp"><b>Expected:</b> ${esc(r.expected)}</p>` : ''}
        ${r.shot_path ? `<a class="sun-fb-shot" data-shot="${escA(r.shot_path)}" target="_blank" rel="noopener"><span class="muted">Loading picture…</span></a>` : ''}
        ${staff ? details(r) : ''}
        ${r.reply ? `<div class="sun-fb-reply"><small>${esc(r.replied_by || 'A lead')} replied · ${when(r.replied_at)}</small><p>${esc(r.reply)}</p></div>` : ''}
        ${actions && r.member_id !== me().id ? `<form class="sun-fb-act" data-fb="${r.id}"><textarea name="reply" rows="2" maxlength="2000" placeholder="Reply to ${escA((r.name || 'them').split(' ')[0])} (optional)"></textarea>
          <div class="row">${r.status === 'new' ? '<button class="btn small" data-st="seen">Mark seen</button>' : ''}
          ${r.status !== 'done' ? '<button class="btn small primary" data-st="done">Fixed</button>' : '<button class="btn small" data-st="seen">Open again</button>'}
          <button class="btn small" data-st="${r.status}" data-reply>Send reply</button></div></form>` : ''}
      </li>`;
    const count = (k) => rows.filter((r) => (k === 'open' ? r.status !== 'done' : r.status === 'done')).length;
    app.innerHTML = `${pageHead('Sunday team', '<span class="accent">Feedback</span>', 'Something not working? Tap “Report a problem” on the right edge of any screen. A sentence is enough: the app sends a picture of the screen and what you just did.')}
      <div class="card sun-fb-cta"><p>Found a problem or have an idea?</p><button class="btn primary" id="fb-report">Report a problem</button></div>
      ${staff ? `<div class="card"><div class="sun-fb-head"><h3>All reports</h3><div class="seg">${[['open', `Open (${count('open')})`], ['done', `Fixed (${count('done')})`], ['all', 'All']].map(([k, t]) => `<button type="button" class="${fbFilter === k ? 'on' : ''}" data-filter="${k}">${t}</button>`).join('')}</div></div>
          ${list.length ? `<ul class="sun-fbs">${list.map((r) => item(r, true)).join('')}</ul>` : '<p class="muted">Nothing here.</p>'}</div>` : ''}
      ${!staff || mine.length ? `<div class="card"><h3>${staff ? 'What you reported' : 'Your reports'}</h3>${mine.length ? `<ul class="sun-fbs">${mine.map((r) => item(r, false)).join('')}</ul>` : '<p class="muted">Nothing reported yet.</p>'}</div>` : ''}`;
    app.querySelector('#fb-report').addEventListener('click', () => window.dispatchEvent(new Event('report-problem')));
    // Pictures live in a private folder: open them with a link that works for an hour.
    app.querySelectorAll('[data-shot]').forEach(async (a) => {
      try {
        const { data, error } = await sb.storage.from('sunday-reports').createSignedUrl(a.dataset.shot, 3600);
        if (error || !data?.signedUrl) throw error;
        a.href = data.signedUrl;
        a.innerHTML = `<img src="${escA(data.signedUrl)}" alt="The screen when it was reported" loading="lazy">`;
      } catch { a.innerHTML = '<span class="muted">Picture attached (open the website to see it).</span>'; a.removeAttribute('target'); }
    });
    app.querySelectorAll('[data-filter]').forEach((b) => b.addEventListener('click', () => { fbFilter = b.dataset.filter; renderFeedback(); }));
    app.querySelectorAll('.sun-fb-act').forEach((form) => form.querySelectorAll('[data-st]').forEach((b) => b.addEventListener('click', async (e) => {
      e.preventDefault();
      const reply = form.reply.value.trim();
      if (b.hasAttribute('data-reply') && !reply) { form.reply.focus(); return; }
      b.disabled = true;
      try {
        await rpc('sunday_feedback_answer', { p_id: Number(form.dataset.fb), p_status: b.dataset.st, p_reply: reply || null });
        toast(b.dataset.st === 'done' ? 'Marked fixed. They’ll get an alert.' : reply ? 'Reply sent' : 'Saved'); renderFeedback();
      } catch (err) { toast(errMsg(err), true); b.disabled = false; }
    })));
  }

  return { renderHome, renderChat, renderSchedule, renderTasks, renderMessages, renderHistory, renderGuides, renderFeedback };
}
