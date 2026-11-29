// The Long Road through the server engine: claims, a chapter's title, skipping and wearing titles.
// node tools/replay/road-test.js   (after ./build.sh)
const fs = require('fs'), path = require('path');
const DIR = path.join(__dirname, '../../supabase/functions/_engine');
require(DIR + '/engine.js');
const E = globalThis.__engine; E.load(JSON.parse(fs.readFileSync(DIR + '/content.json', 'utf8')));
const s0 = E.fresh();
s0.coins = 50000; s0.story.done.prologue = 1;
Object.assign(s0.inv, { plank: 60, wheat: 200 });
let t = s0.created + 3600e3;
const h = (act, d = {}) => ({ n: 'h', a: { act, d }, t: (t += 3000) });
const moves = [
  h('road-claim'),                                   // nothing done yet: refused
  h('army-land'), h('road-claim'),
  h('army-build', { l: '0', b: 'barracks' }), h('road-claim'),
  h('army-feed', { id: 'wheat', n: '20' }), h('road-claim'),
  h('army-train'), h('road-claim'),
  h('army-land'), h('army-land'), h('road-claim'),   // 3 lands: chapter one's title
  h('road-skip'),                                    // not an online goal: refused
  h('road-title', { i: '-1' }), h('road-title', { i: '0' }),
];
const r = E.replay(s0, moves, { at: t + 1000 });
const R = r.state.road, fail = [];
const ok = (c, m) => { if (!c) fail.push(m); console.log((c ? 'ok   ' : 'FAIL ') + m); };
ok(!r.notes.length, 'no engine notes ' + r.notes.join(' | '));
ok(R && R.i === 5, `five goals claimed (at ${R && R.i})`);
ok(R && R.titles[0] === 'Hedge-Warden' && R.title === 'Hedge-Warden', 'chapter one ends in a title, worn: ' + JSON.stringify(R));
ok(r.state.army.fed === 20, 'rations sent are counted: ' + r.state.army.fed);
ok(r.state.inv.plank > 0, 'goods from the rewards arrived: ' + r.state.inv.plank + ' planks');
// an online goal can be skipped, an offline one can't
const s1 = JSON.parse(JSON.stringify(r.state)); s1.road.i = 10;   // "Join a village"
const r2 = E.replay(s1, [h('road-skip')], { at: t + 9000 });
ok(r2.state.road.i === 11, 'an online goal can be skipped');
ok(E.replay(s0, moves, { at: t + 1000 }).hash === r.hash, 'replays the same twice');
process.exit(fail.length ? 1 : 0);
