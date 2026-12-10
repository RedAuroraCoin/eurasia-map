import { describe, expect, it } from 'vitest';
import { BALANCE } from '../balance';
import { MAP_CONFIG } from '../map';
import { getMap } from '../map';
import {
  buildSpots,
  cannonTargets,
  isDryLand,
  isWater,
  legalTargets,
  rocketReach,
  sailTargets,
  shipSpots,
} from './moves';
import {
  CAMP_FLOOR,
  PIECES_PER_SIDE,
  chessReduce,
  createChessGame,
  seaLevelForRound,
} from './rules';
import type { ChessCtx, ChessState, Piece, PieceKind, Ship, Side } from './types';

/**
 * An 8x8 board of dry, flat land: chess rules are easier to read without the
 * coastline in the way. The real map gets its own tests at the end.
 */
const ctx8 = (elev: Record<number, number> = {}): ChessCtx => ({
  isLand: () => true,
  // A slope, so the tide has something to climb: cell 0 is the lowest ground.
  elev: Array.from({ length: 64 }, (_, cell) => elev[cell] ?? 150 + cell * 10),
  rows: 8,
  cols: 8,
  cellCount: 64,
});

const at = (row: number, col: number): number => row * 8 + col;

const piece = (id: number, side: Side, kind: PieceKind, cell: number): Piece => ({
  id,
  side,
  kind,
  cell,
  promoted: false,
  moved: false,
});

const state = (pieces: Piece[], extra: Partial<ChessState> = {}): ChessState => ({
  v: 1,
  seed: 1,
  size: 300,
  volcanoes: {},
  lava: {},
  docks: {},
  ships: [],
  pieces,
  turn: 0,
  round: 0,
  seaLevel: 0,
  towers: {},
  rockets: {},
  coins: [BALANCE.chess.startCoins, BALANCE.chess.startCoins],
  winner: null,
  lastMove: null,
  ...extra,
});

const targets = (s: ChessState, id: number, ctx = ctx8()): number[] => {
  const p = s.pieces.find((x) => x.id === id);
  if (!p) throw new Error(`no piece ${id}`);
  return legalTargets(s, p, ctx).sort((a, b) => a - b);
};

describe('the opening position', () => {
  const map = getMap(500);
  const ctx: ChessCtx = {
    isLand: (cell) => map.mask[cell] === '#',
    elev: map.elev,
    rows: map.rows,
    cols: map.cols,
    cellCount: map.rows * map.cols,
  };

  it('fields a full set for both sides, on land', () => {
    const game = createChessGame(500, 1, ctx);
    expect(game.pieces).toHaveLength(PIECES_PER_SIDE * 2);
    for (const side of [0, 1] as const) {
      const mine = game.pieces.filter((p) => p.side === side);
      expect(mine.filter((p) => p.kind === 'king')).toHaveLength(1);
      expect(mine.filter((p) => p.kind === 'queen')).toHaveLength(1);
      expect(mine.filter((p) => p.kind === 'rook')).toHaveLength(2);
      expect(mine.filter((p) => p.kind === 'bishop')).toHaveLength(2);
      expect(mine.filter((p) => p.kind === 'knight')).toHaveLength(2);
      expect(mine.filter((p) => p.kind === 'pawn')).toHaveLength(8);
      for (const p of mine) expect(ctx.isLand(p.cell)).toBe(true);
    }
  });

  it('puts the two armies on opposite edges, with pawns in front', () => {
    const game = createChessGame(500, 1, ctx);
    const col = (cell: number): number => cell % ctx.cols;
    const west = game.pieces.filter((p) => p.side === 0);
    const east = game.pieces.filter((p) => p.side === 1);
    const westPawns = west.filter((p) => p.kind === 'pawn').map((p) => col(p.cell));
    const westBack = west.filter((p) => p.kind !== 'pawn').map((p) => col(p.cell));
    const eastPawns = east.filter((p) => p.kind === 'pawn').map((p) => col(p.cell));
    const eastBack = east.filter((p) => p.kind !== 'pawn').map((p) => col(p.cell));

    expect(Math.max(...westBack)).toBeLessThanOrEqual(Math.min(...westPawns));
    expect(Math.min(...eastBack)).toBeGreaterThanOrEqual(Math.max(...eastPawns));
    expect(Math.max(...westPawns)).toBeLessThan(Math.min(...eastPawns));
  });

  it('camps white in Europe and black in East Asia', () => {
    const map800 = getMap(800);
    const { lon0, lon1, lat0, lat1 } = MAP_CONFIG.bbox;
    const big: ChessCtx = {
      isLand: (cell) => map800.mask[cell] === '#',
      elev: map800.elev,
      rows: map800.rows,
      cols: map800.cols,
      cellCount: map800.rows * map800.cols,
      campRows: [
        [
          Math.round(((lat1 - BALANCE.chess.campLat.white[1]) / (lat1 - lat0)) * (map800.rows - 1)),
          Math.round(((lat1 - BALANCE.chess.campLat.white[0]) / (lat1 - lat0)) * (map800.rows - 1)),
        ],
        [
          Math.round(((lat1 - BALANCE.chess.campLat.black[1]) / (lat1 - lat0)) * (map800.rows - 1)),
          Math.round(((lat1 - BALANCE.chess.campLat.black[0]) / (lat1 - lat0)) * (map800.rows - 1)),
        ],
      ],
      campCols: [
        [
          Math.round(((BALANCE.chess.campLon.white[0] - lon0) / (lon1 - lon0)) * (map800.cols - 1)),
          Math.round(((BALANCE.chess.campLon.white[1] - lon0) / (lon1 - lon0)) * (map800.cols - 1)),
        ],
        [
          Math.round(((BALANCE.chess.campLon.black[0] - lon0) / (lon1 - lon0)) * (map800.cols - 1)),
          Math.round(((BALANCE.chess.campLon.black[1] - lon0) / (lon1 - lon0)) * (map800.cols - 1)),
        ],
      ],
    };
    const game = createChessGame(800, 1, big);
    const degrees = (cell: number): { lon: number; lat: number } => {
      const row = Math.floor(cell / big.cols);
      const col = cell % big.cols;
      return {
        lon: lon0 + (col / (big.cols - 1)) * (lon1 - lon0),
        lat: lat1 - (row / (big.rows - 1)) * (lat1 - lat0),
      };
    };

    for (const piece of game.pieces) {
      const { lon, lat } = degrees(piece.cell);
      const band = piece.side === 0 ? BALANCE.chess.campLon.white : BALANCE.chess.campLon.black;
      const latBand = piece.side === 0 ? BALANCE.chess.campLat.white : BALANCE.chess.campLat.black;
      // Two cells of slack: the bands become whole rows and columns, and a pawn
      // stands one column outside its own band, toward the enemy.
      expect(lon).toBeGreaterThanOrEqual(band[0] - 12);
      expect(lon).toBeLessThanOrEqual(band[1] + 12);
      expect(lat).toBeGreaterThanOrEqual(latBand[0] - 6);
      expect(lat).toBeLessThanOrEqual(latBand[1] + 6);
    }
  });

  it('lines up like a chess rank: eight files, two ranks, pawns in front', () => {
    const map800 = getMap(800);
    const big: ChessCtx = {
      isLand: (cell) => map800.mask[cell] === '#',
      elev: map800.elev,
      rows: map800.rows,
      cols: map800.cols,
      cellCount: map800.rows * map800.cols,
    };
    const game = createChessGame(800, 1, big);
    const col = (cell: number): number => cell % big.cols;
    const row = (cell: number): number => Math.floor(cell / big.cols);

    for (const side of [0, 1] as const) {
      const mine = game.pieces.filter((p) => p.side === side);
      const back = mine.filter((p) => p.kind !== 'pawn');
      const pawns = mine.filter((p) => p.kind === 'pawn');

      // One file for the back rank, one for the pawns.
      expect(new Set(back.map((p) => col(p.cell))).size).toBe(1);
      expect(new Set(pawns.map((p) => col(p.cell))).size).toBe(1);
      // Eight consecutive files.
      const rows = back.map((p) => row(p.cell)).sort((a, b) => a - b);
      expect(rows).toHaveLength(8);
      rows.forEach((value, index) => expect(value).toBe((rows[0] as number) + index));
      // Pawns stand on the same files, one column toward the enemy.
      expect(pawns.map((p) => row(p.cell)).sort((a, b) => a - b)).toEqual(rows);
      const step = side === 0 ? 1 : -1;
      for (const pawn of pawns) expect(col(pawn.cell)).toBe(col(back[0]!.cell) + step);
      // The order of the back rank, north to south.
      const order = rows.map((value) => back.find((p) => row(p.cell) === value)?.kind as PieceKind);
      expect(order).toEqual([
        'rook',
        'knight',
        'bishop',
        'queen',
        'king',
        'bishop',
        'knight',
        'rook',
      ]);
    }
  });

  it('camps on dry ground that the first rounds of sea cannot reach', () => {
    const game = createChessGame(500, 1, ctx);
    for (const piece of game.pieces) {
      expect(ctx.elev[piece.cell] ?? 0).toBeGreaterThanOrEqual(CAMP_FLOOR);
      // And no camp may drown in the opening: the sea is still below it.
      expect(ctx.elev[piece.cell] ?? 0).toBeGreaterThan(BALANCE.flood.startLevel);
    }
  });

  it('starts with no towers, no winner and the sea at its starting level', () => {
    const game = createChessGame(500, 1, ctx);
    expect(game.towers).toEqual({});
    expect(game.winner).toBeNull();
    expect(game.seaLevel).toBe(BALANCE.flood.startLevel);
    expect(game.turn).toBe(0);
  });
});

describe('the long vectors', () => {
  /** A big empty board, so the range limit is what decides, not the edge. */
  const empty20: ChessCtx = {
    isLand: () => true,
    elev: Array.from({ length: 400 }, () => 1000),
    rows: 20,
    cols: 20,
    cellCount: 400,
  };

  it('caps a rook, a bishop and a queen at seven squares a direction', () => {
    const centre = 10 * 20 + 10;
    const rook = piece(1, 0, 'rook', centre);
    const bishop = piece(2, 0, 'bishop', centre);
    const queen = piece(3, 0, 'queen', centre);
    const s = state([rook, bishop, queen]);

    // 4 directions x 7, 4 diagonals x 7, and 8 x 7.
    expect(legalTargets(s, rook, empty20)).toHaveLength(28);
    expect(legalTargets(s, bishop, empty20)).toHaveLength(28);
    expect(legalTargets(s, queen, empty20)).toHaveLength(56);
  });

  it('still stops at the edge of a small board before its limit', () => {
    const rook = piece(1, 0, 'rook', at(0, 0));
    expect(legalTargets(state([rook]), rook, ctx8())).toHaveLength(14);
  });
});

describe('movement', () => {
  it('slides a rook along its row and column, and no further', () => {
    const s = state([piece(1, 0, 'rook', at(3, 3))]);
    const cells = targets(s, 1);
    expect(cells).toHaveLength(14);
    expect(cells).toContain(at(3, 0));
    expect(cells).toContain(at(0, 3));
    expect(cells).not.toContain(at(4, 4));
  });

  it('stops a rook at its own piece and takes an enemy one', () => {
    const s = state([
      piece(1, 0, 'rook', at(3, 3)),
      piece(2, 0, 'pawn', at(3, 5)),
      piece(3, 1, 'pawn', at(3, 1)),
    ]);
    const cells = targets(s, 1);
    expect(cells).toContain(at(3, 4));
    expect(cells).not.toContain(at(3, 5));
    expect(cells).toContain(at(3, 1));
    expect(cells).not.toContain(at(3, 0));
  });

  it('moves a bishop on diagonals only', () => {
    const s = state([piece(1, 0, 'bishop', at(3, 3))]);
    const cells = targets(s, 1);
    expect(cells).toContain(at(0, 0));
    expect(cells).toContain(at(7, 7));
    expect(cells).not.toContain(at(3, 4));
  });

  it('lets a knight jump over a wall of pieces', () => {
    const wall = [
      piece(2, 0, 'pawn', at(2, 3)),
      piece(3, 0, 'pawn', at(3, 2)),
      piece(4, 0, 'pawn', at(4, 3)),
      piece(5, 0, 'pawn', at(3, 4)),
    ];
    const s = state([piece(1, 0, 'knight', at(3, 3)), ...wall]);
    const cells = targets(s, 1);
    expect(cells).toContain(at(1, 2));
    expect(cells).toContain(at(5, 4));
    expect(cells).toHaveLength(8);
  });

  it('gives the queen both, and the king a single step', () => {
    const queen = targets(state([piece(1, 0, 'queen', at(3, 3))]), 1);
    expect(queen).toHaveLength(27);
    const king = targets(state([piece(1, 0, 'king', at(3, 3))]), 1);
    expect(king.sort((a, b) => a - b)).toEqual(
      [at(2, 2), at(2, 3), at(2, 4), at(3, 2), at(3, 4), at(4, 2), at(4, 3), at(4, 4)].sort(
        (a, b) => a - b,
      ),
    );
  });

  it('walks a pawn in any direction but takes only on the diagonals', () => {
    const s = state([
      piece(1, 0, 'pawn', at(3, 3)),
      piece(2, 1, 'pawn', at(2, 4)),
      piece(3, 1, 'pawn', at(3, 4)),
    ]);
    const cells = targets(s, 1);
    // Every free straight line is open for one and two squares; straight ahead is
    // blocked by an enemy it may not take, and the diagonal enemy is the capture.
    expect(cells).toEqual([at(1, 3), at(2, 3), at(2, 4), at(3, 1), at(3, 2), at(4, 3), at(5, 3)]);
  });

  it('cannot take a piece standing straight ahead', () => {
    const s = state([piece(1, 0, 'pawn', at(3, 3)), piece(2, 1, 'rook', at(4, 3))]);
    expect(targets(s, 1)).not.toContain(at(4, 3));
  });

  it('walks two squares in a straight line, in any of the four directions', () => {
    const cells = targets(state([piece(1, 0, 'pawn', at(3, 3))]), 1);
    expect(cells).toContain(at(3, 5));
    expect(cells).toContain(at(3, 1));
    expect(cells).toContain(at(5, 3));
    expect(cells).toContain(at(1, 3));
    // Two squares diagonally is not a straight line, so it is not a walk.
    expect(cells).not.toContain(at(5, 5));
  });

  it('walks two squares whether or not it has moved before', () => {
    const moved: Piece = { ...piece(1, 0, 'pawn', at(3, 3)), moved: true };
    const cells = targets(state([moved]), 1);
    expect(cells).toContain(at(3, 4));
    expect(cells).toContain(at(3, 5));
    expect(cells).toContain(at(3, 1));
  });

  it('will not jump two squares over a piece', () => {
    const s = state([piece(1, 0, 'pawn', at(3, 3)), piece(2, 0, 'rook', at(3, 4))]);
    const cells = targets(s, 1);
    expect(cells).not.toContain(at(3, 5));
    // Its own piece blocks the square itself too.
    expect(cells).not.toContain(at(3, 4));
  });

  it('will not walk two squares over water', () => {
    const s = state([piece(1, 0, 'pawn', at(3, 3))], { seaLevel: 100 });
    const ctx = ctx8({ [at(3, 5)]: 50 });
    const cells = targets(s, 1, ctx);
    expect(cells).toContain(at(3, 4));
    expect(cells).not.toContain(at(3, 5));
  });

  it('still records that a pawn has moved, though it no longer limits it', () => {
    const s = state([piece(1, 0, 'pawn', at(3, 3)), piece(2, 1, 'king', at(7, 7))]);
    const first = chessReduce(s, { k: 'move', piece: 1, to: at(3, 5) }, ctx8());
    expect(first.ok).toBe(true);
    const after = first.state.pieces.find((p) => p.id === 1);
    expect(after?.cell).toBe(at(3, 5));
    expect(after?.moved).toBe(true);
    // And the next walk may still be two squares.
    if (!after) throw new Error('no pawn');
    expect(targets(first.state, after.id)).toContain(at(3, 7));
  });

  it('treats water as a wall', () => {
    // Ground below the waterline: 50 m of land under a 100 m sea.
    const s = state([piece(1, 0, 'rook', at(3, 3))], { seaLevel: 100 });
    const ctx = ctx8({ [at(3, 4)]: 50 });
    const cells = targets(s, 1, ctx);
    expect(cells).not.toContain(at(3, 4));
    expect(cells).not.toContain(at(3, 5));
    expect(cells).toContain(at(3, 2));
  });

  it('blocks on its own tower and takes an enemy one', () => {
    const s = state([piece(1, 0, 'rook', at(3, 3))], {
      towers: { [String(at(3, 5))]: 0, [String(at(3, 1))]: 1 },
    });
    const cells = targets(s, 1);
    expect(cells).not.toContain(at(3, 5));
    expect(cells).toContain(at(3, 1));
    expect(cells).not.toContain(at(3, 0));
  });
});

describe('volcanoes', () => {
  const ctx = ctx8();

  /** Moves the side to move one legal step with its king: a turn nobody cares about. */
  const shuffle = (game: ChessState): ChessState => {
    const king = game.pieces.find((entry) => entry.kind === 'king' && entry.side === game.turn);
    if (!king) throw new Error('no king');
    const taken = new Set(game.pieces.map((entry) => entry.cell));
    const row = Math.floor(king.cell / ctx.cols);
    const col = king.cell % ctx.cols;
    for (const [dr, dc] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      const r = row + dr;
      const c = col + dc;
      if (r < 0 || c < 0 || r >= ctx.rows || c >= ctx.cols) continue;
      const cell = r * ctx.cols + c;
      if (taken.has(cell)) continue;
      const out = chessReduce(game, { k: 'move', piece: king.id, to: cell }, ctx);
      if (out.ok) return out.state;
    }
    throw new Error('the king is stuck');
  };

  const withVolcano = (
    cell: number,
    spawned: number,
    extra: Partial<ChessState> = {},
  ): ChessState =>
    state([piece(1, 0, 'king', at(0, 0)), piece(2, 1, 'king', at(7, 7))], {
      // The volcanoes are the subject: everything else is scenery.
      volcanoes: { [String(cell)]: spawned },
      round: spawned,
      ...extra,
    });

  it('counts down: yellow, orange, red, then it opens', () => {
    const cell = at(3, 3);
    let game = withVolcano(cell, 0, { turn: 0, round: 0 });

    // Round 0: it is there, and quiet — no event, because nothing has changed yet.
    expect(game.volcanoes[String(cell)]).toBe(0);

    const stages: number[] = [];
    for (let move = 0; move < 6; move++) {
      const king = game.pieces.find((entry) => entry.kind === 'king' && entry.side === game.turn);
      if (!king) throw new Error('no king');
      const before = game;
      game = shuffle(game);
      // Replay the same command to collect its events: `shuffle` only keeps state.
      const replay = chessReduce(
        before,
        { k: 'move', piece: king.id, to: king.cell % 8 === 0 ? king.cell + 1 : king.cell - 1 },
        ctx,
      );
      if (replay.ok) {
        for (const event of replay.events) {
          if (event.t === 'volcano' && event.stage > 0) stages.push(event.stage);
          if (event.t === 'erupted') stages.push(-1);
        }
      }
    }

    // Two warnings, then the eruption: 1 (orange), 2 (red), -1 (opened).
    expect(stages.slice(0, 3)).toEqual([1, 2, -1]);
  });

  it('takes a piece that stayed on the cell', () => {
    const cell = at(1, 1);
    const game = state(
      [piece(1, 0, 'king', at(0, 0)), piece(2, 1, 'king', at(7, 7)), piece(5, 0, 'rook', cell)],
      {
        volcanoes: { [String(cell)]: 0 },
        round: 3,
        turn: 1,
      },
    );

    const out = chessReduce(game, { k: 'move', piece: 2, to: at(6, 7) }, ctx);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.state.pieces.some((entry) => entry.id === 5)).toBe(false);
    expect(out.state.volcanoes[String(cell)]).toBeUndefined();
    const eruption = out.events.find((event) => event.t === 'erupted');
    expect(eruption).toMatchObject({ cell, pieces: 1 });
  });

  it('takes a tower too, and reports it', () => {
    const cell = at(2, 2);
    const game = state([piece(1, 0, 'king', at(0, 0)), piece(2, 1, 'king', at(7, 7))], {
      volcanoes: { [String(cell)]: 0 },
      towers: { [String(cell)]: 0 },
      round: 3,
      turn: 1,
    });

    const out = chessReduce(game, { k: 'move', piece: 2, to: at(6, 7) }, ctx);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.state.towers[String(cell)]).toBeUndefined();
    expect(out.events.find((event) => event.t === 'erupted')).toMatchObject({
      cell,
      structures: 1,
    });
  });

  it('ends the game when the king is the one standing there', () => {
    const cell = at(4, 4);
    // Black's king sits on a volcano that is out of time; white makes an ordinary
    // move, and the eruption at the end of the turn decides the game.
    const game = state(
      [
        piece(1, 0, 'king', at(0, 0)),
        piece(2, 1, 'king', cell),
        // Black has something else to move: the king is not going anywhere.
        piece(6, 1, 'rook', at(7, 6)),
      ],
      {
        volcanoes: { [String(cell)]: 0 },
        round: 3,
        turn: 1,
      },
    );

    const out = chessReduce(game, { k: 'move', piece: 6, to: at(7, 5) }, ctx);
    expect(out.ok).toBe(true);
    expect(out.state.winner).toBe(0);
    const won = out.events.find((event) => event.t === 'won');
    if (won && won.t === 'won') expect(won.how).toBe('volcano');
  });

  it('is put out by the sea', () => {
    const cell = at(5, 5);
    const game = state([piece(1, 0, 'king', at(0, 0)), piece(2, 1, 'king', at(7, 7))], {
      volcanoes: { [String(cell)]: 0 },
      round: 3,
      turn: 1,
      // High enough to cover the cell (600 m there), low enough to leave the kings
      // on dry ground (780 m in the corner).
      seaLevel: 700,
    });

    const out = chessReduce(game, { k: 'move', piece: 2, to: at(6, 7) }, ctx);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.state.volcanoes[String(cell)]).toBeUndefined();
  });

  it('appears on schedule, on dry land, the same way every time', () => {
    const run = (): ChessState => {
      let game = createChessGame(300, 42, ctx);
      for (let i = 0; i < BALANCE.chess.volcano.firstRound * 2 + 2; i++) game = shuffle(game);
      return game;
    };

    const first = run();
    const second = run();
    expect(Object.keys(first.volcanoes)).toEqual(Object.keys(second.volcanoes));
    expect(Object.keys(first.volcanoes).length).toBeGreaterThan(0);

    for (const cell of Object.keys(first.volcanoes)) {
      expect(ctx.isLand(Number(cell))).toBe(true);
      expect(Number(cell)).toBeLessThan(ctx.cellCount);
    }
  });
});

describe('lava flows', () => {
  // High ground: these tests are about fire, and the tide would otherwise drown the
  // pieces on the low cells of the slope while the flow is being measured.
  const ctx = ctx8(Object.fromEntries(Array.from({ length: 64 }, (_, cell) => [cell, 5000])));

  const flow = (cells: number[], round = 0, extra: Partial<ChessState> = {}): ChessState =>
    state([piece(1, 0, 'king', at(0, 0)), piece(2, 1, 'king', at(7, 7))], {
      lava: Object.fromEntries(cells.map((cell) => [String(cell), round])),
      round,
      ...extra,
    });

  it('cannot be entered, slid through or built on', () => {
    const rook = piece(5, 0, 'rook', at(0, 3));
    const game = state([piece(1, 0, 'king', at(7, 0)), piece(2, 1, 'king', at(7, 7)), rook], {
      lava: { [String(at(0, 5))]: 0 },
    });

    const targets = legalTargets(game, rook, ctx);
    expect(targets).toContain(at(0, 4));
    // The flow itself, and everything behind it: a rook cannot shoot over fire.
    expect(targets).not.toContain(at(0, 5));
    expect(targets).not.toContain(at(0, 6));

    const king = piece(9, 0, 'king', at(3, 3));
    const near = state([king, piece(2, 1, 'king', at(7, 7))], {
      lava: { [String(at(3, 4))]: 0 },
      turn: 0,
    });
    expect(buildSpots(near, ctx)).not.toContain(at(3, 4));
    expect(buildSpots(near, ctx)).toContain(at(3, 2));
  });

  it('cools after two rounds', () => {
    const cell = at(2, 2);
    let game = flow([cell], 0, { turn: 1 });
    const seen: boolean[] = [];

    // White shuffles between two cells, black between two others: two quiet moves per
    // round, which is all the flow cares about.
    const steps: Record<Side, readonly [number, number]> = {
      0: [at(0, 0), at(0, 1)],
      1: [at(7, 7), at(6, 7)],
    };

    for (let move = 0; move < 4; move++) {
      const side = game.turn;
      const id = side === 0 ? 1 : 2;
      const king = game.pieces.find((entry) => entry.id === id);
      if (!king) break;
      const [a, b] = steps[side];
      const to = king.cell === a ? b : a;
      const out = chessReduce(game, { k: 'move', piece: id, to }, ctx);
      if (!out.ok) throw new Error(`rejected: ${out.code}`);
      game = out.state;
      seen.push(game.lava[String(cell)] !== undefined);
    }

    // Two rounds on the board — the round it appears in and the one after — and then
    // it cools: the third move closes round 2, and the flow is gone.
    expect(seen).toEqual([true, true, false, false]);
  });

  it('burns about half of what stands in it, and the same half every time', () => {
    const cell = at(4, 4);
    let burned = 0;
    const trials = 200;
    const outcomes = new Set<boolean>();

    for (let seed = 1; seed <= trials; seed++) {
      const game = state(
        [piece(1, 0, 'king', at(0, 0)), piece(2, 1, 'king', at(7, 7)), piece(5, 0, 'rook', cell)],
        { lava: { [String(cell)]: 0 }, round: 0, turn: 1, seed },
      );
      const out = chessReduce(game, { k: 'move', piece: 2, to: at(6, 7) }, ctx);
      expect(out.ok).toBe(true);
      if (!out.ok) return;
      const alive = out.state.pieces.some((entry) => entry.id === 5);
      if (!alive) burned++;
      if (seed <= 2) outcomes.add(alive);
    }

    expect(burned / trials).toBeGreaterThan(0.4);
    expect(burned / trials).toBeLessThan(0.6);
    // The same seed always burns the same piece: the roll is a hash, not a random.
    expect(outcomes.size).toBeLessThanOrEqual(2);
  });

  it('pours into the neighbours of an eruption, never onto the cone itself', () => {
    const cell = at(3, 3);
    const game = state([piece(1, 0, 'king', at(0, 0)), piece(2, 1, 'king', at(7, 7))], {
      volcanoes: { [String(cell)]: 0 },
      round: 3,
      turn: 1,
    });

    const out = chessReduce(game, { k: 'move', piece: 2, to: at(6, 7) }, ctx);
    expect(out.ok).toBe(true);
    if (!out.ok) return;

    const flows = Object.keys(out.state.lava)
      .map(Number)
      .sort((a, b) => a - b);
    expect(flows).toHaveLength(8);
    expect(flows).not.toContain(cell);
    expect(out.events.find((event) => event.t === 'lava')).toBeTruthy();
    // The eruption cell is clear, the ring around it is on fire.
    for (const neighbour of flows) {
      expect(Math.abs(Math.floor(neighbour / 8) - 3)).toBeLessThanOrEqual(1);
      expect(Math.abs((neighbour % 8) - 3)).toBeLessThanOrEqual(1);
    }
  });

  it('puts a king in the ground when the flow takes it', () => {
    const cell = at(4, 4);
    // The flow is old enough to have burned nothing so far (it is not there yet);
    // black's king stands on it at the round boundary.
    const game = state(
      [piece(1, 0, 'king', at(0, 0)), piece(2, 1, 'king', cell), piece(6, 1, 'rook', at(7, 6))],
      { lava: { [String(cell)]: 0 }, round: 0, turn: 1 },
    );

    // A coin flip decides whether the king survives, so try seeds until one burns.
    let decided = null as null | { side: Side; how: string };
    for (let seed = 1; seed <= 40 && !decided; seed++) {
      const out = chessReduce({ ...game, seed }, { k: 'move', piece: 6, to: at(7, 5) }, ctx);
      if (!out.ok) continue;
      const won = out.events.find((event) => event.t === 'won');
      if (won && won.t === 'won') decided = { side: won.side, how: won.how };
    }

    expect(decided).toEqual({ side: 0, how: 'volcano' });
  });
});

describe('docks', () => {
  /**
   * An 8x8 board whose last column is open sea: column 6 is the coast, and the rest is
   * dry land on a slope. That is the whole geography a dock cares about.
   */
  const ctxSea = (elev: (cell: number) => number = (cell) => 150 + cell * 10): ChessCtx => ({
    isLand: (cell) => cell % 8 !== 7,
    elev: Array.from({ length: 64 }, (_, cell) => elev(cell)),
    rows: 8,
    cols: 8,
    cellCount: 64,
  });

  const kings = (): Piece[] => [piece(1, 0, 'king', at(0, 0)), piece(2, 1, 'king', at(7, 0))];

  it('goes on the coast beside the king, and nowhere else, for 700', () => {
    // The king stands one cell inland of the coast: a dock next to it is legal.
    const game = state([piece(1, 0, 'king', at(3, 5)), piece(2, 1, 'king', at(7, 0))], {
      coins: [1000, 0],
      turn: 0,
    });

    const inland = chessReduce(game, { k: 'build', cell: at(3, 3), kind: 'dock' }, ctxSea());
    expect(inland.ok).toBe(false);
    if (!inland.ok) expect(inland.code).toBe('not_coastal');

    const coast = chessReduce(game, { k: 'build', cell: at(3, 6), kind: 'dock' }, ctxSea());
    expect(coast.ok).toBe(true);
    if (!coast.ok) return;
    // One cell: the shore it stands on, and nothing else. The water beside it is a fact
    // of the map, not a second half of the building.
    expect(coast.state.docks[String(at(3, 6))]).toEqual({ side: 0 });
    expect(coast.state.coins[0]).toBe(1000 - BALANCE.chess.dockCost);
    expect(coast.events.find((event) => event.t === 'dockBuilt')).toMatchObject({
      cell: at(3, 6),
      cost: 700,
    });
  });

  it('stands on one cell, and neighbours do not fight over the water', () => {
    const ctx = ctxSea();
    // The king at (3,5) is next to both harbours built below.
    const near = state([piece(1, 0, 'king', at(3, 5)), piece(2, 1, 'king', at(7, 0))], {
      coins: [5000, 0],
      turn: 0,
    });
    const first = chessReduce(near, { k: 'build', cell: at(3, 6), kind: 'dock' }, ctx);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.state.docks[String(at(3, 6))]).toEqual({ side: 0 });

    // Two docks may stand side by side: each owns its own cell, and both share the
    // same open water, which is what a quay looks like.
    const second = chessReduce(
      { ...first.state, turn: 0, coins: [5000, 0] },
      { k: 'build', cell: at(4, 6), kind: 'dock' },
      ctx,
    );
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(second.state.docks[String(at(4, 6))]).toEqual({ side: 0 });
    // Every water cell beside either harbour is a slipway — including the diagonal ones,
    // because a dock no longer owns a single berth.
    expect(shipSpots({ ...second.state, turn: 0 }, ctx).sort()).toEqual(
      [at(2, 7), at(3, 7), at(4, 7), at(5, 7)].sort(),
    );
  });

  it('launches from a dock, for 700, and not without one', () => {
    const noDock = state(kings(), { coins: [5000, 0], turn: 0 });
    const refused = chessReduce(noDock, { k: 'build', cell: at(3, 7), kind: 'ship' }, ctxSea());
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.code).toBe('no_dock');

    // With a dock of its own, the water beside it is a slipway.
    const docked = state(kings(), {
      coins: [5000, 0],
      turn: 0,
      docks: { [String(at(3, 6))]: { side: 0 } },
    });
    const out = chessReduce(docked, { k: 'build', cell: at(3, 7), kind: 'ship' }, ctxSea());
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.state.coins[0]).toBe(5000 - BALANCE.chess.shipCost);
    expect(out.state.ships).toEqual([{ id: 1, side: 0, cell: at(3, 7) }]);
    expect(out.events.find((event) => event.t === 'shipBuilt')).toMatchObject({
      cell: at(3, 7),
      cost: BALANCE.chess.shipCost,
    });
  });

  it('is out of reach without the coins', () => {
    const game = state(kings(), { coins: [100, 0], turn: 0 });
    const out = chessReduce(game, { k: 'build', cell: at(3, 6), kind: 'dock' }, ctxSea());
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.code).toBe('no_coins');
  });

  it('cannot be built on water, or on a cell that already holds something', () => {
    const game = state(kings(), { coins: [1000, 0], turn: 0 });
    // Column 7 is the sea itself.
    const sea = chessReduce(game, { k: 'build', cell: at(3, 7), kind: 'dock' }, ctxSea());
    expect(sea.ok).toBe(false);

    const taken = state([...kings(), piece(5, 0, 'rook', at(3, 6))], {
      coins: [1000, 0],
      turn: 0,
    });
    const busy = chessReduce(taken, { k: 'build', cell: at(3, 6), kind: 'dock' }, ctxSea());
    expect(busy.ok).toBe(false);
  });

  it('blocks a piece and can be taken by the other side', () => {
    const rook = piece(5, 0, 'rook', at(3, 5));
    const own = state([...kings(), rook], {
      docks: { [String(at(3, 6))]: { side: 0 } },
      turn: 0,
    });
    expect(legalTargets(own, rook, ctxSea())).not.toContain(at(3, 6));

    const enemy = state([...kings(), rook], {
      docks: { [String(at(3, 6))]: { side: 1 } },
      turn: 0,
    });
    expect(legalTargets(enemy, rook, ctxSea())).toContain(at(3, 6));

    const out = chessReduce(enemy, { k: 'move', piece: 5, to: at(3, 6) }, ctxSea());
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.state.docks[String(at(3, 6))]).toBeUndefined();
    expect(out.events.find((event) => event.t === 'dockTaken')).toMatchObject({ side: 1 });
  });

  it('is the first thing the tide takes', () => {
    // Everything is high ground except the dock's cell: at round 100 the sea is well
    // above 100 m, and both kings are dry.
    const ctx = ctxSea((cell) => (cell === at(3, 6) ? 100 : 5000));
    const game = state(kings(), {
      docks: { [String(at(3, 6))]: { side: 0 } },
      round: 99,
      turn: 1,
      seaLevel: seaLevelForRound(99, ctx),
    });

    const out = chessReduce(game, { k: 'move', piece: 2, to: at(6, 0) }, ctx);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.state.docks[String(at(3, 6))]).toBeUndefined();
    // A dock is a structure, and the drowned report counts it.
    const drowned = out.events.find((event) => event.t === 'drowned');
    expect(drowned).toMatchObject({ towers: 1 });
  });

  it('is a target like any other structure', () => {
    const ctx = ctxSea();
    const game = state(kings(), {
      coins: [2000, 0],
      turn: 0,
      docks: { [String(at(3, 6))]: { side: 1 } },
      rockets: { [String(at(3, 4))]: 0 },
      round: 5,
    });

    // A dock inside the 3x3 zone is counted among the risks taken by the shot.
    const out = chessReduce(game, { k: 'fire', cell: at(3, 5) }, ctx);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    const fired = out.events.find((event) => event.t === 'fired');
    expect(fired).toBeTruthy();
  });
});

describe('ships at sea', () => {
  /** Columns 0-4 are land, 5-7 are open water: a coast with a sea to sail in. */
  const ctxOpen = (): ChessCtx => ({
    isLand: (cell) => cell % 8 < 5,
    elev: Array.from({ length: 64 }, (_, cell) => 150 + cell * 10),
    rows: 8,
    cols: 8,
    cellCount: 64,
  });

  const withShip = (cell: number, extra: Partial<ChessState> = {}): ChessState =>
    state([piece(1, 0, 'king', at(0, 0)), piece(2, 1, 'king', at(7, 0))], {
      ships: [{ id: 7, side: 0, cell }],
      ...extra,
    });

  const shipOf = (game: ChessState): Ship => {
    const ship = game.ships[0];
    if (!ship) throw new Error('no ship on the board');
    return ship;
  };

  it('sails five cells over water, and no further', () => {
    const game = withShip(at(7, 6));
    const targets = sailTargets(game, shipOf(game), ctxOpen());
    // Five cells up the same column is in reach...
    expect(targets).toContain(at(2, 6));
    // ...and six is not.
    expect(targets).not.toContain(at(1, 6));
    // Sideways along the coast and out to sea are both open.
    expect(targets).toContain(at(7, 5));
    expect(targets).toContain(at(7, 7));
    // Land is not water, however close.
    expect(targets).not.toContain(at(7, 4));
  });

  it('cannot sail through land or through another hull', () => {
    const game = withShip(at(3, 6), {
      ships: [
        { id: 7, side: 0, cell: at(3, 6) },
        { id: 8, side: 1, cell: at(3, 5) },
      ],
    });
    const targets = sailTargets(game, shipOf(game), ctxOpen());
    expect(targets).not.toContain(at(3, 5));
    expect(targets).not.toContain(at(3, 4));
  });

  it('sails as a turn, and refuses dry land', () => {
    const game = withShip(at(3, 6));
    const out = chessReduce(game, { k: 'sail', ship: 7, to: at(3, 5) }, ctxOpen());
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.state.ships[0]?.cell).toBe(at(3, 5));
    expect(out.state.turn).toBe(1);
    expect(out.events.find((event) => event.t === 'sailed')).toMatchObject({
      ship: 7,
      from: at(3, 6),
      to: at(3, 5),
    });

    const dry = chessReduce(game, { k: 'sail', ship: 7, to: at(3, 4) }, ctxOpen());
    expect(dry.ok).toBe(false);
    if (!dry.ok) expect(dry.code).toBe('not_water');
  });

  it('fires two cells, takes an enemy piece, and leaves its own alone', () => {
    const enemy = piece(9, 1, 'rook', at(3, 4));
    const friend = piece(10, 0, 'rook', at(4, 4));
    const game = withShip(at(3, 6), {
      pieces: [piece(1, 0, 'king', at(0, 0)), piece(2, 1, 'king', at(7, 0)), enemy, friend],
    });

    const guns = cannonTargets(game, shipOf(game), ctxOpen());
    expect(guns).toContain(at(3, 4));
    expect(guns).not.toContain(at(4, 4));

    const out = chessReduce(game, { k: 'cannon', ship: 7, cell: at(3, 4) }, ctxOpen());
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.state.pieces.some((entry) => entry.id === 9)).toBe(false);
    expect(out.events.find((event) => event.t === 'cannon')).toMatchObject({
      cell: at(3, 4),
      killed: { piece: 9, kind: 'rook', side: 1 },
    });

    // Out of range is not a target.
    const far = chessReduce(game, { k: 'cannon', ship: 7, cell: at(7, 4) }, ctxOpen());
    expect(far.ok).toBe(false);
    if (!far.ok) expect(far.code).toBe('no_target');
  });

  it('sinks another ship with one ball', () => {
    const game = withShip(at(3, 6), {
      ships: [
        { id: 7, side: 0, cell: at(3, 6) },
        { id: 8, side: 1, cell: at(3, 5) },
      ],
    });

    // A hull one cell away is a target, like any enemy piece.
    expect(cannonTargets(game, shipOf(game), ctxOpen())).toContain(at(3, 5));

    const out = chessReduce(game, { k: 'cannon', ship: 7, cell: at(3, 5) }, ctxOpen());
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.state.ships).toEqual([{ id: 7, side: 0, cell: at(3, 6) }]);
    expect(out.events.find((event) => event.t === 'cannon')).toMatchObject({
      cell: at(3, 5),
      killed: { kind: 'ship', side: 1 },
    });
  });

  it('wins the game when the ball takes a king', () => {
    const king = piece(9, 1, 'king', at(3, 4));
    const game = withShip(at(3, 6), {
      pieces: [piece(1, 0, 'king', at(0, 0)), king],
    });
    const out = chessReduce(game, { k: 'cannon', ship: 7, cell: at(3, 4) }, ctxOpen());
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.state.winner).toBe(0);
    expect(out.events.find((event) => event.t === 'won')).toMatchObject({
      side: 0,
      how: 'cannon',
    });
  });

  it('sinks when a rocket falls on it', () => {
    const game = withShip(at(3, 6), {
      coins: [2000, 0],
      rockets: { [String(at(3, 4))]: 0 },
      turn: 0,
      round: 5,
    });
    // Fire at the ship's cell until a roll lands: the odds are 50% in the centre.
    let sunk = false;
    for (let round = 5; round < 25 && !sunk; round++) {
      const out = chessReduce({ ...game, round }, { k: 'fire', cell: at(3, 6) }, ctxOpen());
      if (!out.ok) continue;
      if (out.state.ships.length === 0) sunk = true;
    }
    expect(sunk).toBe(true);
  });
});

describe('rocket reach', () => {
  const ctx = ctx8();

  it('covers a square of the range around the base, on land', () => {
    const base = at(4, 4);
    const cells = rocketReach(base, ctx);
    const range = BALANCE.chess.rocketRange;

    // Every cell inside the square is reachable, and nothing outside it.
    for (let dr = -range; dr <= range; dr++) {
      for (let dc = -range; dc <= range; dc++) {
        const row = 4 + dr;
        const col = 4 + dc;
        if (row < 0 || col < 0 || row > 7 || col > 7) continue;
        expect(cells.some((entry) => entry.cell === at(row, col))).toBe(true);
      }
    }
    expect(cells.every((entry) => entry.cell >= 0 && entry.cell < 64)).toBe(true);
  });

  it('is brightest at the base and fades outward', () => {
    const cells = rocketReach(at(4, 4), ctx);
    const atBase = cells.find((entry) => entry.cell === at(4, 4));
    const rim = cells.find((entry) => entry.cell === at(4, 4 + BALANCE.chess.rocketRange));
    if (!atBase || !rim) throw new Error('reach is short');
    expect(atBase.strength).toBe(1);
    expect(rim.strength).toBeLessThan(atBase.strength);
    expect(cells.every((entry) => entry.strength > 0 && entry.strength <= 1)).toBe(true);
  });

  it('leaves out water: a blast over open sea hits nothing', () => {
    const wet = new Set([at(4, 5), at(3, 4)]);
    const dryCtx: ChessCtx = { ...ctx, isLand: (cell) => !wet.has(cell) };
    const cells = rocketReach(at(4, 4), dryCtx);
    for (const cell of wet) expect(cells.some((entry) => entry.cell === cell)).toBe(false);
  });
});

describe('the opening on the big boards', () => {
  const ctxOf = (size: 800 | 1600, region: 'eurasia' | 'europe' = 'eurasia'): ChessCtx => {
    const map = getMap(size, region);
    return {
      size,
      isLand: (cell) => map.mask[cell] === '#',
      elev: map.elev,
      rows: map.rows,
      cols: map.cols,
      cellCount: map.rows * map.cols,
    };
  };

  it('never puts two pieces on one cell, whatever the seed', () => {
    // The regression: on a board with no camp bands the two halves touch, and a
    // pawn one column into the other half made both armies share cells — which
    // then failed the save's own duplicate check.
    for (const region of ['eurasia', 'europe'] as const) {
      const ctx = ctxOf(1600, region);
      for (let seed = 0; seed < 25; seed++) {
        const game = createChessGame(1600, seed, ctx);
        const cells = game.pieces.map((piece) => piece.cell);
        expect(new Set(cells).size).toBe(cells.length);
        expect(cells).toHaveLength(PIECES_PER_SIDE * 2);
        for (const cell of cells) expect(ctx.isLand(cell)).toBe(true);
      }
    }
  });

  it('keeps the two kings far apart', () => {
    const ctx = ctxOf(1600);
    const game = createChessGame(1600, 3, ctx);
    const kings = game.pieces.filter((piece) => piece.kind === 'king');
    expect(kings).toHaveLength(2);
    const [a, b] = kings.map((king) => ({
      row: Math.floor(king.cell / ctx.cols),
      col: king.cell % ctx.cols,
    }));
    if (!a || !b) return;
    expect(Math.abs(a.col - b.col)).toBeGreaterThan(8);
  });
});

describe('the tide is a clock', () => {
  const map800 = getMap(800);
  const big: ChessCtx = {
    isLand: (cell) => map800.mask[cell] === '#',
    elev: map800.elev,
    rows: map800.rows,
    cols: map800.cols,
    cellCount: map800.rows * map800.cols,
  };
  const land = [...map800.mask].filter((c) => c === '#').length;
  const above = (level: number): number =>
    [...map800.mask].filter((c, i) => c === '#' && (map800.elev[i] ?? 0) >= level).length;

  it('starts at the ocean and covers the last cell on the final round', () => {
    expect(seaLevelForRound(0, big)).toBe(BALANCE.flood.startLevel);
    expect(seaLevelForRound(BALANCE.chess.fullFloodRound, big)).toBe(BALANCE.flood.maxLevel);
    expect(seaLevelForRound(BALANCE.chess.fullFloodRound + 10, big)).toBe(BALANCE.flood.maxLevel);
  });

  it('never goes backwards', () => {
    let previous = -1;
    for (let round = 0; round <= BALANCE.chess.fullFloodRound; round++) {
      const level = seaLevelForRound(round, big);
      expect(level).toBeGreaterThanOrEqual(previous);
      previous = level;
    }
  });

  it('holds the water back early and hurries it in late', () => {
    const share = (fraction: number): number => {
      const round = Math.round(BALANCE.chess.fullFloodRound * fraction);
      return above(seaLevelForRound(round, big)) / land;
    };

    // A tenth of the way in the sea has barely moved: 1% of the land.
    expect(share(0.1)).toBeGreaterThan(0.95);
    // Halfway, three quarters of the board is still dry — the opening and the
    // middlegame are not a countdown.
    expect(share(0.5)).toBeGreaterThan(0.65);
    expect(share(0.5)).toBeLessThan(0.85);
    // The last stretch is where it bites.
    expect(share(0.9)).toBeLessThan(0.25);
    expect(share(0.98)).toBeLessThan(0.05);
  });
});

describe('turns and the sea', () => {
  it('alternates sides and raises the sea once per full round', () => {
    const s = state([piece(1, 0, 'rook', at(3, 3)), piece(2, 1, 'rook', at(4, 4))]);
    const first = chessReduce(s, { k: 'move', piece: 1, to: at(3, 4) }, ctx8());
    expect(first.ok).toBe(true);
    expect(first.state.turn).toBe(1);
    expect(first.state.round).toBe(0);
    expect(first.state.seaLevel).toBe(BALANCE.flood.startLevel);

    const second = chessReduce(first.state, { k: 'move', piece: 2, to: at(4, 5) }, ctx8());
    expect(second.state.turn).toBe(0);
    expect(second.state.round).toBe(1);
    expect(second.state.seaLevel).toBe(seaLevelForRound(1, ctx8()));
    expect(second.state.seaLevel).toBeGreaterThan(BALANCE.flood.startLevel);
  });

  it('pays both sides at the end of a round', () => {
    const s = state([piece(1, 0, 'rook', at(3, 3)), piece(2, 1, 'rook', at(4, 4))]);
    const first = chessReduce(s, { k: 'move', piece: 1, to: at(3, 4) }, ctx8());
    const second = chessReduce(first.state, { k: 'move', piece: 2, to: at(4, 5) }, ctx8());
    expect(second.state.coins).toEqual([
      BALANCE.chess.startCoins + BALANCE.chess.coinsPerRound,
      BALANCE.chess.startCoins + BALANCE.chess.coinsPerRound,
    ]);
  });

  it('drowns a piece the sea has reached, and reports it', () => {
    // Cell 0 is the lowest ground on the slope, and the first round takes it.
    const s = state([piece(1, 0, 'rook', at(0, 1)), piece(2, 1, 'rook', at(4, 4))]);
    const first = chessReduce(s, { k: 'move', piece: 1, to: at(0, 0) }, ctx8());
    const second = chessReduce(first.state, { k: 'move', piece: 2, to: at(4, 5) }, ctx8());

    expect(second.state.pieces.map((p) => p.id)).toEqual([2]);
    expect(second.events.find((e) => e.t === 'drowned')).toMatchObject({ pieces: 1 });
  });

  it('loses the game when the king drowns', () => {
    const s = state([piece(1, 0, 'king', at(0, 1)), piece(2, 1, 'rook', at(4, 4))]);
    const first = chessReduce(s, { k: 'move', piece: 1, to: at(0, 0) }, ctx8());
    const second = chessReduce(first.state, { k: 'move', piece: 2, to: at(4, 5) }, ctx8());

    expect(second.state.winner).toBe(1);
    expect(second.events.find((e) => e.t === 'won')).toMatchObject({ side: 1, how: 'drowned' });
  });
});

describe('the king builds instead of moving', () => {
  it('builds a tower next to the king, pays for it and passes the turn', () => {
    const s = state([piece(1, 0, 'king', at(3, 3)), piece(2, 1, 'king', at(7, 7))], {
      coins: [BALANCE.chess.towerCost, BALANCE.chess.towerCost],
    });
    const spots = buildSpots(s, ctx8());
    expect(spots).toContain(at(3, 4));

    const result = chessReduce(s, { k: 'build', cell: at(3, 4) }, ctx8());
    expect(result.ok).toBe(true);
    expect(result.state.towers[String(at(3, 4))]).toBe(0);
    expect(result.state.coins[0]).toBe(0);
    expect(result.state.turn).toBe(1);
  });

  it('refuses a tower away from the king', () => {
    // Funded, so the refusal is about the cell and not the wallet.
    const s = state([piece(1, 0, 'king', at(3, 3)), piece(2, 1, 'king', at(7, 7))], {
      coins: [BALANCE.chess.towerCost, BALANCE.chess.towerCost],
    });
    const result = chessReduce(s, { k: 'build', cell: at(0, 0) }, ctx8());
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe('not_adjacent');
  });

  it('refuses a tower without coins', () => {
    const s = state([piece(1, 0, 'king', at(3, 3)), piece(2, 1, 'king', at(7, 7))], {
      coins: [0, 0],
    });
    const result = chessReduce(s, { k: 'build', cell: at(3, 4) }, ctx8());
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe('no_coins');
  });

  it('will not build on a cell that is already taken', () => {
    const s = state([
      piece(1, 0, 'king', at(3, 3)),
      piece(2, 0, 'pawn', at(3, 4)),
      piece(3, 1, 'king', at(7, 7)),
    ]);
    expect(buildSpots(s, ctx8())).not.toContain(at(3, 4));
  });
});

describe('towers pay their owner', () => {
  it('pays the base rate plus ten for every tower when the round closes', () => {
    const s = state(
      [piece(1, 0, 'king', at(0, 0)), piece(2, 1, 'king', at(7, 7)), piece(3, 1, 'rook', at(6, 6))],
      {
        turn: 1,
        coins: [0, 0],
        towers: { [String(at(5, 5))]: 0, [String(at(5, 6))]: 0, [String(at(6, 5))]: 1 },
      },
    );

    const result = chessReduce(s, { k: 'move', piece: 3, to: at(6, 7) }, ctx8());
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.state.round).toBe(1);
    expect(result.state.coins[0]).toBe(BALANCE.chess.coinsPerRound + 2 * BALANCE.chess.towerIncome);
    expect(result.state.coins[1]).toBe(BALANCE.chess.coinsPerRound + BALANCE.chess.towerIncome);
  });

  it('stops paying for a tower the sea has taken', () => {
    // Cell 0 is the lowest ground on this board, and round 101 drowns it.
    const low = at(0, 0);
    const s = state(
      [piece(1, 0, 'king', at(3, 3)), piece(2, 1, 'king', at(7, 7)), piece(3, 1, 'rook', at(6, 6))],
      {
        turn: 1,
        round: 100,
        coins: [0, 0],
        towers: { [String(low)]: 0 },
      },
    );

    const result = chessReduce(s, { k: 'move', piece: 3, to: at(6, 7) }, ctx8());
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.state.towers[String(low)]).toBeUndefined();
    // Base rate only: the drowned tower earns nothing.
    expect(result.state.coins[0]).toBe(BALANCE.chess.coinsPerRound);
  });
});

describe('the rocket base', () => {
  /**
   * A board with a white rocket at (3,3) and one black piece to shoot at. The black
   * king sits at (7,0), well outside any zone these tests aim at, so the rook is
   * the piece the shot lands on.
   */
  const board = (seed: number, target: number, extra: Partial<ChessState> = {}): ChessState =>
    state(
      [piece(1, 0, 'king', at(0, 0)), piece(2, 1, 'king', at(7, 0)), piece(3, 1, 'rook', target)],
      {
        seed,
        turn: 0,
        coins: [500, 500],
        rockets: { [String(at(3, 3))]: 0 },
        ...extra,
      },
    );

  /** How many of `trials` seeds kill the piece standing on `target`. */
  const hits = (target: number, zone: number, trials = 200): number => {
    let killed = 0;
    for (let seed = 1; seed <= trials; seed++) {
      const result = chessReduce(board(seed, target), { k: 'fire', cell: zone }, ctx8());
      if (result.ok && !result.state.pieces.some((piece) => piece.id === 3)) killed++;
    }
    return killed;
  };

  it('is built for fifty coins and blocks like a tower', () => {
    const s = state([piece(1, 0, 'king', at(3, 3)), piece(2, 1, 'king', at(7, 7))], {
      coins: [BALANCE.chess.rocketCost, 0],
    });
    const result = chessReduce(s, { k: 'build', cell: at(3, 4), kind: 'rocket' }, ctx8());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.state.rockets[String(at(3, 4))]).toBe(0);
    expect(result.state.towers[String(at(3, 4))]).toBeUndefined();
    expect(result.state.coins[0]).toBe(0);
    expect(result.state.turn).toBe(1);
  });

  it('refuses to fire without a base, out of range, or at an empty zone', () => {
    const noBase = chessReduce(
      state([piece(1, 0, 'king', at(0, 0)), piece(2, 1, 'rook', at(4, 4))], { coins: [500, 0] }),
      { k: 'fire', cell: at(4, 4) },
      ctx8(),
    );
    expect(noBase.ok).toBe(false);
    if (!noBase.ok) expect(noBase.code).toBe('no_rocket');

    // A zone with nothing in it — no piece, no structure — is not a shot.
    const empty = chessReduce(board(1, at(7, 5)), { k: 'fire', cell: at(5, 6) }, ctx8());
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.code).toBe('no_target');
  });

  it('cannot reach past its range of seven', () => {
    // An 8x8 board is only seven cells across from a corner, so the range needs a
    // wider board to be exceeded at all.
    const ctx12: ChessCtx = {
      isLand: () => true,
      elev: Array.from({ length: 144 }, (_, cell) => 150 + cell * 5),
      rows: 12,
      cols: 12,
      cellCount: 144,
    };
    const at12 = (row: number, col: number): number => row * 12 + col;
    const s = state(
      [
        piece(1, 0, 'king', at12(0, 0)),
        piece(2, 1, 'king', at12(11, 11)),
        piece(3, 1, 'rook', at12(0, 8)),
      ],
      { turn: 0, coins: [500, 500], rockets: { [String(at12(0, 0))]: 0 } },
    );

    // Nine cells from the base: out of reach.
    const tooFar = chessReduce(s, { k: 'fire', cell: at12(0, 9) }, ctx12);
    expect(tooFar.ok).toBe(false);
    if (!tooFar.ok) expect(tooFar.code).toBe('out_of_range');

    // Seven cells: the same board, in range.
    const inRange = chessReduce(s, { k: 'fire', cell: at12(0, 7) }, ctx12);
    expect(inRange.ok).toBe(true);
  });

  it('kills the piece dead centre about half the time', () => {
    const killed = hits(at(6, 6), at(6, 6));
    expect(killed).toBeGreaterThan(200 * 0.35);
    expect(killed).toBeLessThan(200 * 0.65);
  });

  it('kills a piece on the ring about one time in five', () => {
    const killed = hits(at(6, 7), at(6, 6));
    expect(killed).toBeGreaterThan(200 * 0.08);
    expect(killed).toBeLessThan(200 * 0.32);
  });

  it('can kill its own side, and a own king loses the game', () => {
    // A white rook stands one cell from the aim point, in front of the black one:
    // the shot takes whichever is nearer the centre, uniform or not.
    const s = state(
      [
        piece(1, 0, 'king', at(0, 0)),
        piece(2, 1, 'king', at(7, 0)),
        piece(3, 0, 'rook', at(6, 6)),
        piece(4, 1, 'rook', at(6, 7)),
      ],
      { seed: 3, turn: 0, coins: [500, 500], rockets: { [String(at(3, 3))]: 0 } },
    );

    let friendly: { hit: boolean } | null = null;
    for (let seed = 1; seed <= 40 && !friendly; seed++) {
      const result = chessReduce({ ...s, seed }, { k: 'fire', cell: at(6, 6) }, ctx8());
      if (result.ok && !result.state.pieces.some((p) => p.id === 3)) friendly = { hit: true };
    }
    expect(friendly).not.toBeNull();

    // And a rocket that kills its own king loses the game for the shooter.
    let lost = false;
    for (let seed = 1; seed <= 60 && !lost; seed++) {
      const own = state([piece(1, 0, 'king', at(6, 6)), piece(2, 1, 'king', at(7, 0))], {
        seed,
        turn: 0,
        coins: [500, 500],
        rockets: { [String(at(3, 3))]: 0 },
      });
      const result = chessReduce(own, { k: 'fire', cell: at(6, 6) }, ctx8());
      if (result.ok && result.state.winner === 1) lost = true;
    }
    expect(lost).toBe(true);
  });

  it('destroys towers and bases in the zone by the same odds', () => {
    const deaths = (kind: 'tower' | 'rocket', cell: number, zone: number): number => {
      let killed = 0;
      for (let seed = 1; seed <= 200; seed++) {
        const s = state([piece(1, 0, 'king', at(0, 0)), piece(2, 1, 'king', at(7, 0))], {
          seed,
          turn: 0,
          coins: [500, 500],
          rockets: { [String(at(3, 3))]: 0 },
          ...(kind === 'tower'
            ? { towers: { [String(cell)]: 1 } }
            : { rockets: { [String(at(3, 3))]: 0, [String(cell)]: 1 } }),
        });
        const result = chessReduce(s, { k: 'fire', cell: zone }, ctx8());
        if (!result.ok) continue;
        const survived =
          kind === 'tower'
            ? result.state.towers[String(cell)] !== undefined
            : result.state.rockets[String(cell)] !== undefined;
        if (!survived) killed++;
      }
      return killed;
    };

    // Dead centre: about half. On the ring: about a fifth.
    expect(deaths('tower', at(6, 6), at(6, 6))).toBeGreaterThan(70);
    expect(deaths('tower', at(6, 6), at(6, 6))).toBeLessThan(130);
    const onRing = deaths('rocket', at(6, 7), at(6, 6));
    expect(onRing).toBeGreaterThan(20);
    expect(onRing).toBeLessThan(70);
  });

  it('rolls for every piece in the zone, its own included', () => {
    // The reported bug: an enemy dead centre at 50 % was the only piece ever rolled
    // for, so a player's own troops on the ring never died. Every piece now rolls.
    let own = 0;
    let enemy = 0;

    for (let seed = 1; seed <= 200; seed++) {
      const s = state(
        [
          piece(1, 0, 'king', at(0, 0)),
          piece(2, 1, 'king', at(7, 0)),
          piece(3, 0, 'rook', at(6, 7)),
          piece(4, 1, 'rook', at(6, 6)),
        ],
        { seed, turn: 0, coins: [500, 500], rockets: { [String(at(3, 3))]: 0 } },
      );
      const result = chessReduce(s, { k: 'fire', cell: at(6, 6) }, ctx8());
      if (!result.ok) continue;
      if (!result.state.pieces.some((p) => p.id === 3)) own++;
      if (!result.state.pieces.some((p) => p.id === 4)) enemy++;
    }

    // Roughly 20 % and 50 % of 200, and crucially neither is zero.
    expect(own).toBeGreaterThan(20);
    expect(own).toBeLessThan(70);
    expect(enemy).toBeGreaterThan(70);
    expect(enemy).toBeLessThan(130);
  });

  it('charges the shot whether it hits or misses', () => {
    const result = chessReduce(board(1, at(6, 6)), { k: 'fire', cell: at(6, 6) }, ctx8());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.state.coins[0]).toBe(500 - BALANCE.chess.rocketShotCost);
  });

  it('refuses to fire when the side cannot pay for the rockets', () => {
    const poor = board(1, at(6, 6), { coins: [BALANCE.chess.rocketShotCost - 1, 0] });
    const result = chessReduce(poor, { k: 'fire', cell: at(6, 6) }, ctx8());
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe('no_coins');
  });

  it('takes the turn whether it hits or misses', () => {
    const result = chessReduce(board(1, at(6, 6)), { k: 'fire', cell: at(6, 6) }, ctx8());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.state.turn).toBe(1);
    expect(result.events.some((event) => event.t === 'fired')).toBe(true);
  });

  it('wins the game when the shot kills the king', () => {
    let won = false;
    for (let seed = 1; seed <= 40 && !won; seed++) {
      const s = state([piece(1, 0, 'king', at(0, 0)), piece(2, 1, 'king', at(6, 6))], {
        seed,
        turn: 0,
        coins: [500, 500],
        rockets: { [String(at(3, 3))]: 0 },
      });
      const result = chessReduce(s, { k: 'fire', cell: at(6, 6) }, ctx8());
      if (result.ok && result.state.winner === 0) {
        won = true;
        const event = result.events.find((item) => item.t === 'won');
        expect(event?.t === 'won' && event.how).toBe('rocket');
      }
    }
    expect(won).toBe(true);
  });

  it('can be taken by landing on it, and drowns with the tide', () => {
    const taken = chessReduce(
      state(
        [
          piece(1, 1, 'rook', at(1, 3)),
          piece(2, 0, 'king', at(0, 0)),
          piece(3, 1, 'king', at(7, 7)),
        ],
        { turn: 1, coins: [0, 0], rockets: { [String(at(3, 3))]: 0 } },
      ),
      { k: 'move', piece: 1, to: at(3, 3) },
      ctx8(),
    );
    expect(taken.ok).toBe(true);
    if (taken.ok) {
      expect(taken.state.rockets[String(at(3, 3))]).toBeUndefined();
      expect(taken.events.some((event) => event.t === 'rocketTaken')).toBe(true);
    }

    const drowned = chessReduce(
      state(
        [
          piece(1, 0, 'king', at(3, 3)),
          piece(2, 1, 'king', at(7, 7)),
          piece(3, 1, 'rook', at(6, 6)),
        ],
        { turn: 1, round: 100, coins: [0, 0], rockets: { [String(at(0, 0))]: 0 } },
      ),
      { k: 'move', piece: 3, to: at(6, 7) },
      ctx8(),
    );
    expect(drowned.ok).toBe(true);
    if (drowned.ok) expect(drowned.state.rockets[String(at(0, 0))]).toBeUndefined();
  });
});

describe('winning and refusing', () => {
  it('wins by taking the king', () => {
    const s = state([piece(1, 0, 'rook', at(3, 3)), piece(2, 1, 'king', at(3, 6))]);
    const result = chessReduce(s, { k: 'move', piece: 1, to: at(3, 6) }, ctx8());
    expect(result.ok).toBe(true);
    expect(result.state.winner).toBe(0);
    expect(result.events.find((e) => e.t === 'won')).toMatchObject({ side: 0, how: 'king' });
  });

  it('refuses a move by the side that is not to move', () => {
    const s = state([piece(1, 0, 'rook', at(3, 3)), piece(2, 1, 'rook', at(4, 4))], { turn: 1 });
    const result = chessReduce(s, { k: 'move', piece: 1, to: at(3, 4) }, ctx8());
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe('not_yours');
  });

  it('refuses an illegal destination and leaves the state alone', () => {
    const s = state([piece(1, 0, 'rook', at(3, 3))]);
    const result = chessReduce(s, { k: 'move', piece: 1, to: at(4, 4) }, ctx8());
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe('illegal');
    expect(result.state).toBe(s);
  });

  it('refuses anything once the game is decided', () => {
    const s = state([piece(1, 0, 'rook', at(3, 3))], { winner: 0 });
    const result = chessReduce(s, { k: 'move', piece: 1, to: at(3, 4) }, ctx8());
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe('over');
  });
});

describe('recruiting a pawn into a tower', () => {
  const tower = at(3, 4);

  it('costs 30 coins, uses the turn and puts a pawn in the tower', () => {
    const s = state([piece(1, 0, 'king', at(3, 3)), piece(2, 1, 'king', at(7, 7))], {
      coins: [BALANCE.chess.pawnCost + 10, BALANCE.chess.pawnCost + 10],
      towers: { [String(tower)]: 0 },
    });

    const result = chessReduce(s, { k: 'recruit', cell: tower }, ctx8());
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.state.coins).toEqual([10, BALANCE.chess.pawnCost + 10]);
    expect(result.state.turn).toBe(1);
    const born = result.state.pieces.find((p) => p.cell === tower);
    expect(born?.kind).toBe('pawn');
    expect(born?.side).toBe(0);
    expect(born?.moved).toBe(true);
    expect(result.events).toContainEqual({
      t: 'recruited',
      piece: born?.id,
      cell: tower,
      side: 0,
      cost: BALANCE.chess.pawnCost,
    });
  });

  it('refuses when the side cannot pay', () => {
    // 20 coins at the start, a pawn costs 30.
    const s = state([piece(1, 0, 'king', at(3, 3))], { towers: { [String(tower)]: 0 } });
    const result = chessReduce(s, { k: 'recruit', cell: tower }, ctx8());
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe('no_coins');
  });

  it('refuses a cell that holds no tower of yours', () => {
    const s = state([piece(1, 0, 'king', at(3, 3)), piece(2, 1, 'king', at(7, 7))], {
      coins: [BALANCE.chess.pawnCost + 10, BALANCE.chess.pawnCost + 10],
      towers: { [String(tower)]: 1 },
    });
    const result = chessReduce(s, { k: 'recruit', cell: tower }, ctx8());
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe('no_tower');
  });

  it('refuses a tower that already has somebody in it', () => {
    const s = state(
      [piece(1, 0, 'king', at(3, 3)), piece(9, 0, 'rook', tower), piece(2, 1, 'king', at(7, 7))],
      {
        coins: [BALANCE.chess.pawnCost + 10, BALANCE.chess.pawnCost + 10],
        towers: { [String(tower)]: 0 },
      },
    );
    const result = chessReduce(s, { k: 'recruit', cell: tower }, ctx8());
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe('occupied');
  });

  it('lets a recruited pawn walk like any other, two squares included', () => {
    const s = state([piece(1, 0, 'king', at(3, 3)), piece(2, 1, 'king', at(7, 7))], {
      coins: [BALANCE.chess.pawnCost + 10, BALANCE.chess.pawnCost + 10],
      towers: { [String(tower)]: 0 },
    });
    const result = chessReduce(s, { k: 'recruit', cell: tower }, ctx8());
    if (!result.ok) throw new Error('recruit refused');

    const born = result.state.pieces.find((p) => p.cell === tower);
    if (!born) throw new Error('no pawn');
    const steps = targets(result.state, born.id);
    expect(steps).toContain(tower + 1);
    expect(steps).toContain(tower + 2);
  });

  it('lets the pawn walk out, and lets the enemy take the tower and the pawn together', () => {
    const s = state([piece(1, 0, 'king', at(3, 3)), piece(2, 1, 'king', at(7, 7))], {
      coins: [BALANCE.chess.pawnCost + 10, BALANCE.chess.pawnCost + 10],
      towers: { [String(tower)]: 0 },
    });
    void s;

    // Out of the garrison and onto the next cell: the tower does not trap it.
    const garrison = state(
      [
        piece(1, 0, 'king', at(3, 3)),
        { ...piece(9, 0, 'pawn', tower), moved: true },
        piece(2, 1, 'king', at(7, 7)),
      ],
      {
        coins: [BALANCE.chess.pawnCost + 10, BALANCE.chess.pawnCost + 10],
        towers: { [String(tower)]: 0 },
      },
    );
    const out = chessReduce(garrison, { k: 'move', piece: 9, to: tower + 1 }, ctx8());
    expect(out.ok).toBe(true);

    // And with the pawn back inside, a black rook takes the square and the pawn.
    const guarded = state(
      [
        piece(1, 0, 'king', at(3, 3)),
        { ...piece(9, 0, 'pawn', tower), moved: true },
        piece(3, 1, 'rook', at(3, 7)),
        piece(2, 1, 'king', at(7, 7)),
      ],
      {
        turn: 1,
        coins: [BALANCE.chess.pawnCost + 10, BALANCE.chess.pawnCost + 10],
        towers: { [String(tower)]: 0 },
      },
    );
    const take = chessReduce(guarded, { k: 'move', piece: 3, to: tower }, ctx8());
    expect(take.ok).toBe(true);
    if (!take.ok) return;
    expect(take.state.pieces.some((p) => p.cell === tower)).toBe(true);
    expect(take.state.pieces.find((p) => p.cell === tower)?.kind).toBe('rook');
    expect(take.state.towers[String(tower)]).toBeUndefined();
  });
});

describe('a rocket into a volcano', () => {
  // A flat 8x8 island: every cell is land at 500 m, so a 3x3 zone is entirely ground.
  const at = (row: number, col: number): number => row * 8 + col;
  const flat: ChessCtx = {
    isLand: () => true,
    elev: Array.from({ length: 64 }, () => 500),
    rows: 8,
    cols: 8,
    cellCount: 64,
  };

  const armed = (extra: Partial<ChessState> = {}): ChessState =>
    state([piece(1, 0, 'king', at(0, 0)), piece(2, 1, 'king', at(7, 7))], {
      coins: [1000, 0],
      rockets: { [String(at(0, 1))]: 0 },
      volcanoes: { [String(at(4, 4))]: 0 },
      ...extra,
    });

  it('sinks the crater and the eight cells around it, and takes what stood there', () => {
    const game = armed({
      pieces: [
        piece(1, 0, 'king', at(0, 0)),
        piece(2, 1, 'king', at(7, 7)),
        piece(3, 1, 'knight', at(5, 5)),
      ],
      towers: { [String(at(3, 3))]: 1 },
      lava: { [String(at(4, 5))]: 0 },
    });

    const out = chessReduce(game, { k: 'fire', cell: at(4, 4) }, flat);
    expect(out.ok).toBe(true);
    if (!out.ok) return;

    const sunk = Object.keys(out.state.sunk ?? {})
      .map(Number)
      .sort((a, b) => a - b);
    expect(sunk).toHaveLength(9);
    expect(sunk).toContain(at(4, 4));
    expect(sunk).toContain(at(3, 3));
    expect(sunk).toContain(at(5, 5));

    // Nothing on that ground survives: the piece, the tower, the lava, the mountain.
    expect(out.state.pieces.some((p) => p.cell === at(5, 5))).toBe(false);
    expect(out.state.towers[String(at(3, 3))]).toBeUndefined();
    expect(out.state.volcanoes[String(at(4, 4))]).toBeUndefined();
    expect(out.state.lava[String(at(4, 5))]).toBeUndefined();
    expect(out.state.coins[0]).toBe(1000 - BALANCE.chess.rocketShotCost);

    expect(out.events.find((event) => event.t === 'sunk')).toMatchObject({
      side: 0,
      pieces: 1,
      structures: 1,
    });
  });

  it('leaves open water where the ground was', () => {
    const out = chessReduce(armed(), { k: 'fire', cell: at(4, 4) }, flat);
    expect(out.ok).toBe(true);
    if (!out.ok) return;

    const hole = at(4, 4);
    expect(isDryLand(hole, out.state, flat)).toBe(false);
    expect(isWater(hole, out.state, flat)).toBe(true);

    // A rook four cells away could take that square on intact ground; now it is sea.
    const raiding = { ...out.state, turn: 0 as const, coins: [999, 0] as [number, number] };
    const rook = piece(9, 0, 'rook', at(4, 0));
    const withRook = { ...raiding, pieces: [...raiding.pieces, rook] };
    expect(legalTargets(withRook, rook, flat)).not.toContain(hole);
    // Nothing can be built on it either.
    expect(buildSpots(withRook, flat)).not.toContain(hole);
  });

  it('drowns a king standing next to the mountain, and that is a win for the other side', () => {
    const game = armed({
      pieces: [piece(1, 0, 'king', at(0, 0)), piece(2, 1, 'king', at(5, 3))],
    });
    const out = chessReduce(game, { k: 'fire', cell: at(4, 4) }, flat);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.state.winner).toBe(0);
    expect(out.events.find((event) => event.t === 'won')).toMatchObject({
      side: 0,
      how: 'volcano',
    });
  });

  it('is paid for, and needs a base like any other shot', () => {
    const broke = armed({ coins: [10, 0] });
    const refused = chessReduce(broke, { k: 'fire', cell: at(4, 4) }, flat);
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.code).toBe('no_coins');

    const unarmed = armed({ rockets: {} });
    const noBase = chessReduce(unarmed, { k: 'fire', cell: at(4, 4) }, flat);
    expect(noBase.ok).toBe(false);
    if (!noBase.ok) expect(noBase.code).toBe('no_rocket');
  });
});

describe('the university', () => {
  // Flat 8x8 island again: every cell is land at 500 m, so only the rules matter.
  const at = (row: number, col: number): number => row * 8 + col;
  const flat: ChessCtx = {
    isLand: () => true,
    elev: Array.from({ length: 64 }, () => 500),
    rows: 8,
    cols: 8,
    cellCount: 64,
  };

  const game = (extra: Partial<ChessState> = {}): ChessState =>
    state([piece(1, 0, 'king', at(3, 3)), piece(2, 1, 'king', at(7, 7))], {
      coins: [3000, 3000],
      ...extra,
    });

  it('goes next to the king for 1000', () => {
    const out = chessReduce(game(), { k: 'build', cell: at(3, 4), kind: 'university' }, flat);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.state.universities?.[String(at(3, 4))]).toBe(0);
    expect(out.state.coins[0]).toBe(3000 - BALANCE.chess.universityCost);
    expect(out.events.find((event) => event.t === 'universityBuilt')).toMatchObject({
      cell: at(3, 4),
      cost: 1000,
    });

    // Far from the king it is refused, like a tower.
    const far = chessReduce(game(), { k: 'build', cell: at(0, 0), kind: 'university' }, flat);
    expect(far.ok).toBe(false);
    if (!far.ok) expect(far.code).toBe('not_adjacent');

    const broke = chessReduce(
      game({ coins: [999, 0] }),
      {
        k: 'build',
        cell: at(3, 4),
        kind: 'university',
      },
      flat,
    );
    expect(broke.ok).toBe(false);
    if (!broke.ok) expect(broke.code).toBe('no_coins');
  });

  it('teaches every pawn to march three cells, for another 1000', () => {
    const built = chessReduce(game(), { k: 'build', cell: at(3, 4), kind: 'university' }, flat);
    expect(built.ok).toBe(true);
    if (!built.ok) return;

    const before = chessReduce(
      { ...built.state, turn: 0, coins: [3000, 3000] },
      { k: 'upgrade', what: 'pawns' },
      flat,
    );
    expect(before.ok).toBe(true);
    if (!before.ok) return;
    expect(before.state.pawns3).toEqual([true, false]);
    expect(before.state.coins[0]).toBe(3000 - BALANCE.chess.pawnUpgradeCost);
    expect(before.events.find((event) => event.t === 'upgraded')).toMatchObject({
      side: 0,
      what: 'pawns',
      cost: 1000,
    });

    // A pawn now reaches the third cell down its column.
    const drilled = {
      ...before.state,
      turn: 0 as const,
      pieces: [...before.state.pieces, piece(9, 0, 'pawn', at(0, 0))],
    };
    const pawn = drilled.pieces.find((p) => p.id === 9) as Piece;
    const steps = legalTargets(drilled, pawn, flat).sort((a, b) => a - b);
    expect(steps).toContain(at(1, 0));
    expect(steps).toContain(at(2, 0));
    expect(steps).toContain(at(3, 0));

    // And a second payment is refused.
    const again = chessReduce(
      { ...drilled, coins: [3000, 3000] },
      { k: 'upgrade', what: 'pawns' },
      flat,
    );
    expect(again.ok).toBe(false);
    if (!again.ok) expect(again.code).toBe('already_upgraded');
  });

  it('does not drill anything without a university', () => {
    const out = chessReduce(game(), { k: 'upgrade', what: 'pawns' }, flat);
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.code).toBe('no_university');
  });

  it('is a structure: it blocks its own side and can be taken', () => {
    const tower = state(
      [piece(1, 0, 'king', at(3, 3)), piece(2, 1, 'king', at(7, 7)), piece(5, 0, 'rook', at(3, 0))],
      { universities: { [String(at(3, 2))]: 0 }, coins: [0, 0] },
    );
    const rook = tower.pieces.find((p) => p.id === 5) as Piece;
    expect(legalTargets(tower, rook, flat)).not.toContain(at(3, 2));

    const enemy = { ...tower, universities: { [String(at(3, 2))]: 1 as const } };
    expect(legalTargets(enemy, rook, flat)).toContain(at(3, 2));
    const taken = chessReduce(enemy, { k: 'move', piece: 5, to: at(3, 2) }, flat);
    expect(taken.ok).toBe(true);
    if (!taken.ok) return;
    expect(taken.state.universities?.[String(at(3, 2))]).toBeUndefined();
    expect(taken.events.find((event) => event.t === 'universityTaken')).toMatchObject({ side: 1 });
  });

  it('drowns with the ground it stands on', () => {
    const ctx = {
      ...flat,
      elev: Array.from({ length: 64 }, (_, cell) => (cell === at(3, 4) ? 100 : 500)),
    };
    const out = chessReduce(
      state([piece(1, 0, 'king', at(3, 3)), piece(2, 1, 'king', at(7, 7))], {
        universities: { [String(at(3, 4))]: 0 },
        round: 199,
        seaLevel: 100,
        turn: 1,
      }),
      { k: 'move', piece: 2, to: at(7, 6) },
      ctx,
    );
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.state.universities?.[String(at(3, 4))]).toBeUndefined();
  });
});
