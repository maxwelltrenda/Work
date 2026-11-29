// The army through the server engine: every army move, in order, with the farm's own clock.
// node tools/replay/army-test.js   (after ./build.sh)
const fs = require('fs'), path = require('path');
const DIR = path.join(__dirname, '../../supabase/functions/_engine');
require(DIR + '/engine.js');
const E = globalThis.__engine; E.load(JSON.parse(fs.readFileSync(DIR + '/content.json', 'utf8')));
const s0 = E.fresh();
s0.coins = 5e6; s0.story.done.prologue = 1;
Object.assign(s0.inv, { plank: 500, block: 300, nails: 400, ironbar: 50, wheat: 400, stew: 30, trout: 40, boot: 3 });
let t = s0.created + 3600e3;
const h = (act, d = {}) => ({ n: 'h', a: { act, d }, t: (t += 4000) });
const moves = [h('army-land'), h('army-build', { l: '0', b: 'barracks' })];
for (let i = 1; i < 10; i++) moves.push(h('army-land'));
['palisade', 'granary', 'rookery', 'forge', 'kennels', 'lantern', 'magetower', 'shrine', 'stone'].forEach((b, j) => moves.push(h('army-build', { l: String(j + 1), b })));
[0, 1, 2, 3, 4].forEach(l => moves.push(h('army-up', { l: String(l) })));
moves.push(h('army-up', { l: '0' }));                      // past the tier cap: refused
moves.push(h('army-feed', { id: 'stew', n: 'all' }), h('army-feed', { id: 'boot', n: 'all' }), h('army-feed-crops'));
moves.push(h('army-train', { l: '0' }), h('army-train'));
t += 6 * 3600e3; moves.push(h('army-grain'));
moves.push(h('army-land'));                                // into the Ashen Fells, if Power allows
moves.push(h('army-down', { l: '9' }), h('army-build', { l: '9', b: 'barracks' }));
const r = E.replay(s0, moves, { at: t + 1000 });
const a = r.state.army, fail = [];
const ok = (c, m) => { if (!c) fail.push(m); console.log((c ? 'ok   ' : 'FAIL ') + m); };
ok(!r.notes.length, 'no engine notes ' + (r.notes.length ? r.notes.join(' | ') : ''));
ok(a && a.lands.length >= 10, `${a.lands.length} lands held`);
ok(a.lands[0].t === 2, 'barracks at tier 2 (tier 3 waits for the next region)');
ok(r.state.inv.boot === 3, 'an old boot is not food');
ok(!r.state.inv.wheat && !r.state.inv.stew, 'crops and stew went to the mess');
ok(a.lands.filter(Boolean).every(sp => sp.c === 0 || sp.c === 5 * sp.t), 'crews trained to full where war buildings stand');
ok(a.pow.atk > 0 && a.pow.def > 0 && a.pow.spy > 0 && a.pow.watch > 0, 'all four stats: ' + JSON.stringify(a.pow));
ok(a.shrine === 1, 'shrine tier 1 reported for the server');
ok(a.lands[9] && a.lands[9].b === 'barracks' && a.lands[9].c === 0, 'tore down the waystone and raised a barracks');
ok(E.farmValue(r.state) > 100000, 'the army counts toward the farm\'s value: ' + E.farmValue(r.state));
const again = E.replay(s0, moves, { at: t + 1000 });
ok(again.hash === r.hash, 'replays the same twice');
process.exit(fail.length ? 1 : 0);
