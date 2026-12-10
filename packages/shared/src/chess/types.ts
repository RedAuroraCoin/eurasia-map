import type { MapSize } from '../map/types';

/**
 * Chess on the map: a separate turn-based mode, hot-seat on one device.
 *
 * The board is the same terrain grid and the same rising sea, but the pieces are
 * chess pieces: every one of them moves by chess rules, and the sea is what
 * forces the game uphill. A turn is either one piece move or — for the king only
 * — one tower built next to where the king stands.
 *
 * Kept apart from the building game's reducer on purpose: different rules,
 * different state shape, different save.
 */

/** Who is who. Side 0 starts in the west, side 1 in the east. */
export type Side = 0 | 1;

/** How a game ended: a king taken, a king drowned, or a king hit by a rocket. */
export type WinHow = 'king' | 'drowned' | 'rocket' | 'volcano' | 'cannon';

export type PieceKind = 'king' | 'queen' | 'rook' | 'bishop' | 'knight' | 'pawn';

export interface Piece {
  /** Stable identity: the client selects and moves pieces by it. */
  readonly id: number;
  readonly side: Side;
  readonly kind: PieceKind;
  readonly cell: number;
  /** A pawn that has reached the far edge becomes a queen once. */
  readonly promoted: boolean;
  /**
   * Whether this piece has ever left its starting square. It no longer gates the
   * two-square step — every pawn may take that at any time — but it records the
   * fact for saves and for any future rule that needs it.
   */
  readonly moved: boolean;
}

/** A ship: one water cell, and the side it belongs to. It sails and fires. */
export interface Ship {
  readonly id: number;
  readonly side: Side;
  readonly cell: number;
}

/**
 * A dock: one coastal cell, owned by a side. It used to span two cells — the shore and
 * the water it reached into — and carried a `sea` field for the second one; that is gone,
 * and a save that still has the field simply loses it on load.
 */
export interface Dock {
  readonly side: Side;
}

export interface ChessState {
  readonly v: number;
  readonly seed: number;
  readonly size: MapSize;
  readonly pieces: readonly Piece[];
  /** Whose turn it is. */
  readonly turn: Side;
  /** Full turns played: one round is both sides moving once. */
  readonly round: number;
  readonly seaLevel: number;
  /** Fortifications: cell index -> owner. They block movement and can be taken. */
  readonly towers: Readonly<Record<string, Side>>;
  /** Rocket bases: cell index -> owner. They block like towers and can be taken. */
  readonly rockets: Readonly<Record<string, Side>>;
  /**
   * Docks, keyed by the land cell. A pier is two cells wide: the land half, and the
   * water cell it reaches into, so the model can stand across the shoreline.
   */
  readonly docks: Readonly<Record<string, Dock>>;
  /** Ships at sea: one cell each, water only, and they can fire two cells out. */
  readonly ships: readonly Ship[];
  /**
   * Universities, keyed by the land cell. They block like a tower and can be taken, and
   * the first one a side owns unlocks the pawn drill — the same for both if both build one.
   */
  readonly universities?: Readonly<Record<string, Side>>;
  /**
   * Whether a side has paid for the pawn drill: its pawns then march up to three cells
   * instead of two. Learning is permanent — burning the university down does not unteach it.
   */
  readonly pawns3?: readonly [boolean, boolean];
  /**
   * Live volcanoes: cell index -> the round it appeared. The stage is derived —
   * `round - spawned` — so a save needs no extra bookkeeping and a replay is exact.
   */
  readonly volcanoes: Readonly<Record<string, number>>;
  /**
   * Lava flows: cell index -> the round the flow appeared. A flow lasts
   * `BALANCE.chess.lava.rounds` rounds and then cools; the age is derived, the same
   * way a volcano's stage is, so a save stores only the round.
   */
  readonly lava: Readonly<Record<string, number>>;
  /**
   * Cells a rocket has blown out of the map: cell index -> the round it went under.
   *
   * A sunk cell is water for every rule — pieces cannot stand on it, ships can sail
   * through it, nothing can be built there — whatever the terrain mask and the elevation
   * still say. Only an eruption does this: the sea rises, but the ground here is gone.
   */
  readonly sunk?: Readonly<Record<string, number>>;
  readonly coins: readonly [number, number];
  /** Set once a king is taken or drowned; the loser is the other side. */
  readonly winner: Side | null;
  readonly lastMove: { readonly piece: number; readonly from: number; readonly to: number } | null;
}

export type ChessCommand =
  | { readonly k: 'move'; readonly piece: number; readonly to: number }
  | {
      readonly k: 'build';
      readonly cell: number;
      /** A tower (default) or a rocket base; both cost the turn. */
      readonly kind?: 'tower' | 'rocket' | 'dock' | 'ship' | 'university';
    }
  /** Pay to drill the pawns: three cells a march instead of two. Needs a university. */
  | { readonly k: 'upgrade'; readonly what: 'pawns' }
  /** Fire a rocket at a 3x3 zone: `cell` is the centre of the zone. */
  | { readonly k: 'fire'; readonly cell: number }
  /** Sail a ship up to `shipRange` cells across open water. */
  | { readonly k: 'sail'; readonly ship: number; readonly to: number }
  /** Fire a ship's cannon at one cell within `shipShotRange`. */
  | { readonly k: 'cannon'; readonly ship: number; readonly cell: number }
  /** Recruit a pawn into one of your own towers, instead of moving a piece. */
  | { readonly k: 'recruit'; readonly cell: number };

/** Terrain, not state: the same context the building game uses. */
export interface ChessCtx {
  /** The board's land count. A save from another board is not this game. */
  readonly size?: MapSize;
  readonly isLand: (cell: number) => boolean;
  readonly elev: readonly number[];
  readonly rows: number;
  readonly cols: number;
  readonly cellCount: number;
  /**
   * Rows each side may camp in, when the caller knows the map's latitudes. The
   * engine has no geography of its own: it is told where Europe is.
   */
  readonly campRows?: readonly (readonly [number, number] | null)[];
  /** Columns each side may camp in, from the same latitude/longitude bands. */
  readonly campCols?: readonly (readonly [number, number] | null)[];
}

export type ChessEvent =
  | { readonly t: 'moved'; readonly piece: number; readonly from: number; readonly to: number }
  | {
      readonly t: 'captured';
      readonly piece: number;
      readonly kind: PieceKind;
      readonly cell: number;
    }
  | { readonly t: 'towerTaken'; readonly cell: number; readonly side: Side }
  | { readonly t: 'dockBuilt'; readonly cell: number; readonly side: Side; readonly cost: number }
  | { readonly t: 'shipBuilt'; readonly cell: number; readonly side: Side; readonly cost: number }
  | { readonly t: 'dockTaken'; readonly cell: number; readonly side: Side }
  | { readonly t: 'sailed'; readonly ship: number; readonly from: number; readonly to: number }
  | {
      readonly t: 'cannon';
      readonly ship: number;
      readonly cell: number;
      /** What the ball took, if anything stood there. */
      readonly killed: {
        readonly piece: number | null;
        readonly kind: PieceKind | 'tower' | 'rocket' | 'dock' | 'ship' | 'university';
        readonly side: Side;
      } | null;
    }
  | { readonly t: 'rocketBuilt'; readonly cell: number; readonly side: Side; readonly cost: number }
  | { readonly t: 'rocketTaken'; readonly cell: number; readonly side: Side }
  | {
      readonly t: 'fired';
      readonly side: Side;
      readonly from: number;
      readonly cell: number;
      /**
       * Everything the shot destroyed: pieces, towers and rocket bases all roll,
       * each by the odds of the cell it stands on.
       */
      readonly hits: readonly {
        readonly cell: number;
        /** The piece that died, when a piece died there. */
        readonly piece: number | null;
        readonly kind: PieceKind | 'tower' | 'rocket' | 'dock' | 'ship' | 'university';
        readonly side: Side;
      }[];
      /** How many things stood in the zone, hit or not. */
      readonly risked: number;
    }
  | { readonly t: 'built'; readonly cell: number; readonly side: Side; readonly cost: number }
  | {
      readonly t: 'recruited';
      readonly piece: number;
      readonly cell: number;
      readonly side: Side;
      readonly cost: number;
    }
  | { readonly t: 'promoted'; readonly piece: number; readonly cell: number }
  | { readonly t: 'drowned'; readonly pieces: number; readonly towers: number }
  | { readonly t: 'sea'; readonly level: number }
  | { readonly t: 'turn'; readonly side: Side; readonly round: number }
  | {
      readonly t: 'volcano';
      readonly cell: number;
      /** 0 yellow, 1 orange, 2 red — the round it opens. */
      readonly stage: number;
    }
  | {
      readonly t: 'erupted';
      readonly cell: number;
      readonly pieces: number;
      readonly structures: number;
    }
  | {
      readonly t: 'universityBuilt';
      readonly cell: number;
      readonly side: Side;
      readonly cost: number;
    }
  | {
      readonly t: 'universityTaken';
      readonly cell: number;
      readonly side: Side;
    }
  | {
      /** A side paid for the pawn drill: its pawns march three cells from now on. */
      readonly t: 'upgraded';
      readonly side: Side;
      readonly what: 'pawns';
      readonly cost: number;
    }
  | {
      /** A rocket hit a volcano and blew the ground out under it. */
      readonly t: 'sunk';
      /** The crater: where the explosion is drawn. */
      readonly cell: number;
      readonly cells: readonly number[];
      readonly side: Side;
      readonly pieces: number;
      readonly structures: number;
    }
  | {
      /** Flows appeared on these cells: impassable, and burning anything left there. */
      readonly t: 'lava';
      readonly cells: readonly number[];
    }
  | {
      /** A flow took something: a piece, a structure, or both on one cell. */
      readonly t: 'lavaBurned';
      readonly cell: number;
      readonly pieces: number;
      readonly structures: number;
    }
  | { readonly t: 'lavaOut'; readonly cells: readonly number[] }
  | { readonly t: 'won'; readonly side: Side; readonly how: WinHow }
  | { readonly t: 'rejected'; readonly code: ChessErrorCode };

export type ChessErrorCode =
  // A dock needs the sea beside it; this cell has none.
  | 'not_coastal'
  | 'no_ship'
  | 'no_dock'
  | 'not_water'
  | 'over'
  | 'no_piece'
  | 'not_yours'
  | 'illegal'
  | 'occupied'
  | 'not_adjacent'
  | 'no_coins'
  | 'no_tower'
  | 'no_rocket'
  | 'out_of_range'
  | 'no_target'
  | 'no_university'
  | 'already_upgraded'
  | 'flooded'
  | 'unknown';

export type ChessResult =
  | {
      readonly ok: true;
      readonly state: ChessState;
      /** Legal destinations for the piece, when the caller needs to draw them. */
      readonly events: readonly ChessEvent[];
    }
  | {
      readonly ok: false;
      readonly code: ChessErrorCode;
      readonly state: ChessState;
      readonly events: readonly ChessEvent[];
    };
