# The game in one page

**A chess war on a real continent that is slowly going under.** Two armies open on
opposite shores of Eurasia. Every turn a piece moves, and every turn the sea rises a little:
the game is a race to finish before the map does.

## The board

- **1 600 cells**, 66 × 52, shaped from real terrain — coastlines, plains, mountains, and
  the heights that decide which cell drowns first. Two maps ship (Eurasia, Europe), chosen
  before the game.
- **32 pieces**, sixteen a side, placed by the terrain in two 8 × 2 camps on opposite edges
  of the board. Camps are found, not authored: the engine looks for a dry 8 × 2 block in each
  half, needs it above 40 m and rewards high ground (a bonus for every cell over 250 m).
- **One seed** decides the board, the volcanos, every dice roll and every rocket. The same
  seed and the same commands always give the same game.

## A turn

A turn is **one action**: move a piece, build, shoot, sail, or fire a cannon. Then the side
changes, and when both sides have acted a **round** closes: income is paid, the sea rises,
volcanos advance, lava burns.

## Economy

- **20 coins** at the start, **+5** for each side every round.
- **Towers pay**: every tower you own pays **10** a round. A tower costs 50 — ten rounds to
  break even.
- Prices are the whole strategy: a tower is 50, a pawn 250, a rocket base 500, a shot 250, a
  dock 700, a ship 700.

## The armies

Chess, on eight directions instead of a fixed board — and **no check, no checkmate**: the
king is taken like any other piece, and that ends the game.

- **pawn** — walks one or two cells in any of the four straight directions, at any time, and
  never jumps; **captures one step on the diagonal**. A pawn that reaches the enemy's home
  cells becomes a **queen**.
- **knight** — the usual L.
- **bishop, rook, queen** — sliding, but **at most seven cells** (`SLIDE_LIMIT`): an
  unlimited rook on a continent is a sniper.
- **king** — one cell in any direction.

A pawn can be **recruited into a tower** for 250: it stands on the tower's own cell, so it
cannot be taken without taking the tower, and the tower keeps paying its 10 a round.

## What you build

- **Tower · 50** — a structure next to the king. It blocks its own side, an enemy takes the
  cell and the tower with it, and it pays 10 a round.
- **Rocket base · 500** — next to the king. Fires once a turn at a cell within **seven**:
  everything in the **3 × 3** zone rolls for its life — **50 %** at the centre, **20 %** on
  the ring, your own pieces included. A shot costs **250** whether it hits or misses.
  Aimed at a **volcano**, it does not roll at all: the crater and its eight neighbours are
  blown out of the map and become open sea for good — the only way to take land away, as
  opposed to the tide covering it.
- **University · 1000** — next to the king. **Drill · 1000** more, once: every pawn of that
  side marches **three** cells instead of two for the rest of the game. The drill outlives
  the building.
- **Dock · 700** — one coastal cell, next to the king. It is the way to the sea, and it is
  the first thing the tide takes.
- **Ship · 700** — launched from the water beside one of your docks. Sails **five cells** a
  turn in any direction, fires **two**, and never drowns: the sea is its home. A rocket can
  still sink it.

## The sea

The tide is the clock. Each round the sea climbs the board's own elevations — the share
taken grows with the square of the round, so the opening is dry and the endgame is islands —
until **everything** is under water by round 200. Anything standing on a cell when it floods
is lost: pieces, towers, docks, rocket bases. The drowned count goes into the report.

## The world fights back

- **Volcanos** open on random dry land from **round 3**, then every third round, at most
  three at once. They warn for **three rounds**, yellow → orange → red, and the red round
  takes whatever stands on the crater.
- **Lava** spills onto the eight neighbours when a volcano erupts: impassable, unbuildable,
  and every occupant has a **50 %** chance to burn each round for **two** rounds. The sea
  puts it out.

## Winning

Five ways, and one result type for all of them:

- **capture the king** — the plain one;
- **drown him** — the tide does not care whose king it is;
- **a rocket** — a direct hit on the king's cell;
- **a volcano** — the crater opens under him;
- **a cannon** — a ship's shot at the king on the shore.

## Why it is built the way it is

The rules are a **pure function**: state + command → new state. No timers, no randomness
outside the seed, integer coins only. That buys three things at once — a save is a file, a
replay is a few kilobytes, and an AI agent can play the same engine the browser plays, then
prove it by hash. The game today is hot-seat single-player; rooms and agents are the next
stage, and the plan is in `docs/MULTIPLAYER.md`.
