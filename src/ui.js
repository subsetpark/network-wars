import {
  COLS, FACTIONS, HUMAN, NODES_TO_WIN,
  acceptOffer, attack, canAttack, countNodes, endTurn, hasOffer, isAllied, isEnclosed, isOver, linksFor, newGame, setNotice,
} from './engine.js';
import { load, save } from './store.js';

const $ = (id) => document.getElementById(id);
const SVG = 'http://www.w3.org/2000/svg';
const RADIUS = 36;

// Milliseconds for each coin-flip step and for the pause after each event.
const STEP_MS = 50;
const PAUSE_MS = 190;

const stats = { played: 0, won: 0, streak: 0, best: 0, ...load('stats', {}) };

// `state` is the authoritative game. `view` is the copy that is on the screen,
// which differs from `state` while an animation runs.
let state;
let links;
let view;
let ranked = true; // False when the player repeats a board.
let started = false; // True after the first action, so leaving counts as a loss.
let selected = null;
let busy = false;
let skipping = false;
let wake = null;
let lastBots = null; // The view and events of the last bot phase, for replay.
let nodeEls = [];
let linkEls = [];
let changed = new Set();
let deserters = []; // Bots whose alliance with the human ended by the rule.

const BOTS = FACTIONS.map((_, f) => f).filter((f) => f !== HUMAN);
const names = (factions) => factions.map((f) => FACTIONS[f]).join(' and ');

// ------------------------------------------------------------------ drawing

function el(name, attributes, parent) {
  const node = document.createElementNS(SVG, name);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  parent?.append(node);
  return node;
}

function position(node) {
  const cell = state.cells[node];
  return [(cell % COLS) * 100 + 50, Math.floor(cell / COLS) * 100 + 50];
}

function buildBoard() {
  const svg = $('board');
  svg.replaceChildren();
  linkEls = [];
  links.forEach((linked, a) => {
    for (const b of linked) {
      if (b < a) continue;
      const [x1, y1] = position(a);
      const [x2, y2] = position(b);
      linkEls.push({ a, b, line: el('line', { class: 'link', x1, y1, x2, y2 }, svg) });
    }
  });
  nodeEls = state.cells.map((_, node) => {
    const [x, y] = position(node);
    const g = el('g', { transform: `translate(${x} ${y})`, 'data-node': node, tabindex: 0, role: 'button' }, svg);
    el('rect', { class: 'hit', x: -50, y: -50, width: 100, height: 100 }, g);
    el('circle', { class: 'ring', r: RADIUS + 7 }, g);
    el('circle', { class: 'body', r: RADIUS }, g);
    const text = el('text', { y: 12 }, g);
    return { g, text };
  });
  const defs = el('defs', {}, svg);
  const marker = el('marker', { id: 'head', viewBox: '0 0 10 10', refX: 6, refY: 5, markerWidth: 3.2, markerHeight: 3.2, orient: 'auto' }, defs);
  el('path', { id: 'arrow-head', d: 'M0 0L10 5L0 10z' }, marker);
  el('line', { id: 'arrow', 'marker-end': 'url(#head)', visibility: 'hidden' }, svg);
}

function draw({ active = busy ? null : HUMAN, fighting = [], grew = {} } = {}) {
  const idle = !busy && !isOver(state);
  const isTarget = (n) => idle && selected !== null && canAttack(state, links, selected, n);

  nodeEls.forEach((parts, n) => {
    const faction = view.owner[n];
    const target = isTarget(n);
    const ready = idle && faction === HUMAN && links[n].some((m) => canAttack(state, links, n, m));
    const flags = {
      ready, target,
      selected: idle && selected === n,
      fighting: fighting.includes(n),
      changed: idle && changed.has(n),
      grew: n in grew,
    };
    parts.g.setAttribute('class', ['node', ...Object.keys(flags).filter((key) => flags[key])].join(' '));
    parts.g.style.setProperty('--c', `var(--f${faction})`);
    parts.g.style.setProperty('--body', `var(--f${faction}-body)`);
    parts.g.setAttribute('aria-label', `${FACTIONS[faction]}, ${view.army[n]}${target ? ', can be attacked' : ''}`);
    parts.text.textContent = view.army[n];
  });
  for (const { a, b, line } of linkEls) {
    line.classList.toggle('target', (a === selected && isTarget(b)) || (b === selected && isTarget(a)));
    line.classList.toggle('allied', isAllied(view, view.owner[a], view.owner[b]));
  }

  const counts = countNodes(view.owner);
  $('counts').replaceChildren(...counts.map((count, faction) => {
    const chip = document.createElement('div');
    chip.className = `count${faction === active && !isOver(state) ? ' active' : ''}${count ? '' : ' out'}`;
    chip.style.setProperty('--c', `var(--f${faction})`);
    const relation = relationTo(faction);
    const fears = view.threat[faction];
    if (count && fears !== null) chip.style.setProperty('--fears', `var(--f${fears})`);
    chip.setAttribute('aria-label', [
      `${FACTIONS[faction]}: ${count} nodes`, count && fears !== null ? `fears ${FACTIONS[fears]}` : '', relation,
    ].filter(Boolean).join(', '));
    for (const [name, text] of [['number', count], ['fears', count && fears !== null ? 'fears' : ''], ['relation', relation]]) {
      const span = document.createElement('span');
      span.className = name;
      span.textContent = text;
      chip.append(span);
    }
    return chip;
  }));

  $('end-button').textContent = busy ? 'Skip' : isOver(state) ? 'New game' : 'End turn';
  $('replay-button').disabled = busy || !lastBots;
}

function drawArrow(from, to) {
  const arrow = $('arrow');
  if (from === undefined) return arrow.setAttribute('visibility', 'hidden');
  const [x1, y1] = position(from);
  const [x2, y2] = position(to);
  const length = Math.hypot(x2 - x1, y2 - y1);
  const [ux, uy] = [(x2 - x1) / length, (y2 - y1) / length];
  const edge = RADIUS + 6;
  for (const [key, value] of Object.entries({
    x1: x1 + ux * edge, y1: y1 + uy * edge, x2: x2 - ux * (edge + 4), y2: y2 - uy * (edge + 4), visibility: 'visible',
  })) arrow.setAttribute(key, value);
}

function relationTo(faction) {
  if (faction === HUMAN) return 'You';
  if (isAllied(view, HUMAN, faction)) return view.notice[faction] ? 'Ending' : 'Ally';
  return !busy && hasOffer(view, faction) ? 'Offer' : '';
}

const say = (text) => { $('status').textContent = text; };

function sayTurn() {
  if (state.lost) say(state.winner === null ? 'You have no nodes left.' : `${FACTIONS[state.winner]} took the network.`);
  else if (isOver(state)) say('You took the network.');
  else {
    const offers = BOTS.filter((bot) => hasOffer(state, bot));
    const parts = [`Round ${state.round}. Your turn.`];
    if (deserters.length) parts.push(`${names(deserters)} left your alliance.`);
    if (isEnclosed(state, links, HUMAN)) parts.push('Allies surround your largest group, so you get no reinforcements.');
    else if (offers.length) parts.push(`${names(offers)} ${offers.length > 1 ? 'offer' : 'offers'} an alliance.`);
    else if (!deserters.length) parts.push(`${NODES_TO_WIN} nodes win.`);
    say(parts.join(' '));
  }
}

// ---------------------------------------------------------------- animation

const snapshot = () => structuredClone(state);

function sleep(ms) {
  if (skipping) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    wake = () => { clearTimeout(timer); resolve(); };
  });
}

function skip() {
  skipping = true;
  wake?.();
}

async function play(events) {
  for (const event of events) {
    if (skipping) break;
    const active = event.faction;
    if (event.type === 'attack') {
      const { from, to } = event;
      say(`${FACTIONS[active]} attacks ${FACTIONS[event.defender].toLowerCase()}`);
      drawArrow(from, to);
      draw({ active, fighting: [from, to] });
      await sleep(PAUSE_MS / 2);
      for (const [a, d] of event.steps) {
        view.army[from] = a;
        view.army[to] = d;
        draw({ active, fighting: [from, to] });
        await sleep(STEP_MS);
      }
      view.army[from] = 1;
      view.army[to] = event.left;
      if (event.captured) view.owner[to] = active;
      drawArrow();
      draw({ active, fighting: [to] });
      await sleep(PAUSE_MS / 2);
    } else {
      for (const [node, count] of Object.entries(event.added)) view.army[node] += count;
      say(Object.keys(event.added).length
        ? `${FACTIONS[active]} is reinforced` : `${FACTIONS[active]} touches only allies and gets no armies`);
      draw({ active, grew: event.added });
      await sleep(PAUSE_MS * 1.5);
    }
  }
}

// Plays events from the current view and then shows the authoritative state.
async function animate(events) {
  busy = true;
  skipping = false;
  await play(events);
  busy = false;
  view = snapshot();
  drawArrow();
}

// ------------------------------------------------------------------ actions

// The engine resolves an action completely before its animation starts, and
// the result is saved at that point. Closing the app cannot undo an action.
function persist() {
  save('game', { state, ranked, started });
}

function recordResult(won) {
  if (!ranked) return;
  stats.played++;
  if (won) {
    stats.won++;
    stats.streak++;
    stats.best = Math.max(stats.best, stats.streak);
  } else {
    stats.streak = 0;
  }
  save('stats', stats);
}

function commit() {
  started = true;
  if (isOver(state)) recordResult(!state.lost);
  persist();
}

function finishAction() {
  draw();
  sayTurn();
  if (isOver(state)) showResult();
}

async function humanAttack(from, to) {
  const event = attack(state, links, from, to);
  commit();
  selected = null;
  changed.clear();
  deserters = [];
  await animate([event]);
  // The army that captured a node stays selected so that it can attack again.
  if (event.captured && links[to].some((n) => canAttack(state, links, to, n))) selected = to;
  finishAction();
}

async function humanEndTurn() {
  const before = snapshot();
  const events = endTurn(state, links);
  commit();
  selected = null;
  lastBots = { before, events };
  deserters = isOver(state) ? [] : BOTS.filter((bot) =>
    before.allies[HUMAN][bot] && !before.notice[bot] && !state.allies[HUMAN][bot] && state.owner.includes(bot));
  changed = new Set(state.owner.flatMap((owner, n) => (owner === before.owner[n] ? [] : [n])));
  await animate(events);
  finishAction();
}

async function replayBots() {
  selected = null;
  view = structuredClone(lastBots.before);
  await animate(lastBots.events);
  draw();
  sayTurn();
}

function begin(next, { isRanked = true, wasStarted = false } = {}) {
  state = next;
  links = linksFor(state.cells);
  view = snapshot();
  ranked = isRanked;
  started = wasStarted;
  selected = null;
  lastBots = null;
  changed = new Set();
  deserters = [];
  persist();
  buildBoard();
  draw();
  sayTurn();
}

const randomSeed = () => crypto.getRandomValues(new Uint32Array(1))[0];

// Runs `next` at once, or first asks for a surrender if a game is in progress.
function leaveGame(next) {
  closeDialogs();
  if (!started || isOver(state)) return next();
  $('confirm-text').textContent = ranked
    ? 'Leaving this game counts as a loss.' : 'Leave this game? It does not count in your statistics.';
  $('confirm-yes').onclick = () => {
    closeDialogs();
    recordResult(false);
    next();
  };
  $('confirm').showModal();
}

const startNew = () => begin(newGame(randomSeed()));

// ------------------------------------------------------------------ dialogs

const closeDialogs = () => document.querySelectorAll('dialog[open]').forEach((d) => d.close());

function statsText() {
  if (!stats.played) return 'No finished games yet.';
  const rate = Math.round((stats.won / stats.played) * 100);
  return `Won ${stats.won} of ${stats.played} (${rate}%). Streak ${stats.streak}, best ${stats.best}.`;
}

function showResult() {
  $('result-title').textContent = state.lost ? 'You lost' : 'You won';
  $('result-text').textContent = `${$('status').textContent} Round ${state.round}. ${ranked ? statsText() : 'A repeated board does not count in your statistics.'}`;
  $('result').showModal();
}

// Shows each bot's threat and allies, and the action that the human can take.
function drawAlliances() {
  const threat = state.threat[HUMAN];
  const armies = (f) => state.army.reduce((sum, army, node) => sum + (state.owner[node] === f ? army : 0), 0);
  $('your-threat').textContent = `You have ${armies(HUMAN)} armies and fear ${threat === null ? 'nobody' : FACTIONS[threat].toLowerCase()}.`;
  $('alliance-list').replaceChildren(...BOTS.filter((bot) => state.owner.includes(bot)).map((bot) => {
    const row = document.createElement('div');
    row.className = 'faction';
    row.style.setProperty('--c', `var(--f${bot})`);
    const text = document.createElement('p');
    const name = document.createElement('b');
    name.textContent = FACTIONS[bot];
    const friends = BOTS.filter((other) => isAllied(state, bot, other));
    const fears = state.threat[bot];
    text.append(name, ` has ${armies(bot)} armies and fears ${fears === HUMAN ? 'you' : FACTIONS[fears]?.toLowerCase() ?? 'nobody'}.${friends.length ? ` Allied with ${names(friends).toLowerCase()}.` : ''}`);
    row.append(text);

    const allied = isAllied(state, HUMAN, bot);
    if (allied) text.append(state.notice[bot] ? ' Your alliance ends after this round.' : ' Your ally.');
    const button = document.createElement('button');
    button.type = 'button';
    if (allied) button.textContent = state.notice[bot] ? 'Keep' : 'Break';
    else if (hasOffer(state, bot)) button.textContent = 'Accept';
    else return row;
    button.onclick = () => {
      if (allied) setNotice(state, bot, !state.notice[bot]);
      else acceptOffer(state, bot);
      selected = null;
      started = true;
      persist();
      view = snapshot();
      draw();
      sayTurn();
      drawAlliances();
    };
    row.append(button);
    return row;
  }));
}

async function share() {
  const url = `${location.origin}${location.pathname}#board=${state.seed.toString(36)}`;
  try {
    if (navigator.share) await navigator.share({ title: 'Network Wars', text: 'Try this board', url });
    else {
      await navigator.clipboard.writeText(url);
      say('Link copied.');
    }
    closeDialogs();
  } catch (error) {
    if (error.name !== 'AbortError') {
      closeDialogs();
      say(url);
    }
  }
}

// ------------------------------------------------------------------ install

const installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isApple = /iPhone|iPad|iPod/.test(navigator.userAgent)
  || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
let installPrompt = null;

if (!installed && isApple) {
  $('install-help').textContent = 'To install: open this page in Safari, tap Share, then tap Add to Home Screen. The game then opens full screen and works offline.';
}
addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  installPrompt = event;
  $('install-button').hidden = false;
});
addEventListener('appinstalled', () => { $('install-button').hidden = true; });
$('install-button').onclick = async () => {
  $('install-button').hidden = true;
  await installPrompt.prompt();
};

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch((error) => console.warn('Offline play is unavailable:', error));
}

// -------------------------------------------------------------------- input

// A tap and a drag use the same logic. Pressing one of your nodes selects it,
// and releasing on a linked enemy attacks that enemy.
let pressed = null;
let wasSelected = false;

function press(node) {
  pressed = node;
  wasSelected = node !== null && node === selected;
  if (node === null) return;
  if (isAllied(state, HUMAN, state.owner[node])) say(`${FACTIONS[state.owner[node]]} is your ally.`);
  if (state.owner[node] !== HUMAN) return;
  if (links[node].some((n) => canAttack(state, links, node, n))) {
    selected = node;
    sayTurn();
  } else {
    selected = null;
    say(state.army[node] < 2 ? 'A node needs at least 2 armies to attack.' : 'This node has no enemy to attack.');
  }
  draw();
}

function release(node) {
  if (pressed === null && node === null) selected = null;
  else if (node !== null && selected !== null && canAttack(state, links, selected, node)) {
    humanAttack(selected, node);
    return;
  } else if (node !== selected || (node === pressed && wasSelected)) selected = null;
  draw();
}

const nodeAt = (x, y) => {
  const found = document.elementFromPoint(x, y)?.closest('[data-node]');
  return found ? Number(found.dataset.node) : null;
};
const accepting = () => !busy && !isOver(state);

let pointer = null;
$('board').addEventListener('pointerdown', (event) => {
  if (pointer !== null || !event.isPrimary || event.button !== 0 || !accepting()) return;
  pointer = event.pointerId;
  press(nodeAt(event.clientX, event.clientY));
});
addEventListener('pointerup', (event) => {
  if (event.pointerId !== pointer) return;
  pointer = null;
  if (accepting()) release(nodeAt(event.clientX, event.clientY));
});
addEventListener('pointercancel', (event) => {
  if (event.pointerId === pointer) pointer = null;
});
$('board').addEventListener('keydown', (event) => {
  const node = event.target.closest('[data-node]');
  if (!node || !accepting() || (event.key !== 'Enter' && event.key !== ' ')) return;
  event.preventDefault();
  press(Number(node.dataset.node));
  release(Number(node.dataset.node));
});

$('end-button').onclick = () => {
  if (busy) skip();
  else if (isOver(state)) startNew();
  else humanEndTurn();
};
$('replay-button').onclick = replayBots;
$('counts').onclick = () => {
  if (busy || isOver(state)) return;
  drawAlliances();
  $('alliances').showModal();
};
$('menu-button').onclick = () => {
  if (busy) skip();
  $('stats').textContent = `${statsText()} Board ${state.seed.toString(36)}.`;
  $('menu').showModal();
};
$('help-button').onclick = () => { closeDialogs(); $('help').showModal(); };
$('share-button').onclick = share;
$('new-button').onclick = () => leaveGame(startNew);
$('next-button').onclick = () => { closeDialogs(); startNew(); };
$('retry-button').onclick = () => { closeDialogs(); begin(newGame(state.seed), { isRanked: false }); };
document.querySelectorAll('dialog .close').forEach((button) => { button.onclick = closeDialogs; });

// -------------------------------------------------------------------- start

function openSharedBoard() {
  const match = location.hash.match(/^#board=([0-9a-z]{1,7})$/);
  if (!match) return;
  history.replaceState(null, '', location.pathname);
  leaveGame(() => begin(newGame(parseInt(match[1], 36))));
}

const saved = load('game', null);
// Games saved before alliances existed cannot be continued.
if (saved?.state?.allies) begin(saved.state, { isRanked: saved.ranked, wasStarted: saved.started });
else startNew();
addEventListener('hashchange', openSharedBoard);
openSharedBoard();

if (!load('seen-help', false)) {
  save('seen-help', true);
  if (!document.querySelector('dialog[open]')) $('help').showModal();
}
