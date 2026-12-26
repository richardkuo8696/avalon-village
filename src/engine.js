// 阿瓦隆規則引擎：純函式狀態機，不碰畫面也不碰網路。只有房主的裝置會持有完整狀態。

export const TEAM_SIZE = {
  5: [2, 3, 2, 3, 3], 6: [2, 3, 4, 3, 4], 7: [2, 3, 3, 4, 4],
  8: [3, 4, 4, 5, 5], 9: [3, 4, 4, 5, 5], 10: [3, 4, 4, 5, 5],
};
export const EVIL_COUNT = { 5: 2, 6: 2, 7: 3, 8: 3, 9: 3, 10: 4 };
export const MIN_PLAYERS = 5;
export const MAX_PLAYERS = 10;

export const ROLES = {
  merlin: { good: true }, percival: { good: true }, loyal: { good: true },
  assassin: { good: false }, morgana: { good: false }, mordred: { good: false }, oberon: { good: false }, minion: { good: false },
};
export const isGood = (role) => ROLES[role].good;

export const DEFAULT_OPTIONS = { percival: true, morgana: true, mordred: false, oberon: false, lady: false, lastHope: false, night: true };

/** 天黑請閉眼的流程。只看場上有哪些角色（大家都知道的事），每個人聽到的都一樣。 */
export function nightScript(roles) {
  return [
    { who: 'close', ms: 4200 },
    { who: 'evil', ms: 8500 },
    { who: 'merlin', ms: 8000 },
    ...(roles.includes('percival') ? [{ who: 'percival', ms: 8000 }] : []),
    { who: 'dawn', ms: 3000 },
  ];
}
export const nightMs = (s) => nightScript(Object.values(s.roles)).reduce((n, x) => n + x.ms, 0);

/** 第 4 個任務在 7 人以上需要兩張失敗才算失敗。 */
export const failsNeeded = (n, quest) => (n >= 7 && quest === 3 ? 2 : 1);

/** 依人數與選項組出角色；壞人名額不夠時，先放刺客，再依序放選到的特殊壞人。 */
export function buildRoles(n, options) {
  const evilN = EVIL_COUNT[n];
  const evil = ['assassin'];
  for (const r of ['morgana', 'mordred', 'oberon']) if (options[r] && evil.length < evilN) evil.push(r);
  while (evil.length < evilN) evil.push('minion');
  const good = ['merlin'];
  if (options.percival) good.push('percival');
  while (good.length < n - evilN) good.push('loyal');
  return [...good, ...evil];
}

export function shuffle(list, rng = Math.random) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function createGame(playerIds, options = {}, rng = Math.random) {
  const n = playerIds.length;
  if (!TEAM_SIZE[n]) throw new Error(`需要 ${MIN_PLAYERS} 到 ${MAX_PLAYERS} 人`);
  const opts = { ...DEFAULT_OPTIONS, ...options };
  const roles = shuffle(buildRoles(n, opts), rng);
  const leader = Math.floor(rng() * n);
  return {
    order: [...playerIds],
    roles: Object.fromEntries(playerIds.map((id, i) => [id, roles[i]])),
    options: opts,
    phase: 'reveal',
    step: 0, // 每次換階段就加一，讓過期的動作失效
    ready: [],
    winks: [], // 夜裡壞人之間偷偷打的招呼 { by, to }
    leader,
    quest: 0,
    rejects: 0,
    team: [],
    votes: {},
    cards: {},
    results: [], // { team, fails, success }
    history: [], // { quest, leader, team, votes, approved }
    // 湖中女神一開始在首任隊長右手邊（順位的上一位）
    lady: opts.lady ? { holder: playerIds[(leader + n - 1) % n], past: [], target: null, log: [] } : null,
    guesses: {},
    kill: null,
    winner: null,
    reason: null,
  };
}

const goto = (s, phase, extra = {}) => ({ ...s, ...extra, phase, step: s.step + 1 });
const score = (s, ok) => s.results.filter((r) => r.success === ok).length;
const goodIds = (s) => s.order.filter((id) => isGood(s.roles[id]));
const assassinOf = (s) => s.order.find((id) => s.roles[id] === 'assassin');

function newRound(s, { quest = s.quest, rejects = 0 } = {}) {
  return goto(s, 'team', { leader: (s.leader + 1) % s.order.length, quest, rejects, team: [], votes: {}, cards: {} });
}

/** 好人湊滿三次成功：壞人猜梅林，同時好人猜魔王。壞人先達標：只剩好人猜魔王。 */
function toFinale(s, reason) {
  return goto(s, 'finale', { reason, guesses: {}, kill: null });
}

function settleFinale(s) {
  const needKill = s.reason === 'quests-good';
  if (needKill && !s.kill) return s;
  const boss = assassinOf(s);
  const goods = goodIds(s);
  if (!goods.every((id) => s.guesses[id])) return s;
  let winner;
  let reason = s.reason;
  if (needKill) {
    const hit = s.roles[s.kill] === 'merlin';
    winner = hit ? 'evil' : 'good';
    reason = hit ? 'merlin-found' : 'merlin-safe';
  } else {
    winner = 'evil';
    const right = goods.filter((id) => s.guesses[id] === boss).length;
    if (s.options.lastHope && right > goods.length / 2) { winner = 'good'; reason = 'last-hope'; }
  }
  return goto(s, 'end', { winner, reason });
}

/** 套用玩家動作。不合法就原封不動回傳同一個 state。 */
export function act(s, pid, a) {
  if (!s.order.includes(pid) || (a.step !== undefined && a.step !== s.step)) return s;
  const n = s.order.length;
  switch (a.type) {
    case 'ready': {
      if (s.phase !== 'reveal' || s.ready.includes(pid)) return s;
      const ready = [...s.ready, pid];
      return ready.length === n ? goto(s, s.options.night ? 'night' : 'team', { ready }) : { ...s, ready };
    }
    case 'wink': { // 只有互相看得到的壞人能打招呼
      if (s.phase !== 'night' || isGood(s.roles[pid]) || sight(s, pid)[a.id] !== 'evil' || s.winks.length >= 60) return s;
      return { ...s, winks: [...s.winks, { by: pid, to: a.id }] };
    }
    case 'pick': { // 隊長挑選中，大家都看得到
      if (s.phase !== 'team' || s.order[s.leader] !== pid || !s.order.includes(a.id)) return s;
      const has = s.team.includes(a.id);
      if (!has && s.team.length >= TEAM_SIZE[n][s.quest]) return s;
      return { ...s, team: has ? s.team.filter((x) => x !== a.id) : [...s.team, a.id] };
    }
    case 'propose':
      if (s.phase !== 'team' || s.order[s.leader] !== pid || s.team.length !== TEAM_SIZE[n][s.quest]) return s;
      return goto(s, 'vote', { votes: {} });
    case 'vote': {
      if (s.phase !== 'vote' || pid in s.votes || typeof a.yes !== 'boolean') return s;
      const votes = { ...s.votes, [pid]: a.yes };
      if (Object.keys(votes).length < n) return { ...s, votes };
      const approved = Object.values(votes).filter(Boolean).length > n / 2; // 平手算否決
      const history = [...s.history, { quest: s.quest, leader: pid && s.order[s.leader], team: s.team, votes, approved }];
      return goto(s, 'voteResult', { votes, history });
    }
    case 'card': {
      if (s.phase !== 'quest' || !s.team.includes(pid) || pid in s.cards || typeof a.ok !== 'boolean') return s;
      if (!a.ok && isGood(s.roles[pid])) return s; // 好人只能出成功
      const cards = { ...s.cards, [pid]: a.ok };
      if (Object.keys(cards).length < s.team.length) return { ...s, cards };
      const fails = Object.values(cards).filter((x) => !x).length;
      const results = [...s.results, { team: s.team, fails, success: fails < failsNeeded(n, s.quest) }];
      return goto(s, 'questResult', { cards, results });
    }
    case 'lady': {
      if (s.phase !== 'lady' || s.lady.holder !== pid || a.id === pid || !s.order.includes(a.id) || s.lady.past.includes(a.id)) return s;
      return goto(s, 'ladyResult', { lady: { ...s.lady, target: a.id, log: [...s.lady.log, { by: pid, id: a.id, good: isGood(s.roles[a.id]) }] } });
    }
    case 'kill':
      if (s.phase !== 'finale' || s.reason !== 'quests-good' || s.kill || assassinOf(s) !== pid || !s.order.includes(a.id) || a.id === pid) return s;
      return settleFinale({ ...s, kill: a.id });
    case 'guess':
      if (s.phase !== 'finale' || !isGood(s.roles[pid]) || s.guesses[pid] || a.id === pid || !s.order.includes(a.id)) return s;
      return settleFinale({ ...s, guesses: { ...s.guesses, [pid]: a.id } });
    default:
      return s;
  }
}

/** 結果動畫播完後由房主推進。 */
export function advance(s) {
  switch (s.phase) {
    case 'night': return goto(s, 'team');
    case 'voteResult': {
      if (s.history.at(-1).approved) return goto(s, 'quest', { cards: {}, rejects: 0 });
      return s.rejects === 4 ? toFinale({ ...s, rejects: 5 }, 'rejects') : newRound(s, { rejects: s.rejects + 1 });
    }
    case 'questResult':
      if (score(s, true) === 3) return toFinale(s, 'quests-good');
      if (score(s, false) === 3) return toFinale(s, 'quests-evil');
      // 湖中女神在第 2、3、4 個任務之後使用
      if (s.lady && s.quest >= 1 && s.quest <= 3) return goto(s, 'lady');
      return newRound(s, { quest: s.quest + 1 });
    case 'ladyResult': {
      const { holder, target, past, log } = s.lady;
      return newRound({ ...s, lady: { holder: target, past: [...past, holder], target: null, log } }, { quest: s.quest + 1 });
    }
    default:
      return s;
  }
}

/** 開局時這位玩家看得到誰：evil＝壞人、magic＝梅林或莫甘娜其中之一。 */
export function sight(s, pid) {
  const me = s.roles[pid];
  const out = {};
  for (const id of s.order) {
    if (id === pid) continue;
    const r = s.roles[id];
    if (me === 'merlin' && !isGood(r) && r !== 'mordred') out[id] = 'evil';
    if (me === 'percival' && (r === 'merlin' || r === 'morgana')) out[id] = 'magic';
    if (!isGood(me) && me !== 'oberon' && !isGood(r) && r !== 'oberon') out[id] = 'evil';
  }
  return out;
}

/** 只給某位玩家看的狀態，絕不包含他不該知道的事。 */
export function viewFor(s, pid) {
  const n = s.order.length;
  const end = s.phase === 'end';
  const v = {
    phase: s.phase, step: s.step, order: s.order, options: s.options,
    leader: s.order[s.leader], quest: s.quest, rejects: s.rejects, team: s.team,
    teamSize: TEAM_SIZE[n][s.quest], sizes: TEAM_SIZE[n], failsNeeded: failsNeeded(n, s.quest),
    roleSet: s.order.map((id) => s.roles[id]).sort(),
    results: s.results.map(({ team, fails, success }) => ({ team, fails, success })),
    history: s.history, ready: s.ready,
    voted: Object.keys(s.votes), carded: Object.keys(s.cards),
    lady: s.lady && { holder: s.lady.holder, past: s.lady.past, target: s.lady.target },
    reason: s.reason, winner: s.winner,
    myVote: s.votes[pid] ?? null, myCard: s.cards[pid] ?? null,
    kill: end ? s.kill : null, killed: !!s.kill, guessed: end ? Object.keys(s.guesses) : pid in s.guesses ? [pid] : [], // 只有好人能猜，公開會洩漏陣營
    boss: null, roles: null, guesses: null, votes: null, ladySaw: null, role: null, sees: {},
  };
  if (s.phase === 'voteResult') v.votes = s.votes;
  if (end) Object.assign(v, { roles: s.roles, guesses: s.guesses, boss: assassinOf(s) });
  if (s.roles[pid]) {
    v.role = s.roles[pid];
    v.sees = sight(s, pid);
    if (s.phase === 'night') v.winks = (s.winks ?? []).filter((x) => x.to === pid).map((x) => x.by);
    v.myGuess = s.guesses[pid] ?? null;
    // 自己用湖中女神查過的結果，之後一直記得
    v.ladyKnown = Object.fromEntries((s.lady?.log ?? []).filter((x) => x.by === pid).map((x) => [x.id, x.good]));
    if (s.phase === 'ladyResult' && s.lady.holder === pid) v.ladySaw = { id: s.lady.target, good: isGood(s.roles[s.lady.target]) };
  }
  return v;
}

/** 目前在等哪些人。 */
export function waitingFor(s) {
  switch (s.phase) {
    case 'reveal': return s.order.filter((id) => !s.ready.includes(id));
    case 'team': return [s.order[s.leader]];
    case 'vote': return s.order.filter((id) => !(id in s.votes));
    case 'quest': return s.team.filter((id) => !(id in s.cards));
    case 'lady': return [s.lady.holder];
    case 'finale': return [
      ...(s.reason === 'quests-good' && !s.kill ? [assassinOf(s)] : []),
      ...goodIds(s).filter((id) => !s.guesses[id]),
    ];
    default: return [];
  }
}
