// A farm raid's loss reaching the farm that was hit: a grant of {_lost: n} the owner never played is taken off at
// their next save (never below 0), and the raider's own grant pays out as a move.
// node tools/replay/raid-test.js   (after ./build.sh)
const fs = require('fs'), path = require('path');
const DIR = path.join(__dirname, '../../supabase/functions/_engine');
require(DIR + '/engine.js');
const E = globalThis.__engine; E.load(JSON.parse(fs.readFileSync(DIR + '/content.json', 'utf8')));
const fail = [], ok = (c, m) => { if (!c) fail.push(m); console.log((c ? 'ok   ' : 'FAIL ') + m); };
const s0 = E.fresh(); s0.coins = 50000;
const t = s0.created + 3600e3;
// the farm hit: no moves of its own, the loss waits as a grant and is paid at the save
let r = E.replay(s0, [], { at: t, server: { grants: { 7: { coins: 0, xp: 0, items: { _lost: 12000 } } } } });
ok(r.state.coins === 38000, `the loss comes off at the next save: ${r.state.coins}`);
ok(r.used.includes('7'), 'and the grant is marked used');
r = E.replay(s0, [], { at: t, server: { grants: { 8: { coins: 0, xp: 0, items: { _lost: 999999 } } } } });
ok(r.state.coins === 0, 'never below nothing: ' + r.state.coins);
ok(!Object.keys(r.state.inv).some(k => k.startsWith('_')), 'nothing odd lands in the bag');
// the raider plays their grant as a move, like a war raid
r = E.replay(s0, [{ n: 'grant', a: { g: '9', c: 19526, xp: 10, why: 'farmraid' }, t: t + 1000 }], { at: t + 2000, server: { grants: { 9: { coins: 19526, xp: 10, items: {} } } } });
ok(r.state.coins === 69526 + 500, 'the raider gets the coins, and 500 more for the Night Raider feat: ' + r.state.coins);
ok(r.state.stats.farmraids === 1 && !!r.state.ach.farmraid1, 'the won raid is counted and the feat earned');
// a title the server awards (the Blood Moon's Moonbreakers) lands in the titles you can wear
r = E.replay(s0, [], { at: t, server: { grants: { 10: { coins: 0, xp: 0, items: { _title: 'Moonbreaker (2026)' } } } } });
ok(r.state.road && r.state.road.titles.includes('Moonbreaker (2026)') && r.state.road.title === 'Moonbreaker (2026)', 'an awarded title is worn: ' + JSON.stringify(r.state.road));
process.exit(fail.length ? 1 : 0);
