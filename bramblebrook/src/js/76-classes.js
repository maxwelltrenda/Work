/* ---------- classes: D&D-style characters for battles ----------
   A class sets your ability scores, hit points, armour, weapon and moves. Class levels come from battle
   experience only, never from farming, so fights stay fair when they go online. */
const abilityMod = s => Math.floor((s - 10) / 2);
const signed = n => (n >= 0 ? '+' : '') + n;
const clsDef = id => (id && I.cls[id]) || null;
function classLevel(xp) {
  const L = C.classes.levels;
  let l = 1, spent = 0;
  while (l < L.cap) {
    const step = Math.round(L.xpBase * Math.pow(l, L.xpExp));
    if ((xp || 0) < spent + step) return { lvl: l, into: (xp || 0) - spent, need: step };
    spent += step; l++;
  }
  return { lvl: L.cap, into: 0, need: 0 };
}
const profBonus = lvl => 2 + Math.floor((lvl - 1) / 4);
/* Races, as in D&D: each adds to a couple of ability scores (humans a little to all six). */
const RACES = () => (C.classes && C.classes.races) || [];
// the new people, races and the builder go live together, when their art is all drawn (classes.json peopleLive)
const peopleLive = () => !!(C.classes && C.classes.peopleLive);
const raceDef = id => RACES().find(r => r.id === id) || RACES()[0] || null;
const myRace = () => raceDef(state.race || 'human');
const raceOfLook = face => (RACES().find(r => (r.looks || []).includes(face)) || {}).id || 'human';
function scoresAt(c, lvl, bonus) {
  const s = Object.assign({}, c.scores);
  for (const [k, v] of Object.entries(bonus || {})) if (s[k] != null) s[k] = Math.min(20, s[k] + v);
  for (const at of C.classes.levels.scoreUpAt || []) if (lvl >= at) s[c.primary] = Math.min(20, s[c.primary] + 2);
  return s;
}
function maxHpOf(c, lvl, s) { const con = abilityMod(s.con); return Math.max(1, c.hitDie + con + (lvl - 1) * (Math.floor(c.hitDie / 2) + 1 + con)); }

/* One stat block for anyone who fights: you, a villager friend, or (later) a snapshot sent to the server. */
function statBlock(clsId, lvl, extra = {}) {
  const c = clsDef(clsId);
  if (!c) return null;
  const s = scoresAt(c, lvl, extra.race), prof = profBonus(lvl), w = c.weapon;
  return {
    cls: c.id, lvl, scores: s, hp: maxHpOf(c, lvl, s), ac: c.armor + (extra.ac || 0), prof,
    init: abilityMod(s.dex), attack: abilityMod(s[w.stat]) + prof + (extra.hit || 0), damage: w.dice, damageMod: abilityMod(s[w.stat]) + (extra.dmg || 0),
    power: abilityMod(s[c.primary]) + (extra.power || 0), saveDc: 8 + prof + abilityMod(s[c.primary]), moves: c.moves.slice(), weapon: w, role: c.role,
  };
}
const myClass = () => clsDef(state.combat && state.combat.cls);
const myClassLevel = () => classLevel((state.combat && state.combat.xp) || 0).lvl;
function myBlock() { const c = myClass(); return c ? statBlock(c.id, myClassLevel(), { race: peopleLive() ? (myRace() || {}).bonus : null, ac: charmFx('ac') + gearFx('ac') + titleFx('ac'), hit: charmFx('hit') + gearFx('hit') + titleFx('hit'), dmg: gearFx('dmg') + titleFx('dmg'), power: gearFx('power') }) : null; }
/* Villagers who come along fight with their own class, a level behind you, catching up as you grow closer. */
function folkBlock(vid) {
  const cid = (C.classes.folk || {})[vid];
  if (!cid) return null;
  const mine = myClass() ? myClassLevel() : 1;
  // Tess trains everyone, so she fights at your level
  return statBlock(cid, vid === 'tess' ? mine : Math.max(1, mine - 1 + Math.min(2, Math.floor(hearts(vid) / 4))));
}
function chooseClass(id) {
  const c = clsDef(id);
  if (!c) return false;
  const had = state.combat.cls;
  state.combat.cls = id;
  play('level');
  toast(had && had !== id ? `You're a ${c.n} now` : `${c.icon} You're a ${c.n}`);
  return true;
}
function addCombatXP(n) {
  if (!myClass() || !(n > 0)) return;
  const before = myClassLevel();
  state.combat.xp = (state.combat.xp || 0) + Math.round(n);
  const after = myClassLevel();
  if (after > before) { play('level'); toast(`${myClass().n} level ${after}! More hit points${(C.classes.levels.scoreUpAt || []).some(a => a > before && a <= after) ? ` and +2 ${C.classes.abilities[myClass().primary].short}` : ''}.`, 'lvl', 4500); }
}

/* The class card on the character sheet. */
function classCard() {
  const c = myClass();
  if (!c) return `<div class="card class-card"><h2>Pick how you fight</h2><div class="perk-tags start">${C.classes.classes.map(k => `<span>${k.icon} ${esc(k.n)}</span>`).join('')}</div>
      <div class="row"><button class="btn small" data-act="class-pick">Choose a class</button></div></div>`;
  const b = myBlock(), lv = classLevel(state.combat.xp || 0), ab = C.classes.abilities;
  const scores = Object.keys(ab).map(k => `<div class="score${k === c.primary ? ' main' : ''}"><small>${esc(ab[k].short)}</small><b>${b.scores[k]}</b><span>${signed(abilityMod(b.scores[k]))}</span></div>`).join('');
  const statTile = (i, v, n) => `<div class="cstat"><span>${i}</span><b>${v}</b><small>${n}</small></div>`;
  return `<div class="card class-card"><div class="cc-head"><span class="cc-ic">${c.icon}</span><div><h2>${esc(c.n)}</h2><span class="lv-badge">Level ${b.lvl}</span></div><button class="btn small ghost" data-act="class-pick">Change</button></div>
      ${lv.need ? `<span class="xpbar"><i style="width:${Math.round(lv.into / lv.need * 100)}%"></i><b>${fmtN(lv.into)} / ${fmtN(lv.need)} XP</b></span>` : ''}
      <div class="cstats">${statTile('❤️', b.hp, 'Health')}${statTile('🛡️', b.ac, 'Armour')}${statTile('🎯', signed(b.attack), 'To hit')}${statTile('⚡', signed(b.init), 'Speed')}</div>
      <div class="scores">${scores}</div>
      <div class="rw-row"><span class="tip-tag">🗡️ ${esc(c.weapon.n)} · ${c.weapon.dice}${b.damageMod ? signed(b.damageMod) : ''}</span><span class="tip-tag">${c.weapon.reach === 'any' ? '🏹 Reaches anyone' : '⚔️ Front row only'}</span><span class="tip-tag">🥋 ${esc(c.armorName)}</span></div>
      <div class="label">Moves</div><div class="bmoves">${['strike'].concat(c.moves).map(moveTile).join('')}</div>
      <details class="plain"><summary>What do these numbers mean?</summary>
        ${['hp', 'ac', 'prof', 'mod'].map(k => `<p class="sub">${esc(C.classes.terms[k] || '')}</p>`).join('')}
        ${Object.keys(ab).map(k => `<p class="sub"><b>${esc(ab[k].short)}</b> ${esc(ab[k].n)}: ${esc(ab[k].plain)}</p>`).join('')}</details></div>`;
}
// a move as the fight screen shows it; tap it to read what it does
function moveTile(id) {
  const m = id === 'strike' ? { n: 'Attack', desc: 'A plain attack with your weapon.' } : C.classes.moves[id];
  if (!m) return '';
  return `<button class="mv" data-act="move-info" data-id="${id}" title="${esc(m.desc)}"><span class="mv-ic">${MOVE_IC[id] || '⚔️'}</span><span class="mv-t"><b>${esc(m.n)}</b><small>${esc(MOVE_TAG[id] || '')}</small></span>${m.uses ? `<i class="mv-uses">${m.uses}</i>` : ''}</button>`;
}
function classPickSheet() {
  const cur = state.combat && state.combat.cls;
  openSheet(`<h2>Choose a class</h2><p class="sub">You can switch any time.</p>
    ${C.classes.classes.map(c => {
      const b = statBlock(c.id, 1);
      return `<div class="card class-pick${c.id === cur ? ' current' : ''}"><div class="cc-head"><span class="cc-ic">${c.icon}</span><div><h2>${esc(c.n)}</h2><span class="lv-badge">${c.role === 'front' ? 'Front row' : 'Back row'}</span></div></div>
        <p class="sub">${esc(c.blurb)}</p>
        <div class="rw-row"><span class="tip-tag">❤️ ${b.hp}</span><span class="tip-tag">🛡️ ${b.ac}</span><span class="tip-tag">💪 ${esc(C.classes.abilities[c.primary].short)}</span>${c.moves.map(m => `<span class="tip-tag" title="${esc(C.classes.moves[m].desc)}">${MOVE_IC[m] || '⚔️'} ${esc(C.classes.moves[m].n)}</span>`).join('')}</div>
        <div class="row"><button class="btn small" data-act="class-choose" data-id="${c.id}" ${c.id === cur ? 'disabled' : ''}>${c.id === cur ? 'Your class' : `Be a ${esc(c.n)}`}</button></div></div>`;
    }).join('')}
    <div class="sheet-btns"><button class="btn small ghost" data-act="sheet-close">Close</button></div>`);
}
