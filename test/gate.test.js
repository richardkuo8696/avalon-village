import test from 'node:test';
import assert from 'node:assert/strict';
import { Gate } from '../src/gate.js';

const run = (g, from, to, mine, far) => { const out = []; for (let t = from; t < to; t += 40) out.push(g.step(t, mine, far)); return out; };

test('朋友沒說話時，我的聲音一直送得出去', () => {
  assert.ok(run(new Gate(), 0, 4000, 0.1, 0).every(Boolean));
});
test('朋友說話、我這邊只有喇叭的回音：擋住，停下後很快恢復', () => {
  const g = new Gate();
  assert.ok(run(g, 0, 3000, 0.05, 0.15).every((x) => !x));
  assert.ok(run(g, 3000, 3300, 0.04, 0).every((x) => !x), '房間裡的餘音也要擋');
  assert.ok(g.step(3500, 0.001, 0));
});
test('朋友說話時我也開口，可以插嘴', () => {
  const g = new Gate();
  run(g, 0, 1000, 0.03, 0.15);
  assert.ok(run(g, 1000, 3000, 0.16, 0.15).every(Boolean));
});
