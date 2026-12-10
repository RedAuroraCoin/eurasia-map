import {
  CHESS_VERSION,
  chessReduce,
  createChessGame,
  getMap,
  seaLevelForRound,
  type ChessCtx,
  type ChessState,
} from '@eurasia/shared';
import { describe, expect, it } from 'vitest';
import {
  CHESS_SAVE_KEY,
  backupChessGame,
  clearChessGame,
  loadChessGame,
  parseChess,
  saveChessGame,
} from './chess-save';
import type { StorageLike } from './save';

class MemoryStorage implements StorageLike {
  private data = new Map<string, string>();
  getItem(key: string): string | null {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.data.set(key, value);
  }
  removeItem(key: string): void {
    this.data.delete(key);
  }
}

const map = getMap(800);
const ctx: ChessCtx = {
  isLand: (cell) => map.mask[cell] === '#',
  elev: map.elev,
  rows: map.rows,
  cols: map.cols,
  cellCount: map.rows * map.cols,
};

const fresh = (): ChessState => createChessGame(800, 7, ctx);

/**
 * The same board, declared with its size. The client always passes one, so the
 * save can tell a game from this board from a game from another.
 */
const sized: ChessCtx = { ...ctx, size: 800 };

/** A game that has actually been played a little. */
function playedGame(): ChessState {
  let state = fresh();
  const pawn = state.pieces.find((p) => p.side === 0 && p.kind === 'pawn');
  if (!pawn) throw new Error('no pawn');
  const moved = chessReduce(state, { k: 'move', piece: pawn.id, to: pawn.cell + 2 }, ctx);
  if (!moved.ok) throw new Error(`could not move: ${moved.code}`);
  state = moved.state;
  const enemy = state.pieces.find((p) => p.side === 1 && p.kind === 'pawn');
  if (!enemy) throw new Error('no enemy pawn');
  const reply = chessReduce(state, { k: 'move', piece: enemy.id, to: enemy.cell - 1 }, ctx);
  return reply.ok ? reply.state : state;
}

describe('a game belongs to its board', () => {
  it('is set aside when the board it was played on is gone', () => {
    const storage = new MemoryStorage();
    saveChessGame(storage, playedGame());

    const onTheBigBoard = loadChessGame(storage, { ...ctx, size: 1600 });
    expect(onTheBigBoard).toMatchObject({ ok: false, reason: 'stale' });

    // And the same file still loads on the board it was written on.
    expect(loadChessGame(storage, sized).ok).toBe(true);
  });
});

describe('the dock in a save', () => {
  /** A coastal land cell and one of its water neighbours, from the real map. */
  const coast = ((): { land: number; sea: number } => {
    for (let cell = 0; cell < map.mask.length; cell++) {
      if (map.mask[cell] !== '#') continue;
      const row = Math.floor(cell / map.cols);
      const col = cell % map.cols;
      for (const [dr, dc] of [
        [0, 1],
        [0, -1],
        [1, 0],
        [-1, 0],
      ] as const) {
        const r = row + dr;
        const c = col + dc;
        if (r < 0 || c < 0 || r >= map.rows || c >= map.cols) continue;
        const next = r * map.cols + c;
        if (map.mask[next] !== '#') return { land: cell, sea: next };
      }
    }
    throw new Error('the map has no coast');
  })();

  it('drops the second cell a 0.2.x pier still carries', () => {
    const game = fresh();
    const raw = JSON.parse(JSON.stringify(game)) as Record<string, unknown>;
    raw.docks = { [String(coast.land)]: { side: 0, sea: coast.sea, kind: 'dock' } };
    const parsed = parseChess(raw, ctx);
    // The harbour is one cell now: the water it used to reach into is not stored.
    expect(parsed?.docks[String(coast.land)]).toEqual({ side: 0 });
    expect(parsed?.docks[String(coast.land)]).not.toHaveProperty('sea');
  });

  it('reads a 0.1.4 dock, which was a bare owner on one cell', () => {
    const game = fresh();
    const raw = JSON.parse(JSON.stringify(game)) as Record<string, unknown>;
    raw.docks = { [String(coast.land)]: 1 };
    const parsed = parseChess(raw, ctx);
    expect(parsed?.docks[String(coast.land)]).toEqual({ side: 1 });
  });

  it('turns a 0.1.7 moored ship into a ship at sea', () => {
    const game = fresh();
    const raw = JSON.parse(JSON.stringify(game)) as Record<string, unknown>;
    raw.docks = { [String(coast.land)]: { side: 0, sea: coast.sea, kind: 'ship' } };
    const parsed = parseChess(raw, ctx);
    // The slot is gone: a ship is a unit now, standing on the water it was built beside.
    expect(parsed?.docks[String(coast.land)]).toBeUndefined();
    expect(parsed?.ships).toHaveLength(1);
    expect(parsed?.ships[0]).toMatchObject({ side: 0, cell: coast.sea });
  });

  it('refuses a pier that stands on its own land cell', () => {
    const game = fresh();
    const raw = JSON.parse(JSON.stringify(game)) as Record<string, unknown>;
    raw.docks = { [String(coast.land)]: { side: 0, sea: coast.land } };
    expect(parseChess(raw, ctx)).toBeNull();
  });
});

describe('the chess save', () => {
  it('round-trips a game in progress', () => {
    const storage = new MemoryStorage();
    const state = playedGame();
    saveChessGame(storage, state, 1_700_000_000_000);

    const loaded = loadChessGame(storage, ctx);
    expect(loaded.ok).toBe(true);
    if (!loaded.ok) return;
    expect(loaded.savedAt).toBe(1_700_000_000_000);
    expect(loaded.state.pieces).toHaveLength(state.pieces.length);
    expect(loaded.state.turn).toBe(state.turn);
    expect(loaded.state.round).toBe(state.round);
    expect(loaded.state.coins).toEqual(state.coins);
    expect(loaded.state.pieces.map((p) => [p.id, p.cell, p.moved])).toEqual(
      state.pieces.map((p) => [p.id, p.cell, p.moved]),
    );
  });

  it('says so when there is nothing saved', () => {
    expect(loadChessGame(new MemoryStorage(), ctx)).toEqual({ ok: false, reason: 'empty' });
  });

  it('refuses a file it cannot read instead of guessing', () => {
    const storage = new MemoryStorage();
    storage.setItem(CHESS_SAVE_KEY, '{not json');
    expect(loadChessGame(storage, ctx)).toEqual({ ok: false, reason: 'corrupt' });

    storage.setItem(CHESS_SAVE_KEY, JSON.stringify({ v: CHESS_VERSION, state: { pieces: 5 } }));
    expect(loadChessGame(storage, ctx)).toEqual({ ok: false, reason: 'corrupt' });
  });

  it('refuses a save from a newer version', () => {
    const storage = new MemoryStorage();
    storage.setItem(
      CHESS_SAVE_KEY,
      JSON.stringify({ v: CHESS_VERSION + 1, savedAt: 0, state: fresh() }),
    );
    expect(loadChessGame(storage, ctx)).toEqual({ ok: false, reason: 'newer' });
  });

  it('does not resume a game that is already decided', () => {
    const storage = new MemoryStorage();
    saveChessGame(storage, { ...fresh(), winner: 0 });
    expect(loadChessGame(storage, ctx)).toEqual({ ok: false, reason: 'over' });
  });

  it('refuses pieces on water, on one cell, or a side without a king', () => {
    const state = fresh();
    const piece = state.pieces[0]!;
    const sea = [...map.mask].findIndex((c) => c === '.');

    expect(parseChess({ ...state, pieces: [{ ...piece, cell: sea }] }, ctx)).toBeNull();
    expect(
      parseChess({ ...state, pieces: [piece, { ...state.pieces[1], cell: piece.cell }] }, ctx),
    ).toBeNull();
    expect(
      parseChess({ ...state, pieces: state.pieces.filter((p) => p.kind !== 'king') }, ctx),
    ).toBeNull();
  });

  it('derives the sea level from the round, not from the file', () => {
    const state = { ...fresh(), round: 50 };
    const parsed = parseChess({ ...state, seaLevel: 9999 }, ctx);
    expect(parsed?.seaLevel).toBe(seaLevelForRound(50, ctx));
    expect(parsed?.seaLevel).not.toBe(9999);
  });

  it('keeps a pawn recruited beyond the opening thirty-two', () => {
    const storage = new MemoryStorage();
    const game = fresh();
    // Two dry cells nobody stands on, for the recruited pawns.
    const taken = new Set(game.pieces.map((p) => p.cell));
    const free: number[] = [];
    for (let cell = 0; cell < map.mask.length && free.length < 2; cell++) {
      if (map.mask[cell] === '#' && !taken.has(cell)) free.push(cell);
    }
    const [a, b] = free as [number, number];
    const extra = [
      ...game.pieces,
      { id: 40, side: 0 as const, kind: 'pawn' as const, cell: a, promoted: false, moved: true },
      { id: 41, side: 0 as const, kind: 'pawn' as const, cell: b, promoted: false, moved: true },
    ];
    saveChessGame(storage, {
      ...game,
      pieces: extra,
      towers: { [String(a)]: 0, [String(b)]: 0 },
    });

    const loaded = loadChessGame(storage, ctx);
    expect(loaded.ok).toBe(true);
    if (loaded.ok) expect(loaded.state.pieces).toHaveLength(34);
  });

  it('copies a refused file aside instead of losing it', () => {
    const storage = new MemoryStorage();
    const raw = JSON.stringify({ v: CHESS_VERSION + 1, savedAt: 1, state: fresh() });
    storage.setItem(CHESS_SAVE_KEY, raw);

    expect(backupChessGame(storage, 42)).toBe(true);
    expect(storage.getItem(`${CHESS_SAVE_KEY}.backup.42`)).toBe(raw);
    // The original is left where it was: the door back is the key it was under.
    expect(storage.getItem(CHESS_SAVE_KEY)).toBe(raw);
  });

  it('keeps the ground an eruption removed', () => {
    const game = fresh();
    const raw = JSON.parse(JSON.stringify(game)) as Record<string, unknown>;
    raw.sunk = { '5': 7 };
    const parsed = parseChess(raw, ctx);
    expect(parsed?.sunk).toEqual({ '5': 7 });
  });

  it('loads a game from before eruptions removed ground', () => {
    const game = fresh();
    const raw = JSON.parse(JSON.stringify(game)) as Record<string, unknown>;
    delete raw.sunk;
    const parsed = parseChess(raw, ctx);
    // Missing is empty, not corrupt: a game from 0.7.x is still a game.
    expect(parsed?.sunk).toEqual({});
  });

  it('refuses a sunk cell that is not on the board', () => {
    const game = fresh();
    const raw = JSON.parse(JSON.stringify(game)) as Record<string, unknown>;
    raw.sunk = { [String(ctx.cellCount + 5)]: 1 };
    expect(parseChess(raw, ctx)).toBeNull();
  });

  it('keeps universities and the pawn drill', () => {
    const game = fresh();
    const raw = JSON.parse(JSON.stringify(game)) as Record<string, unknown>;
    raw.universities = { '5': 1 };
    raw.pawns3 = [false, true];
    const parsed = parseChess(raw, ctx);
    expect(parsed?.universities).toEqual({ '5': 1 });
    expect(parsed?.pawns3).toEqual([false, true]);
  });

  it('loads a game from before the university existed', () => {
    const game = fresh();
    const raw = JSON.parse(JSON.stringify(game)) as Record<string, unknown>;
    delete raw.universities;
    delete raw.pawns3;
    const parsed = parseChess(raw, ctx);
    // Missing is empty, not corrupt.
    expect(parsed?.universities).toEqual({});
    expect(parsed?.pawns3).toEqual([false, false]);
  });

  it('refuses a drill that is not two flags', () => {
    const game = fresh();
    const raw = JSON.parse(JSON.stringify(game)) as Record<string, unknown>;
    raw.pawns3 = [true];
    expect(parseChess(raw, ctx)).toBeNull();
    raw.pawns3 = ['yes', true];
    expect(parseChess(raw, ctx)).toBeNull();
  });

  it('clears the save', () => {
    const storage = new MemoryStorage();
    saveChessGame(storage, fresh());
    clearChessGame(storage);
    expect(loadChessGame(storage, ctx)).toEqual({ ok: false, reason: 'empty' });
  });
});
