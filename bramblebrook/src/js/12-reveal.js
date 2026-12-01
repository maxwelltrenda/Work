/* ---------- gradual reveal: tabs, sub-tabs, skills and systems appear as they become useful ----------
   After the prologue, the town opens up over the first week: board on day 2, almanac day 3, inn day 5, bestiary day 7.
   The fighting half comes the same way rather than all at the prologue's end: the army and the Long Road on day 2,
   village wars on day 3 (or as soon as you live in a village), farmhands on day 4, and weekend events the first
   weekend there's a mission you can actually do. Anything you've already started stays open. */
const FEATURES = {
  'tab:fish': () => chapterDone('prologue') || lvl('fishing') > 1,
  'tab:make': () => chapterDone('prologue') || lvl('crafting') > 1,
  'farm:orchard': () => unlocked('orchard'),
  'farm:animals': () => unlocked('coop'),
  'farm:pets': () => (C.core.pets || []).some(p => unlocked(p.unlock)),
  'wilds:mine': () => unlocked('mine'),
  'wilds:stair': () => stairOpen(),
  'town:inn': () => chapterDone('prologue') && dayNumber() >= 5 && (I.advs.some(a => state.advDone[a.id] || reqMet(a.req)) || openDelves().length > 0),
  'bag:bestiary': () => (chapterDone('prologue') && dayNumber() >= 7) || Object.keys(state.bestiary || {}).length > 0,
  'make:favs': () => perkRank('favs') > 0,
  'make:kitchen': () => unlocked('kitchen'),
  'make:bench': () => unlocked(C.core.workbench.unlock),
  'make:cellar': () => unlocked(C.core.cellar.unlock),
  'town:board': () => chapterDone('prologue') && dayNumber() >= 2,
  'town:village': () => ONLINE.social && chapterDone('prologue'),
  'town:army': () => !!C.army && (!!state.army || (chapterDone('prologue') && dayNumber() >= 2)),
  'events': () => chapterDone('prologue') && (!!state.event || eventJoinable()),
  'hunts': () => !!C.hunts && chapterDone('prologue') && !!myClass() && (featureOn('town:inn') || !!(state.hunts && state.hunts.won)),   // fought in the inn's training yard
  'road': () => !!C.road && !!C.army && (roadAt() > 0 || featureOn('town:army')),
  'town:war': () => ONLINE.social && chapterDone('prologue') && (dayNumber() >= 3 || !!state.vperks || (state.stats.warwins || 0) > 0),
  'town:hands': () => ONLINE.social && chapterDone('prologue') && (dayNumber() >= 4 || (state.stats.hired || 0) > 0),
  'chatbar': () => ONLINE.social && chapterDone('prologue'),
  'town:mail': () => state.mail.length > 0,
  'bag:almanac': () => chapterDone('prologue') && dayNumber() >= 3,
  'bag:feats': () => chapterDone('prologue') || Object.keys(state.ach).length > 0,
  'market:perks': () => chapterDone('prologue') || Object.keys(state.perks || {}).length > 0,
  'bag:perks': () => featureOn('market:perks'),
  'town:yard': () => featureOn('town:inn'),
  'town:boss': () => featureOn('town:village'),
  'town:warshop': () => featureOn('town:war'),
  'skill:fishing': () => featureOn('tab:fish'),
  'skill:crafting': () => featureOn('tab:make'),
  'skill:mining': () => unlocked('mine'),
  'skill:cooking': () => unlocked('kitchen'),
  'daily': () => chapterDone('prologue'),
  'festival': () => chapterDone('fair'),
  'exchange': () => unlocked('merchant'),
  'upgrades': () => unlocked('forge'),
};
const FEATURE_NAMES = {
  'tab:fish': 'Fishing, on the Wilds page.', 'tab:make': 'The workshop, on the Farm page: craft goods worth more.',
  'farm:orchard': 'The orchard, on the Farm page.', 'farm:animals': 'Animals, on the Farm page.', 'farm:pets': 'Pets, on the Farm page.',
  'wilds:mine': 'The Mine, on the Wilds page.', 'wilds:stair': 'The Lantern Stair, on the Wilds page: light lanterns to make everything sell for more.', 'town:inn': 'The Lantern & Ladle inn, on the Wilds page: quests and delves, and its training yard on the Battle page.', 'bag:bestiary': 'The bestiary, on your Profile.',
  'make:favs': 'Favourites, under Make on the Farm page.', 'make:kitchen': 'Cooking, on the Farm page.', 'make:bench': 'The workbench, on the Farm page.', 'make:cellar': 'The cellar, on the Farm page.',
  'hunts': 'Hunts, in the training yard on the Battle page: a featured fight every day, a named hunt every week and one every month.',
  'events': 'Weekend events, on the Battle page: every Friday to Monday a new theme, with missions and rewards.',
  'road': 'The Long Road, on the Battle page: one goal at a time through the fighting half of the valley, with a title at the end of every chapter.',
  'town:army': 'Your army, on the Battle page: claim lands past the hedges, raise buildings and train crews to fight in wars and against bosses.',
  'town:war': 'Village wars, on the Battle page: raid other villages with your neighbours for coins and War Spoils.',
  'town:board': 'Chores and daily gifts, on the Farm page.', 'town:village': 'Villages, on the Village page: team up with other players.', 'town:hands': 'Farmhands, on the Village page: hire other players to hit bosses harder.', 'chatbar': 'Chat, just above the page buttons: the newest from the world, your village and your messages. Tap one to talk.', 'market:perks': 'Perks, on your Profile: spend points on bonuses.',
  'festival': 'Seasonal festivals, under Chores on the Farm page.', 'exchange': 'The Valley Exchange, in the Market.',
};
const featureOn = k => !FEATURES[k] || !!FEATURES[k]();
const tabOn = t => featureOn('tab:' + t);
const subOn = (t, s) => featureOn(`${t}:${s}`);
const skillOn = sk => featureOn('skill:' + sk);
/* Announces each feature the first time it becomes available. Existing saves learn the current set silently. */
function checkReveals(silent) {
  if (!state.revealed) state.revealed = {};
  const fresh = !Object.keys(state.revealed).length;
  const news = [];
  for (const k of Object.keys(FEATURES)) {
    if (state.revealed[k] || !featureOn(k)) continue;
    state.revealed[k] = now();
    if (!silent && !fresh && FEATURE_NAMES[k]) news.push(FEATURE_NAMES[k]);
  }
  // several at once arrive as one notification, not a pile
  if (news.length === 1) toast(`New: ${news[0]}`, 'lvl', 5000);
  else if (news.length) toast(`New in the valley\n${news.join('\n')}`, 'lvl', 4500 + news.length * 1200);
  if (fresh) state.revealed._init = now();
}
const isNew = key => !!(state.revealed && state.revealed[key] && state.revealed._init && state.revealed[key] > state.revealed._init && !(state.visited || {})[key]);
function markVisited(key) { if (!state.visited) state.visited = {}; state.visited[key] = now(); }
