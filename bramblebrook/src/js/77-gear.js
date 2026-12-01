/* ---------- battle gear (Jarldoms' wargear, brought to the valley) ----------
   Six slots: weapon, off-hand, head, body, feet, cloak (core.json gear). Every piece comes from village bosses:
   each of the ten tiers has its own set of four, a Strike weapon, a Cast weapon and two pieces of armour, and the
   higher the tier the rarer the drop (raid_tiers on the server). Gear makes boss hits harder, up to the same
   500 cap as everything else: a weapon on its own bar (Strike for swords and axes, Cast for staffs and books)
   and half on the other, armour on both. Three pieces of one tier's set worn together add a set bonus.
   Enchant a piece at the Forge with Battle Runes, which every boss win gives you: each level +10% of the piece.
   It also helps in training-yard fights (to hit, damage, spell power, armour). The server works out the boss
   damage from the same farm (raid_gear_bonus in supabase/boss_ladder.sql), so the numbers here are for show. */
const GEARC = () => C.core.gear;
const GEAR_SLOTS = () => GEARC().slots.map(s => s[0]);
const isGear = id => !!I.items[id] && I.items[id].t === 'gear';
// a set's name: a boss tier's, or the Blood Moon Warband (war-only gear, tier 11, from the war shop)
const gearTierName = t => (GEARC().warSet && +t === GEARC().warSet.tier) ? GEARC().warSet.n : ((C.core.raidTiers[t - 1] || {}).n || `Tier ${t}`);
const gearLv = id => Math.max(0, Math.min(GEARC().enchant.costs.length, ((state.gearLv || {})[id] | 0)));
const gearSlotName = slot => (GEARC().slots.find(s => s[0] === slot) || [slot, slot])[1];
const gearWorn = () => GEAR_SLOTS().map(s => (state.gear || {})[s]).filter(id => isGear(id) && have(id) > 0);
const gearOf = slot => { const id = (state.gear || {})[slot]; return isGear(id) && have(id) > 0 ? id : ''; };
// the tiers whose set is worn (setSize pieces or more)
function gearSets() {
  const n = {};
  for (const id of gearWorn()) n[I.items[id].tier] = (n[I.items[id].tier] || 0) + 1;
  return Object.keys(n).filter(t => n[t] >= GEARC().setSize).map(Number);
}
const gearPieceRaid = (id, kind) => { const it = I.items[id]; return it.raid * (it.bar === 'both' || it.bar === kind ? 1 : 0.5) * (1 + gearLv(id) * GEARC().enchant.step / 100); };
// % more damage on a village boss with this attack ('might' = Strike, 'magic' = Cast)
function gearRaid(kind) { return Math.round(gearWorn().reduce((a, id) => a + gearPieceRaid(id, kind), 0) + gearSets().length * GEARC().setBonus); }
// what worn gear adds to a training-yard stat (hit, dmg, power, ac)
const gearFx = key => gearWorn().reduce((a, id) => a + ((I.items[id].fx || {})[key] || 0), 0);
const enchantCap = () => Math.min(GEARC().enchant.costs.length, 1 + Math.floor(lvl('crafting') / GEARC().enchant.perCrafting));
const enchantCost = id => GEARC().enchant.costs[gearLv(id)];

function gearOn(id) {
  if (!isGear(id) || !have(id)) return false;
  if (!state.gear) state.gear = {};
  const slot = I.items[id].slot;
  if (state.gear[slot] === id) return false;
  state.gear[slot] = id;
  toast(`Wearing ${itemName(id)} (${gearSlotName(slot).toLowerCase()})`);
  return true;
}
function gearOff(slot) {
  if (!state.gear || !state.gear[slot]) return false;
  state.gear[slot] = '';
  return true;
}
function enchantGear(id) {
  if (!isGear(id) || !have(id)) return false;
  const lv = gearLv(id), cost = enchantCost(id);
  if (lv >= enchantCap()) { toast(lv >= GEARC().enchant.costs.length ? `${itemName(id)} is enchanted as far as it goes.` : `Your Crafting level allows enchanting to level ${enchantCap()}. Level up Crafting to go further.`); return false; }
  if (have('boss_rune') < cost) { toast(`Enchanting needs ${cost} Battle Runes. You have ${have('boss_rune')}. Village bosses give them.`); return false; }
  takeItem('boss_rune', cost);
  if (!state.gearLv) state.gearLv = {};
  state.gearLv[id] = lv + 1;
  toast(`${itemName(id)} is now enchanted to level ${lv + 1}`, 'lvl');
  return true;
}

/* how a piece reads: what it does on a boss and in the training yard */
function gearLines(id) {
  const it = I.items[id], lv = gearLv(id);
  const on = it.bar === 'both' ? `+${Math.round(gearPieceRaid(id, 'might'))}% boss damage` : it.bar === 'might'
    ? `+${Math.round(gearPieceRaid(id, 'might'))}% Strike, +${Math.round(gearPieceRaid(id, 'magic'))}% Cast on bosses`
    : `+${Math.round(gearPieceRaid(id, 'magic'))}% Cast, +${Math.round(gearPieceRaid(id, 'might'))}% Strike on bosses`;
  const fx = Object.entries(it.fx || {}).map(([k, v]) => `+${v} ${{ hit: 'to hit', dmg: 'damage', power: 'spell power', ac: 'armour' }[k] || k}`).join(', ');
  return { on, fx, lv, slot: gearSlotName(it.slot) };
}

/* New gear says so: the first time a piece is yours, a pop-up offers to wear it (once you're back from the fight or
   the boss); slots left empty while you own something for them count on the Profile button. Only the page does this,
   remembering what it has shown on this device; nothing about the farm changes until you tap Wear. */
const GEAR_SEEN = () => 'bramblebrook-gear-seen-' + ((typeof mv !== 'undefined' && mv.user) || 'local');
function gearSeen() { try { return new Set(JSON.parse(localStorage.getItem(GEAR_SEEN()) || '[]')); } catch (e) { return new Set(); } }
function gearMarkSeen(ids) { try { const s = gearSeen(); ids.forEach(id => s.add(id)); localStorage.setItem(GEAR_SEEN(), JSON.stringify([...s])); } catch (e) { /* storage blocked */ } }
const gearEmptyFillable = () => GEAR_SLOTS().filter(slot => !gearOf(slot) && Object.keys(state.inv).some(id => isGear(id) && have(id) > 0 && I.items[id].slot === slot)).length;
function gearNudge() {
  if (ENGINE || (typeof mv !== 'undefined' && mv.replaying) || !state || sheetOpen() || $('#scene-root').innerHTML || (typeof tour !== 'undefined' && tour)) return;
  const seen = gearSeen(), worn = gearWorn();
  const fresh = Object.keys(state.inv).filter(id => isGear(id) && have(id) > 0 && !seen.has(id) && !worn.includes(id));
  if (!fresh.length) return;
  gearMarkSeen(fresh);
  const rows = fresh.map(id => { const it = I.items[id], cur = gearOf(it.slot), L = gearLines(id);
    return `<div class="store-item gear-new${rarClass(id)}">${pic(id, 40)}<div class="what"><b>${esc(itemName(id))}</b><small>${esc(L.slot)} · ${esc(L.on)}${L.fx ? ` · ${esc(L.fx)}` : ''}</small>
      <small class="${cur ? 'muted' : 'gear-empty'}">${cur ? `Instead of your ${esc(itemName(cur))}` : `Your ${esc(L.slot.toLowerCase())} slot is empty`}</small></div>
      <button class="btn small${cur ? '' : ' sun'}" data-act="gear-on" data-id="${id}">Wear it</button></div>`; }).join('');
  play('chime');
  openSheet(`<div class="gear-new-head"><span class="emo" style="--s:44px">🛡️</span><h2>${fresh.length > 1 ? 'New battle gear' : 'New battle gear!'}</h2></div>
    <p class="sub">Wear it to hit village bosses harder and fight better in the training yard.</p>${rows}
    <div class="sheet-btns"><button class="btn small ghost" data-act="sheet-close">Later</button><button class="btn small" data-act="tab" data-tab="profile">See all my gear</button></div>`);
}

/* Bag > Sheet: the six slots, the set bonus and what it all adds up to */
function gearCard() {
  const owned = Object.keys(I.items).filter(id => isGear(id) && have(id) > 0);
  const slotBtn = ([slot, label]) => {
    const id = gearOf(slot);
    return id ? `<button class="gear-slot${rarClass(id)}" data-act="item" data-id="${id}">${pic(id, 32)}<span><small>${esc(label)}</small><b>${esc(itemName(id))}</b>${gearLv(id) ? `<i class="gear-lv">+${gearLv(id)}</i>` : ''}</span></button>`
      : `<button class="gear-slot empty" data-act="gear-pick" data-slot="${slot}"><span class="emo" style="--s:28px">＋</span><span><small>${esc(label)}</small><b>${owned.some(x => I.items[x].slot === slot) ? 'Choose' : 'Empty'}</b></span></button>`;
  };
  // you in the middle wearing it all, the armour on the left and what you hold on the right
  const S = Object.fromEntries(GEARC().slots.map(s => [s[0], s]));
  const side = ids => `<div class="doll-side">${ids.filter(k => S[k]).map(k => slotBtn(S[k])).join('')}</div>`;
  const slots = `${side(['head', 'body', 'feet'])}<div class="doll-hero">${heroFig(128, 's')}</div>${side(['weapon', 'offhand', 'cloak'])}`;
  const sets = gearSets(), worn = gearWorn();
  const tiers = {};
  for (const id of worn) tiers[I.items[id].tier] = (tiers[I.items[id].tier] || 0) + 1;
  const setLine = Object.entries(tiers).sort((a, b) => b[1] - a[1]).map(([t, n]) => `${esc(gearTierName(t))} ${n}/${GEARC().setSize}${n >= GEARC().setSize ? ' ✓' : ''}`).join(' · ');
  const m = gearRaid('might'), g = gearRaid('magic');
  return `<div class="card"><div class="row between"><h2>Battle gear</h2><span class="chip plain">${worn.length}/6 worn</span></div>
    ${worn.length || setLine ? `<p class="sub">` : ''}${worn.length ? `On village bosses: ⚔️ Strike +${m}% · ✨ Cast +${g}%${sets.length ? ` (with a +${GEARC().setBonus * sets.length}% set bonus)` : ''}.` : ''}${setLine ? ` Sets: ${setLine}.` : ''}</p>
    ${worn.length ? '' : '<div class="perk-tags start"><span>🐉 Boss drops</span><span>🍎 War shop</span><span>✨ 3 of a set: bonus</span></div>'}
    ${peopleLive() ? `<div class="gear-doll">${slots}</div>` : `<div class="gear-grid">${GEARC().slots.map(slotBtn).join('')}</div>`}
    ${have('boss_rune') || owned.length ? `<p class="sub">🔷 ${fmtN(have('boss_rune'))} Battle Runes for enchanting (tap a piece). Enchanting goes up to level ${enchantCap()} at your Crafting level.</p>` : ''}</div>`;
}
/* You, standing and wearing your gear (Max chose whole outfits over piece-by-piece): the gear tier you wear most picks
   one of three outfits drawn for your race (1 leather, 2 mail, 3 plate; compose_people.py puts your own head on it),
   and your weapon and shield are held, drawn at the figure's own pixel size (32px gear art on a 64px figure).
   view: 'e' side on, facing right (fights), 's' facing you (the gear screen). */
function heroFit() {
  const worn = gearWorn();
  if (!worn.length) return 0;
  const n = {};
  for (const id of worn) { const t = I.items[id].tier || 1; n[t] = (n[t] || 0) + 1; }
  const tier = +Object.keys(n).sort((a, b) => n[b] - n[a] || b - a)[0];
  return tier <= 3 ? 1 : tier <= 7 ? 2 : 3;
}
const wpnHold = id => /book|tome|grimoire/.test(id) ? 'book' : /orb/.test(id) ? 'orb' : 'blade';
function heroFig(S, view = 'e') {
  const f = state.face, lvl = heroFit(), P = I.people || {};
  const key = lvl && P[`fit:${f}:${lvl}:${view}`] ? `fit:${f}:${lvl}:${view}` : `${view === 'e' ? 'side' : 'face'}:${f}`;
  const body = peopleCell(key, S);
  if (!body) return playerPic(Math.round(S * 0.6));
  const w = gearOf('weapon'), o = gearOf('offhand'), g = Math.round(S / 2);
  return `<span class="hero-fig v-${view} r-${state.race || 'human'}" style="--hs:${S}px" aria-hidden="true">${o ? `<i class="hf hf-off">${pic(o, g)}</i>` : ''}<i class="hf hf-body">${body}</i>${w ? `<i class="hf hf-wpn ${wpnHold(w)}">${pic(w, g)}</i>` : ''}</span>`;
}
function gearSheet(slot) {
  const owned = Object.keys(I.items).filter(id => isGear(id) && have(id) > 0 && I.items[id].slot === slot);
  openSheet(`<h2>${esc(gearSlotName(slot))}</h2>${owned.length ? owned.sort((a, b) => I.items[b].tier - I.items[a].tier).map(id => `<div class="store-item${rarClass(id)}">${pic(id, 32)}<div class="what"><b>${esc(itemName(id))}${gearLv(id) ? ` +${gearLv(id)}` : ''}</b><small>Tier ${I.items[id].tier} · ${esc(gearLines(id).on)}</small></div>
      ${gearOf(slot) === id ? '<span class="chip plain">Worn</span>' : `<button class="btn small" data-act="gear-on" data-id="${id}">Wear</button>`}</div>`).join('')
    : `<p class="muted">Nothing for this slot yet.</p><div class="perk-tags start"><span>🐉 Boss drops</span><span>🍎 War shop</span></div>`}
    <div class="sheet-btns"><button class="btn small ghost" data-act="sheet-close">Close</button></div>`);
}
