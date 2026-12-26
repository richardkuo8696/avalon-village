// 電腦玩家：只用 viewFor() 給的資訊思考，所以不會偷看。
import { isGood, EVIL_COUNT, failsNeeded } from './engine.js';

function combos(list, k) {
  if (k === 0) return [[]];
  return list.flatMap((x, i) => combos(list.slice(i + 1), k - 1).map((c) => [x, ...c]));
}
const choose = (n, k) => { let r = 1; for (let i = 0; i < k; i++) r = (r * (n - i)) / (i + 1); return r; };
const FAIL = 0.75; // 壞人在任務中出失敗的機率

/** 列出「誰是壞人」的每種可能，再用公開紀錄和自己知道的事算出各自的可能性。 */
export function worlds(v, me) {
  const good = isGood(v.role);
  const known = good ? Object.entries(v.sees).filter(([, k]) => k === 'evil').map(([id]) => id) : [];
  const lady = v.ladyKnown ?? {};
  let total = 0;
  const list = [];
  for (const set of combos(v.order, EVIL_COUNT[v.order.length])) {
    if (good === set.includes(me)) continue;
    if (known.some((id) => !set.includes(id))) continue;
    if (Object.entries(lady).some(([id, ok]) => ok === set.includes(id))) continue;
    let w = 1;
    for (const r of v.results) {
      const k = r.team.filter((id) => set.includes(id)).length;
      w *= r.fails > k ? 0 : choose(k, r.fails) * FAIL ** r.fails * (1 - FAIL) ** (k - r.fails);
    }
    for (const h of v.history) {
      const dirty = h.team.some((id) => set.includes(id));
      for (const id of set) if (id !== me) w *= h.votes[id] === dirty ? 1.15 : 0.85;
    }
    if (w > 0) { list.push({ set, w }); total += w; }
  }
  return list.map((x) => ({ set: x.set, p: x.w / total }));
}

const failChance = (ws, team, need) => ws.reduce((t, x) => t + (team.filter((id) => x.set.includes(id)).length >= need ? x.p : 0), 0);

/** 每個人是壞人的機率。 */
export function suspicion(v, me, ws = worlds(v, me)) {
  return Object.fromEntries(v.order.map((id) => [id, ws.reduce((t, x) => t + (x.set.includes(id) ? x.p : 0), 0)]));
}

const lowest = (ids, sus, k, rng) => [...ids].map((id) => [id, sus[id] + rng() * 0.06]).sort((a, b) => a[1] - b[1]).slice(0, k).map((x) => x[0]);

/** 回傳這個電腦玩家現在該做的動作（沒事就回傳 null）。 */
export function botAction(v, me, rng = Math.random) {
  const good = isGood(v.role);
  const ws = worlds(v, me);
  const sus = suspicion(v, me, ws);
  const mates = good ? [] : [me, ...Object.keys(v.sees)];
  const at = (a) => ({ ...a, step: v.step });

  switch (v.phase) {
    case 'reveal': return v.ready.includes(me) ? null : at({ type: 'ready' });
    case 'team': {
      if (v.leader !== me) return null;
      if (v.team.length === v.teamSize) return at({ type: 'propose' });
      const pool = v.order.filter((id) => !v.team.includes(id));
      if (!v.team.includes(me)) return at({ type: 'pick', id: me });
      const clean = good ? pool : pool.filter((id) => !mates.includes(id));
      return at({ type: 'pick', id: lowest(clean.length ? clean : pool, sus, 1, rng)[0] });
    }
    case 'vote': {
      if (v.myVote !== null) return null;
      if (v.leader === me) return at({ type: 'vote', yes: true });
      if (!good) {
        const inTeam = v.team.some((id) => mates.includes(id));
        return at({ type: 'vote', yes: inTeam ? rng() < 0.85 : v.rejects < 4 && rng() < 0.35 });
      }
      if (v.rejects === 4) return at({ type: 'vote', yes: true }); // 第五次否決會直接輸
      const best = lowest(v.order, sus, v.teamSize, () => 0);
      const gap = failChance(ws, v.team, v.failsNeeded) - failChance(ws, best, v.failsNeeded);
      const yes = gap < 0.12 ? rng() < 0.92 : gap < 0.25 ? rng() < 0.35 : rng() < 0.05;
      return at({ type: 'vote', yes });
    }
    case 'quest': {
      if (!v.team.includes(me) || v.myCard !== null) return null;
      if (good) return at({ type: 'card', ok: true });
      const need = v.failsNeeded;
      const evilIn = v.team.filter((id) => mates.includes(id)).length;
      const lost = v.results.filter((r) => r.success).length;
      const hide = v.quest === 0 && lost === 0 ? 0.5 : 0.1;
      if (evilIn < need) return at({ type: 'card', ok: true });
      return at({ type: 'card', ok: evilIn > need && v.team.find((id) => mates.includes(id)) !== me ? rng() < 0.6 : rng() < hide });
    }
    case 'lady': {
      if (v.lady.holder !== me) return null;
      const pool = v.order.filter((id) => id !== me && !v.lady.past.includes(id));
      return at({ type: 'lady', id: lowest(pool, Object.fromEntries(pool.map((id) => [id, -Math.abs(sus[id])])), 1, rng)[0] });
    }
    case 'finale': {
      if (v.role === 'assassin' && v.reason === 'quests-good' && !v.killed) return at({ type: 'kill', id: guessMerlin(v, mates, rng) });
      if (good && !v.myGuess) {
        const pool = v.order.filter((id) => id !== me);
        return at({ type: 'guess', id: lowest(pool, Object.fromEntries(pool.map((id) => [id, -sus[id]])), 1, rng)[0] });
      }
      return null;
    }
    default: return null;
  }
}

/** 梅林通常會避開有壞人的隊伍，看誰投票最準。 */
function guessMerlin(v, mates, rng) {
  const pool = v.order.filter((id) => !mates.includes(id));
  const s = Object.fromEntries(pool.map((id) => [id, 0]));
  for (const h of v.history) {
    const dirty = h.team.some((id) => mates.includes(id));
    for (const id of pool) s[id] -= h.votes[id] === !dirty ? 1 : -0.5;
  }
  return lowest(pool, s, 1, () => rng() * 100)[0];
}
