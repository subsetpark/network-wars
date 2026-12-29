import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../src/engine.js';

// Builds a state from rows of text. Each cell is a faction letter and a
// strength, such as "R3", or ".." for no node.
function board(...rows) {
  const cells = [], owner = [], army = [];
  rows.forEach((row, r) => row.trim().split(/\s+/).forEach((text, c) => {
    if (text === '..') return;
    cells.push(r * E.COLS + c);
    owner.push('RGYBP'.indexOf(text[0]));
    army.push(Number(text.slice(1)));
  }));
  const state = { seed: 1, cells, owner, army, streams: [1, 2, 3, 4, 5, 6], round: 1, winner: null, lost: false };
  return { state, links: E.linksFor(cells) };
}
// Returns the exact probability that an attack captures the target.
function captureOdds(a, d) {
  if (a < 2) return 0;
  // loop[x][y] is the probability of capture when the paired flips begin with x
  // attackers and y defenders. Rounds without a loss are conditioned out, which
  // leaves three outcomes with equal probability.
  const loop = Array.from({ length: a + 1 }, (_, x) => Array(d + 1).fill(x > 1 ? 1 : 0));
  for (let x = 2; x <= a; x++) {
    for (let y = 1; y <= d; y++) loop[x][y] = (loop[x - 1][y - 1] + loop[x][y - 1] + loop[x - 1][y]) / 3;
  }
  const after = (hits) => loop[a][Math.max(0, d - hits)];
  return after(0) / 4 + after(1) / 2 + after(2) / 4;
}

const deal = (state, f) => state.army.filter((_, i) => state.owner[i] === f).sort().join('');
const DEALS = ['111188', '111566', '114455', '134444'];

test('the opening board of the original app, from a published screenshot, fits the deal rules', () => {
  const { state } = board(
    '.. .. B8 R1 P5 G6',
    'Y5 G1 B8 P6 P6 G6',
    '.. Y5 .. R1 .. G5',
    'B1 .. R1 B1 Y1 ..',
    '.. .. B1 P1 P1 ..',
    'Y4 R6 R5 G1 .. P1',
    'Y4 .. R6 G1 Y1 B1',
  );
  assert.equal(state.cells.length, E.NODE_COUNT);
  for (let f = 0; f < 5; f++) assert.ok(DEALS.includes(deal(state, f)), deal(state, f));
});

test('generated boards are connected, balanced and use only the four known deals', () => {
  const seen = new Set();
  for (let seed = 0; seed < 3000; seed++) {
    const s = E.newGame(seed);
    const links = E.linksFor(s.cells);
    assert.deepEqual(E.countNodes(s.owner), [6, 6, 6, 6, 6]);
    for (let f = 0; f < 5; f++) { assert.ok(DEALS.includes(deal(s, f))); seen.add(deal(s, f)); }
    const reached = new Set([0]);
    for (const n of reached) links[n].forEach((m) => reached.add(m));
    assert.equal(reached.size, 30);
    // Large armies of 6, 6 and 5 are always placed as one linked group.
    for (let f = 0; f < 5; f++) if (deal(s, f) === '111566') {
      const big = s.owner.flatMap((o, i) => (o === f && s.army[i] > 1 ? [i] : []));
      assert.ok(big.some((x) => big.every((y) => x === y || links[x].includes(y))));
    }
  }
  assert.equal(seen.size, 4);
});

test('the same seed gives the same board and the same dice', () => {
  const play = () => {
    const s = E.newGame(99);
    return [JSON.stringify(s), JSON.stringify(E.endTurn(s, E.linksFor(s.cells))), JSON.stringify(s)];
  };
  assert.deepEqual(play(), play());
});

test('capture odds match the published table and simulated battles', () => {
  for (const [a, d, p] of [[2, 1, .833], [2, 2, .444], [3, 2, .741], [4, 4, .45], [6, 3, .927], [8, 8, .464], [10, 12, .238], [20, 20, .478]]) {
    assert.ok(Math.abs(captureOdds(a, d) - p) < 6e-4, `${a} against ${d}`);
    let wins = 0;
    const streams = [a, d, 3, 4, 5, 6];
    for (let i = 0; i < 20000; i++) {
      const g = board(`R${a} G${d} B1`);
      g.state.streams = streams;
      if (E.attack(g.state, g.links, 0, 1).captured) wins++;
    }
    assert.ok(Math.abs(wins / 20000 - p) < 0.015, `${a} against ${d}: ${wins / 20000}`);
  }
});

test('battle results: source keeps 1, survivors minus one move, a repelled defender may have 0', () => {
  let zeros = 0;
  for (let i = 0; i < 2000; i++) {
    const { state, links } = board('R4 G3 B1');
    state.streams = [i, i * 7 + 1, 3, 4, 5, 6];
    const e = E.attack(state, links, 0, 1);
    const [a, d] = e.steps.at(-1);
    assert.equal(state.army[0], 1);
    assert.equal(state.army[1], e.captured ? a - 1 : d);
    assert.equal(state.owner[1], e.captured ? 0 : 1);
    if (!e.captured && d === 0) zeros++;
  }
  assert.ok(zeros > 0);
});

test('illegal attacks are rejected', () => {
  const { state, links } = board('R1 G1 R3 R2 .. G1');
  for (const [from, to] of [[0, 1], [2, 3], [2, 4], [2, 0]]) assert.throws(() => E.attack(state, links, from, to));
});

test('reinforcements equal the largest group and go evenly to its border', () => {
  const { state, links } = board('R1 R1 R1 R1 G1 R1');
  E.reinforce(state, links, 0);
  assert.deepEqual(state.army, [1, 1, 1, 5, 1, 1]);

  const two = board('G1 R1 R1 R1 R1 G1', 'G1 .. R1 .. .. ..');
  E.reinforce(two.state, two.links, 0);
  const extra = [1, 4].map((n) => two.state.army[n] - 1).sort();
  assert.deepEqual(extra, [2, 3]);
  assert.equal(two.state.army[2] + two.state.army[3], 2);
});

test('a bot attacks its weakest strictly weaker neighbour and chains with the moved army', () => {
  const { state, links } = board('G60 R3 B2 Y1 .. R1');
  assert.deepEqual(E.botAttacks(state, links, 1).map((e) => [e.from, e.to]), [[0, 1], [1, 2], [2, 3]]);

  const pick = board('R3 G60 R2');
  assert.equal(E.botAttacks(pick.state, pick.links, 1)[0].to, 2);

  const equal = board('G4 R4');
  assert.equal(E.botAttacks(equal.state, equal.links, 1).length, 0);
});

test('a bot visits its nodes strongest first', () => {
  const { state, links } = board('G5 R1 .. .. G60 R1', '.. .. .. .. .. ..');
  assert.equal(E.botAttacks(state, links, 1)[0].from, 2);
});

test('24 nodes wins at once, and losing every node ends the game', () => {
  const rows = ['R1 R1 R1 R1 R1 R1', 'R1 R1 R1 R1 R1 R1', 'R1 R1 R1 R1 R1 R1', 'R1 R1 R1 R1 R60 G1', 'G1 G1 G1 G1 G1 G1'];
  const win = board(...rows);
  E.attack(win.state, win.links, 22, 23);
  assert.equal(win.state.winner, 0);
  assert.equal(win.state.lost, false);
  assert.throws(() => E.endTurn(win.state, win.links));

  const wiped = board('R1 G60 B1');
  E.botAttacks(wiped.state, wiped.links, 1);
  assert.equal(wiped.state.lost, true);
  assert.equal(wiped.state.winner, null);
});

test('full games finish, and red wins some and loses some when it plays like a bot', () => {
  let won = 0;
  for (let seed = 0; seed < 500; seed++) {
    const s = E.newGame(seed);
    const links = E.linksFor(s.cells);
    while (!E.isOver(s)) {
      E.botAttacks(s, links, E.HUMAN);
      if (!E.isOver(s)) E.endTurn(s, links);
      assert.ok(s.round < 1000, `seed ${seed} did not finish`);
    }
    if (s.winner === E.HUMAN) won++;
  }
  console.log(`red playing the bot policy won ${won} of 500`);
  assert.ok(won > 0 && won < 500);
});
