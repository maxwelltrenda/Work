// Team days (Facilities app, Work → Team days): a dated checklist for a whole-team day, like the Jan 2 clean day.
//   #/teamdays       every team day, with progress
//   #/teamdays/<id>  the checklist: areas with their people, big rows to tap off, live progress
// Leads (admin / Facilities admin) build the list, assign people to an area and remove items.
// Anyone on the Facilities team checks items off (team_day_tick, 0102).

export function teamDayPages(ctx) {
  const { sb, q, rpc, esc, toast, errMsg, askConfirm, askText, pageHead, me, isLead } = ctx;
  const app = document.getElementById('app');
  let poll = null;
  window.addEventListener('hashchange', () => { clearInterval(poll); poll = null; });

  const todayISO = () => new Date().toLocaleDateString('en-CA');
  const dayLabel = (d) => new Date(`${d}T12:00:00`).toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
  const first = (n) => String(n || '').split(' ')[0];
  const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
  const bar = (done, total) => `<div class="td-bar" role="progressbar" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${done}"><span style="width:${pct(done, total)}%"></span></div>`;

  // ---- All team days ----
  async function renderList() {
    clearInterval(poll);
    const [days, items] = await Promise.all([
      q(sb.from('team_days').select('*').order('day', { ascending: false })),
      q(sb.from('team_day_items').select('team_day_id, done_at')),
    ]);
    const today = todayISO();
    const card = (d) => {
      const its = items.filter((i) => i.team_day_id === d.id); const done = its.filter((i) => i.done_at).length;
      return `<a class="card td-day ${d.day === today ? 'today' : ''}" href="#/teamdays/${d.id}"><div class="eyebrow">${d.day === today ? 'Today' : dayLabel(d.day)}</div>
        <b>${esc(d.title)}</b>${bar(done, its.length)}<small class="muted">${done} of ${its.length} done</small></a>`;
    };
    const up = days.filter((d) => d.day >= today).reverse(); const past = days.filter((d) => d.day < today);
    app.innerHTML = `${pageHead('Work', 'Team <span class="accent">days</span>', 'Whole-team days, like a clean day. Everyone checks off the same list.')}
      ${isLead() ? '<p><button type="button" class="btn primary" id="td-new">+ New team day</button></p>' : ''}
      ${up.length ? `<div class="td-days">${up.map(card).join('')}</div>` : '<div class="card"><p class="muted">No team days coming up.</p></div>'}
      ${past.length ? `<h3 class="td-past-h">Past</h3><div class="td-days">${past.map(card).join('')}</div>` : ''}`;
    app.querySelector('#td-new')?.addEventListener('click', newDay);
  }

  async function newDay() {
    const title = (await askText('New team day', { placeholder: 'Like “Spring clean day”', required: true, ok: 'Next' }))?.trim();
    if (!title) return;
    const day = (await askText('What date?', { placeholder: 'YYYY-MM-DD', value: todayISO(), required: true, ok: 'Add' }))?.trim();
    if (!day) return;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(day))) return toast('Use a date like 2027-03-06', true);
    try {
      const [row] = await q(sb.from('team_days').insert({ title: title.slice(0, 120), day }).select('id'));
      location.hash = `#/teamdays/${row.id}`;
    } catch (e) { toast(errMsg(e), true); }
  }

  // ---- One team day ----
  let filter = 'all';
  async function renderDay(id) {
    clearInterval(poll);
    const [[d], items, team] = await Promise.all([
      q(sb.from('team_days').select('*').eq('id', id)),
      q(sb.from('team_day_items').select('*').eq('team_day_id', id).order('sort').order('id')),
      q(sb.from('team_members').select('id, name, role, active').eq('active', true)),
    ]);
    if (!d) { app.innerHTML = `${pageHead('Work', 'Not found')}<div class="card"><p class="muted">That team day is gone. <a href="#/teamdays">All team days</a></p></div>`; return; }
    const staff = team.filter((m) => ['admin', 'fac_admin', 'member', 'maintenance', 'custodian'].includes(m.role)).sort((a, b) => a.name.localeCompare(b.name));
    const nameOf = (mid) => team.find((m) => m.id === mid)?.name || '';
    const lead = isLead();
    const mineAny = items.some((i) => (i.assignees || []).includes(me().id));
    if (filter === 'mine' && !mineAny) filter = 'all';
    const shown = filter === 'mine' ? items.filter((i) => (i.assignees || []).includes(me().id)) : filter === 'left' ? items.filter((i) => !i.done_at) : items;
    const areas = [...new Set(shown.map((i) => i.area || 'Other'))];
    const done = items.filter((i) => i.done_at).length;
    const areaBlock = (a) => {
      const its = shown.filter((i) => (i.area || 'Other') === a);
      const all = items.filter((i) => (i.area || 'Other') === a);
      const ad = all.filter((i) => i.done_at).length;
      const people = [...new Set(all.flatMap((i) => i.assignees || []))];
      const [name, ...rest] = a.split(' | ');
      return `<section class="card td-area ${ad === all.length ? 'all-done' : ''}">
        <div class="td-area-head"><div><h3>${esc(name)}</h3>${rest.length ? `<small class="muted">${esc(rest.join(' | '))}</small>` : ''}</div>
          <span class="td-count">${ad}/${all.length}</span></div>
        ${people.length ? `<p class="td-people">${people.map((p) => `<span class="pill ${p === me().id ? 'in' : 'planned'}">${esc(p === me().id ? 'You' : first(nameOf(p)))}</span>`).join('')}</p>` : ''}
        ${lead ? `<label class="td-assign">Who’s on this area <select data-native data-area-assign="${esc(a)}"><option value="">Add or remove someone…</option>${staff.map((m) => `<option value="${m.id}">${people.includes(m.id) ? '✓ ' : ''}${esc(m.name)}</option>`).join('')}</select></label>` : ''}
        <ul class="td-items">${its.map((i) => `<li class="${i.done_at ? 'done' : ''}"><button type="button" class="td-row" data-td="${i.id}" data-done="${i.done_at ? 1 : 0}" aria-pressed="${!!i.done_at}">
            <span class="td-box" aria-hidden="true"></span><span class="td-txt">${esc(i.body)}${i.done_at ? `<small>✓ ${esc(first(i.done_by))} · ${new Date(i.done_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</small>` : ''}</span></button>
            ${lead ? `<button type="button" class="btn small bad td-del" data-td-del="${i.id}" aria-label="Remove ${esc(i.body)}" title="Remove">✕</button>` : ''}</li>`).join('')}</ul></section>`;
    };
    const seg = (k, t) => `<button type="button" data-f="${k}" class="${filter === k ? 'on' : ''}">${t}</button>`;
    app.innerHTML = `<p><a href="#/teamdays">← Team days</a></p>
      ${pageHead(d.day === todayISO() ? 'Today' : dayLabel(d.day), esc(d.title))}
      <div class="card td-top">${bar(done, items.length)}<p><b>${done} of ${items.length} done</b> <span class="muted">· ${pct(done, items.length)}%</span></p>
        ${d.notes ? `<p class="muted td-notes">${esc(d.notes)}</p>` : ''}
        <div class="seg td-filter">${seg('all', 'Everything')}${mineAny ? seg('mine', 'Mine') : ''}${seg('left', 'Still to do')}</div></div>
      ${areas.map(areaBlock).join('') || '<div class="card"><p class="muted">Nothing here.</p></div>'}
      ${lead ? `<form class="card" id="td-add"><h3>Add to the list</h3>
        <p class="muted">One per line. A line ending in “:” starts a new area, like <i>Sanctuary | Marah:</i></p>
        <textarea name="lines" rows="5" maxlength="20000" placeholder="Sanctuary | Marah:&#10;Dust wooden rails&#10;Vacuum under the stairs"></textarea>
        <div class="row"><button class="btn primary">Add</button><button type="button" class="btn bad" id="td-delday">Delete this team day</button></div></form>` : ''}`;

    app.querySelectorAll('[data-f]').forEach((b) => b.addEventListener('click', () => { filter = b.dataset.f; renderDay(id); }));
    app.querySelectorAll('[data-td]').forEach((b) => b.addEventListener('click', async () => {
      const on = b.dataset.done !== '1';
      b.disabled = true; b.closest('li').classList.toggle('done', on);
      try { await rpc('team_day_tick', { p_id: Number(b.dataset.td), p_done: on }); } catch (e) { toast(errMsg(e), true); }
      renderDay(id);
    }));
    app.querySelectorAll('[data-area-assign]').forEach((s) => s.addEventListener('change', async () => {
      const mid = s.value; if (!mid) return;
      const a = s.dataset.areaAssign;
      const its = items.filter((i) => (i.area || 'Other') === a);
      const has = its.some((i) => (i.assignees || []).includes(mid));
      try {
        for (const i of its) {
          const next = has ? (i.assignees || []).filter((x) => x !== mid) : [...new Set([...(i.assignees || []), mid])];
          await q(sb.from('team_day_items').update({ assignees: next }).eq('id', i.id));
        }
        toast(has ? `${first(nameOf(mid))} taken off` : `${first(nameOf(mid))} added`);
      } catch (e) { toast(errMsg(e), true); }
      renderDay(id);
    }));
    app.querySelectorAll('[data-td-del]').forEach((b) => b.addEventListener('click', async () => {
      if (!(await askConfirm('Remove this from the list?', { ok: 'Remove', danger: true }))) return;
      try { await q(sb.from('team_day_items').delete().eq('id', b.dataset.tdDel)); renderDay(id); } catch (e) { toast(errMsg(e), true); }
    }));
    const f = app.querySelector('#td-add');
    f?.addEventListener('submit', async (e) => {
      e.preventDefault();
      let area = items.at(-1)?.area || null; let sort = items.at(-1)?.sort || 0;
      const rows = [];
      for (const raw of f.lines.value.split('\n')) {
        const line = raw.replace(/^\s*[-•*]\s*/, '').trim(); if (!line) continue;
        if (/:$/.test(line)) { area = line.slice(0, -1).trim().slice(0, 120) || null; continue; }
        sort += 10; rows.push({ team_day_id: id, area, body: line.slice(0, 500), sort });
      }
      if (!rows.length) return;
      try { await q(sb.from('team_day_items').insert(rows)); toast(`${rows.length} added`); renderDay(id); } catch (err) { toast(errMsg(err), true); }
    });
    app.querySelector('#td-delday')?.addEventListener('click', async () => {
      if (!(await askConfirm(`Delete “${d.title}”?`, { message: 'The whole list goes away.', ok: 'Delete', danger: true }))) return;
      try { await q(sb.from('team_days').delete().eq('id', id)); location.hash = '#/teamdays'; } catch (err) { toast(errMsg(err), true); }
    });

    // Live: see what others check off (skip while someone is typing or picking).
    const stamp = JSON.stringify(items.map((i) => [i.id, i.done_at, i.assignees]));
    poll = setInterval(async () => {
      if (document.hidden || document.querySelector('.modal-back') || ['TEXTAREA', 'SELECT', 'INPUT'].includes(document.activeElement?.tagName)) return;
      const now = await q(sb.from('team_day_items').select('id, done_at, assignees').eq('team_day_id', id).order('sort').order('id')).catch(() => null);
      if (now && JSON.stringify(now.map((i) => [i.id, i.done_at, i.assignees])) !== stamp) { const y = scrollY; await renderDay(id); scrollTo(0, y); }
    }, 15000);
  }

  // My day: a banner for a team day today (or coming up this week).
  async function banner() {
    const today = todayISO();
    const week = new Date(Date.now() + 7 * 86400000).toLocaleDateString('en-CA');
    const days = await q(sb.from('team_days').select('id, day, title').gte('day', today).lte('day', week).order('day')).catch(() => []);
    if (!days.length) return '';
    const items = await q(sb.from('team_day_items').select('team_day_id, done_at, assignees, area').in('team_day_id', days.map((x) => x.id))).catch(() => []);
    return days.map((d) => {
      const its = items.filter((i) => i.team_day_id === d.id); const dn = its.filter((i) => i.done_at).length;
      const mine = [...new Set(its.filter((i) => (i.assignees || []).includes(me().id)).map((i) => (i.area || '').split(' | ')[0]))].filter(Boolean);
      return `<a class="card td-banner ${d.day === today ? 'today' : ''}" href="#/teamdays/${d.id}"><div class="eyebrow">${d.day === today ? 'Today is a team day' : `Coming up · ${dayLabel(d.day)}`}</div>
        <b>${esc(d.title)}</b>${d.day === today ? `${bar(dn, its.length)}<small>${dn} of ${its.length} done</small>` : `<small>${its.length} things on the list</small>`}
        ${mine.length ? `<small>Your area: <b>${esc(mine.join(', '))}</b></small>` : ''}<span class="td-open">Open the list →</span></a>`;
    }).join('');
  }

  return { renderList, renderDay, banner };
}
