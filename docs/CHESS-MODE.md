# Chess mode

A second game on the same map: two sides, chess pieces, one device. Built as a
separate engine (`packages/shared/src/chess`) so the rules of the building game
and the rules of chess never share a branch.

**This is the mode the link opens** (`DEFAULT_SETTINGS.mode = 'chess'`): a new
visitor lands on the board, not on an empty city. The building game is one click
away in the panel, and a room invite (`?room=CODE`) still forces the city game,
because rooms are built for it.

Tests: `parseSettings` takes the mode default from `DEFAULT_SETTINGS` rather than
hard-coding a second answer that could drift from it.

## The board

One size only: the **1600-cell map** — the largest board either region builds, so a
north-south march is a real distance and a rocket's seven cells are a small part of
the field. The size control is hidden in this mode, and the building game's own map
is restored when you switch back — playing chess does not change which board you
build on.

A game is tied to its board: a position saved on the old 800-cell board is set aside
rather than loaded onto 1600, because the same cell numbers are different ground.

## The opening position

A chess rank, not a scatter: eight files along the north-south axis, two ranks
along the march axis.

```
        north
   R N B Q K B N R     back rank
   p p p p p p p p     pawns, one column east
        south
```

White camps in **Europe** and marches east; black camps in the **north-east of
Asia** and marches west, so the pawns always walk toward each other.

The bands live in `BALANCE.chess.campLat` and `campLon`: white 46–64°N / −10–40°E,
black 51–69°N / 130–145°E. Inside its band the engine picks the 2x8 patch with the
most high ground, then the highest sum, so the camp lands on hills where the
terrain offers them. Ground down to 40 m is allowed — a pawn on a coastal lowland
is a pawn that drowns first, which is the mode working as intended.

If a band leaves no 2x8 patch at all, the army falls back to the nearest high
ground, back rank behind.

## Rules

- Each side fields 16 pieces: king, queen, 2 rooks, 2 bishops, 2 knights, 8 pawns.
- Every piece moves by chess rules. Additions from the map: water is a wall, the
  map edge is the board edge, and a tower is a capturable obstacle.
- The long vectors are capped: a rook, a bishop and a queen travel at most **seven
  squares** in one direction. On a 44-cell continent an unlimited rook is a sniper.
- A pawn **walks one or two squares in a straight line, in any of the four
  directions, at any time** — the two-square step is not a privilege of the
  starting square. It never jumps: both squares have to be free and dry. It
  **captures one square on the diagonals**, so it still moves one way and fights
  another. It promotes to a queen on reaching the enemy's camp, and a pawn
  recruited into a tower walks exactly like this from its first turn.
- A turn is **one action**: move a piece, or spend it on a building instead.
  - *Tower* — 50 coins, on a dry empty cell next to the king. It blocks movement
    for both sides and can be taken by landing on it.
  - *Rocket* — 500 coins, on a dry empty cell next to the king, like a tower. It
    blocks movement and can be taken. It is drawn procedurally (`render/rocket.ts`):
    a concrete pad, a launch table on rails, and one large missile — body, warhead
    band, nose cone, four fins, a service gantry — painted in the side's own colours
    and scaled to 3.2 units, the tallest thing on the board. **Instead of a move** it fires for **250
    coins a shot**, hit or miss — the rockets leave the tube either way. Pick a cell
    within **seven** cells of the base, and it shells the **3x3 zone** around it.
    Arming **Fire** sets the firing side's bases alight **at the foot only** — a
    broad ground halo, a flame around the skirt of the missile, a bright core and a
    ring of six tongues, all below three quarters of a cell — so it is clear which
    base will shoot.

    **Any** base can be inspected: click one with nothing selected — your own or the
    enemy's — and the ground it can reach lights up, warm at the base and fading to
    the edge of its seven cells. Hovering inside that field shows the 3x3 a shot
    there would hit. Clicking the base again puts it away; a move clears it.

    Firing is **two taps**: the first shows the zone and what stands in it, the
    second on the same cell fires. A shot costs 250 coins and can kill your own
    pieces, so it should not be one stray tap away — on a phone there is no hover to
    preview it with.
    **Every target in the zone rolls for itself** — pieces, towers and rocket bases,
    its own side's included: a shot can take several at once, and a rocket does not
    check uniforms or construction, so shelling a cell next to your own knight can
    cost you the knight, and a base shelled next to your own tower can cost you the
    tower. A rocket that
    kills its own king loses the game, and a shot that takes both kings loses it for
    the shooter. The odds depend on where a piece stands: **50 % dead centre, 20 %
    on the other eight cells**, each rolled separately. The dice are a hash of the
    position (seed, round, side, base, zone, piece), never stored, so a replay or a
    save makes the same shot.
  - *Pawn* — 250 coins, recruited **into one of your own towers**. It steps out on
    later turns and walks like any other pawn.
    Your own pieces cannot enter your tower, but an enemy landing on the tower
    takes the tower and the pawn inside it together: a garrison is sheltered, not
    safe. Both actions sit on a bar over the board, visible for the whole game.
- Coins: 20 to start, then **+5 per side per round plus 10 for every tower that
  side still holds**. A tower pays for itself in five rounds, which makes holding
  ground worth as much as taking it — and a tower the sea has drowned stops
  paying, so income has to move uphill with the army.
- Taking the enemy king wins. So does the enemy king drowning.

## The tide

The sea is a **clock with a curve**: it takes a growing share of the land each
round and covers the last cell on round **200**. The share starts at nothing and
accelerates (`floodExponent = 2`), so the opening and the middlegame are not a
countdown and the last fifty rounds are a race.

Measured on the real 800 map:

| round | sea    | land left |
|-------|--------|-----------|
| 0     | 0 m    | 100 %     |
| 20    | 20 m   | 99 %      |
| 50    | 71 m   | 94 %      |
| 100   | 199 m  | 75 %      |
| 140   | 398 m  | 51 %      |
| 160   | 552 m  | 36 %      |
| 180   | 925 m  | 19 %      |
| 190   | 1306 m | 10 %      |
| 195   | 1922 m | 5 %       |
| 200   | 5200 m | 0 %       |

Why a share of the land and not a fixed number of metres: a linear ramp that
reaches 5200 m at round 200 still drowns half the board by move sixteen, because
the terrain is not evenly distributed — most of it sits below 600 m. Taking a
share of the land keeps the clock honest: the water is where the land is, not
where the metres are.

Tuning knobs, all in `BALANCE.chess`: `fullFloodRound`, `floodExponent`,
`campMinElevation`, `campLat`, `campLon`, `startCoins`, `coinsPerRound`,
`towerCost`, `pawnCost`, `towerIncome`, `rocketCost`, `rocketShotCost`,
`rocketRange`, `rocketCentreChance`, `rocketRingChance`, and `SLIDE_LIMIT` in
`chess/moves.ts` for the long vectors.

## The camera

Every applied action hands the turn over, and the view glides to the king of the side
that now has it — 750 ms, smoothstep, the same viewing direction, so the board never
spins. A drag on the camera cancels the glide: the player's hands always win. The flat
view has no camera, so it does nothing there.

## Volcanoes

From round 3, and every three rounds after that, the board grows a volcano: a random
cell of dry land, picked by a hash of the seed and the round, so every device and every
replay agree on where it is. At most three burn at once.

A cone warns before it opens: **yellow** on the round it appears, **orange** the round
after, **red** on the third — and on the round after red it takes everything standing on
the cell, piece or structure, and goes out. A king caught by an eruption loses the game.
The sea puts a volcano out, the same way it drowns a piece: water over the cell and the
cone is gone.

The warning exists so the mechanic is a decision rather than an accident: three rounds is
enough to walk a piece away, or to leave it there and hope the opponent does not notice.

### A rocket into a volcano

A rocket aimed at the volcano's own cell does not roll for targets. It sets the mountain
off, and the ground goes with it: **the crater and the eight cells around it** are removed
from the map. Everything standing on them is destroyed — pieces, towers, rocket bases,
docks — the lava is extinguished and the volcano is spent. Those cells are **open sea for
the rest of the game**, whatever the terrain mask and their elevation still say, and a king
caught in the crater loses with `how: 'volcano'`.

This is the only mechanic that takes land off the board. The tide covers ground; an
eruption removes it. It costs the same 250 as any shot, needs a base within seven cells,
and consumes the turn — so the decision is whether a hole in the world is worth more than a
move or a tower. `ChessState.sunk` stores the cells and the round they went under; a save
from before the mechanic loads with none.

| round | what the cell shows |
| ----- | ------------------- |
| appeared | yellow |
| +1 | orange |
| +2 | red |
| +3 | the eruption: anything on the cell is destroyed |

### Lava

An eruption leaves flows on the eight neighbours — orange cells that are **on fire**:

- **impassable** — nothing can land on a flow, and a rook or a bishop cannot slide
  through one: it stops in front of it, the way it stops in front of a tower.
- **unbuildable** — the king cannot fortify a cell under a flow, and a rocket base
  cannot be placed there.
- **burning** — every piece and every structure standing on a flow rolls a coin flip
  (50 %) once a round: heads, it is destroyed. Two rounds of standing in it means two
  flips. A king burned by a flow loses the game the same way an eruption takes one.
- **temporary** — a flow lasts two rounds — the round it appears in and the one after —
  and then cools, and the ground is passable again.

The roll is a hash of the seed, the round, the cell and the occupant, so a game burns the
same things on every device and in every replay; there is no hidden dice roll in the
network path, and a save needs only the round each flow started on.

Flows never spread: the ring around an eruption is the whole of it, and a volcano never
appears under a flow that is already there.

## Docks

A dock costs **700** and goes on **dry coastal land beside the king** — the same adjacency
rule towers and rocket bases follow. It used to be buildable anywhere on the coast; that
made the harbour a free-floating outpost, so the king now has to walk to the water it is
digging into.

A dock is **one cell**: the coastal land it stands on. It used to span two cells — the
shore and the water it reached into, with that water stored in the dock — and 0.3.0 cut it
back. The water is still required (a harbour without water is a shed in a field), but it is
a fact of the map rather than half the building, so two docks may stand side by side on the
same quay.

The model is procedural, in `render/dock.ts`: a timber deck on four pilings, a shed with a
pitched roof, and a crane with a crate on the hook — about 150 triangles, fitted to one cell
and under a unit tall. It is a placeholder while the real harbour waits for a model; the
11 830-triangle port it replaces was a whole town block squeezed into one square.

- it is a structure like a tower: it blocks a piece of its own side, an enemy can take it
  by landing on it, and a rocket inside the zone rolls for it by the same odds
- it **drowns first**: it stands on the very edge of the water, so the round the tide
  covers its cell it is gone, and the drowned report counts it
- nothing is fetched to draw it: the dock is geometry, so a slow network cannot leave a
  hole in the coast and there is no stale `dock.glb` to cache-bust

The rule is the coast itself, not a radius: `dockSpots()` walks the board, keeps dry land
with a water neighbour, and rejects anything occupied, built on, or under lava.

## The university

A **University · 1000** goes on a cell next to the king, like a tower: it blocks, it can be
taken, the tide takes it and lava burns it. Its model is `models/university.glb` — a wide
campus, fitted to one cell **by its footprint** (`normalizeUniversity`), so it stays a long
low building instead of the tower block a unit-box fit would make.

What it is for: **Drill · 1000**, paid once. Every pawn of that side then marches **three
cells** instead of two, for the rest of the game — including pawns recruited later, and
including after the campus is gone. The drill is learning, not a building.

- the drill is an action like any other: it costs the turn
- it needs a university of your own standing at the moment of purchase (`no_university`)
- once bought, a second payment is refused (`already_upgraded`)
- pawns still **capture** one step on the diagonal, and never jump: a three-cell march stops
  at the first occupied cell

## Ships

A **Ship** button sits next to the dock. It costs **700**, and it is launched from a dock
you already own: any water cell next to one of your harbours is a slipway. No dock, no ship
(`no_dock`).

A ship is **white or black**, not tinted: one side has an ivory hull with cream sails, the
other a charcoal hull with near-black sails and pale trim. No tint is applied to a ship at
all — a lean towards blue or amber would blur the one thing that tells the fleets apart.

- **sails five cells a turn** (`shipRange`), in any of the eight directions, over water
  only: the shore stops it, and so does another hull. It cannot pass through a ship any
  more than a rook can pass through a tower.
- **fires two cells** (`shipShotRange`): one aimed shot at a single cell, taking an enemy
  piece, tower, rocket base, dock or ship. Its own side is never a target — a cannon is
  aimed, not an area weapon. A king taken by a ball ends the game with `how: 'cannon'`.
- **one action a turn**: sailing and firing are both the turn, like moving a piece.
- it **cannot drown**: the sea is its home. A rocket falling on it sinks it, and it is a
  target in a 3x3 zone like a tower.

The two fleets are two different models, not one hull twice:

- without its file, a fleet is built in code (`render/ship.ts`): a 1.4-cell hull with a keel, a
  flared gunwale, a small aftercastle, two masts with square sails and a bowsprit — 336
  triangles. It is authored with the waterline at `y = 0`, so the scene drops it straight
  onto the sea plane, and it is fitted to `SHIP_LENGTH` after assembly because the bowsprit
  overshoots the hull;
- both fleets also sail supplied models — `models/ship-white.glb` and
  `models/ship-black.glb`, 3 281 triangles and 153 meshes each, twelve material colours and
  no normals (they are computed). Both are authored with the length on **z**, the bowsprit
  at +z and the keel 0.34 units above their own origin, so `normalizeShipModel()` turns a
  quarter turn, scales the length to 1.4 cells, centres the footprint and seats the keel
  `SHIP_MODEL_DRAFT` (0.06) below the sea. Either file may be missing: the procedural hull
  stands in, because a fleet must never lose a unit to a failed fetch.

`docs/MODEL-SPEC.md` is what a model has to satisfy before it ships, and
`npm run model:check -- path.glb` answers the question in one command.

A hull longer than its cell has to face where it is going, so the client remembers which
cell each ship was drawn on and turns it to the step it just took. That heading is a
drawing detail, not game state: no save field, no replay change.

## Saving

The game is saved after every applied action, on tab hide and on unload, under
`eurasia.chess` in `localStorage` — the same envelope discipline as the city: a
version inside the file, structural validation on the way in, and no guessing.

- a corrupt file starts a new game and says so; a file from a newer version is
  refused rather than half-read
- pieces off the board, two pieces on one cell, or a side without a king are
  treated as corruption, not repaired
- a tower with a pawn inside it is legal, because that is what recruiting does;
  the piece count is capped at 64 rather than at the opening 32
- rocket bases are optional in the file: saves written before they existed load as
  games with none, rather than as corrupt
- a decided game is a result, not something to resume: it starts fresh
- the sea level is **not** trusted from the file. It is derived from the round,
  so a save made before a balance change still loads onto a board whose water is
  where the rules now put it
- Start over clears the save and deals a new game

## What this version does not do

- No check, checkmate or stalemate: the king is a piece you can take, like in the
  earliest form of the game.
- No castling, and no en passant: a pawn that has just opened two squares cannot
  be taken in passing.
- No legal-move highlighting: click a piece, then a destination; an illegal one
  is refused with a message.
- No cross-device resume: the save is local to the browser.
- Hot-seat only. Rooms run the building game.
