# Rules and sources

This file records each rule that `src/engine.js` implements and where the rule comes from.

## Sources

- **Lantz**: Frank Lantz, [Network Wars essay](https://franklantz.substack.com/p/network-wars-and-the-mystery-of-the), including its screenshots.
- **Goodwin**: Joel Goodwin, [Algorithm War](https://www.electrondance.com/algorithm-war/), including its screenshots.
- **Decompilation**: the notes in [MaxBittker/networkwars](https://github.com/MaxBittker/networkwars), which describe rules recovered from the shipped iOS app (`solver/REAL_BATTLE_DECOMPILED.md`, `REAL_BOT_DECOMPILED.md`, `MAP_DEAL_DECOMPILED.md`, `RULES_AUDIT.md`). That repository has no license. This project uses its documented findings and none of its code. We did not inspect the iOS app ourselves.

The official site, networkwars.com, no longer hosts the game's instructions.

## Rules

| Rule | Source |
|---|---|
| Red is the human and moves first. Green, yellow, blue and purple follow in that order. | Goodwin (red first), Decompilation (order) |
| The board has 30 nodes on a 6 by 7 grid. Nodes in touching cells, including diagonal ones, are linked. | Screenshots, Decompilation |
| Each faction starts with 6 nodes and 20 armies, dealt as 8+8, 6+6+5, 5+5+4+4 or 4+4+4+4+3, plus nodes of 1. | Decompilation; the opening screenshot in Goodwin agrees and is a test fixture |
| Large armies are placed in linked clusters of one, two or three nodes. | Decompilation |
| A node with at least 2 armies can attack a linked enemy node. | Goodwin, Decompilation |
| Battle: the attacker gets up to 2 unanswered fair coin flips. Then both sides flip in each round until the defender has 0 or the attacker has 1. | Decompilation. Lantz describes the result as "a slight advantage for the attacker" |
| Capture: 1 army stays and the rest move. Repelled: the attacker keeps 1. If both sides lose their last flip together, the defender keeps the node with 0 armies. | Lantz, Goodwin, Decompilation |
| At the end of its turn, a faction gets as many armies as its largest connected group has nodes, spread evenly over that group's border nodes. | Lantz, Goodwin, Decompilation |
| The first faction with 24 nodes wins. The human loses when they have no nodes. | Goodwin, Decompilation |

## Bot turn

1. The bot lists the nodes that it owns at the start of its turn, strongest first.
2. Each listed node attacks its weakest linked enemy, but only if that enemy is strictly weaker.
3. After a capture, the army that moved attacks again under rule 2. The chain ends when an attack is repelled or no linked enemy is strictly weaker.
4. The bot does not visit a node twice, so it ignores chances that appear later in the turn.

Lantz describes the "weakest strictly weaker neighbour" rule. The strongest-first order and the chain come from the Decompilation.

## Known differences from the original

- **Bot ties.** When two targets or two attackers are equal, this engine uses grid order (left to right, top to bottom). The original uses its internal list order, which nobody has verified.
- **Seeds.** The original gives all players the same boards and dice. This engine uses its own random number generator, so its seeds do not reproduce original boards.
- **Board shape.** The original rejects disconnected boards, and so does this engine. The original's way of choosing the 30 cells is not fully documented; this engine chooses them uniformly.
