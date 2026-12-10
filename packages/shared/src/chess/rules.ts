import { BALANCE } from '../balance';
import { hash01, hashString } from '../rng';
import {
  buildSpots,
  cannonTargets,
  dockSpots,
  legalTargets,
  neighbours,
  recruitSpots,
  rocketCells,
  sailTargets,
  shipSpots,
  spotOf,
} from './moves';
import type { MapSize } from '../map/types';
import type {
  ChessCommand,
  ChessCtx,
  ChessErrorCode,
  ChessEvent,
  ChessState,
  Dock,
  Piece,
  PieceKind,
  Side,
  WinHow,
} from './types';

/**
 * The rules of the turn-based mode.
 *
 * A turn is one action: move a piece, or let the king fortify instead of moving.
 * The sea rises once per full round — both sides having moved once — which is
 * what makes the mode a race rather than a stalemate.
 */

export const CHESS_VERSION = 1;

/** Setup order of the back rank, west to east. */
const BACK_RANK: readonly PieceKind[] = [
  'rook',
  'knight',
  'bishop',
  'queen',
  'king',
  'bishop',
  'knight',
  'rook',
];

/** How many pieces a side fields. */
export const PIECES_PER_SIDE = BACK_RANK.length + 8;

/**
 * The camp: a chess formation, not a scatter.
 *
 * Eight files along the north-south axis and two ranks along the march axis: the
 * back rank behind, the pawns one column toward the enemy. A real coastline does
 * not offer many clean 2x8 patches, so the patch is chosen rather than assumed —
 * the highest ground inside the side's own latitude and longitude band.
 *
 * Ground that is merely dry is allowed: a pawn on a coastal lowland is a pawn
 * that drowns first, which is the mode working as intended. The score prefers
 * high cells, then the highest sum, so a camp sits on hills when it can.
 */
interface Camp {
  /** Eight cells of the back rank, north to south. */
  readonly backs: number[];
  /** The pawn in front of each of them, same order. */
  readonly pawns: number[];
}

const FILES = BACK_RANK.length;
/** Nothing camps below this: the sea starts at 0 and the first rounds are free. */
export const CAMP_FLOOR = 40;

function cellAt(row: number, col: number, ctx: ChessCtx): number | null {
  if (row < 0 || col < 0 || row >= ctx.rows || col >= ctx.cols) return null;
  return row * ctx.cols + col;
}

function findCamp(
  side: Side,
  ctx: ChessCtx,
  preferRow?: number,
  avoid?: ReadonlySet<number>,
): Camp | null {
  const step = side === 0 ? 1 : -1;
  const elevation = (cell: number): number => ctx.elev[cell] ?? 0;
  const usable = (cell: number): boolean => ctx.isLand(cell) && elevation(cell) >= CAMP_FLOOR;

  const rowBand = ctx.campRows?.[side] ?? null;
  const firstRow = rowBand ? Math.max(0, rowBand[0]) : 0;
  const lastRow = rowBand ? Math.min(ctx.rows - FILES, rowBand[1] - FILES + 1) : ctx.rows - FILES;

  const colBand = ctx.campCols?.[side] ?? null;
  // Without a band the two sides still must not land on each other: white keeps
  // to the western half, black to the eastern one.
  const half = Math.floor(ctx.cols / 2);
  const fallback: readonly [number, number] =
    side === 0 ? [0, Math.max(0, half - 1)] : [Math.min(half, ctx.cols - 2), ctx.cols - 2];
  const band: readonly [number, number] = colBand ?? fallback;
  const firstCol = Math.max(0, band[0]);
  const lastCol = Math.min(ctx.cols - 2, band[1]);

  let best: { camp: Camp; score: number } | null = null;

  for (let row = firstRow; row <= lastRow; row++) {
    for (let col = firstCol; col <= lastCol; col++) {
      const backs: number[] = [];
      const pawns: number[] = [];
      let score = 0;
      let ok = true;

      for (let file = 0; file < FILES && ok; file++) {
        const back = cellAt(row + file, col, ctx);
        const pawnCol = col + step;
        // The pawns stay on the side's own ground. Without this the two armies
        // could meet in the middle of a board and share cells: with no bands the
        // halves touch, and a pawn one column into the neighbour's half is a camp
        // that overlaps another.
        const pawn =
          pawnCol < firstCol || pawnCol > lastCol ? null : cellAt(row + file, pawnCol, ctx);
        if (back === null || pawn === null || !usable(back) || !usable(pawn)) {
          ok = false;
          break;
        }
        if (avoid && (avoid.has(back) || avoid.has(pawn))) {
          ok = false;
          break;
        }
        // Land at the camping line counts far more than land a metre above it.
        const bonus = BALANCE.chess.campMinElevation;
        score += (elevation(back) >= bonus ? 1_000 : 0) + (elevation(pawn) >= bonus ? 1_000 : 0);
        score += Math.min(elevation(back), 400) + Math.min(elevation(pawn), 400);
        backs.push(back);
        pawns.push(pawn);
      }

      if (!ok) continue;
      // Facing ranks: a camp in the same rows as the other side's is worth more.
      if (preferRow !== undefined && row === preferRow) score += 500;
      if (!best || score > best.score) best = { camp: { backs, pawns }, score };
    }
  }

  return best ? best.camp : null;
}

/** The sixteen cells of a camp, back rank first. */
function campCells(camp: Camp): number[] {
  return [...camp.backs, ...camp.pawns];
}

/**
 * Builds the opening position. Deterministic, and it reads the mask rather than
 * assuming a rectangle, so a map with a broken coast still starts.
 */
export function createChessGame(size: MapSize, seed: number, ctx: ChessCtx, nowMs = 0): ChessState {
  void nowMs;
  const pieces: Piece[] = [];
  const homes: number[][] = [[], []];
  let id = 0;

  const whiteCamp = findCamp(0, ctx);
  const whiteRow = whiteCamp ? Math.floor((whiteCamp.backs[0] as number) / ctx.cols) : undefined;
  const whiteCells = whiteCamp ? new Set(campCells(whiteCamp)) : null;
  for (const side of [0, 1] as const) {
    const camp = side === 0 ? whiteCamp : findCamp(1, ctx, whiteRow, whiteCells ?? undefined);
    if (camp) {
      const cells = campCells(camp);
      homes[side] = cells;
      // Back rank first, then the pawns: the order the formation was built in.
      cells.forEach((cell, index) => {
        pieces.push({
          id: id++,
          side,
          kind: index < FILES ? (BACK_RANK[index] as PieceKind) : 'pawn',
          cell,
          promoted: false,
          moved: false,
        });
      });
      continue;
    }

    // No room for a formation: the nearest high ground, back rank behind.
    const cells = homeCells(side, ctx);
    homes[side] = cells;
    const sorted = [...cells].sort((a, b) => {
      const pa = spotOf(a, ctx.cols);
      const pb = spotOf(b, ctx.cols);
      const byColumn = side === 0 ? pa.col - pb.col : pb.col - pa.col;
      if (byColumn !== 0) return byColumn;
      return pa.row - pb.row;
    });
    sorted.slice(0, FILES).forEach((cell, index) => {
      pieces.push({
        id: id++,
        side,
        kind: BACK_RANK[index] as PieceKind,
        cell,
        promoted: false,
        moved: false,
      });
    });
    for (const cell of sorted.slice(FILES)) {
      pieces.push({ id: id++, side, kind: 'pawn', cell, promoted: false, moved: false });
    }
  }

  const start = BALANCE.chess.startCoins;
  return {
    v: CHESS_VERSION,
    seed,
    size,
    pieces,
    turn: 0,
    round: 0,
    seaLevel: BALANCE.flood.startLevel,
    towers: {},
    rockets: {},
    docks: {},
    ships: [],
    volcanoes: {},
    lava: {},
    sunk: {},
    universities: {},
    pawns3: [false, false],
    coins: [start, start],
    winner: null,
    lastMove: null,
  };
}

const reject = (
  state: ChessState,
  code: ChessErrorCode,
): { ok: false; code: ChessErrorCode; state: ChessState; events: ChessEvent[] } => ({
  ok: false,
  code,
  state,
  events: [{ t: 'rejected', code }],
});

/**
 * The sea level for a round.
 *
 * The tide is a clock, not a ramp: each round it takes an equal share of the
 * land, and the last cell goes under on `fullFloodRound`. Raising the level by a
 * fixed number of metres instead would drown half the board by move four and the
 * rest by move twelve — the game would end long before the 40-45 moves a chess
 * game actually takes.
 */
export function seaLevelForRound(round: number, ctx: ChessCtx): number {
  const full = BALANCE.chess.fullFloodRound;
  if (round <= 0) return BALANCE.flood.startLevel;
  if (round >= full) return BALANCE.flood.maxLevel;

  const levels: number[] = [];
  for (let cell = 0; cell < ctx.cellCount; cell++) {
    if (ctx.isLand(cell)) levels.push(ctx.elev[cell] ?? 0);
  }
  if (levels.length === 0) return BALANCE.flood.maxLevel;
  levels.sort((a, b) => a - b);

  // The share taken grows as the game goes on: the sea dawdles through the
  // opening and hurries once the board has been fought over.
  const taken = Math.pow(round / full, BALANCE.chess.floodExponent);
  const keep = Math.max(0, Math.floor((1 - taken) * levels.length));
  const drown = Math.min(levels.length - 1, levels.length - keep);
  return Math.min(BALANCE.flood.maxLevel, Math.round(levels[drown] as number));
}

/**
 * Ends the turn: swaps sides, and once both have moved, raises the sea and pays
 * the round's coins. Drowning is resolved here, so a piece can never stand in
 * water between turns.
 */
function endTurn(
  state: ChessState,
  ctx: ChessCtx,
  events: ChessEvent[],
  winner: { side: Side; how: WinHow } | null,
): ChessState {
  const turn: Side = state.turn === 0 ? 1 : 0;
  const round = turn === 0 ? state.round + 1 : state.round;

  let seaLevel = state.seaLevel;
  if (turn === 0) seaLevel = seaLevelForRound(round, ctx);

  const ground = (cell: number): number => ctx.elev[cell] ?? 0;
  let pieces = state.pieces.filter((piece) => ground(piece.cell) >= seaLevel);
  const towers: Record<string, Side> = {};
  for (const [cell, side] of Object.entries(state.towers)) {
    if (ground(Number(cell)) >= seaLevel) towers[cell] = side;
  }
  const rockets: Record<string, Side> = {};
  for (const [cell, side] of Object.entries(state.rockets)) {
    if (ground(Number(cell)) >= seaLevel) rockets[cell] = side;
  }
  const universities: Record<string, Side> = {};
  for (const [cell, side] of Object.entries(state.universities ?? {})) {
    if (ground(Number(cell)) >= seaLevel) universities[cell] = side;
  }
  // Ships live on the water: the tide cannot drown them, but a ship whose cell somehow
  // ends up dry is stranded and gone.
  const ships = state.ships.filter(
    (ship) => !ctx.isLand(ship.cell) || ground(ship.cell) < seaLevel,
  );

  // A dock is the first thing the tide takes: it stands on the very edge of the water.
  const docks: Record<string, Dock> = {};
  for (const [cell, dock] of Object.entries(state.docks)) {
    if (ground(Number(cell)) >= seaLevel) docks[cell] = dock;
  }

  // --- volcanoes -----------------------------------------------------------
  // A cone appears yellow, turns orange, turns red — and on the round after red it
  // takes whatever still stands on the cell. The stage is the age, so nothing is
  // stored but the round it appeared.
  const volcanoRule = BALANCE.chess.volcano;
  const volcanoes: Record<string, number> = {};
  /** Cells that opened this round: their neighbours are about to catch fire. */
  const eruptions: number[] = [];
  let eruptedKing: Side | null = null;

  // Flows carried over from last round. They last a fixed number of rounds, and the
  // sea puts them out like it drowns a piece.
  const lava: Record<string, number> = {};
  for (const [cell, spawned] of Object.entries(state.lava)) {
    if (ground(Number(cell)) >= seaLevel) lava[cell] = spawned;
  }
  for (const [cell, spawned] of Object.entries(state.volcanoes)) {
    const index = Number(cell);
    if (ground(index) < seaLevel) continue; // the sea puts it out
    // Everything about a volcano happens on the round, not on a half-turn: the
    // stage is a function of the round number, so acting twice would report the
    // same warning twice.
    const age = round - spawned;
    if (turn !== 0) {
      volcanoes[cell] = spawned;
      continue;
    }
    if (age < volcanoRule.warnRounds) {
      volcanoes[cell] = spawned;
      if (age > 0) events.push({ t: 'volcano', cell: index, stage: age });
      continue;
    }

    // It opens. Anything on the cell goes, and so does the cone.
    eruptions.push(index);
    const lost = pieces.filter((piece) => piece.cell === index);
    pieces = pieces.filter((piece) => piece.cell !== index);
    const king = lost.find((piece) => piece.kind === 'king');
    if (king) eruptedKing = king.side;
    const structure = towers[cell] !== undefined || rockets[cell] !== undefined;
    delete towers[cell];
    delete rockets[cell];
    events.push({
      t: 'erupted',
      cell: index,
      pieces: lost.length,
      structures: structure ? 1 : 0,
    });
  }

  // One new cone every few rounds, on a random cell that is still dry ground and
  // does not already have one. `hash01` keeps it deterministic: the same seed and
  // round pick the same cell on every device and in every replay.
  const scheduled =
    round >= volcanoRule.firstRound &&
    (round - volcanoRule.firstRound) % volcanoRule.everyRounds === 0;
  const active = Object.keys(volcanoes).length;
  if (scheduled && turn === 0 && active < volcanoRule.maxActive) {
    const taken = new Set([...Object.keys(volcanoes), ...Object.keys(lava)].map(Number));
    const candidates: number[] = [];
    for (let cell = 0; cell < ctx.cellCount; cell++) {
      if (!ctx.isLand(cell) || taken.has(cell)) continue;
      if (ground(cell) < seaLevel) continue;
      candidates.push(cell);
    }
    if (candidates.length > 0) {
      const pick = Math.floor(
        hash01((state.seed ^ Math.imul(round, 0x9e3779b1)) >>> 0) * candidates.length,
      );
      const cell = candidates[Math.min(candidates.length - 1, pick)] as number;
      volcanoes[String(cell)] = round;
      events.push({ t: 'volcano', cell, stage: 0 });
    }
  }

  // --- lava ----------------------------------------------------------------
  // An eruption pours flows into the eight neighbours: orange cells that cannot be
  // entered, built on or slid through, and that burn whatever they find. A flow
  // lasts `lava.rounds` rounds and then cools.
  const lavaRule = BALANCE.chess.lava;
  if (turn === 0) {
    const appearing: number[] = [];
    const cooling: number[] = [];

    for (const [cell, spawned] of Object.entries(lava)) {
      if (round - spawned >= lavaRule.rounds) {
        cooling.push(Number(cell));
        delete lava[cell];
      }
    }

    for (const cell of eruptions) {
      for (const next of neighbours(cell, ctx)) {
        if (!ctx.isLand(next) || ground(next) < seaLevel) continue;
        if (lava[String(next)] !== undefined) continue;
        lava[String(next)] = round;
        appearing.push(next);
      }
    }

    if (appearing.length > 0) events.push({ t: 'lava', cells: appearing.sort((a, b) => a - b) });
    if (cooling.length > 0) events.push({ t: 'lavaOut', cells: cooling.sort((a, b) => a - b) });

    // The flows take what they find — one coin flip per occupant per round. The roll
    // is a hash of the seed, the round, the cell and the occupant, so the same game
    // always burns the same things, on every device and in every replay.
    const burn = (cell: number, kind: number, id: number): boolean =>
      hash01(
        (state.seed ^
          Math.imul(round, 0x85ebca6b) ^
          Math.imul(cell + 1, 0xc2b2ae35) ^
          Math.imul(kind + 1, 0x27d4eb2f) ^
          Math.imul(id + 1, 0x165667b1)) >>>
          0,
      ) < lavaRule.burnChance;

    const kept: typeof pieces = [];
    for (const piece of pieces) {
      if (lava[String(piece.cell)] === undefined) {
        kept.push(piece);
        continue;
      }
      if (!burn(piece.cell, 0, piece.id)) {
        kept.push(piece);
        continue;
      }
      if (piece.kind === 'king') eruptedKing = piece.side;
      events.push({ t: 'lavaBurned', cell: piece.cell, pieces: 1, structures: 0 });
    }
    pieces = kept;

    for (const [cell, side] of Object.entries(towers)) {
      if (lava[cell] === undefined || !burn(Number(cell), 1, side)) continue;
      delete towers[cell];
      events.push({ t: 'lavaBurned', cell: Number(cell), pieces: 0, structures: 1 });
    }
    for (const [cell, side] of Object.entries(rockets)) {
      if (lava[cell] === undefined || !burn(Number(cell), 2, side)) continue;
      delete rockets[cell];
      events.push({ t: 'lavaBurned', cell: Number(cell), pieces: 0, structures: 1 });
    }
    for (const [cell, side] of Object.entries(universities)) {
      if (lava[cell] === undefined || !burn(Number(cell), 3, side)) continue;
      delete universities[cell];
      events.push({ t: 'lavaBurned', cell: Number(cell), pieces: 0, structures: 1 });
    }
  }

  // Income is paid once a round, and only for the towers that survived the tide:
  // a drowned tower stops earning, so the player has to build inland instead.
  const coins: [number, number] = [state.coins[0], state.coins[1]];
  if (turn === 0) {
    for (const side of [0, 1] as const) {
      const owned = Object.values(towers).filter((owner) => owner === side).length;
      coins[side] += BALANCE.chess.coinsPerRound + BALANCE.chess.towerIncome * owned;
    }
  }

  const drowned = state.pieces.length - pieces.length;
  // A structure is a structure: the report counts towers and rocket bases together.
  const towersLost =
    Object.keys(state.towers).length +
    Object.keys(state.rockets).length +
    Object.keys(state.docks).length +
    Object.keys(state.universities ?? {}).length -
    Object.keys(towers).length -
    Object.keys(rockets).length -
    Object.keys(docks).length -
    Object.keys(universities).length;
  if (drowned > 0 || towersLost > 0)
    events.push({ t: 'drowned', pieces: drowned, towers: towersLost });
  if (seaLevel !== state.seaLevel) events.push({ t: 'sea', level: seaLevel });

  // A king in the water is a lost game, the same as a king taken.
  let decided = winner;
  if (!decided && eruptedKing !== null) {
    decided = { side: eruptedKing === 0 ? 1 : 0, how: 'volcano' };
  }
  if (!decided) {
    for (const side of [0, 1] as const) {
      if (
        state.pieces.some((p) => p.side === side && p.kind === 'king') &&
        !pieces.some((p) => p.side === side && p.kind === 'king')
      ) {
        decided = { side: side === 0 ? 1 : 0, how: 'drowned' };
      }
    }
  }

  const next: ChessState = {
    ...state,
    turn,
    round,
    seaLevel,
    coins,
    pieces,
    towers,
    rockets,
    docks,
    ships,
    volcanoes,
    lava,
    universities,
    winner: decided ? decided.side : null,
  };

  events.push({ t: 'turn', side: turn, round });
  if (decided) events.push({ t: 'won', side: decided.side, how: decided.how });
  return next;
}

export function chessReduce(
  state: ChessState,
  cmd: ChessCommand,
  ctx: ChessCtx,
):
  | { ok: true; state: ChessState; events: ChessEvent[] }
  | { ok: false; code: ChessErrorCode; state: ChessState; events: ChessEvent[] } {
  if (state.winner !== null) return reject(state, 'over');
  const events: ChessEvent[] = [];

  if (cmd.k === 'move') {
    const piece = state.pieces.find((p) => p.id === cmd.piece);
    if (!piece) return reject(state, 'no_piece');
    if (piece.side !== state.turn) return reject(state, 'not_yours');

    const targets = legalTargets(state, piece, ctx);
    if (!targets.includes(cmd.to)) return reject(state, 'illegal');

    const victim = state.pieces.find((p) => p.cell === cmd.to);
    const towerSide = state.towers[String(cmd.to)];
    let remaining = state.pieces.filter((p) => p.id !== piece.id && p.id !== victim?.id);

    // Pawns that reach the enemy's home become queens: a pawn is too slow to be
    // useful by the time the sea has climbed that far.
    const homeOfEnemy = new Set(createHomeCells((1 - piece.side) as Side, ctx));
    const promote = piece.kind === 'pawn' && homeOfEnemy.has(cmd.to);
    const movedPiece: Piece = promote
      ? { ...piece, cell: cmd.to, kind: 'queen', promoted: true, moved: true }
      : { ...piece, cell: cmd.to, moved: true };
    remaining = [...remaining, movedPiece];

    const towers = { ...state.towers };
    if (towerSide !== undefined) {
      delete towers[String(cmd.to)];
      events.push({ t: 'towerTaken', cell: cmd.to, side: towerSide });
    }
    const rockets = { ...state.rockets };
    const rocketSide = state.rockets[String(cmd.to)];
    if (rocketSide !== undefined) {
      delete rockets[String(cmd.to)];
      events.push({ t: 'rocketTaken', cell: cmd.to, side: rocketSide });
    }
    const docks = { ...state.docks };
    const dock = state.docks[String(cmd.to)];
    if (dock !== undefined) {
      delete docks[String(cmd.to)];
      events.push({ t: 'dockTaken', cell: cmd.to, side: dock.side });
    }
    const universities = { ...(state.universities ?? {}) };
    const universitySide = universities[String(cmd.to)];
    if (universitySide !== undefined) {
      delete universities[String(cmd.to)];
      events.push({ t: 'universityTaken', cell: cmd.to, side: universitySide });
    }

    events.push({ t: 'moved', piece: piece.id, from: piece.cell, to: cmd.to });
    if (victim) events.push({ t: 'captured', piece: victim.id, kind: victim.kind, cell: cmd.to });
    if (promote) events.push({ t: 'promoted', piece: piece.id, cell: cmd.to });

    const win = victim?.kind === 'king' ? { side: piece.side, how: 'king' as const } : null;
    const next = endTurn(
      {
        ...state,
        pieces: remaining,
        towers,
        rockets,
        docks,
        universities,
        lastMove: { piece: piece.id, from: piece.cell, to: cmd.to },
      },
      ctx,
      events,
      win,
    );
    return { ok: true, state: next, events };
  }

  if (cmd.k === 'build') {
    const kind = cmd.kind ?? 'tower';

    if (kind === 'ship') {
      // A ship is launched from a dock, into the water beside it. No dock, no ship.
      const cost = BALANCE.chess.shipCost;
      if (state.coins[state.turn] < cost) return reject(state, 'no_coins');
      const spots = shipSpots(state, ctx);
      if (spots.length === 0) return reject(state, 'no_dock');
      if (!spots.includes(cmd.cell)) return reject(state, 'not_water');

      const coins: [number, number] = [state.coins[0], state.coins[1]];
      coins[state.turn] -= cost;
      const id = state.ships.reduce((max, ship) => Math.max(max, ship.id), 0) + 1;
      const ships = [...state.ships, { id, side: state.turn, cell: cmd.cell }];
      events.push({ t: 'shipBuilt', cell: cmd.cell, side: state.turn, cost });
      const next = endTurn({ ...state, ships, coins }, ctx, events, null);
      return { ok: true, state: next, events };
    }

    if (kind === 'university') {
      const cost = BALANCE.chess.universityCost;
      if (state.coins[state.turn] < cost) return reject(state, 'no_coins');
      if (!buildSpots(state, ctx).includes(cmd.cell)) return reject(state, 'not_adjacent');
      const coins: [number, number] = [state.coins[0], state.coins[1]];
      coins[state.turn] -= cost;
      const universities: Record<string, Side> = {
        ...(state.universities ?? {}),
        [String(cmd.cell)]: state.turn,
      };
      events.push({ t: 'universityBuilt', cell: cmd.cell, side: state.turn, cost });
      const next = endTurn({ ...state, universities, coins }, ctx, events, null);
      return { ok: true, state: next, events };
    }

    if (kind === 'dock') {
      const cost = BALANCE.chess.dockCost;
      if (state.coins[state.turn] < cost) return reject(state, 'no_coins');
      // The king has to stand on the coast it is building on.
      if (!dockSpots(state, ctx).includes(cmd.cell)) return reject(state, 'not_coastal');
      const coins: [number, number] = [state.coins[0], state.coins[1]];
      coins[state.turn] -= cost;
      // One cell, on the shore. The water beside it is a fact of the map, not a field to
      // store: ships launch from whatever berths this harbour still has.
      const built: Dock = { side: state.turn };
      const docks: Record<string, Dock> = { ...state.docks, [String(cmd.cell)]: built };
      events.push({ t: 'dockBuilt', cell: cmd.cell, side: state.turn, cost });
      const next = endTurn({ ...state, docks, coins }, ctx, events, null);
      return { ok: true, state: next, events };
    }

    const cost = kind === 'rocket' ? BALANCE.chess.rocketCost : BALANCE.chess.towerCost;
    if (state.coins[state.turn] < cost) return reject(state, 'no_coins');
    if (!buildSpots(state, ctx).includes(cmd.cell)) return reject(state, 'not_adjacent');

    const coins: [number, number] = [state.coins[0], state.coins[1]];
    coins[state.turn] -= cost;

    if (kind === 'rocket') {
      const rockets = { ...state.rockets, [String(cmd.cell)]: state.turn };
      events.push({ t: 'rocketBuilt', cell: cmd.cell, side: state.turn, cost });
      const next = endTurn({ ...state, rockets, coins }, ctx, events, null);
      return { ok: true, state: next, events };
    }

    const towers = { ...state.towers, [String(cmd.cell)]: state.turn };
    events.push({ t: 'built', cell: cmd.cell, side: state.turn, cost });

    const next = endTurn({ ...state, towers, coins }, ctx, events, null);
    return { ok: true, state: next, events };
  }

  if (cmd.k === 'upgrade') {
    if (cmd.what !== 'pawns') return reject(state, 'unknown');
    const cost = BALANCE.chess.pawnUpgradeCost;
    if (state.coins[state.turn] < cost) return reject(state, 'no_coins');
    const owns = Object.values(state.universities ?? {}).includes(state.turn);
    if (!owns) return reject(state, 'no_university');
    if (state.pawns3?.[state.turn] === true) return reject(state, 'already_upgraded');

    const coins: [number, number] = [state.coins[0], state.coins[1]];
    coins[state.turn] -= cost;
    const pawns3: [boolean, boolean] = [
      state.turn === 0 ? true : (state.pawns3?.[0] ?? false),
      state.turn === 1 ? true : (state.pawns3?.[1] ?? false),
    ];
    events.push({ t: 'upgraded', side: state.turn, what: 'pawns', cost });
    const next = endTurn({ ...state, pawns3, coins }, ctx, events, null);
    return { ok: true, state: next, events };
  }

  if (cmd.k === 'sail') {
    const ship = state.ships.find((entry) => entry.id === cmd.ship);
    if (!ship) return reject(state, 'no_ship');
    if (ship.side !== state.turn) return reject(state, 'not_yours');
    if (!sailTargets(state, ship, ctx).includes(cmd.to)) return reject(state, 'not_water');

    const ships = state.ships.map((entry) =>
      entry.id === ship.id ? { ...entry, cell: cmd.to } : entry,
    );
    events.push({ t: 'sailed', ship: ship.id, from: ship.cell, to: cmd.to });
    const next = endTurn({ ...state, ships }, ctx, events, null);
    return { ok: true, state: next, events };
  }

  if (cmd.k === 'cannon') {
    const ship = state.ships.find((entry) => entry.id === cmd.ship);
    if (!ship) return reject(state, 'no_ship');
    if (ship.side !== state.turn) return reject(state, 'not_yours');
    if (!cannonTargets(state, ship, ctx).includes(cmd.cell)) return reject(state, 'no_target');

    const victim = state.pieces.find((piece) => piece.cell === cmd.cell);
    const tower = state.towers[String(cmd.cell)];
    const rocket = state.rockets[String(cmd.cell)];
    const dock = state.docks[String(cmd.cell)];
    const hull = state.ships.find((entry) => entry.cell === cmd.cell && entry.side !== ship.side);

    const killed: {
      piece: number | null;
      kind: PieceKind | 'tower' | 'rocket' | 'dock' | 'ship';
      side: Side;
    } | null = victim
      ? { piece: victim.id, kind: victim.kind, side: victim.side }
      : tower !== undefined
        ? { piece: null, kind: 'tower', side: tower }
        : rocket !== undefined
          ? { piece: null, kind: 'rocket', side: rocket }
          : dock !== undefined
            ? { piece: null, kind: 'dock', side: dock.side }
            : hull !== undefined
              ? { piece: null, kind: 'ship', side: hull.side }
              : null;

    const pieces = victim ? state.pieces.filter((entry) => entry.id !== victim.id) : state.pieces;
    const towers = { ...state.towers };
    const rockets = { ...state.rockets };
    const docks = { ...state.docks };
    const ships = state.ships.filter((entry) => entry !== hull);
    if (tower !== undefined) delete towers[String(cmd.cell)];
    if (rocket !== undefined) delete rockets[String(cmd.cell)];
    if (dock !== undefined) delete docks[String(cmd.cell)];

    events.push({ t: 'cannon', ship: ship.id, cell: cmd.cell, killed });

    // A king taken by a cannon ball is a lost game, the same as one taken by a piece.
    const win = victim?.kind === 'king' ? { side: ship.side, how: 'cannon' as const } : null;
    const next = endTurn({ ...state, pieces, towers, rockets, docks, ships }, ctx, events, win);
    return { ok: true, state: next, events };
  }

  if (cmd.k === 'fire') {
    const mine = rocketCells(state, state.turn);
    if (mine.length === 0) return reject(state, 'no_rocket');
    if (state.coins[state.turn] < BALANCE.chess.rocketShotCost) return reject(state, 'no_coins');

    const centre = spotOf(cmd.cell, ctx.cols);
    const distance = (cell: number): number => {
      const spot = spotOf(cell, ctx.cols);
      return Math.max(Math.abs(spot.row - centre.row), Math.abs(spot.col - centre.col));
    };

    // The nearest base that can reach the zone does the firing; the range is
    // measured to the centre of the zone, not to the pieces that may die in it.
    const from = mine
      .filter((cell) => distance(cell) <= BALANCE.chess.rocketRange)
      .sort((a, b) => distance(a) - distance(b) || a - b)[0];
    if (from === undefined) return reject(state, 'out_of_range');

    // A rocket aimed at a volcano does not roll for targets: it sets the mountain off, and
    // the ground it stands on — the crater and the eight cells around it — goes into the
    // sea. Nothing on those cells survives, and they are water for the rest of the game.
    // This is the only way to take land off the board: the tide covers, an eruption removes.
    if (state.volcanoes[String(cmd.cell)] !== undefined) {
      const zone = [cmd.cell, ...neighbours(cmd.cell, ctx)];
      const gone = zone.filter(
        (cell) => ctx.isLand(cell) && state.sunk?.[String(cell)] === undefined,
      );

      const coins: [number, number] = [state.coins[0], state.coins[1]];
      coins[state.turn] -= BALANCE.chess.rocketShotCost;

      const drowned = new Set<number>();
      for (const piece of state.pieces) {
        if (zone.includes(piece.cell)) drowned.add(piece.id);
      }
      const pieces = state.pieces.filter((piece) => !drowned.has(piece.id));

      const towers = { ...state.towers };
      const rockets = { ...state.rockets };
      const docks = { ...state.docks };
      const volcanoes = { ...state.volcanoes };
      const lava = { ...state.lava };
      let structures = 0;
      for (const cell of zone) {
        const key = String(cell);
        if (towers[key] !== undefined) {
          delete towers[key];
          structures++;
        }
        if (rockets[key] !== undefined) {
          delete rockets[key];
          structures++;
        }
        if (docks[key] !== undefined) {
          delete docks[key];
          structures++;
        }
        delete volcanoes[key];
        delete lava[key];
      }

      const sunk = { ...(state.sunk ?? {}) };
      for (const cell of gone) sunk[String(cell)] = state.round;

      const kings = state.pieces.filter((piece) => piece.kind === 'king' && drowned.has(piece.id));
      const winner: Side | null =
        kings.length > 0 ? (((kings[0] as Piece).side === 0 ? 1 : 0) as Side) : state.winner;

      events.push({
        t: 'sunk',
        cell: cmd.cell,
        cells: gone,
        side: state.turn,
        pieces: drowned.size,
        structures,
      });

      const next = endTurn(
        {
          ...state,
          pieces,
          towers,
          rockets,
          docks,
          volcanoes,
          lava,
          sunk,
          coins,
          winner: winner === null ? null : winner,
        },
        ctx,
        events,
        winner === null ? null : { side: winner, how: 'volcano' },
      );
      return { ok: true, state: next, events };
    }

    const inZone = piecesInZone(state, cmd.cell, ctx);
    // Structures stand in the zone too, and a rocket does not distinguish a keep
    // from a knight: a tower or a base there rolls by the same odds.
    const structures = structuresInZone(state, cmd.cell, ctx);
    if (inZone.length === 0 && structures.length === 0) return reject(state, 'no_target');

    // Every target in the zone rolls for itself, its own side's included: a rocket
    // is an area weapon, and a zone that only ever killed the nearest enemy let a
    // player park their own troops in it for free.
    const chanceAt = (ring: number): number =>
      ring === 0 ? BALANCE.chess.rocketCentreChance : BALANCE.chess.rocketRingChance;

    type Hit = {
      cell: number;
      piece: Piece | null;
      kind: PieceKind | 'tower' | 'rocket' | 'dock' | 'ship' | 'university';
      side: Side;
    };
    const hits: Hit[] = [];

    for (const { piece, ring } of inZone) {
      if (rollFor(state, from, cmd.cell, `p${piece.id}`) < chanceAt(ring)) {
        hits.push({ cell: piece.cell, piece, kind: piece.kind, side: piece.side });
      }
    }
    for (const { cell, kind, ring, side } of structures) {
      if (rollFor(state, from, cmd.cell, `${kind}${cell}`) < chanceAt(ring)) {
        hits.push({ cell, piece: null, kind, side });
      }
    }

    events.push({
      t: 'fired',
      side: state.turn,
      from,
      cell: cmd.cell,
      hits: hits.map((hit) => ({
        cell: hit.cell,
        piece: hit.piece ? hit.piece.id : null,
        kind: hit.kind,
        side: hit.side,
      })),
      risked: inZone.length + structures.length,
    });

    const killedPieces = new Set(
      hits.map((hit) => hit.piece?.id).filter((id): id is number => id !== undefined),
    );
    const pieces =
      killedPieces.size === 0
        ? state.pieces
        : state.pieces.filter((piece) => !killedPieces.has(piece.id));

    const towers = { ...state.towers };
    const rockets = { ...state.rockets };
    const docks = { ...state.docks };
    const universities = { ...(state.universities ?? {}) };
    const sunk = new Set<number>();
    for (const hit of hits) {
      if (hit.kind === 'tower') delete towers[String(hit.cell)];
      if (hit.kind === 'rocket') delete rockets[String(hit.cell)];
      if (hit.kind === 'dock') delete docks[String(hit.cell)];
      if (hit.kind === 'university') delete universities[String(hit.cell)];
      if (hit.kind === 'ship') sunk.add(hit.cell);
    }
    const ships = state.ships.filter((ship) => !sunk.has(ship.cell));

    // A king killed by a rocket loses, whoever fired it. If one shot takes both
    // kings, the shooter is the one who pulled the trigger: they lose.
    const kings = hits.filter((hit) => hit.kind === 'king');
    let win: { side: Side; how: WinHow } | null = null;
    if (kings.length === 1) {
      const dead = (kings[0] as Hit).side;
      win = { side: dead === 0 ? 1 : 0, how: 'rocket' };
    } else if (kings.length > 1) {
      win = { side: state.turn === 0 ? 1 : 0, how: 'rocket' };
    }

    // A shot is paid for whether it hits or misses: the rockets left the tube.
    const coins: [number, number] = [state.coins[0], state.coins[1]];
    coins[state.turn] -= BALANCE.chess.rocketShotCost;

    const next = endTurn(
      { ...state, pieces, towers, rockets, docks, ships, coins },
      ctx,
      events,
      win,
    );
    return { ok: true, state: next, events };
  }

  if (cmd.k === 'recruit') {
    const cost = BALANCE.chess.pawnCost;
    if (state.coins[state.turn] < cost) return reject(state, 'no_coins');
    if (state.towers[String(cmd.cell)] !== state.turn) return reject(state, 'no_tower');
    if (state.pieces.some((p) => p.cell === cmd.cell)) return reject(state, 'occupied');

    const pawn: Piece = {
      id: state.pieces.reduce((id, p) => Math.max(id, p.id), -1) + 1,
      side: state.turn,
      kind: 'pawn',
      cell: cmd.cell,
      promoted: false,
      // It did not walk here, so it gets no two-square opening.
      moved: true,
    };

    const coins: [number, number] = [state.coins[0], state.coins[1]];
    coins[state.turn] -= cost;
    events.push({ t: 'recruited', piece: pawn.id, cell: cmd.cell, side: state.turn, cost });

    const next = endTurn({ ...state, pieces: [...state.pieces, pawn], coins }, ctx, events, null);
    return { ok: true, state: next, events };
  }

  return reject(state, 'unknown');
}

/**
 * Every piece inside the 3x3 zone, with its distance from the centre.
 *
 * All of them are shot at: a rocket is an area weapon, and a zone that only ever
 * killed the nearest enemy let a player park their own troops in it for free. The
 * ring decides the odds — dead centre is the good hit, the eight cells around it
 * are a long shot — and the roll for each piece is its own.
 */
function piecesInZone(
  state: ChessState,
  cell: number,
  ctx: ChessCtx,
): { piece: Piece; ring: number }[] {
  const centre = spotOf(cell, ctx.cols);
  const out: { piece: Piece; ring: number }[] = [];

  for (const piece of state.pieces) {
    const spot = spotOf(piece.cell, ctx.cols);
    const dr = Math.abs(spot.row - centre.row);
    const dc = Math.abs(spot.col - centre.col);
    if (dr > 1 || dc > 1) continue;
    out.push({ piece, ring: Math.max(dr, dc) });
  }

  return out.sort((a, b) => a.ring - b.ring || a.piece.id - b.piece.id);
}

/**
 * Towers and rocket bases inside the 3x3 zone, with their distance from the centre.
 * They are targets like anything else: a rocket that can level a keep should.
 */
function structuresInZone(
  state: ChessState,
  cell: number,
  ctx: ChessCtx,
): {
  cell: number;
  kind: 'tower' | 'rocket' | 'dock' | 'ship' | 'university';
  ring: number;
  side: Side;
}[] {
  const centre = spotOf(cell, ctx.cols);
  const ringOf = (target: number): number => {
    const spot = spotOf(target, ctx.cols);
    return Math.max(Math.abs(spot.row - centre.row), Math.abs(spot.col - centre.col));
  };

  const out: {
    cell: number;
    kind: 'tower' | 'rocket' | 'dock' | 'ship' | 'university';
    ring: number;
    side: Side;
  }[] = [];
  for (const [key, side] of Object.entries(state.towers)) {
    const target = Number(key);
    const ring = ringOf(target);
    if (ring <= 1) out.push({ cell: target, kind: 'tower', ring, side });
  }
  for (const [key, side] of Object.entries(state.rockets)) {
    const target = Number(key);
    const ring = ringOf(target);
    if (ring <= 1) out.push({ cell: target, kind: 'rocket', ring, side });
  }
  for (const [key, dock] of Object.entries(state.docks)) {
    const target = Number(key);
    const ring = ringOf(target);
    if (ring <= 1) out.push({ cell: target, kind: 'dock', ring, side: dock.side });
  }
  for (const [key, side] of Object.entries(state.universities ?? {})) {
    const target = Number(key);
    const ring = ringOf(target);
    if (ring <= 1) out.push({ cell: target, kind: 'university', ring, side });
  }
  // A ship is a target like any other: it is the biggest thing in the water.
  for (const ship of state.ships) {
    const ring = ringOf(ship.cell);
    if (ring <= 1) out.push({ cell: ship.cell, kind: 'ship', ring, side: ship.side });
  }
  return out;
}

/**
 * The die for one shot, derived from the position instead of stored.
 *
 * The engine is a pure reducer: no clock, no Math.random. A hash of the seed, the
 * round, the side, the base, the zone and the target gives the same shot the same
 * result on a replay or in a save, and the round always moves on after a shot, so
 * two shots can never share a key.
 */
function rollFor(state: ChessState, from: number, cell: number, target: string): number {
  const key = `fire:${state.seed}:${state.round}:${state.turn}:${from}:${cell}:${target}`;
  return hashString(key) / 0x1_0000_0000;
}

/**
 * The cells a side started on. Recomputed from the mask rather than stored, so a
 * save stays small and a rule change cannot leave stale home squares behind.
 */
export function createHomeCells(side: Side, ctx: ChessCtx): number[] {
  const camp = findCamp(side, ctx);
  return camp ? campCells(camp) : homeCells(side, ctx);
}

/**
 * The army's camp: the land cells nearest its own edge that stand above the
 * camping line. Falling back to the plain coastline keeps small or mountainous
 * maps playable instead of refusing to start.
 */
function homeCells(side: Side, ctx: ChessCtx): number[] {
  const dry: number[] = [];
  const all: number[] = [];
  for (let cell = 0; cell < ctx.cellCount; cell++) {
    if (!ctx.isLand(cell)) continue;
    all.push(cell);
    if ((ctx.elev[cell] ?? 0) >= BALANCE.chess.campMinElevation) dry.push(cell);
  }
  const pool = dry.length >= PIECES_PER_SIDE ? dry : all;
  const sorted = [...pool].sort((a, b) => {
    const pa = spotOf(a, ctx.cols);
    const pb = spotOf(b, ctx.cols);
    const byColumn = side === 0 ? pa.col - pb.col : pb.col - pa.col;
    if (byColumn !== 0) return byColumn;
    return pa.row - pb.row;
  });
  return sorted.slice(0, PIECES_PER_SIDE);
}

/** Convenience for the UI: everything the side to move can do. */
export function availableMoves(state: ChessState, ctx: ChessCtx): number[][] {
  const mine = state.pieces.filter((p) => p.side === state.turn);
  const moves = mine.map((piece) => legalTargets(state, piece, ctx));
  return [...moves, buildSpots(state, ctx), recruitSpots(state, ctx)];
}

export { neighbours };
