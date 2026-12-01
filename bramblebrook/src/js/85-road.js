/* ---------- the Long Road (Jarldoms' guided goals) ----------
   After the prologue, one goal at a time walks you through the fighting half of the game: the army, the training
   yard, villages and bosses, gear, farmhands and wars. Each goal has a button that takes you there and a reward
   (coins that grow with your farm, and goods for the army); each chapter ends in a title you can wear on your
   profile. Everything is checked against the farm itself, so the server replays a claim like any other move.
   Goals that need signing in can be skipped by anyone who plays offline, for no reward. Content: road.json. */
const ROAD = () => (C.road && C.road.chapters) || [];
let roadList = null;
const roadGoals = () => roadList || (roadList = ROAD().flatMap((ch, ci) => ch.goals.map((g, gi) => Object.assign({ ci, gi }, g))));
const roadRec = () => { if (!state.road) state.road = { i: 0, titles: [], title: '' }; return state.road; };
const roadAt = () => (state.road ? state.road.i : 0);
const roadGoal = () => roadGoals()[roadAt()] || null;
const roadTitle = () => (state.road && state.road.title) || '';
// a title's bonus, worn (road.json: each chapter's "perk", and "titlePerks" for titles from elsewhere, like Moonbreaker)
const titlePerk = t => { if (!t || !C.road) return null; const ch = (C.road.chapters || []).find(c => c.title === t); return (ch && ch.perk) || (C.road.titlePerks || {})[t] || null; };
function titleFx(key) { const p = titlePerk(roadTitle()); return p && p.k === key ? +p.v || 0 : 0; }
// how far along a goal is: [have, need]
function roadProgress(g) {
  const need = g.n || 1, lands = armyLands();
  const v = (() => {
    switch (g.k) {
      case 'army': return state.army ? 1 : 0;
      case 'built': return lands.filter(Boolean).length;
      case 'fed': return (state.army && state.army.fed) || 0;
      case 'crew': return state.army ? armyCalc().men : 0;
      case 'lands': return lands.length;
      case 'class': return myClass() ? 1 : 0;
      case 'fightwin': return Object.values((state.combat && state.combat.wins) || {}).reduce((s, n) => s + (+n || 0), 0);
      case 'kind': return lands.some(sp => sp && sp.b === g.b) ? 1 : 0;
      case 'tier': return lands.reduce((m, sp) => Math.max(m, sp ? sp.t : 0), 0);
      case 'power': return armyPower();
      case 'village': return state.vperks ? 1 : 0;
      case 'boss': return state.seen.boss_rune ? 1 : 0;
      case 'gear': return gearWorn().length;
      case 'hire': return (state.stats && state.stats.hired) || 0;
      case 'warwin': return (state.stats && state.stats.warwins) || 0;
      case 'enchant': return Object.values(state.gearLv || {}).some(n => n > 0) ? 1 : 0;
      case 'granaries': return lands.filter(sp => sp && sp.b === 'granary').length;
      case 'combat': return classLevel((state.combat && state.combat.xp) || 0).lvl;
      default: return 0;
    }
  })();
  return [Math.min(v, need), need];
}
const roadDone = g => { const [a, b] = roadProgress(g); return a >= b; };
const roadCoins = g => Math.round(((g.give && g.give.coins) || 0) * rewardScale());
const roadGiveText = g => [roadCoins(g) ? `${fmtN(roadCoins(g))} coins` : ''].concat(Object.entries((g.give && g.give.items) || {}).map(([id, n]) => `${n} ${itemName(id)}`)).filter(Boolean).join(', ');
// move on a goal: the chapter's title when it was the last one
function roadAdvance(g) {
  const r = roadRec(), ch = ROAD()[g.ci];
  r.i++;
  if (g.gi === ch.goals.length - 1 && !r.titles.includes(ch.title)) {
    r.titles.push(ch.title); r.title = ch.title;
    const pk = titlePerk(ch.title);
    toast(`"${ch.title}": ${ch.n} is behind you. Wear it for ${pk ? pk.say.charAt(0).toLowerCase() + pk.say.slice(1) : 'all to see'}.`, 'lvl', 5500);
  }
}
function roadClaim() {
  const g = roadGoal();
  if (!g || !roadDone(g)) return false;
  const got = applyGive({ coins: roadCoins(g), items: (g.give && g.give.items) || null });
  toast(`Long Road: ${g.t}. ${got.join(', ')}`, 'lvl', 4000);
  roadAdvance(g);
  return true;
}
function roadSkip() {
  const g = roadGoal();
  if (!g || !g.online || roadDone(g)) return false;
  roadAdvance(g);
  return true;
}
function roadWear(i) {
  const r = state.road;
  if (!r || !(i >= -1 && i < r.titles.length)) return false;
  r.title = i < 0 ? '' : r.titles[i];
  return true;
}

/* a goal whose place hasn't opened yet says when it will, instead of offering a button to a closed door */
const ROAD_GATES = { inn: 'town:inn', yard: 'town:inn', war: 'town:war', hands: 'town:hands', village: 'town:village', boss: 'town:village', army: 'town:army' };
function roadWaits(g) {
  const key = g.go && g.go[0] === 'town' ? ROAD_GATES[g.go[1]] : null;
  if (!key || featureOn(key)) return '';
  if (key === 'town:inn') return dayNumber() < 5 ? `The inn opens on day 5 (it's day ${dayNumber()}). Your army can keep growing meanwhile.` : 'The inn opens once there\'s an adventure to take on. Keep exploring.';
  if (key === 'town:war') return 'Village wars open on day 3, or as soon as you live in a village.';
  if (key === 'town:hands') return 'Farmhands open on day 4.';
  if (key === 'town:army') return 'Your army opens on day 2.';
  return '';
}
/* the Home banner: the goal you're on, a way there, and the reward */
function roadBanner() {
  if (!featureOn('road')) return '';
  const g = roadGoal();
  if (!g) return '';
  const ch = ROAD()[g.ci], [a, b] = roadProgress(g), done = a >= b;
  return `<div class="road-card${done ? ' done' : ''}"><span class="label">The Long Road · ${esc(ch.n)} · ${roadAt() + 1}/${roadGoals().length}</span>
    <b>${esc(g.t)}</b>${b > 1 ? `<div class="row" style="gap:10px"><span class="num" style="font-size:13px">${g.k === 'power' ? `${fmtShort(might(a))}/${fmtShort(might(b))}` : `${fmtN(a)}/${fmtN(b)}`}</span><span style="flex:1">${progressBar(a, b)}</span></div>` : ''}
    <div class="rw-row">${roadCoins(g) ? `<span class="rw"><span class="coin"></span><b>${fmtShort(roadCoins(g))}</b></span>` : ''}${Object.entries((g.give && g.give.items) || {}).map(([id, n]) => `<span class="rw">${pic(id, 18)}<b>${fmtShort(n)}</b></span>`).join('')}${g.gi === ch.goals.length - 1 ? `<span class="rw">🏅 <b>${esc(ch.title)}</b></span>` : ''}</div>
    ${!done && roadWaits(g) ? `<small class="road-wait">${esc(roadWaits(g))}</small>` : ''}
    <div class="row">${done ? '<button class="btn small sun" data-act="road-claim">Claim it</button>'
      : `${roadWaits(g) ? '' : `<button class="btn small" data-act="go" data-tab="${g.go[0]}" data-sub="${g.go[1] || ''}">Go there</button>`}${g.online && !socialOn() ? '<button class="btn small ghost" data-act="road-skip">Skip (needs signing in)</button>' : ''}`}</div></div>`;
}
/* Profile: the road so far and the titles you've earned */
function roadCard() {
  if (!featureOn('road')) return '';
  const r = state.road || { i: 0, titles: [], title: '' }, at = roadAt();
  const chs = ROAD().map((ch, ci) => {
    const from = roadGoals().findIndex(g => g.ci === ci), n = ch.goals.length, did = Math.max(0, Math.min(n, at - from));
    return `<div class="road-ch${did >= n ? ' done' : did ? ' now' : ''}"><span>${did >= n ? '✓' : `${did}/${n}`}</span><b>${esc(ch.n)}</b><small>${esc(ch.title)}</small></div>`;
  }).join('');
  const titles = r.titles.length ? `<div class="title-picks">${r.titles.map((t, i) => { const pk = titlePerk(t); return `<button class="title-pick${r.title === t ? ' on' : ''}" data-act="road-title" data-i="${i}"><b>🏅 ${esc(t)}</b>${pk ? `<small>${esc(pk.say)}</small>` : ''}</button>`; }).join('')}
    ${r.title ? '<button class="title-pick" data-act="road-title" data-i="-1"><b>No title</b><small>No bonus</small></button>' : ''}</div>` : '';
  return `<div class="card"><div class="row between"><h2>The Long Road</h2><span class="chip plain">${Math.min(at, roadGoals().length)}/${roadGoals().length}</span></div>
    <p class="sub">${at >= roadGoals().length ? 'You walked it to the end.' : '🏅 Every chapter ends in a title, and each one gives a bonus while you wear it.'}${r.title ? ` You're wearing "${esc(r.title)}"${titlePerk(r.title) ? `: ${esc(titlePerk(r.title).say.charAt(0).toLowerCase() + titlePerk(r.title).say.slice(1))}` : ''}.` : ''}</p>
    <div class="road-chs">${chs}</div>${titles}</div>`;
}
