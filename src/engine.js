// Rules engine for Network Wars. This module has no DOM access and no hidden
// state. A game state is a plain JSON object, so it can be saved and restored.
// RULES.md gives the source for each rule.

export const FACTIONS = ['Red', 'Green', 'Yellow', 'Blue', 'Purple'];
export const HUMAN = 0;
export const COLS = 6;
export const ROWS = 7;
export const NODES_PER_FACTION = 6;
export const NODE_COUNT = FACTIONS.length * NODES_PER_FACTION;
export const ARMIES_PER_FACTION = 20;
export const NODES_TO_WIN = 24;
// A faction fears a neighbour only if the neighbour has more than this many
// times its own armies.
export const THREAT_FACTOR = 1.25;

// ---------------------------------------------------------------- randomness

// A game holds one random stream per faction for battle coins, plus one stream
// for reinforcement order. Each stream is a mulberry32 generator whose whole
// state is one uint32 in `streams`.
const SHUFFLE_STREAM = FACTIONS.length;

function nextRandom(streams, i) {
  streams[i] = (streams[i] + 0x6d2b79f5) >>> 0;
  let t = streams[i];
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function shuffled(items, random) {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// ---------------------------------------------------------- board generation

// Returns, for each node index, the indexes of the linked nodes. Two nodes are
// linked if their grid cells touch horizontally, vertically or diagonally.
export function linksFor(cells) {
  const nodeAt = new Map(cells.map((cell, node) => [cell, node]));
  return cells.map((cell) => {
    const col = cell % COLS;
    const row = Math.floor(cell / COLS);
    const linked = [];
    for (let r = row - 1; r <= row + 1; r++) {
      for (let c = col - 1; c <= col + 1; c++) {
        if (r < 0 || r >= ROWS || c < 0 || c >= COLS) continue;
        const node = nodeAt.get(r * COLS + c);
        if (node !== undefined && !(r === row && c === col)) linked.push(node);
      }
    }
    return linked;
  });
}

// Returns the connected groups of the nodes for which `include` returns true.
function connectedGroups(links, include) {
  const seen = new Set();
  const groups = [];
  for (let start = 0; start < links.length; start++) {
    if (seen.has(start) || !include(start)) continue;
    const group = [start];
    seen.add(start);
    for (let i = 0; i < group.length; i++) {
      for (const next of links[group[i]]) {
        if (seen.has(next) || !include(next)) continue;
        seen.add(next);
        group.push(next);
      }
    }
    groups.push(group);
  }
  return groups;
}

function pickCells(random) {
  const all = Array.from({ length: COLS * ROWS }, (_, i) => i);
  for (;;) {
    const cells = shuffled(all, random).slice(0, NODE_COUNT).sort((a, b) => a - b);
    if (connectedGroups(linksFor(cells), () => true).length === 1) return cells;
  }
}

// Returns, for each faction, the strengths of its large nodes. The faction's
// other nodes have strength 1. Every faction totals ARMIES_PER_FACTION.
function dealLargeArmies(random) {
  const gaussian = Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
  const teams = FACTIONS.length;
  const maxPerFaction = NODES_PER_FACTION - 1;
  const singles = Math.trunc(NODE_COUNT / 2 + gaussian * NODE_COUNT * 0.06);
  const largeTotal = Math.min(teams * maxPerFaction, Math.max(teams * 2, NODE_COUNT - singles));

  const largeCounts = Array(teams).fill(2);
  for (let placed = teams * 2; placed < largeTotal; ) {
    const faction = Math.floor(random() * teams);
    if (largeCounts[faction] >= maxPerFaction) continue;
    largeCounts[faction]++;
    placed++;
  }
  return largeCounts.map((count) => {
    const mass = ARMIES_PER_FACTION - NODES_PER_FACTION + count;
    return Array.from({ length: count }, (_, i) => Math.floor(mass / count) + (i < mass % count ? 1 : 0));
  });
}

// Splits a faction's large armies into clusters that are placed on linked nodes.
function clustersFor(armies, random) {
  if (armies.length === 2) return random() < 0.5 ? [[armies[0]], [armies[1]]] : [armies];
  const clusters = [];
  let i = 0;
  if (armies.length % 2) {
    clusters.push(armies.slice(0, 3));
    i = 3;
  }
  for (; i < armies.length; i += 2) clusters.push(armies.slice(i, i + 2));
  return clusters;
}

// Returns `size` linked free nodes, or null if no such cluster exists.
function findCluster(size, links, isFree, random) {
  for (const start of shuffled(links.map((_, i) => i), random)) {
    if (!isFree(start)) continue;
    if (size === 1) return [start];
    const near = shuffled(links[start].filter(isFree), random);
    if (size === 2 && near.length) return [start, near[0]];
    if (size === 3 && near.length >= 2) return [start, near[0], near[1]];
    if (size === 3 && near.length === 1) {
      const far = shuffled(links[near[0]].filter((n) => n !== start && isFree(n)), random);
      if (far.length) return [start, near[0], far[0]];
    }
  }
  return null;
}

function placeArmies(links, random) {
  const owner = Array(NODE_COUNT).fill(-1);
  const army = Array(NODE_COUNT).fill(1);
  const isFree = (node) => owner[node] === -1;
  const deal = dealLargeArmies(random);

  for (let faction = 0; faction < deal.length; faction++) {
    for (const cluster of clustersFor(deal[faction], random)) {
      const nodes = findCluster(cluster.length, links, isFree, random);
      if (!nodes) return null;
      nodes.forEach((node, i) => {
        owner[node] = faction;
        army[node] = cluster[i];
      });
    }
  }
  const singles = deal.flatMap((armies, faction) => Array(NODES_PER_FACTION - armies.length).fill(faction));
  const free = owner.flatMap((o, node) => (o === -1 ? [node] : []));
  shuffled(singles, random).forEach((faction, i) => {
    owner[free[i]] = faction;
  });
  return { owner, army };
}

// The same seed always produces the same board and the same battle coins.
export function newGame(seed) {
  seed >>>= 0;
  const setup = [seed];
  const random = () => nextRandom(setup, 0);
  let cells;
  let placed = null;
  while (!placed) {
    cells = pickCells(random);
    placed = placeArmies(linksFor(cells), random);
  }
  const streams = Array.from({ length: FACTIONS.length + 1 }, () => Math.floor(random() * 4294967296));
  const state = { seed, cells, ...placed, streams, round: 1, winner: null, lost: false };
  settleAlliances(state, linksFor(cells));
  return state;
}

// ---------------------------------------------------------------- alliances

// A state holds these alliance fields. All of them are fixed at the start of a
// round, except where noted.
//   threat[f]     The strongest neighbour of f, by total armies, if it exceeds
//                 f's own total by THREAT_FACTOR. Otherwise null.
//   bonds[f][g]   True if f and g are neighbours and have the same threat.
//   allies[f][g]  True if f and g are allied. The human can accept an offer
//                 during a round, which sets this at once.
//   notice[g]     True if the human's alliance with g ends after this round.
//   closed[g]     True if g offers the human no alliance in this round, because
//                 the human attacked g or has just broken an alliance with g.

const grid = (value) => FACTIONS.map((_, f) => FACTIONS.map((_, g) => value(f, g)));

export const isAllied = (state, f, g) => state.allies[f][g];
export const isHostile = (state, f, g) => f !== g && !isAllied(state, f, g);
export const hasOffer = (state, bot) =>
  !isOver(state) && state.bonds[HUMAN][bot] && !isAllied(state, HUMAN, bot) && !state.closed[bot];

// Starts a round. Two neighbouring factions with the same threat are allied,
// and every other alliance ends. Bots always agree. The human's alliances
// continue under the same rule, but a new one needs the human's acceptance.
//
// A faction without a threat has no ally. That always includes the strongest
// faction, so universal peace is impossible.
export function settleAlliances(state, links) {
  const strength = FACTIONS.map(() => 0);
  const neighbours = FACTIONS.map(() => new Set());
  state.owner.forEach((f, node) => {
    strength[f] += state.army[node];
    for (const n of links[node]) if (state.owner[n] !== f) neighbours[f].add(state.owner[n]);
  });
  // The earlier faction in turn order wins a tie.
  state.threat = neighbours.map((set, own) => {
    const strongest = [...set].sort((f, g) => strength[g] - strength[f] || f - g)[0];
    return strength[strongest] > THREAT_FACTOR * strength[own] ? strongest : null;
  });
  state.bonds = grid((f, g) => neighbours[f].has(g) && state.threat[f] !== null && state.threat[f] === state.threat[g]);

  const before = state.allies ?? grid(() => false);
  const notice = state.notice ?? FACTIONS.map(() => false);
  state.allies = grid((f, g) => {
    if (f !== HUMAN && g !== HUMAN) return state.bonds[f][g];
    return state.bonds[f][g] && before[f][g] && !notice[f] && !notice[g];
  });
  state.closed = notice;
  state.notice = FACTIONS.map(() => false);
}

export function acceptOffer(state, bot) {
  if (!hasOffer(state, bot)) throw new Error(`${FACTIONS[bot]} does not offer an alliance`);
  state.allies[HUMAN][bot] = true;
  state.allies[bot][HUMAN] = true;
}

// Gives or withdraws notice. The alliance protects both sides until the round
// ends, so the human cannot break it and attack in the same turn.
export function setNotice(state, bot, value) {
  if (isOver(state) || !isAllied(state, HUMAN, bot)) throw new Error(`${FACTIONS[bot]} is not your ally`);
  state.notice[bot] = value;
}

// -------------------------------------------------------------------- rules

export const isOver = (state) => state.winner !== null || state.lost;

export function countNodes(owner) {
  const counts = Array(FACTIONS.length).fill(0);
  for (const faction of owner) counts[faction]++;
  return counts;
}

export function canAttack(state, links, from, to) {
  return (
    !isOver(state) &&
    state.army[from] > 1 &&
    isHostile(state, state.owner[from], state.owner[to]) &&
    links[from].includes(to)
  );
}

function updateResult(state) {
  const counts = countNodes(state.owner);
  const winner = counts.findIndex((n) => n >= NODES_TO_WIN);
  if (winner !== -1) state.winner = winner;
  if (counts[HUMAN] === 0 || (winner !== -1 && winner !== HUMAN)) state.lost = true;
}

// Resolves one battle, mutates `state`, and returns an event that describes it.
// `event.steps` lists the [attacker, defender] strengths after each loss.
export function attack(state, links, from, to) {
  if (!canAttack(state, links, from, to)) throw new Error(`Illegal attack from ${from} to ${to}`);
  const attacker = state.owner[from];
  const defender = state.owner[to];
  if (attacker === HUMAN) state.closed[defender] = true;
  const hits = (faction) => nextRandom(state.streams, faction) < 0.5;
  const steps = [];
  let a = state.army[from];
  let d = state.army[to];

  // The attacker first gets two coin flips that the defender does not return.
  for (let i = 0; i < 2; i++) {
    if (d > 0 && hits(attacker)) steps.push([a, --d]);
  }
  // Then both sides flip in every round. Both flips happen even if the first
  // one removes the last defender, so a defender can end with 0 armies.
  while (d > 0 && a > 1) {
    const defenderLoses = hits(attacker);
    const attackerLoses = hits(defender);
    if (defenderLoses) d--;
    if (attackerLoses) a--;
    if (defenderLoses || attackerLoses) steps.push([a, d]);
  }

  const captured = d === 0 && a > 1;
  state.army[from] = 1;
  state.army[to] = captured ? a - 1 : d;
  if (captured) {
    state.owner[to] = attacker;
    updateResult(state);
  }
  return { type: 'attack', faction: attacker, defender, from, to, steps, captured, left: state.army[to] };
}

const ownGroups = (state, links, faction) => connectedGroups(links, (n) => state.owner[n] === faction);

// Returns the nodes of a group that are linked to a hostile node.
const frontierOf = (state, links, group) =>
  group.filter((node) => links[node].some((n) => isHostile(state, state.owner[node], state.owner[n])));

// Returns true if reinforcements would be lost because the faction's largest
// group touches only allies.
export function isEnclosed(state, links, faction) {
  const groups = ownGroups(state, links, faction);
  const size = Math.max(...groups.map((g) => g.length));
  return groups.filter((g) => g.length === size).every((g) => !frontierOf(state, links, g).length);
}

// Adds armies equal to the size of the faction's largest connected group. The
// armies are spread evenly over the frontier of that group. Links to allies are
// not frontier, so a group that touches only allies gets nothing.
export function reinforce(state, links, faction) {
  const random = () => nextRandom(state.streams, SHUFFLE_STREAM);
  const groups = shuffled(ownGroups(state, links, faction), random);
  groups.sort((x, y) => y.length - x.length);
  const added = {};
  if (groups.length) {
    const border = shuffled(frontierOf(state, links, groups[0]), random);
    for (let i = 0; border.length && i < groups[0].length; i++) {
      const node = border[i % border.length];
      state.army[node]++;
      added[node] = (added[node] ?? 0) + 1;
    }
  }
  return { type: 'reinforce', faction, added };
}

// Returns the weakest linked hostile node, or null. The first link wins a tie.
export function weakestEnemy(state, links, node) {
  let best = null;
  for (const n of links[node]) {
    if (!isHostile(state, state.owner[node], state.owner[n])) continue;
    if (best === null || state.army[n] < state.army[best]) best = n;
  }
  return best;
}

// Plays the attacks of one bot. The bot visits the nodes that it owned at the
// start of the turn once each, strongest first. A node attacks its weakest
// linked enemy if that enemy is strictly weaker. After a capture, the army that
// moved keeps attacking under the same rule. No random number affects a choice.
export function botAttacks(state, links, faction) {
  const events = [];
  const order = state.owner
    .flatMap((owner, node) => (owner === faction ? [node] : []))
    .map((node) => ({ node, army: state.army[node] }))
    .sort((x, y) => y.army - x.army);

  for (let { node } of order) {
    for (;;) {
      const target = weakestEnemy(state, links, node);
      if (target === null || state.army[node] < 2 || state.army[node] <= state.army[target]) break;
      const event = attack(state, links, node, target);
      events.push(event);
      if (isOver(state)) return events;
      if (!event.captured) break;
      node = target;
    }
  }
  return events;
}

// Ends the human turn: reinforces the human, plays all four bots, and settles
// the alliances of the next round. Returns every attack and reinforcement in
// order so that the UI can animate them.
export function endTurn(state, links) {
  if (isOver(state)) throw new Error('The game is over');
  const events = [reinforce(state, links, HUMAN)];
  for (let faction = 1; faction < FACTIONS.length; faction++) {
    if (!state.owner.includes(faction)) continue;
    events.push(...botAttacks(state, links, faction));
    if (isOver(state)) return events;
    events.push(reinforce(state, links, faction));
  }
  state.round++;
  settleAlliances(state, links);
  return events;
}
