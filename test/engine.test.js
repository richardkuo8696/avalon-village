import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, act, advance, viewFor, sight, waitingFor, buildRoles, isGood, failsNeeded, TEAM_SIZE, EVIL_COUNT } from '../src/engine.js';
import { botAction } from '../src/bots.js';

const ids = (n) => Array.from({ length: n }, (_, i) => 'p' + i);
const rngOf = (seed) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
const by = (s, role) => s.order.find((id) => s.roles[id] === role);
const all = (s, f) => s.order.reduce((x, id) => act(x, id, f(id)), s);
const start = (n, o) => advance(all(createGame(ids(n), o, rngOf(n)), () => ({ type: 'ready' })));
const propose = (s, team) => { const l = s.order[s.leader]; for (const id of team) s = act(s, l, { type: 'pick', id }); return act(s, l, { type: 'propose' }); };
const vote = (s, yes) => all(s, () => ({ type: 'vote', yes }));
function quest(s, fails) {
  const size = TEAM_SIZE[s.order.length][s.quest];
  const evil = s.order.filter((id) => !isGood(s.roles[id])).slice(0, fails);
  const good = s.order.filter((id) => isGood(s.roles[id])).slice(0, size - fails);
  s = advance(vote(propose(s, [...evil, ...good]), true));
  for (const id of s.team) s = act(s, id, { type: 'card', ok: !evil.includes(id) });
  return s;
}

test('人數、陣營、隊伍大小表', () => {
  for (let n = 5; n <= 10; n++) {
    const r = buildRoles(n, { percival: true, morgana: true, mordred: true, oberon: true });
    assert.equal(r.length, n);
    assert.equal(r.filter((x) => !isGood(x)).length, EVIL_COUNT[n]);
    assert.ok(r.includes('merlin') && r.includes('assassin'));
  }
  assert.deepEqual(TEAM_SIZE[5], [2, 3, 2, 3, 3]);
  assert.throws(() => createGame(ids(4)));
  assert.throws(() => createGame(ids(11)));
});

test('第 4 個任務 7 人以上要兩張失敗', () => {
  for (let n = 5; n <= 10; n++) for (let q = 0; q < 5; q++) assert.equal(failsNeeded(n, q), n >= 7 && q === 3 ? 2 : 1);
  let s = start(7);
  for (const f of [0, 1, 0]) s = advance(quest(s, f));
  assert.equal(s.quest, 3);
  s = quest(s, 1);
  assert.equal(s.results[3].success, true);
});

test('誰看得到誰', () => {
  const s = createGame(ids(10), { percival: true, morgana: true, mordred: true, oberon: true }, rngOf(3));
  const see = (r) => Object.fromEntries(Object.entries(sight(s, by(s, r))).map(([k, v]) => [s.roles[k], v]));
  assert.deepEqual(see('merlin'), { ...see('merlin'), assassin: 'evil', morgana: 'evil', oberon: 'evil' });
  assert.ok(!('mordred' in see('merlin')));
  assert.deepEqual(Object.keys(see('percival')).sort(), ['merlin', 'morgana']);
  assert.deepEqual(new Set(Object.values(see('percival'))), new Set(['magic']));
  assert.deepEqual(Object.keys(see('assassin')).sort(), ['mordred', 'morgana']);
  assert.deepEqual(see('oberon'), {});
  assert.deepEqual(see('loyal'), {});
});

test('平手算否決、隊長輪替、連續五次否決壞人贏', () => {
  let s = start(6);
  const l0 = s.leader;
  s = propose(s, s.order.slice(0, 2));
  s = s.order.reduce((x, id, i) => act(x, id, { type: 'vote', yes: i < 3 }), s);
  assert.equal(s.history[0].approved, false);
  s = advance(s);
  assert.equal(s.leader, (l0 + 1) % 6);
  assert.equal(s.rejects, 1);
  for (let i = 0; i < 4; i++) s = advance(vote(propose(s, s.order.slice(0, 2)), false));
  assert.equal(s.phase, 'finale');
  assert.equal(s.reason, 'rejects');
  for (const id of waitingFor(s)) s = act(s, id, { type: 'guess', id: s.order.find((x) => x !== id) });
  assert.equal(s.winner, 'evil');
});

test('否決次數在隊伍通過後歸零', () => {
  let s = start(5);
  s = advance(vote(propose(s, s.order.slice(0, 2)), false));
  assert.equal(s.rejects, 1);
  s = advance(vote(propose(s, s.order.slice(0, 2)), true));
  assert.equal(s.phase, 'quest');
  assert.equal(s.rejects, 0);
});

test('好人不能出失敗；非隊長、重複、過期動作無效', () => {
  let s = start(5);
  const notLeader = s.order.find((_, i) => i !== s.leader);
  assert.equal(act(s, notLeader, { type: 'pick', id: 'p0' }), s);
  assert.equal(act(s, s.order[s.leader], { type: 'propose' }), s);
  assert.equal(act(s, s.order[s.leader], { type: 'pick', id: 'p0', step: s.step - 1 }), s);
  const g = s.order.filter((id) => isGood(s.roles[id])).slice(0, 2);
  s = advance(vote(propose(s, g), true));
  assert.equal(act(s, g[0], { type: 'card', ok: false }), s);
  const once = act(s, g[0], { type: 'card', ok: true });
  assert.equal(act(once, g[0], { type: 'card', ok: true }), once);
});

test('三次成功後刺客猜梅林：猜中壞人贏，猜錯好人贏', () => {
  for (const [role, winner] of [['merlin', 'evil'], ['percival', 'good']]) {
    let s = start(5);
    for (let i = 0; i < 3; i++) s = advance(quest(s, 0));
    assert.equal(s.phase, 'finale');
    assert.equal(act(s, by(s, 'morgana'), { type: 'kill', id: by(s, 'merlin') }), s);
    s = act(s, by(s, 'assassin'), { type: 'kill', id: by(s, role) });
    assert.equal(viewFor(s, 'p0').roles, null);
    for (const id of waitingFor(s)) s = act(s, id, { type: 'guess', id: s.order.find((x) => x !== id) });
    assert.equal(s.winner, winner);
  }
});

test('猜魔王預設不影響勝負；開啟最後希望後，過半好人猜中可逆轉', () => {
  for (const [lastHope, winner] of [[false, 'evil'], [true, 'good']]) {
    let s = start(5, { lastHope });
    for (let i = 0; i < 3; i++) s = advance(quest(s, 1));
    assert.equal(s.reason, 'quests-evil');
    const boss = by(s, 'assassin');
    for (const id of waitingFor(s)) s = act(s, id, { type: 'guess', id: boss });
    assert.equal(s.winner, winner);
  }
});

test('湖中女神：第 2、3、4 任務後使用，只有持有者看得到，不能查當過持有者的人', () => {
  let s = start(7, { lady: true });
  const h0 = s.lady.holder;
  s = advance(quest(s, 0));
  assert.equal(s.phase, 'team');
  s = advance(quest(s, 1));
  assert.equal(s.phase, 'lady');
  const target = s.order.find((id) => id !== h0);
  s = act(s, h0, { type: 'lady', id: target });
  assert.equal(viewFor(s, h0).ladySaw.good, isGood(s.roles[target]));
  assert.equal(viewFor(s, target).ladySaw, null);
  s = advance(s);
  assert.equal(s.lady.holder, target);
  s = advance(quest(s, 0));
  assert.equal(act(s, target, { type: 'lady', id: h0 }), s);
});

test('給玩家的畫面不洩漏別人的身分、投票與任務牌', () => {
  let s = createGame(ids(7), {}, rngOf(9));
  const blob = (id) => JSON.stringify({ ...viewFor(s, id), role: null, roleSet: null, sees: null, options: null });
  for (const id of s.order) assert.ok(!/merlin|assassin|morgana|percival|minion|loyal/.test(blob(id)));
  s = advance(all(s, () => ({ type: 'ready' })));
  s = propose(s, s.order.slice(0, 2));
  s = act(s, 'p0', { type: 'vote', yes: false });
  assert.equal(viewFor(s, 'p1').votes, null);
  assert.ok(!('cards' in viewFor(s, 'p1')));
});

test('電腦玩家能把每種人數都玩到結束，而且雙方都有機會贏', () => {
  const wins = { good: 0, evil: 0 };
  for (let g = 0; g < 1200; g++) {
    const n = 5 + (g % 6);
    const rng = rngOf(g * 7919 + 1);
    let s = createGame(ids(n), { mordred: g % 2 === 0, oberon: g % 3 === 0, lady: n >= 7, lastHope: g % 5 === 0 }, rng);
    let guard = 0;
    while (s.phase !== 'end') {
      assert.ok(guard++ < 2000, `卡在 ${s.phase}`);
      const w = waitingFor(s);
      if (!w.length) { const t = advance(s); assert.notEqual(t, s); s = t; continue; }
      const t = act(s, w[0], botAction(viewFor(s, w[0]), w[0], rng));
      assert.notEqual(t, s, `${s.phase} 的動作無效`);
      s = t;
    }
    wins[s.winner]++;
  }
  console.log('電腦對戰勝場', wins);
  assert.ok(wins.good > 200 && wins.evil > 200);
});

test('每種人數配每種角色組合：人數、陣營都對，發牌不多不少', () => {
  const keys = ['percival', 'morgana', 'mordred', 'oberon', 'lady', 'lastHope'];
  for (let n = 5; n <= 10; n++) for (let m = 0; m < 64; m++) {
    const o = Object.fromEntries(keys.map((k, i) => [k, !!(m >> i & 1)]));
    const list = buildRoles(n, o);
    assert.equal(list.length, n);
    assert.equal(list.filter((r) => !isGood(r)).length, EVIL_COUNT[n]);
    for (const r of ['merlin', 'assassin']) assert.equal(list.filter((x) => x === r).length, 1);
    assert.equal(list.includes('percival'), o.percival);
    for (const r of ['morgana', 'mordred', 'oberon']) if (!o[r]) assert.ok(!list.includes(r));
    const s = createGame(Array.from({ length: n }, (_, i) => 'p' + i), o);
    assert.deepEqual(Object.values(s.roles).sort(), [...list].sort());
  }
});

test('天黑請閉眼：招呼只有互相看得到的壞人能打、收得到；可以關掉', () => {
  const o = { percival: true, morgana: true, mordred: true, oberon: true };
  let s = all(createGame(ids(10), o, rngOf(5)), () => ({ type: 'ready' }));
  assert.equal(s.phase, 'night');
  const [a, m, ob, me] = ['assassin', 'morgana', 'oberon', 'merlin'].map((r) => by(s, r));
  s = act(s, a, { type: 'wink', id: m });
  for (const [x, y] of [[a, ob], [ob, a], [me, a], [a, me]]) assert.equal(act(s, x, { type: 'wink', id: y }), s);
  assert.deepEqual(viewFor(s, m).winks, [a]);
  for (const id of s.order) if (id !== m) assert.deepEqual(viewFor(s, id).winks, []);
  s = advance(s);
  assert.equal(s.phase, 'team');
  assert.equal(viewFor(s, m).winks, undefined);
  assert.equal(all(createGame(ids(5), { night: false }), () => ({ type: 'ready' })).phase, 'team');
});
