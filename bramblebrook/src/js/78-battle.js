/* ---------- battles: turn-based fights on the story stage ----------
   Your party (you plus up to two villager friends) on the left in front and back rows, foes on the right.
   Initiative sets the order; on your turn you pick a move and tap a target; the d20 decides. Friends and
   foes act on their own. A loss costs nothing but pride: everyone limps home. */
let bt = null;
const FOES = () => (C.foes && C.foes.foes) || {};
const FIGHTS = () => (C.foes && C.foes.fights) || [];

/* "2d6" rolled, with crits doubling the dice. */
function rollDice(spec, crit) {
  const m = /^(\d+)d(\d+)$/.exec(spec || '');
  if (!m) return 0;
  let n = +m[1] * (crit ? 2 : 1), t = 0;
  while (n-- > 0) t += 1 + Math.floor(rand() * +m[2]);
  return t;
}
const d20roll = () => 1 + Math.floor(rand() * 20);
const alive = side => Object.values(bt.units).filter(u => u.side === side && !u.down);
const unitPic = u => u.kind === 'monster' ? `<span class="emo" style="--s:40px">${u.icon}</span>` : u.kind === 'you' ? playerPic(48) : folk(u.ref, 48);

function partyUnit(kind, ref, block, name) {
  return {
    id: kind === 'you' ? 'you' : 'f_' + ref, side: 'party', kind, ref, name, cls: block.cls, lvl: block.lvl, row: block.role === 'front' ? 'front' : 'back',
    hp: block.hp, max: block.hp, ac: block.ac, hit: block.attack, dice: block.weapon.dice, dmg: block.damageMod, reach: block.weapon.reach,
    power: block.power, prof: block.prof, saveDc: block.saveDc, moves: ['strike'].concat(block.moves), uses: {}, init: block.init, fx: {}, hitBy: new Set(),
  };
}
function foeUnit(id, n) {
  const f = FOES()[id];
  return {
    id: 'm' + n + '_' + id, side: 'foe', kind: 'monster', ref: id, name: f.n, short: f.s || f.n, icon: f.i, row: f.row, hp: f.hp, max: f.hp, ac: f.ac, hit: f.hit,
    dice: f.dice, dmg: f.dmg || 0, reach: f.reach || 'melee', saves: f.saves || {}, spell: !!f.spell, wards: !!f.wards, warded: !!(f.wards && f.boss), wardHits: f.wards && f.boss ? 6 : 0,
    regen: f.regen || 0, multi: f.multi || 1, poison: !!f.poison, boss: !!f.boss, init: f.saves && f.saves.dex || 0, fx: {}, hitBy: new Set(), xp: f.xp || 0,
  };
}

/* How a fight is likely to go, before you start it: rounds your side needs to beat the foes against rounds they need
   to beat you, from hit points, chance to hit and average damage (wards, regeneration and extra attacks counted).
   An estimate on the page only: it rolls nothing, so nothing about the farm depends on it. */
const avgDice = spec => { const m = /^(\d+)d(\d+)$/.exec(spec || ''); return m ? +m[1] * (+m[2] + 1) / 2 : 0; };
const hitChance = (hit, ac) => Math.max(0.05, Math.min(0.95, (21 - (ac - hit)) / 20));
function fightOdds(f, palIds) {
  const me = myBlock(); if (!me || !f) return null;
  const party = [partyUnit('you', 'you', me, 'You')].concat((palIds || []).map(v => { const b = folkBlock(v); return b ? partyUnit('folk', v, b, v) : null; }).filter(Boolean));
  const foes = f.foes.map((id, n) => { const u = foeUnit(id, n); if (f.scaled) scaleFoe(u, myClassLevel(), f.tame); return u; });
  const acOf = list => list.reduce((s, u) => s + u.ac, 0) / list.length;
  const dpr = (list, ac) => list.reduce((s, u) => s + hitChance(u.hit, ac) * (avgDice(u.dice) + (u.dmg || 0) + (u.power || 0) * 0.5) * (u.multi || 1), 0);
  const foeHp = foes.reduce((s, u) => s + u.hp * (u.warded ? 1.6 : 1), 0), partyHp = party.reduce((s, u) => s + u.hp, 0);
  const tFoes = partyHp / Math.max(0.5, dpr(foes, acOf(party)));
  const tParty = (foeHp + foes.reduce((s, u) => s + (u.regen || 0), 0) * Math.min(tFoes, 8)) / Math.max(0.5, dpr(party, acOf(foes)));
  const r = tParty / tFoes;
  const level = r < 0.45 ? 'easy' : r < 0.8 ? 'fair' : r < 1.25 ? 'hard' : 'deadly';
  const tips = [];
  if (level === 'hard' || level === 'deadly') {
    if (party.length < 3) tips.push(party.length === 1 ? 'bring two friends' : 'bring another friend');
    if (myClassLevel() < (f.lvl || 1) + 2) tips.push('win easier fights to level up first');
    if (gearWorn().length < 2) tips.push('wear battle gear');
  }
  return { r, level, n: { easy: 'Easy', fair: 'Fair fight', hard: 'Hard', deadly: 'Deadly' }[level], tip: tips.length ? `Try to ${tips.join(', or ')}.` : '' };
}
// who can come along: friends with a class, and Tess
const fightPals = () => eligibleCompanions().filter(v => (C.classes.folk || {})[v.id]).concat([{ id: 'tess', short: 'Tess', n: 'Tess Marlow' }]);
// the rating on a fight's card: with the two friends the fight screen brings by default
function cardOdds(f) {
  const pals = fightPals().slice(0, 2), o = fightOdds(f, pals.map(v => v.id));
  return o ? `<div>${oddsChip(o)}<small class="muted odds-alone"> with ${pals.map(v => esc(v.short || v.n)).join(' and ')}</small></div>` : '';
}
const oddsChip = o => (o ? `<span class="odds ${o.level}">${o.level === 'deadly' ? '☠️' : o.level === 'hard' ? '⚠️' : o.level === 'fair' ? '⚔️' : '✓'} ${esc(o.n)}</span>` : '');

/* Losing hurts: you're knocked out and need rest before the next fight, or Tess patches you up for a fee */
const RECOVER_MS = 30 * 60000;
const hurtLeft = () => Math.max(0, ((state.combat && state.combat.hurt) || 0) - now());
const healFee = () => Math.round(150 * rewardScale());
function yardHeal() {
  if (!hurtLeft()) return false;
  if (state.coins < healFee()) { toast(`Tess wants ${fmtN(healFee())} coins for bandages and a hot stew.`); return false; }
  state.coins -= healFee(); state.combat.hurt = 0;
  toast('Tess patches you up. Ready to fight.', 'lvl');
  return true;
}
function hurtSheet() {
  const m = Math.ceil(hurtLeft() / 60000);
  openSheet(`<div class="gear-new-head"><span class="emo" style="--s:44px">🤕</span><h2>Still recovering</h2></div>
    <p class="sub">You were knocked out in your last fight. Rest ${plural(m, 'more minute')} before fighting again, or let Tess patch you up.</p>
    <div class="sheet-btns"><button class="btn small ghost" data-act="sheet-close">Rest</button><button class="btn small sun" data-act="yard-heal" ${state.coins >= healFee() ? '' : 'disabled'}>Patch me up · ${fmtN(healFee())} coins</button></div>`);
}

/* Starting a fight: who's coming along? */
function fightUnlocked(f) { return myClass() && myClassLevel() >= f.lvl; }
function fightSheet(id) {
  const f = fightById(id);
  if (!f || !huntOpen(f)) return;
  if (!myClass()) { classPickSheet(); return; }
  if (hurtLeft()) { hurtSheet(); return; }
  const pals = fightPals();
  bt = null;
  fightPick.id = id; fightPick.with = pals.slice(0, 2).map(v => v.id);
  const html = () => { const o = fightOdds(f, fightPick.with); return `<h2>${esc(f.n)}</h2><p class="sub">${esc(f.blurb)}</p>
    <p class="sub">Foes: ${f.foes.map(x => `${FOES()[x].i} ${esc(FOES()[x].n)}`).join(', ')}</p>
    ${o ? `<div class="odds-row">${oddsChip(o)}<small>${o.tip ? esc(o.tip) : o.level === 'easy' ? 'You should win this comfortably.' : 'Could go either way: bring friends to be safer.'}</small></div>` : ''}
    <div class="label">Bring up to two friends</div>
    ${pals.length ? pals.map(v => { const c = clsDef(C.classes.folk[v.id]), on = fightPick.with.includes(v.id);
      return `<button class="party-pick${on ? ' on' : ''}" data-act="fight-pal" data-id="${v.id}">${folk(v.id, 36)}<span><b>${esc(v.short || v.n)}</b><small>${c.icon} ${esc(c.n)} · ${on ? 'coming' : 'tap to bring'}</small></span></button>`; }).join('')
      : ''}
    <p class="sub">Friends with three hearts or more can fight beside you. Tess will always come along if you ask.</p>
    <div class="sheet-btns"><button class="btn small ghost" data-act="sheet-close">Not now</button><button class="btn small" data-act="fight-go">Fight!</button></div>`; };
  openSheet(html(), html);
}
const fightPick = { id: '', with: [] };

function startFight(fightId, pals, quiet) {
  const f = fightById(fightId);
  const me = myBlock();
  if (!f || !me || !huntOpen(f) || hurtLeft()) return;
  closeSheet();
  const units = {};
  const you = partyUnit('you', 'you', me, state.name || 'You');
  units[you.id] = you;
  for (const vid of pals || []) { const b = folkBlock(vid); if (b) { const u = partyUnit('folk', vid, b, vid === 'tess' ? 'Tess' : vilShort(vid)); units[u.id] = u; } }
  f.foes.forEach((id, n) => { const u = foeUnit(id, n); if (f.scaled) scaleFoe(u, myClassLevel(), f.tame); if (f.foes.filter(x => x === id).length > 1) { const tag = ' ' + 'ABC'[f.foes.slice(0, n).filter(x => x === id).length]; u.name += tag; u.short += tag; } units[u.id] = u; });
  bt = { fight: f, units, round: 1, order: [], turn: 0, phase: 'busy', pick: null, log: [], stage: newStage(STAGE_PLACE[f.where] || 'meadow:'), ended: false };
  for (const u of Object.values(units)) u.roll = d20roll() + (u.init || 0);
  bt.order = Object.values(units).sort((a, b) => b.roll - a.roll).map(u => u.id);
  say(`Initiative: ${bt.order.map(id => units[id].name).join(', ')}.`);
  holdToasts();
  play('dice');
  drawBattle(true);
  setTimeout(() => maybeTourNow('battle'), 500);
  setTimeout(nextTurn, 700);
}
/* the log keeps the newest line first; knock-outs wait for the line that caused them */
function say(line) { bt.log.unshift(line); for (const l of bt.after || []) bt.log.unshift(l); bt.after = []; bt.log = bt.log.slice(0, 6); }

/* ---- the turn loop ---- */
function nextTurn() {
  if (!bt || bt.ended) return;
  if (typeof tour !== 'undefined' && tour) return setTimeout(nextTurn, 400);
  if (!alive('foe').length) return endFight(true);
  if (!alive('party').length) return endFight(false);
  const id = bt.order[bt.turn % bt.order.length];
  const u = bt.units[id];
  if (bt.turn > 0 && bt.turn % bt.order.length === 0) newRound();
  bt.turn++;
  if (!u || u.down) return nextTurn();
  startOfTurn(u);
  if (u.down) { drawBattle(); return setTimeout(nextTurn, 500); }
  if (u.id === 'you') { bt.phase = 'choose'; bt.pick = null; drawBattle(); return; }
  bt.phase = 'busy';
  drawBattle();
  setTimeout(() => { if (!bt || bt.ended) return; u.side === 'foe' ? foeAct(u) : palAct(u); drawBattle(); setTimeout(nextTurn, 750); }, 650);
}
function newRound() {
  bt.round++;
  for (const u of Object.values(bt.units)) {
    if (u.fx.exposed) u.fx.exposed--;
    if (u.fx.bless) u.fx.bless--;
  }
  // slowed units act last this round
  const slow = bt.order.filter(id => bt.units[id].fx.slowed);
  if (slow.length) { bt.order = bt.order.filter(id => !bt.units[id].fx.slowed).concat(slow); slow.forEach(id => { bt.units[id].fx.slowed = false; }); }
  bt.turn = 0;
}
function startOfTurn(u) {
  if (u.fx.guarding) { const w = bt.units[u.fx.guarding]; if (w && w.fx.guardBy === u.id) w.fx.guardBy = null; u.fx.guarding = null; u.fx.guardAc = 0; }
  if (u.fx.poisoned) { const d = rollDice('1d4'); hurt(u, d, null, true); say(`${u.name} takes ${d} from poison.`); u.fx.poisoned--; }
  if (u.regen && u.warded && !u.down && u.hp < u.max) { u.hp = Math.min(u.max, u.hp + u.regen); say(`${u.name} mends itself (+${u.regen}). Its ward holds.`); }
}

/* ---- rolls ---- */
function attackRoll(a, t, opt = {}) {
  let adv = a.fx.adv > 0, dis = a.fx.rattled;
  if (adv) a.fx.adv = 0;
  if (dis) a.fx.rattled = false;
  const r1 = d20roll(), r2 = d20roll();
  const nat = adv && !dis ? Math.max(r1, r2) : dis && !adv ? Math.min(r1, r2) : r1;
  let bonus = a.hit + (opt.toHit || 0) + (t.fx.exposed ? 2 : 0);
  let bless = 0;
  if (a.fx.bless) { bless = rollDice('1d4'); bonus += bless; }
  const ac = t.ac + (t.fx.guardAc || 0);
  const total = nat + bonus;
  const hit = nat === 20 || (nat !== 1 && total >= ac);
  const out = { nat, total, hit, crit: nat === 20, ac, mode: adv && !dis ? 'best' : dis && !adv ? 'worse' : '', bless, r1, r2 };
  if (a.id === 'you') bt.yourRoll = out;   // the die you threw, for the throw on screen
  return out;
}
const rollText = r => `${r.mode ? `rolled two dice, kept the ${r.mode} ` : 'rolled '}${r.nat}${r.total - r.nat ? ` ${signed(r.total - r.nat)}` : ''} = ${r.total} vs armour ${r.ac}`;
function hurt(t, dmg, by, quiet) {
  if (t.warded && by) {
    dmg = Math.max(1, Math.floor(dmg / 2));
    // every blow wears a ward down: a wizard breaks it at once, anyone else by hitting it enough
    if (--t.wardHits <= 0) { t.warded = false; (bt.after = bt.after || []).push(`${t.name}'s ward cracks and falls away.`); }
  }
  t.hp = Math.max(0, t.hp - dmg);
  if (by) t.hitBy.add(by.id);
  fxUnit(t, `-${dmg}`, 'hurt');
  if (!quiet) play('thud');
  if (t.hp <= 0 && !t.down) { t.down = true; (bt.after = bt.after || []).push(`${t.name} ${t.side === 'foe' ? 'is defeated' : 'is knocked out'}.`); }
  return dmg;
}
function heal(t, n) { if (t.down) return 0; const before = t.hp; t.hp = Math.min(t.max, t.hp + n); fxUnit(t, `+${t.hp - before}`, 'heal'); play('sparkle'); return t.hp - before; }
/* who an attack can reach: melee only reaches the front row while anyone stands in it */
function reachable(a, side, reach) {
  const list = alive(side);
  if ((reach || a.reach) === 'any') return list;
  const front = list.filter(u => u.row === 'front');
  return front.length ? front : list;
}
function weaponHit(a, t, opt = {}) {
  // a guard steps in front
  if (t.fx.guardBy && bt.units[t.fx.guardBy] && !bt.units[t.fx.guardBy].down) { const g = bt.units[t.fx.guardBy]; say(`${g.name} steps in front of ${t.name}!`); t.fx.guardBy = null; t = g; }
  const r = attackRoll(a, t, opt);
  if (t.fx.guardAc) t.fx.guardAc = 0;
  if (!r.hit) { say(`${a.name} ${opt.verb || 'attacks'} ${t.name}: ${rollText(r)}. ${r.nat === 1 ? 'A 1: a clumsy miss.' : 'Miss.'}`); play('miss'); return false; }
  let dmg = rollDice(opt.dice || a.dice, r.crit) + (opt.noMod ? 0 : a.dmg) + (opt.extra ? rollDice(opt.extra, r.crit) : 0);
  if (a.fx.mark && a.fx.mark === t.id) dmg += rollDice('1d6', r.crit);
  dmg = hurt(t, Math.max(1, dmg), a);
  say(`${a.name} ${opt.verb || 'hits'} ${t.name}: ${rollText(r)}. ${r.crit ? 'A 20! Critical hit, ' : 'Hit, '}${dmg} damage${t.warded ? ' (halved by its ward)' : ''}.`);
  if (r.crit) play('crit');
  if (t.side === 'foe' && opt.slow) { t.fx.slowed = true; say(`${t.name} is slowed and will act last next round.`); }
  return true;
}
function saveRoll(a, t, save, dice, opt = {}) {
  const roll = d20roll() + ((t.saves && t.saves[save]) || 0);
  if (roll >= a.saveDc) { say(`${t.name} ${save === 'dex' ? 'dodges' : 'shrugs it off'} (${roll} vs ${a.saveDc}).`); play('miss'); return false; }
  const dmg = hurt(t, rollDice(dice) + (opt.addPower ? a.power : 0), a);
  say(`${t.name} fails to ${save === 'dex' ? 'dodge' : 'keep its nerve'} (${roll} vs ${a.saveDc}): ${dmg} damage.`);
  if (opt.rattle) { t.fx.rattled = true; say(`${t.name} is rattled: its next attack rolls worse.`); }
  return true;
}

/* ---- moves ---- */
const MOVE_TARGET = { strike: 'foe', power_strike: 'foe', sneak_attack: 'foe', weak_spot: 'foe', frost_ray: 'foe', magic_missile: 'foe', dispel: 'warded', sacred_flame: 'foe', hunters_mark: 'foe', vicious_mockery: 'foe', guard: 'ally', healing_word: 'hurt', inspire: 'ally' };
function moveDef(id) { return id === 'strike' ? { n: 'Attack', desc: 'A plain attack with your weapon.' } : C.classes.moves[id]; }
function usesLeft(u, id) { const m = moveDef(id); return m.uses ? m.uses - (u.uses[id] || 0) : Infinity; }
function moveTargets(u, id) {
  const kind = MOVE_TARGET[id];
  const reach = ['frost_ray', 'magic_missile', 'sacred_flame', 'vicious_mockery', 'hunters_mark', 'weak_spot', 'dispel'].includes(id) ? 'any' : u.reach;
  if (kind === 'foe') return reachable(u, 'foe', reach);
  if (kind === 'warded') return alive('foe').filter(f => f.warded);
  if (kind === 'ally') return alive('party').filter(p => p.id !== u.id);
  if (kind === 'hurt') return alive('party').filter(p => p.hp < p.max);
  return null;   // no target needed
}
function useMove(u, id, t) {
  const m = moveDef(id);
  if (m.uses) u.uses[id] = (u.uses[id] || 0) + 1;
  switch (id) {
    case 'strike': weaponHit(u, t); break;
    case 'power_strike': weaponHit(u, t, { toHit: -2, extra: '1d8', verb: 'swings hard at' }); break;
    case 'second_wind': say(`${u.name} catches a second wind: +${heal(u, rollDice('1d10') + u.lvl)} HP.`); break;
    case 'guard': t.fx.guardBy = u.id; u.fx.guarding = t.id; u.fx.guardAc = 2; say(`${u.name} stands guard over ${t.name}.`); break;
    case 'sneak_attack': { const helped = u.fx.adv > 0 || [...t.hitBy].some(x => x !== u.id) || t.fx.exposed; weaponHit(u, t, { extra: helped ? '2d6' : null, verb: helped ? 'slips in on' : 'attacks' }); if (!helped) say('Nobody else had hit that foe yet, so no sneak attack bonus.'); break; }
    case 'hide': u.fx.adv = 1; say(`${u.name} melts into the shadows. Next attack rolls two dice.`); break;
    case 'weak_spot': t.fx.exposed = 2; say(`${u.name} spots a gap in ${t.name}'s guard: everyone gets +2 to hit it for two rounds.`); break;
    case 'magic_missile': { const d = hurt(t, rollDice('3d4') + 3, u); say(`${u.name}'s magic missiles never miss: ${d} damage to ${t.name}${t.warded ? ' (halved by its ward)' : ''}.`); play('sparkle'); break; }
    case 'frost_ray': weaponHit(u, t, { dice: '1d8', noMod: true, slow: true, verb: 'freezes' }); break;
    case 'dispel': t.warded = false; say(`${u.name} unravels ${t.name}'s ward. Blows land in full again.`); play('chime'); break;
    case 'healing_word': say(`${u.name}'s healing word: +${heal(t, rollDice('1d4') + u.power)} HP for ${t.name}.`); break;
    case 'sacred_flame': saveRoll(u, t, 'dex', '1d8', { addPower: true }); break;
    case 'bless': alive('party').forEach(p => { p.fx.bless = 3; }); say(`${u.name} blesses the party: +1d4 to attacks for three rounds.`); play('chime'); break;
    case 'hunters_mark': u.fx.mark = t.id; say(`${u.name} marks ${t.name}.`); weaponHit(u, t); break;
    case 'volley': { let total = 0; alive('foe').forEach(f => { total += hurt(f, rollDice('1d6') + u.dmg, u, true); }); play('thud'); say(`${u.name}'s volley rains on every foe: ${total} damage in all.`); break; }
    case 'track': alive('party').forEach(p => { p.fx.adv = 1; }); say(`${u.name} reads the field: everyone's next attack rolls two dice.`); break;
    case 'vicious_mockery': saveRoll(u, t, 'wis', '1d6', { rattle: true, addPower: true }); break;
    case 'inspire': t.fx.adv = 1; say(`${u.name} plays a rousing tune for ${t.name}: next roll uses two dice.`); play('chime'); break;
    case 'soothing_song': { let total = 0; alive('party').forEach(p => { total += heal(p, rollDice('1d4') + u.power); }); say(`${u.name}'s soothing song heals the party for ${total} in all.`); break; }
    default: weaponHit(u, t);
  }
}

/* ---- friends and foes act on their own ---- */
function palAct(u) {
  const usable = id => u.moves.includes(id) && usesLeft(u, id) > 0 && (moveTargets(u, id) === null || moveTargets(u, id).length);
  const foes = reachable(u, 'foe'), weakest = list => list.slice().sort((a, b) => a.hp - b.hp)[0];
  const hurtAlly = alive('party').filter(p => p.hp / p.max < 0.45).sort((a, b) => a.hp / a.max - b.hp / b.max)[0];
  if (hurtAlly && usable('healing_word')) return useMove(u, 'healing_word', hurtAlly);
  if (hurtAlly && usable('soothing_song')) return useMove(u, 'soothing_song');
  if (u.hp / u.max < 0.4 && usable('second_wind')) return useMove(u, 'second_wind');
  if (alive('foe').some(f => f.warded) && usable('dispel')) return useMove(u, 'dispel', alive('foe').find(f => f.warded));
  if (bt.round === 1 && usable('bless')) return useMove(u, 'bless');
  if (alive('foe').length >= 3 && usable('volley')) return useMove(u, 'volley');
  const you = bt.units.you;
  if (you && !you.down && you.hp / you.max < 0.5 && usable('guard') && u.id !== 'you') return useMove(u, 'guard', you);
  if (usable('magic_missile')) return useMove(u, 'magic_missile', weakest(alive('foe')));
  if (usable('hunters_mark') && (!u.fx.mark || !bt.units[u.fx.mark] || bt.units[u.fx.mark].down)) return useMove(u, 'hunters_mark', weakest(foes));
  const marked = u.fx.mark && foes.find(f => f.id === u.fx.mark);
  if (marked) return useMove(u, 'strike', marked);
  if (usable('sneak_attack')) return useMove(u, 'sneak_attack', foes.find(f => [...f.hitBy].length) || weakest(foes));
  if (usable('vicious_mockery') && rand() < 0.5) return useMove(u, 'vicious_mockery', weakest(alive('foe')));
  if (usable('sacred_flame')) return useMove(u, 'sacred_flame', weakest(alive('foe')));
  if (usable('power_strike') && rand() < 0.5) return useMove(u, 'power_strike', weakest(foes));
  return useMove(u, 'strike', weakest(foes));
}
function foeAct(f) {
  // a tinker shields an unprotected friend
  if (f.wards && !f.boss && rand() < 0.5) {
    const bare = alive('foe').filter(x => !x.warded && x.id !== f.id);
    if (bare.length) { const w = bare[Math.floor(rand() * bare.length)]; w.warded = true; w.wardHits = 3; say(`${f.name} props a scrap-metal shield in front of ${w.name}: blows on it are halved until it breaks or someone knocks it aside.`); play('chime'); return; }
  }
  for (let k = 0; k < f.multi && alive('party').length; k++) {
    const targets = reachable(f, 'party', f.reach);
    const t = f.reach === 'any' ? targets.slice().sort((a, b) => a.hp - b.hp)[0] : targets[Math.floor(rand() * targets.length)];
    const hit = weaponHit(f, t, { verb: f.spell ? 'blasts' : 'attacks' });
    if (hit && f.poison && !t.down) { t.fx.poisoned = 2; say(`${t.name} is poisoned.`); }
  }
}

/* ---- the player's turn ---- */
function battleChoose(id) {
  recordMove('bt', { k: 'move', id });
  if (!bt || bt.phase !== 'choose') return;
  const u = bt.units.you;
  if (usesLeft(u, id) <= 0) return;
  const targets = moveTargets(u, id);
  if (targets === null) { finishPlayerMove(id, null); return; }
  if (!targets.length) { toast('Nobody to use that on right now.'); return; }
  if (targets.length === 1) { finishPlayerMove(id, targets[0]); return; }
  bt.phase = 'target'; bt.pick = id; play('tick');
  drawBattle();
}
function battleTarget(uid) {
  recordMove('bt', { k: 'target', id: uid });
  if (!bt || bt.phase !== 'target') return;
  const t = bt.units[uid];
  if (!t || !moveTargets(bt.units.you, bt.pick).includes(t)) return;
  finishPlayerMove(bt.pick, t);
}
// moves that roll a d20 to hit: you throw that die yourself
const THROW_MOVES = new Set(['strike', 'power_strike', 'sneak_attack', 'frost_ray', 'hunters_mark']);
function finishPlayerMove(id, t) {
  bt.pick = null;
  if (THROW_MOVES.has(id) && t) { bt.phase = 'roll'; bt.pend = { id, t: t.id }; play('tick'); drawBattle(); return; }
  bt.phase = 'busy';
  play('dice');
  useMove(bt.units.you, id, t);
  drawBattle();
  setTimeout(nextTurn, 800);
}
// what you need on the die to hit: the target's armour less your bonus
function throwNeed(id, t) {
  const u = bt.units.you, to = { power_strike: -2 }[id] || 0;
  const g = t.fx.guardBy && bt.units[t.fx.guardBy] && !bt.units[t.fx.guardBy].down ? bt.units[t.fx.guardBy] : t;
  return Math.max(2, Math.min(20, g.ac + (g.fx.guardAc || 0) - (u.hit + to + (g.fx.exposed ? 2 : 0))));
}
// the throw: it is the move, so the server rolls the very same die
function battleRoll() {
  recordMove('bt', { k: 'roll' });
  if (!bt || bt.phase !== 'roll' || !bt.pend) return;
  const { id, t } = bt.pend, target = bt.units[t];
  bt.pend = null; bt.phase = 'busy'; bt.yourRoll = null;
  useMove(bt.units.you, id, target);
  const r = bt.yourRoll, show = !ENGINE && !mv.replaying && r && !reducedMotion();
  if (!show) { drawBattle(); setTimeout(nextTurn, 800); return; }
  throwDie(r, () => { drawBattle(); setTimeout(nextTurn, 900); });
}

/* ---- the end ---- */
function endFight(won) {
  bt.ended = true; bt.phase = won ? 'won' : 'lost';
  const f = bt.fight, rewards = [];
  if (won) {
    const firstWin = !(state.combat.wins || {})[f.id];
    const xp = Object.values(bt.units).filter(u => u.side === 'foe').reduce((a, u) => a + u.xp, 0);
    addCombatXP(xp); rewards.push(`+${fmtN(xp)} battle experience`);
    const coins = Math.round(f.coins * (firstWin ? 1 : 0.5));
    state.coins += coins; rewards.push(`+${fmtN(coins)} coins`);
    if (firstWin && f.item && addItem(f.item, 1)) rewards.push(`${itemName(f.item)}`);
    state.combat.wins = Object.assign({}, state.combat.wins, { [f.id]: ((state.combat.wins || {})[f.id] || 0) + 1 });
    for (const u of Object.values(bt.units)) if (u.kind === 'folk') addFriend(u.ref, 10);
    huntWon(f, rewards);
    play('feat');
  } else {
    play('miss');
    state.combat.hurt = now() + RECOVER_MS;
    rewards.push(`Knocked out: rest 30 minutes, or pay Tess ${fmtN(healFee())} coins to fight again sooner`);
  }
  bt.rewards = rewards;
  drawBattle();
  saveLocal();
}
function leaveBattle() {
  recordMove('bt', { k: 'leave' });
  bt = null;
  $('#scene-root').innerHTML = '';
  commit();
  flushToasts();
}

/* ---- drawing ---- */
function fxUnit(u, text, kind) {
  u.fx.flash = { text, kind, at: Date.now() };
}
function drawBattle(fresh) {
  if (!bt) return;
  const units = Object.values(bt.units);
  const col = u => u.side === 'party' ? (u.row === 'front' ? 33 : 12) : (u.row === 'front' ? 66 : 88);
  const byCol = {};
  const pos = {};
  for (const u of units) { const c = col(u); byCol[c] = byCol[c] || []; byCol[c].push(u); }
  for (const list of Object.values(byCol)) list.forEach((u, i) => { pos[u.id] = { x: col(u) + (i % 2 ? (u.side === 'party' ? 4 : -4) : 0), y: 18 + i * 68 }; });
  const cur = bt.turn > 0 ? bt.order[(bt.turn - 1) % bt.order.length] : null;
  const targets = bt.phase === 'target' ? new Set(moveTargets(bt.units.you, bt.pick).map(t => t.id)) : new Set();
  const field = units.map(u => {
    const p = pos[u.id], fl = u.fx.flash && Date.now() - u.fx.flash.at < 1200 ? u.fx.flash : null;
    u.fx.flash = null;
    return `<button class="bunit ${u.side}${u.down ? ' down' : ''}${u.id === cur && !bt.ended ? ' turn' : ''}${targets.has(u.id) ? ' can' : ''}${u.warded ? ' warded' : ''}${fl ? ' ' + fl.kind : ''}" style="left:${p.x}%;bottom:${p.y}px" data-unit="${u.id}" aria-label="${esc(u.name)}, ${u.hp} of ${u.max} hit points">
      <span class="bpic">${unitPic(u)}</span><span class="bhp"><i style="width:${Math.round(u.hp / u.max * 100)}%"></i></span><span class="bname">${esc(u.short || u.name)}</span>
      ${fl ? `<span class="bfloat">${esc(fl.text)}</span>` : ''}${u.fx.guardBy ? '<span class="btag">🛡️</span>' : ''}${u.fx.mark ? '' : ''}</button>`;
  }).join('');
  const you = bt.units.you;
  let panel;
  if (bt.ended) {
    panel = `<div class="say">${bt.phase === 'won' ? 'Victory!' : 'Your party is knocked out. Friends carry everyone home, sore but fine.'}</div>
      ${bt.rewards.length ? `<div class="row">${bt.rewards.map(r => `<span class="chip plain gold">${esc(r)}</span>`).join('')}</div>` : ''}
      <button class="btn big" data-bt="leave">${bt.phase === 'won' ? 'Done' : 'Head home'}</button>`;
  } else if (bt.phase === 'choose') {
    panel = `<div class="say you">Your turn. You have ${you.hp} of ${you.max} hit points.</div>
      <div class="bmoves">${you.moves.map(id => { const m = moveDef(id), left = usesLeft(you, id), ok = left > 0 && (moveTargets(you, id) === null || moveTargets(you, id).length);
        return `<button class="bmove" data-bt="move" data-id="${id}" ${ok ? '' : 'disabled'}><b>${esc(m.n)}</b><small>${left === Infinity ? esc(m.desc) : `${left} left · ${esc(m.desc)}`}</small></button>`; }).join('')}</div>`;
  } else if (bt.phase === 'roll' && bt.pend) {
    const t = bt.units[bt.pend.t], need = throwNeed(bt.pend.id, t), two = you.fx.adv > 0 && !you.fx.rattled, worse = you.fx.rattled && !(you.fx.adv > 0);
    panel = `<div class="say you"><span>${esc(moveDef(bt.pend.id).n)} at ${esc(t.name)}: you need <span class="need-n">${need}</span> or more on the die${two ? ', and you roll two and keep the best' : worse ? ', and you roll two and keep the worse' : ''}.${you.fx.bless ? ' Blessed: +1d4 on top.' : ''}</span></div>
      <div class="throw-zone"><div class="d20 throw-die" id="throw-die" role="button" tabindex="0" data-bt="roll" aria-label="Throw the die">${D20_SVG}<span class="d20-n">20</span></div>
      <small class="muted">Flick the die to throw it, or tap it.</small></div>
      <div class="row" style="justify-content:center"><button class="btn small ghost" data-bt="back">Back</button></div>`;
  } else if (bt.phase === 'target') {
    panel = `<div class="say you">${esc(moveDef(bt.pick).n)}: tap ${MOVE_TARGET[bt.pick] === 'foe' || MOVE_TARGET[bt.pick] === 'warded' ? 'a foe' : 'a friend'} on the field.</div>
      <div class="row">${moveTargets(you, bt.pick).map(t => `<button class="btn small ghost" data-bt="target" data-id="${t.id}">${esc(t.name)} · ${t.hp}/${t.max}</button>`).join('')}<button class="btn small ghost" data-bt="back">Back</button></div>`;
  } else {
    const u = bt.units[cur];
    panel = `<div class="say narration">${u ? `${esc(u.name)} is acting…` : 'Rolling to see who goes first…'}</div>`;
  }
  const body = `<div class="blog">${bt.log.slice(0, 3).reverse().map((l, i, a) => `<p${i < a.length - 1 ? ' class="old"' : ''}>${esc(l)}</p>`).join('')}</div>${panel}`;
  const title = `${bt.fight.n} · Round ${bt.round}`;
  const wrap = $('#scene-root .scene-wrap');
  if (!fresh && wrap && wrap.dataset.stage === bt.stage.key) {
    $('#bfield').innerHTML = field;
    wrap.querySelector('.scene-body').innerHTML = `<div class="scene-title">${esc(title)}</div>${body}`;
  } else {
    $('#scene-root').innerHTML = `<div class="scene-wrap" data-stage="${bt.stage.key}"><div class="scene staged battle" role="dialog" aria-modal="true" aria-label="${esc(bt.fight.n)}">
      ${stageHTML(bt.stage.place).replace('<div class="st-cast"></div>', `<div class="bfield" id="bfield">${field}</div>`)}
      <div class="scene-body"><div class="scene-title">${esc(title)}</div>${body}</div></div></div>`;
  }
}
document.addEventListener('click', e => {
  if (!bt) return;
  const b = e.target.closest('[data-bt]');
  const unit = e.target.closest('[data-unit]');
  if (b) {
    const k = b.dataset.bt;
    if (k === 'move') battleChoose(b.dataset.id);
    else if (k === 'target') battleTarget(b.dataset.id);
    else if (k === 'back') battleBack();
    else if (k === 'leave') leaveBattle();
    else if (k === 'roll' && !throwDrag.used) { throwDrag.v = null; battleRoll(); }
  } else if (unit && bt.phase === 'target') battleTarget(unit.dataset.unit);
});

/* ---- the throw: flick the die across the field (or tap it) and watch it land ----
   The die's flight is only for the eyes: the number was rolled the moment you let go, by the same rules the
   server replays. Its speed and direction come from your flick. */
const throwDrag = { on: false, used: false, pts: [], v: null };
document.addEventListener('pointerdown', e => {
  const d = e.target.closest && e.target.closest('#throw-die');
  if (!d || !bt || bt.phase !== 'roll') return;
  throwDrag.on = true; throwDrag.used = false; throwDrag.pts = [{ x: e.clientX, y: e.clientY, t: performance.now() }];
  d.setPointerCapture && d.setPointerCapture(e.pointerId);
});
document.addEventListener('pointermove', e => {
  if (!throwDrag.on) return;
  throwDrag.pts.push({ x: e.clientX, y: e.clientY, t: performance.now() });
  if (throwDrag.pts.length > 6) throwDrag.pts.shift();
  const d = $('#throw-die'), p0 = throwDrag.pts[0];
  if (d) d.style.transform = `translate(${e.clientX - p0.x}px, ${e.clientY - p0.y}px) rotate(${(e.clientX - p0.x) / 2}deg)`;
});
document.addEventListener('pointerup', e => {
  if (!throwDrag.on) return;
  throwDrag.on = false;
  const p = throwDrag.pts, a = p[0], b = p[p.length - 1], dt = Math.max(16, b.t - a.t);
  const dist = Math.hypot(b.x - a.x, b.y - a.y);
  if (dist < 12) return;   // a tap: the click does it
  throwDrag.used = true; setTimeout(() => { throwDrag.used = false; }, 400);
  throwDrag.v = { x: (b.x - a.x) / dt, y: (b.y - a.y) / dt };
  if (bt && bt.phase === 'roll') battleRoll();
});
document.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target && e.target.id === 'throw-die' && bt && bt.phase === 'roll') { e.preventDefault(); battleRoll(); } });
function throwDie(r, done) {
  const from = $('#throw-die'), field = $('#bfield') || $('#scene-root .scene');
  if (!from || !field) { done(); return; }
  const fr = from.getBoundingClientRect(), box = field.getBoundingClientRect();
  const v = throwDrag.v || { x: (Math.random() - 0.5) * 1.2, y: -1.6 }; throwDrag.v = null;
  const two = r.mode ? [r.r1, r.r2] : [r.nat];
  play('dice');
  from.style.visibility = 'hidden';
  const dice = two.map((n, k) => {
    const el = document.createElement('div');
    el.className = 'd20 flying'; el.innerHTML = `${D20_SVG}<span class="d20-n">?</span>`;
    el.style.left = `${fr.left}px`; el.style.top = `${fr.top}px`;
    document.body.appendChild(el);
    // aim up into the field, the flick's speed setting how far and how wild
    const sp = Math.min(3, Math.max(0.8, Math.hypot(v.x, v.y)));
    const end = { x: box.left + box.width * (0.35 + 0.3 * Math.random()) + (k ? 70 : 0) - fr.left, y: box.top + box.height * (0.3 + 0.25 * Math.random()) - fr.top };
    return { el, n, end, spin: (v.x >= 0 ? 1 : -1) * 360 * (2 + Math.round(sp) + k), sp };   // whole turns, so it lands upright
  });
  const t0 = performance.now(), dur = 950;
  // the fight goes on even if the page can't animate (a hidden tab): the die simply lands
  let finished = false;
  const finish = () => { if (finished) return; finished = true; dice.forEach(d => { d.el.classList.add('gone'); setTimeout(() => d.el.remove(), 400); }); done(); };
  setTimeout(finish, dur + 2200);
  const step = now_ => {
    if (finished) return;
    const p = Math.min(1, (now_ - t0) / dur), e = 1 - Math.pow(1 - p, 3);
    for (const d of dice) {
      const hop = Math.abs(Math.sin(p * Math.PI * (2 + d.sp))) * (1 - p) * 70;   // bounces that die down
      d.el.style.transform = `translate(${d.end.x * e}px, ${d.end.y * e - hop}px) rotate(${d.spin * e}deg) scale(${1.15 - 0.15 * e})`;
      if (p < 1 && Math.random() < 0.35) d.el.querySelector('.d20-n').textContent = 1 + Math.floor(Math.random() * 20);
    }
    if (p < 1) { requestAnimationFrame(step); return; }
    dice.forEach(d => { d.el.querySelector('.d20-n').textContent = d.n; if (two.length > 1 && d.n !== r.nat) d.el.classList.add('dropped'); });
    const keep = dice.find(d => d.n === r.nat) || dice[0];
    keep.el.classList.add(r.crit ? 'crit' : r.nat === 1 ? 'fumble' : r.hit ? 'hit' : 'missed');
    const tag = document.createElement('div');
    tag.className = `throw-tag ${r.hit ? 'hit' : 'missed'}`;
    tag.textContent = r.crit ? 'A 20! Critical!' : r.nat === 1 ? 'A 1. Miss!' : `${r.total} vs ${r.ac}: ${r.hit ? 'Hit!' : 'Miss'}`;
    keep.el.appendChild(tag);
    play(r.crit ? 'crit' : r.hit ? 'thud' : 'miss');
    if (r.crit) bloom();
    setTimeout(finish, 1100);
  };
  requestAnimationFrame(step);
}

function battleBack() { recordMove('bt', { k: 'back' }); if (!bt) return; bt.phase = 'choose'; bt.pick = null; bt.pend = null; drawBattle(); }
function battleAct(k, id) { if (k === 'move') battleChoose(id); else if (k === 'target') battleTarget(id); else if (k === 'roll') battleRoll(); else if (k === 'back') battleBack(); else if (k === 'leave') leaveBattle(); }

/* The training yard at the inn: fights to learn your class. */
function trainingYard() {
  const list = FIGHTS();
  if (!list.length) return '';
  if (!myClass()) return `<div class="label">Training yard</div><div class="card"><p class="sub">Tess keeps a yard out back for anyone who wants to learn to fight. First, pick how you fight.</p>
    <div class="row"><button class="btn small" data-act="class-pick">Choose a class</button></div></div>`;
  return `<div class="label">Training yard</div>${list.map(f => {
    const wins = (state.combat.wins || {})[f.id] || 0, open = fightUnlocked(f);
    return `<div class="card adv${f.boss ? ' boss' : ''}"><div><b>${f.boss ? '☠️ ' : ''}${esc(f.n)}</b>${open ? cardOdds(f) : ''}<p class="sub">${f.foes.map(x => FOES()[x].i).join(' ')} · ${open ? (wins ? `won ${wins}×` : 'not yet beaten') : `${esc(myClass().n)} level ${f.lvl}`}</p></div>
      <button class="btn small" data-act="fight" data-id="${f.id}" ${open ? '' : 'disabled'}>${open ? 'Fight' : 'Locked'}</button>
      <p class="sub" style="grid-column:1/-1">${esc(f.blurb)}</p></div>`;
  }).join('')}`;
}
