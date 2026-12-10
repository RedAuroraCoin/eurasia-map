import {
  CHESS_VERSION,
  seaLevelForRound,
  type ChessCtx,
  type ChessState,
  type Dock,
  type Piece,
  type PieceKind,
  type RegionId,
  type Ship,
  type Side,
} from '@eurasia/shared';
import type { StorageLike } from './save';

/**
 * The chess game, saved the same way the city is: one envelope, a version inside
 * it, and structural validation on the way back in. A hot-seat game lives on one
 * device, so `localStorage` is the right home for it — no server, no account, and
 * it works on the static build.
 *
 * The sea level is not trusted from the file: it is derived from the round, so a
 * save made before a balance change still loads onto a board whose water is
 * where the rules now say it should be.
 */

export const CHESS_SAVE_KEY = 'eurasia.chess';

/**
 * One chess game per region, same rule as the city save: the original map keeps
 * its key so an existing game is still found, the new one gets its own.
 */
export const chessSaveKey = (region: RegionId = 'eurasia'): string =>
  region === 'eurasia' ? CHESS_SAVE_KEY : `${CHESS_SAVE_KEY}.${region}`;

const KINDS: readonly PieceKind[] = ['king', 'queen', 'rook', 'bishop', 'knight', 'pawn'];

export type ChessLoadResult =
  | { readonly ok: true; readonly state: ChessState; readonly savedAt: number }
  | { readonly ok: false; readonly reason: 'empty' | 'corrupt' | 'newer' | 'over' | 'stale' };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

const isSide = (value: unknown): value is Side => value === 0 || value === 1;

function parsePiece(raw: unknown, ctx: ChessCtx, used: Set<number>): Piece | null {
  if (!isRecord(raw)) return null;
  const { id, side, kind, cell, moved, promoted } = raw;
  if (!isNumber(id) || !Number.isInteger(id) || used.has(id)) return null;
  if (!isSide(side)) return null;
  if (typeof kind !== 'string' || !KINDS.includes(kind as PieceKind)) return null;
  if (!isNumber(cell) || !Number.isInteger(cell) || cell < 0 || cell >= ctx.cellCount) return null;
  if (!ctx.isLand(cell)) return null;
  used.add(id);
  return {
    id,
    side,
    kind: kind as PieceKind,
    cell,
    promoted: promoted === true,
    moved: moved === true,
  };
}

/**
 * A map of cell -> round, as volcanoes and lava both use. Missing is empty: a save
 * written before the mechanic existed is a game that had none of it.
 */
function cellRoundMap(value: unknown, ctx: ChessCtx): Record<string, number> | null {
  const out: Record<string, number> = {};
  if (value === undefined) return out;
  if (!isRecord(value)) return null;
  for (const [key, round] of Object.entries(value)) {
    const cell = Number(key);
    if (!Number.isInteger(cell) || cell < 0 || cell >= ctx.cellCount) return null;
    if (!isNumber(round) || !Number.isInteger(round) || round < 0) return null;
    out[key] = round;
  }
  return out;
}

/**
 * The water next to a land cell, for the saves written before a pier had two cells.
 * The first neighbour that is not dry land wins; the exact choice does not matter,
 * because those saves are from the one release that drew the dock on a single cell.
 */
function seaNeighbour(cell: number, ctx: ChessCtx, seaLevel: number): number | null {
  const row = Math.floor(cell / ctx.cols);
  const col = cell % ctx.cols;
  for (let dr = -1; dr <= 1; dr++) {
    for (let dc = -1; dc <= 1; dc++) {
      if (dr === 0 && dc === 0) continue;
      const r = row + dr;
      const c = col + dc;
      if (r < 0 || c < 0 || r >= ctx.rows || c >= ctx.cols) continue;
      const next = r * ctx.cols + c;
      if (!ctx.isLand(next) || (ctx.elev[next] ?? 0) < seaLevel) return next;
    }
  }
  return null;
}

/** Validates a saved game against the live board, or says why it cannot load. */
export function parseChess(raw: unknown, ctx: ChessCtx): ChessState | null {
  if (!isRecord(raw)) return null;
  const {
    seed,
    pieces,
    turn,
    round,
    towers,
    rockets,
    docks,
    ships: savedShips,
    volcanoes,
    lava,
    sunk: savedSunk,
    universities: savedUniversities,
    pawns3: savedPawns3,
    coins,
    winner,
    lastMove,
  } = raw;
  if (!isNumber(seed) || !Number.isInteger(seed)) return null;
  if (!isSide(turn)) return null;
  if (!isNumber(round) || !Number.isInteger(round) || round < 0) return null;
  if (winner !== null && !isSide(winner)) return null;
  // 32 is the opening; recruiting pawns into towers adds more, so the guard is a
  // sanity limit rather than the number of starting pieces.
  if (!Array.isArray(pieces) || pieces.length > 64) return null;
  if (!Array.isArray(coins) || coins.length !== 2 || !coins.every((c) => isNumber(c) && c >= 0)) {
    return null;
  }

  const used = new Set<number>();
  const parsed: Piece[] = [];
  const occupied = new Set<number>();
  for (const entry of pieces) {
    const piece = parsePiece(entry, ctx, used);
    if (!piece) return null;
    // Two pieces on one cell means the file was edited or corrupted.
    if (occupied.has(piece.cell)) return null;
    occupied.add(piece.cell);
    parsed.push(piece);
  }
  for (const side of [0, 1] as const) {
    if (parsed.filter((p) => p.side === side && p.kind === 'king').length !== 1) return null;
  }

  const towerMap: Record<string, Side> = {};
  if (towers !== undefined) {
    if (!isRecord(towers)) return null;
    for (const [key, value] of Object.entries(towers)) {
      const cell = Number(key);
      if (!Number.isInteger(cell) || cell < 0 || cell >= ctx.cellCount) return null;
      if (!ctx.isLand(cell) || !isSide(value)) return null;
      // A tower may hold a pawn: that is what recruiting one does.
      towerMap[key] = value;
    }
  }

  // Rockets arrived after the first saves, so a file without them is not corrupt:
  // it is a game that had no rocket bases.
  const rocketMap: Record<string, Side> = {};
  if (rockets !== undefined) {
    if (!isRecord(rockets)) return null;
    for (const [key, value] of Object.entries(rockets)) {
      const cell = Number(key);
      if (!Number.isInteger(cell) || cell < 0 || cell >= ctx.cellCount) return null;
      if (!ctx.isLand(cell) || !isSide(value)) return null;
      rocketMap[key] = value;
    }
  }

  // Docks arrived in 0.1.4: an older file simply had none. 0.1.4 wrote the owner as a
  // bare number and had no water cell, so those are widened here. 0.1.7 kept a moored
  // ship in this map; those become real ships below.
  const dockMap: Record<string, Dock> = {};
  const moored: { side: Side; cell: number }[] = [];
  if (docks !== undefined) {
    if (!isRecord(docks)) return null;
    for (const [key, value] of Object.entries(docks)) {
      const cell = Number(key);
      if (!Number.isInteger(cell) || cell < 0 || cell >= ctx.cellCount) return null;
      if (!ctx.isLand(cell)) return null;

      // A dock is one coastal cell: no water neighbour, no harbour.
      const coastal = seaNeighbour(cell, ctx, seaLevelForRound(round, ctx)) !== null;

      if (isSide(value)) {
        if (!coastal) return null;
        dockMap[key] = { side: value };
        continue;
      }
      if (!isRecord(value)) return null;
      const { side, sea, kind } = value;
      if (!isSide(side)) return null;
      // Files from 0.1.5 to 0.2.x stored the water cell the pier reached into. The
      // field is still read — a moored ship from 0.1.7 needs it — and then dropped,
      // because a dock no longer owns a second cell.
      if (sea !== undefined) {
        if (!isNumber(sea) || !Number.isInteger(sea) || sea < 0 || sea >= ctx.cellCount)
          return null;
        if (sea === cell) return null;
      }
      if (kind !== undefined && kind !== 'dock' && kind !== 'ship') return null;
      if (kind === 'ship') {
        if (sea === undefined) return null;
        moored.push({ side, cell: sea as number });
        continue;
      }
      if (!coastal) return null;
      dockMap[key] = { side };
    }
  }

  // Ships arrived in 0.1.8: a file without them had none, and a moored ship from 0.1.7
  // becomes one standing on the water it was built beside.
  const ships: Ship[] = [];
  if (savedShips !== undefined) {
    if (!Array.isArray(savedShips)) return null;
    const seen = new Set<number>();
    for (const raw of savedShips) {
      if (!isRecord(raw)) return null;
      const { id, side, cell } = raw;
      if (!isNumber(id) || !Number.isInteger(id) || seen.has(id)) return null;
      if (!isSide(side)) return null;
      if (!isNumber(cell) || !Number.isInteger(cell) || cell < 0 || cell >= ctx.cellCount)
        return null;
      seen.add(id);
      ships.push({ id, side, cell });
    }
  }
  for (const [index, ship] of moored.entries()) {
    let id = 1;
    while (ships.some((entry) => entry.id === id)) id++;
    ships.push({ id: id + index, side: ship.side, cell: ship.cell });
  }

  // Volcanoes arrived in 0.1.1 and lava flows in 0.1.3, so a file without them is a
  // game played before they existed, not a broken one.
  const volcanoMap = cellRoundMap(volcanoes, ctx);
  if (volcanoMap === null) return null;
  const lavaMap = cellRoundMap(lava, ctx);
  if (lavaMap === null) return null;
  // Ground a rocket blew out of the map. Optional: games from before it existed load as
  // games where nothing has sunk yet.
  const sunkMap = cellRoundMap(savedSunk, ctx);
  if (sunkMap === null) return null;
  // Universities arrived with the pawn drill: a game from before it has none.
  const universityMap: Record<string, Side> = {};
  if (savedUniversities !== undefined) {
    if (!isRecord(savedUniversities)) return null;
    for (const [key, value] of Object.entries(savedUniversities)) {
      const cell = Number(key);
      if (!Number.isInteger(cell) || cell < 0 || cell >= ctx.cellCount) return null;
      if (!isSide(value)) return null;
      universityMap[key] = value;
    }
  }
  // The drill itself: two flags, and anything else is corruption.
  let pawns3: [boolean, boolean] = [false, false];
  if (savedPawns3 !== undefined) {
    if (!Array.isArray(savedPawns3) || savedPawns3.length !== 2) return null;
    if (savedPawns3.some((value) => typeof value !== 'boolean')) return null;
    pawns3 = [savedPawns3[0] as boolean, savedPawns3[1] as boolean];
  }

  let last: ChessState['lastMove'] = null;
  if (isRecord(lastMove)) {
    const { piece, from, to } = lastMove;
    if (isNumber(piece) && isNumber(from) && isNumber(to)) last = { piece, from, to };
  }

  return {
    v: CHESS_VERSION,
    seed,
    size: (ctx.size ?? 800) as ChessState['size'],
    pieces: parsed,
    turn,
    round,
    seaLevel: seaLevelForRound(round, ctx),
    towers: towerMap,
    rockets: rocketMap,
    docks: dockMap,
    ships,
    volcanoes: volcanoMap,
    lava: lavaMap,
    sunk: sunkMap,
    universities: universityMap,
    pawns3,
    coins: [Math.floor(coins[0] as number), Math.floor(coins[1] as number)],
    winner: winner === null ? null : (winner as Side),
    lastMove: last,
  };
}

export function loadChessGame(
  storage: StorageLike,
  ctx: ChessCtx,
  region: RegionId = 'eurasia',
): ChessLoadResult {
  let text: string | null = null;
  try {
    text = storage.getItem(chessSaveKey(region));
  } catch {
    return { ok: false, reason: 'corrupt' };
  }
  if (!text) return { ok: false, reason: 'empty' };

  let envelope: unknown;
  try {
    envelope = JSON.parse(text);
  } catch {
    return { ok: false, reason: 'corrupt' };
  }
  if (!isRecord(envelope)) return { ok: false, reason: 'corrupt' };

  const savedAt = isNumber(envelope.savedAt) ? envelope.savedAt : 0;

  // A game is played on one board. When the chess board grew from 800 cells to
  // 1600, every saved position became a different position: same indices, different
  // ground. Set it aside instead of pretending it still means something.
  const savedState = isRecord(envelope.state) ? envelope.state : null;
  if (savedState && isNumber(savedState.size) && ctx.size && savedState.size !== ctx.size) {
    return { ok: false, reason: 'stale' };
  }

  const version = envelope.v;
  if (typeof version !== 'number' || !Number.isInteger(version)) {
    return { ok: false, reason: 'corrupt' };
  }
  if (version > CHESS_VERSION) return { ok: false, reason: 'newer' };

  const state = parseChess(envelope.state, ctx);
  if (!state) return { ok: false, reason: 'corrupt' };
  // A finished game is a result, not something to resume.
  if (state.winner !== null) return { ok: false, reason: 'over' };
  return { ok: true, state, savedAt };
}

export function saveChessGame(
  storage: StorageLike,
  state: ChessState,
  now = Date.now(),
  region: RegionId = 'eurasia',
): void {
  try {
    storage.setItem(
      chessSaveKey(region),
      JSON.stringify({ v: CHESS_VERSION, savedAt: now, state }),
    );
  } catch {
    // Private mode or a full quota: the game keeps working, unsaved.
  }
}

/** Copies a save we refused to load, before a new game overwrites it. */
export function backupChessGame(
  storage: StorageLike,
  now = Date.now(),
  region: RegionId = 'eurasia',
): boolean {
  try {
    const raw = storage.getItem(chessSaveKey(region));
    if (!raw) return false;
    storage.setItem(`${chessSaveKey(region)}.backup.${now}`, raw);
    return true;
  } catch {
    return false;
  }
}

export function clearChessGame(storage: StorageLike, region: RegionId = 'eurasia'): void {
  try {
    storage.removeItem(chessSaveKey(region));
  } catch {
    // nothing to do
  }
}
