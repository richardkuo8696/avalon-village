import test from 'node:test';
import assert from 'node:assert/strict';
import { Host } from '../src/host.js';

function table(humans, options = {}) {
  let t = 1e12;
  const real = Date.now;
  Date.now = () => t;
  const inbox = {};
  const h = new Host({ id: 'h', name: '房主', avatar: 0, send: (id, p) => { inbox[id] = structuredClone(p); } });
  for (let i = 1; i < humans; i++) h.join('g' + i, { name: '客人' + i, avatar: 0 });
  h.apply('h', { type: 'options', options });
  return { h, inbox, step: (ms) => { t += ms; h.tick(t); }, done: () => { Date.now = real; } };
}

test('大廳：頭像不重複、補電腦、開始遊戲', () => {
  const { h, inbox, done } = table(3);
  assert.equal(new Set(h.players.map((p) => p.avatar)).size, 3);
  h.apply('g1', { type: 'start' }); // 客人不能開始
  assert.equal(h.game, null);
  h.apply('h', { type: 'start' });
  assert.equal(h.players.length, 5);
  assert.ok(inbox.g1.view.role);
  assert.equal(inbox.g1.view.roles, null);
  done();
});

test('真人離線後電腦代打，整局能玩完並發星星', () => {
  const { h, inbox, step, done } = table(2, { lady: true });
  h.apply('h', { type: 'start' });
  let guard = 0;
  while (h.game.phase !== 'end' && guard++ < 5000) {
    step(1000);
    const v = inbox.h.view; // 房主本人自己操作
    if (v.phase === 'reveal') h.apply('h', { type: 'ready' });
    if (v.phase === 'team' && v.leader === 'h') { for (const id of v.order) h.apply('h', { type: 'pick', id }); h.apply('h', { type: 'propose' }); }
    if (v.phase === 'vote') h.apply('h', { type: 'vote', yes: true });
    if (v.phase === 'quest') h.apply('h', { type: 'card', ok: true });
    if (v.phase === 'finale') for (const id of v.order) { h.apply('h', { type: 'guess', id }); h.apply('h', { type: 'kill', id }); }
  }
  assert.equal(h.game.phase, 'end');
  assert.ok(Object.values(inbox.h.stars).some((n) => n >= 2));
  assert.ok(inbox.h.view.roles);
  done();
});

test('重送的動作只算一次；中途加入的人先旁觀', () => {
  const { h, inbox, done } = table(5);
  h.apply('h', { type: 'start' });
  h.handle('g1', { t: 'act', seq: 1, a: { type: 'ready' } });
  h.handle('g1', { t: 'act', seq: 1, a: { type: 'ready' } });
  assert.deepEqual(h.game.ready, ['g1']);
  assert.equal(inbox.g1.ack, 1);
  h.join('late', { name: '晚到', avatar: 3 });
  assert.equal(inbox.late.view.role, null);
  assert.deepEqual(inbox.late.view.sees, {});
  done();
});
