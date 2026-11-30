/* ---------- hunts: the calendar of fights (Jarldoms' daily, weekly and monthly skirmishes) ----------
   Every day one of the training-yard fights you can take is featured: its first win that day pays its coins
   again and Battle Runes. Every week has a named hunt (twelve in turn) and every month its own (one per month of
   the year, The Long Dark in January to Eve of the Red Moon in December). Hunts grow with your battle level so
   they stay a fair fight, and each pays once a week or once a month. The day, week and month are the farm's own
   (dayKey, so the server's replay agrees). Content: hunts.json; foes live with the others in foes.json. */
const HUNTS = () => C.hunts || null;
const huntList = () => (HUNTS() ? HUNTS().weekly.concat(HUNTS().monthly) : []);
const fightById = id => FIGHTS().find(f => f.id === id) || huntList().find(f => f.id === id) || null;
// the farm's day as a number, and the week (from Monday) and month it falls in
function farmDayNo(t = now()) { const [y, m, d] = dayKey(t).split('-').map(Number); return Math.floor(Date.UTC(y, m - 1, d) / 86400000); }
const farmWeekNo = (t = now()) => Math.floor((farmDayNo(t) + 3) / 7);
const farmMonth = (t = now()) => +dayKey(t).slice(5, 7) - 1;
const farmMonthKey = (t = now()) => dayKey(t).slice(0, 7);
const huntsRec = () => { if (!state.hunts) state.hunts = { day: '', week: -1, month: '', won: 0, trophies: {} }; return state.hunts; };
const dailyFight = () => { const open = FIGHTS().filter(fightUnlocked); return open.length ? open[farmDayNo() % open.length] : null; };
const weeklyHunt = () => (HUNTS() ? HUNTS().weekly[farmWeekNo() % HUNTS().weekly.length] : null);
const monthlyHunt = () => (HUNTS() ? HUNTS().monthly[farmMonth() % HUNTS().monthly.length] : null);
const dailyDone = () => (state.hunts || {}).day === dayKey();
const weeklyDone = () => (state.hunts || {}).week === farmWeekNo();
const monthlyDone = () => (state.hunts || {}).month === farmMonthKey();
// a hunt can be fought only in its own week or month, once
function huntOpen(f) {
  if (!f || !f.scaled) return true;
  if (!fightUnlocked(f)) return false;
  if (f === weeklyHunt()) return !weeklyDone();
  if (f === monthlyHunt()) return !monthlyDone();
  return false;
}
// a hunt's foes grow with your battle level; a hunt with fearsome foes (a wyrm, a golem) is tamed to a fair fight
// for you and two friends ("tame" in hunts.json, a share of their hit points)
function scaleFoe(u, lvl, tame) {
  const S = HUNTS().scale, k = Math.max(0, lvl - 1);
  u.hp = u.max = Math.max(1, Math.round(u.hp * (1 + S.hp * k) * (tame || 1)));
  if (tame && u.regen) u.regen = Math.max(1, Math.round(u.regen * tame * 2));   // a tamed foe mends slower too
  u.hit += Math.floor(k / S.hitPer);
  u.dmg += Math.floor(k / S.dmgPer);
  u.xp = Math.round(u.xp * (1 + S.xp * k));
}
const huntGive = f => (f === monthlyHunt() ? HUNTS().monthlyGive : HUNTS().weeklyGive);
const huntCoins = f => Math.round(huntGive(f).coins * rewardScale());
// after a won fight (endFight): the day's bonus, or a hunt's reward
function huntWon(f, rewards) {
  if (!HUNTS()) return;
  const h = huntsRec();
  if (f.scaled) {
    const weekly = f === weeklyHunt() && !weeklyDone(), monthly = f === monthlyHunt() && !monthlyDone();
    if (!weekly && !monthly) return;
    if (weekly) h.week = farmWeekNo(); else h.month = farmMonthKey();
    h.won = (h.won || 0) + 1;
    h.trophies[f.id] = (h.trophies[f.id] || 0) + 1;
    rewards.push(...applyGive({ coins: huntCoins(f), items: huntGive(f).items }));
    rewards.push(`${weekly ? "This week's" : "This month's"} hunt is done`);
    return;
  }
  const d = dailyFight();
  if (d && d.id === f.id && !dailyDone()) {
    h.day = dayKey();
    const bonus = Math.round(f.coins * rewardScale() * (eventOn('hunt') ? 2 : 1)), runes = HUNTS().daily.runes * (eventOn('hunt') ? 2 : 1);
    rewards.push(...applyGive({ coins: bonus, items: { boss_rune: runes } }));
    rewards.push(`Today's featured fight${eventOn('hunt') ? ' (Blood Moon Hunt: double)' : ''}`);
  }
}

/* the inn: today's, this week's and this month's fights */
const untilText = ms => { const h = Math.max(0, ms) / 3600e3; return h >= 48 ? `${Math.floor(h / 24)} days` : h >= 1 ? `${Math.floor(h)}h` : `${Math.max(1, Math.round(h * 60))}m`; };
function huntsHTML() {
  if (!HUNTS() || !myClass()) return '';
  const t = now(), dayEnd = dayStart(t) + 86400000;
  const weekEnd = dayEnd + ((6 - ((farmDayNo(t) + 3) % 7)) * 86400000);
  const [y, m] = farmMonthKey(t).split('-').map(Number), monthEnd = dayStart(t) + (Date.UTC(y, m, 1) / 86400000 - farmDayNo(t)) * 86400000;
  const row = (label, f, done, ends, reward) => {
    if (!f) return '';
    const open = fightUnlocked(f);
    return `<div class="card adv hunt${f.boss || f.scaled ? ' boss' : ''}"><div><span class="label">${label} · ${done ? 'done' : `ends in ${untilText(ends - t)}`}</span><b>${esc(f.n)}</b>${open && !done ? cardOdds(f) : ''}
      <p class="sub">${f.foes.map(x => FOES()[x].i).join(' ')}${f.scaled ? ` · grows with your level` : ''} · ${esc(reward)}</p></div>
      <button class="btn small${!done && open ? ' sun' : ''}" data-act="fight" data-id="${f.id}" ${done || !open ? 'disabled' : ''}>${done ? 'Done' : open ? 'Fight' : `Level ${f.lvl}`}</button>
      <p class="sub" style="grid-column:1/-1">${esc(f.blurb)}</p></div>`;
  };
  const d = dailyFight(), w = weeklyHunt(), mo = monthlyHunt();
  const runes = HUNTS().daily.runes * (eventOn('hunt') ? 2 : 1);
  return `<div class="label">Hunts</div>
    ${d ? row("Today's featured fight", d, dailyDone(), dayEnd, `first win today pays its coins again and ${runes} 🔷`) : ''}
    ${row("This week's hunt", w, weeklyDone(), weekEnd, `${fmtN(huntCoins(w))} coins, ${Object.entries(HUNTS().weeklyGive.items).map(([id, n]) => `${n} ${itemName(id)}`).join(', ')}`)}
    ${row("This month's hunt", mo, monthlyDone(), monthEnd, `${fmtN(huntCoins(mo))} coins, ${Object.entries(HUNTS().monthlyGive.items).map(([id, n]) => `${n} ${itemName(id)}`).join(', ')}`)}`;
}
// Home tile
function huntsReady() {
  if (!HUNTS() || !myClass()) return 0;
  const d = dailyFight(), w = weeklyHunt(), m = monthlyHunt();
  return (d && !dailyDone() ? 1 : 0) + (w && fightUnlocked(w) && !weeklyDone() ? 1 : 0) + (m && fightUnlocked(m) && !monthlyDone() ? 1 : 0);
}
const huntsLine = () => {
  if (!myClass()) return 'Choose a class at the inn to hunt';
  const n = huntsReady(), w = weeklyHunt();
  return n ? `${n} waiting · ${w ? esc(w.n) : ''}` : 'Done for now · new ones daily, weekly and monthly';
};
