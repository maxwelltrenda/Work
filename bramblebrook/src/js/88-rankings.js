/* ---------- rankings: the strongest armies, the richest farms and the mightiest villages (supabase/rankings.sql) ----------
   The server ranks everyone from its own copy of every farm. Army power comes rounded to three figures and is never
   split into attack, defence, spying and watch: what another army is made of is for your scouts to find out. A player
   on the board opens their profile; your own place is shown even when you're outside the top 50. */
const rk = { kind: 'army', data: {}, at: {}, loading: '' };
const RANK_KINDS = {
  army: { n: 'Armies', what: 'army power', i: '⚔️', blurb: 'Every land, building and crew counts. Shown rounded: scout an army to see what it\'s made of.' },
  farm: { n: 'Farms', what: 'farm value', i: '🌾', blurb: 'What a farm is worth: coins, land, buildings, animals and everything in the barn.' },
  village: { n: 'Villages', what: 'combined army power', i: '🏰', blurb: 'The armies of every neighbour added together.' },
};
async function loadRankings(kind, force) {
  if (!socialOn() || rk.loading === kind || (!force && rk.data[kind] && Date.now() - (rk.at[kind] || 0) < 60000)) return;
  rk.loading = kind;
  try { rk.data[kind] = await rpc('rankings', { p_kind: kind }); rk.at[kind] = Date.now(); } catch (e) { rk.data[kind] = rk.data[kind] || { err: (e && e.message) || 'Could not load the rankings.' }; }
  rk.loading = '';
  if (sheetIs('rankings')) rankingsSheet(kind);
}
const sheetIs = id => { const s = document.querySelector('.sheet [data-sheet]'); return !!s && s.dataset.sheet === id; };
function rankingsSheet(kind) {
  if (kind && RANK_KINDS[kind]) rk.kind = kind;
  const K = RANK_KINDS[rk.kind], B = rk.data[rk.kind];
  const tabs = Object.entries(RANK_KINDS).map(([id, k]) => `<button class="chip${id === rk.kind ? ' on' : ''}" data-act="rankings" data-id="${id}">${k.i} ${k.n}</button>`).join('');
  let body;
  if (!socialOn()) body = '<p class="sub">Rankings are online: sign in to see where you stand.</p>';
  else if (!B) { body = '<p class="sub">Asking around the valley…</p>'; loadRankings(rk.kind); }
  else if (B.err) body = `<p class="sub" style="color:var(--berry)">${esc(B.err)}</p>`;
  else {
    const row = t => {
      const who = rk.kind === 'village' ? `${esc(t.crest || '')} ${esc(t.name)} <small class="muted">· ${plural(t.members, 'neighbour')}</small>` : esc(t.name);
      const open = rk.kind === 'village' ? '' : ` data-act="online-profile" data-id="${esc(t.id)}"`;
      return `<li class="rank-row${t.me ? ' me' : ''}"${open}><span class="rank-place">${t.place}</span><span class="rank-who">${who}${t.me ? ` <small class="muted">(${rk.kind === 'village' ? 'yours' : 'you'})</small>` : ''}</span><b class="num">${rk.kind === 'farm' ? fmtN(t.v) : fmtShort(might(t.v))}</b></li>`;
    };
    const mine = B.mine ? `<p class="rank-mine">${rk.kind === 'village' ? 'Your village is' : "You're"} <b>${ordinal(B.mine.place)}</b> of ${fmtN(B.mine.of)} with ${rk.kind === 'farm' ? fmtN(B.mine.v) : fmtShort(might(B.mine.v))} ${esc(K.what)}.</p>`
      : `<p class="sub">${rk.kind === 'army' ? 'Claim a land and raise a war building to join this board.' : rk.kind === 'village' ? 'Move into a village to see it here.' : 'Your farm joins this board once it has saved online.'}</p>`;
    body = `${mine}${B.top && B.top.length ? `<ol class="rank-list">${B.top.map(row).join('')}</ol>` : '<p class="sub">Nobody here yet. Be the first.</p>'}`;
  }
  openSheet(`<div data-sheet="rankings"></div><h2>Rankings</h2><div class="row">${tabs}</div><p class="sub">${esc(K.blurb)}</p>${body}
    <div class="sheet-btns"><button class="btn small ghost" data-act="sheet-close">Close</button></div>`);
}
const rankingsButton = (kind, label = 'Rankings') => (socialOn() ? `<button class="btn small ghost" data-act="rankings" data-id="${kind}">🏆 ${label}</button>` : '');
