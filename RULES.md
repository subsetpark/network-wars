# Rules and sources

This game is the original *Network Wars* plus one new mechanism, alliances. The Alliances section describes the new mechanism, which has no source in the original.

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

In this game, "enemy" in rule 2 excludes allies.

## Alliances

1. At the start of each round, every faction finds its neighbouring faction with the most armies in total. That neighbour is the faction's **threat** if it has more than 1.25 times the faction's own armies. Otherwise the faction has no threat. If two neighbours tie, the one that is earlier in turn order counts.
2. Two neighbouring factions with the same threat are allied for that round. All other alliances end.
3. Allies cannot attack each other. Links to allies are not frontier, so they attract no reinforcements. If the faction's largest group touches only allies, its reinforcements are lost.
4. Bots ally with each other automatically. A bot that qualifies under rule 2 offers the human an alliance, which starts when the human accepts. It then continues for as long as rule 2 holds.
5. The human breaks an alliance by giving notice. The alliance ends after the round, and that bot makes no offer in the next round. The human therefore cannot break an alliance and attack in the same turn.
6. A bot makes no offer in a round in which the human has attacked it.

A faction without a threat has no allies. The strongest faction never has a threat, so universal peace is impossible. All factions start with equal armies, so the first round has no alliances.

The factor 1.25 (`THREAT_FACTOR`) comes from simulations in which red uses the bots' attack rule, with 3,000 games for each value. Red's win rate when it accepts every offer, compared with none, was 33% and 18% at factor 1, 29% and 22% at 1.25, 26% and 23% at 1.5, and 24% and 23% at 2.

The original passes the reinforcements of a group without a frontier to the next-largest group. This engine does not, so that hiding behind allies has a cost.

## Known differences from the original

- **Bot ties.** When two targets or two attackers are equal, this engine uses grid order (left to right, top to bottom). The original uses its internal list order, which nobody has verified.
- **Seeds.** The original gives all players the same boards and dice. This engine uses its own random number generator, so its seeds do not reproduce original boards.
- **Board shape.** The original rejects disconnected boards, and so does this engine. The original's way of choosing the 30 cells is not fully documented; this engine chooses them uniformly.
