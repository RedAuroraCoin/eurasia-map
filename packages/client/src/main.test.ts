// @vitest-environment happy-dom
import { BALANCE, createChessGame, getMap } from '@eurasia/shared';
import { saveChessGame } from './state/chess-save';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * A DOM smoke test, not a rendering test.
 *
 * There is no headless Chromium in this environment, so this proves what can be
 * proven without a GPU: the module boots, builds the interface, wires input,
 * claims a cell through the real engine, saves, and switches maps. The 3D scene
 * is never constructed here — `createView` falls back to the 2D board, which is
 * exactly the path a device without WebGL would take.
 */

const drawCalls: string[] = [];

function recordingContext(): CanvasRenderingContext2D {
  const handler: ProxyHandler<Record<string, unknown>> = {
    get(target, property) {
      if (property in target) return target[property as string];
      return (..._args: unknown[]) => {
        drawCalls.push(String(property));
        return undefined;
      };
    },
    set(target, property, value) {
      target[property as string] = value;
      return true;
    },
  };
  // Gradient factories must return something with addColorStop: fire and blast
  // drawing build gradients, and a stub that returns undefined throws.
  const gradient = { addColorStop: () => undefined };
  const seeded: Record<string, unknown> = {
    createRadialGradient: () => gradient,
    createLinearGradient: () => gradient,
  };
  return new Proxy(seeded, handler) as unknown as CanvasRenderingContext2D;
}

let rafQueue: FrameRequestCallback[] = [];

function flushFrames(limit = 4): void {
  for (let i = 0; i < limit; i++) {
    const queue = rafQueue;
    rafQueue = [];
    for (const callback of queue) callback(i * 16);
  }
}

beforeEach(() => {
  vi.restoreAllMocks();
  vi.resetModules();
  drawCalls.length = 0;
  rafQueue = [];
  localStorage.clear();
  document.body.innerHTML = '<div id="app"></div>';
  delete document.documentElement.dataset.theme;

  HTMLCanvasElement.prototype.getContext = ((type: string) =>
    type === '2d' ? recordingContext() : null) as unknown as HTMLCanvasElement['getContext'];

  Object.defineProperty(HTMLCanvasElement.prototype, 'clientWidth', {
    configurable: true,
    get: () => 880,
  });
  Object.defineProperty(HTMLCanvasElement.prototype, 'clientHeight', {
    configurable: true,
    get: () => 720,
  });
  HTMLCanvasElement.prototype.getBoundingClientRect = () =>
    ({ x: 0, y: 0, width: 880, height: 720, top: 0, left: 0, right: 880, bottom: 720 }) as DOMRect;

  // The app probes /api/health to learn whether rooms exist; in a DOM test that
  // would reach for a server that is not running.
  globalThis.fetch = (async () => ({ ok: false })) as unknown as typeof fetch;

  globalThis.requestAnimationFrame = ((callback: FrameRequestCallback) => {
    rafQueue.push(callback);
    return rafQueue.length;
  }) as typeof requestAnimationFrame;

  globalThis.ResizeObserver = class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  } as unknown as typeof ResizeObserver;

  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
});

/**
 * Boots with nothing saved, which is what a first visit does: the shipped
 * default is the chess board.
 */
const bootFresh = async () => {
  const module = await import('./main');
  flushFrames();
  return module.__eurasia;
};

/**
 * Boots the city game. Most of these tests are about the city, and the default
 * mode is chess now, so the choice is written where the app reads it — unless the
 * test has already written its own settings file.
 */
const boot = async () => {
  if (localStorage.getItem('eurasia.settings.v2') === null) {
    localStorage.setItem('eurasia.settings.v2', JSON.stringify({ mode: 'build', size: 500 }));
  }
  return bootFresh();
};

const clickCell = (x: number, y: number): void => {
  const canvas = document.querySelector('canvas');
  const options = { clientX: x, clientY: y, bubbles: true, pointerType: 'mouse' };
  canvas?.dispatchEvent(new PointerEvent('pointerdown', options));
  canvas?.dispatchEvent(new PointerEvent('pointerup', options));
  flushFrames();
};

/** Screen position of a cell in the 2D fallback: square cells, centred board. */
const cellCentre = (cols: number, rows: number, index: number): { x: number; y: number } => {
  const cell = Math.max(2, Math.floor(Math.min(880 / cols, 720 / rows)));
  const ox = Math.floor((880 - cell * cols) / 2);
  const oy = Math.floor((720 - cell * rows) / 2);
  return {
    x: ox + (index % cols) * cell + cell / 2,
    y: oy + Math.floor(index / cols) * cell + cell / 2,
  };
};

describe('single-player shell', () => {
  it('opens in chess on a first visit', async () => {
    const { getChess } = await bootFresh();

    // No save, no room, no choice made: the board is there at once.
    expect(getChess()).not.toBeNull();
    expect(getChess()?.pieces).toHaveLength(32);
    expect(document.querySelector('.build-bar')?.classList.contains('hidden')).toBe(false);
    // There is no mode row any more: chess is the game, not a choice.
    expect(document.body.textContent).not.toContain('Building');
  });

  it('switches the map to Europe and back, keeping the game playable', async () => {
    const { getChess, getRegion } = await bootFresh();
    expect(getRegion()).toBe('eurasia');
    const before = getChess();
    expect(before?.pieces).toHaveLength(32);

    const click = (label: string): void => {
      const row = [...document.querySelectorAll('.row')].find((element) =>
        element.textContent?.includes('Map'),
      );
      const button = [...(row?.querySelectorAll('button') ?? [])].find(
        (candidate) => candidate.textContent === label,
      ) as HTMLButtonElement | undefined;
      if (!button) throw new Error(`no ${label} button`);
      button.click();
      flushFrames();
    };

    click('Europe');
    expect(getRegion()).toBe('europe');
    // A fresh chess game on the new terrain, still two full armies.
    const europe = getChess();
    expect(europe?.pieces).toHaveLength(32);
    expect(europe?.turn).toBe(0);

    click('Eurasia');
    expect(getRegion()).toBe('eurasia');
    expect(getChess()).not.toBeNull();
  });

  it('offers each map only the board sizes it builds', async () => {
    // Chess pins the board to 1600 cells, so the row is hidden — but it still has to
    // offer the right values for the map, because the panel is shared.
    const { getRegion } = await boot();

    const rowFor = (label: string): Element | undefined =>
      [...document.querySelectorAll('.row')].find(
        (element) => element.querySelector('.row-label')?.textContent === label,
      );

    const sizeButtons = (): string[] =>
      [...(rowFor('Size')?.querySelectorAll('button') ?? [])]
        .filter((button) => button.style.display !== 'none')
        .map((button) => button.textContent ?? '');

    expect(sizeButtons()).toEqual(['300', '500', '800', '1600']);

    const click = (rowLabel: string, label: string): void => {
      const row = rowFor(rowLabel);
      const button = [...(row?.querySelectorAll('button') ?? [])].find(
        (candidate) => candidate.textContent === label,
      ) as HTMLButtonElement | undefined;
      if (!button) throw new Error(`no ${label} in ${rowLabel}`);
      button.click();
      flushFrames();
    };

    click('Map', 'Europe');
    expect(getRegion()).toBe('europe');
    // No 300-cell Europe exists: the row offers only the boards it builds.
    expect(sizeButtons()).toEqual(['800', '1200', '1600']);

    click('Map', 'Eurasia');
    expect(getRegion()).toBe('eurasia');
    expect(sizeButtons()).toEqual(['300', '500', '800', '1600']);
  });

  it('hands the view the frame clock, not the world clock', async () => {
    await boot();
    const { Flat2D } = await import('./render/flat2d');
    const spy = vi.spyOn(Flat2D.prototype, 'render');
    flushFrames(3);

    const calls = spy.mock.calls;
    expect(calls.length).toBeGreaterThan(0);
    const [worldNow, frameNow] = calls[calls.length - 1]!;

    // The regression: the explosion was animated on the world clock, which stands
    // still in chess — the fireball froze on the cell and never left. The picture
    // must run on frame time, which always moves.
    expect(worldNow).toBeGreaterThan(1_000_000_000);
    expect(frameNow).toBeLessThan(10_000);
    const frames = calls.map((call) => call[1]);
    expect(frames[frames.length - 1]).toBeGreaterThan(frames[0] ?? 0);
  });

  it('opens the menu with the hamburger and deals a new game from it', async () => {
    // happy-dom has no modal dialog; without it askReset() refuses and the
    // button would look broken in the test for the wrong reason.
    HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
      this.open = true;
    };
    HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
      this.open = false;
    };

    const { getChess } = await boot();
    const app = document.querySelector('.app') as HTMLElement;
    const menu = document.querySelector('.menu-toggle') as HTMLButtonElement;
    expect(menu).not.toBeNull();

    menu.click();
    expect(app.classList.contains('panel-open')).toBe(true);
    menu.click();
    expect(app.classList.contains('panel-open')).toBe(false);

    // Play a move in chess, then reset from the menu.

    const map = getMap(1600);
    const game = getChess();
    if (!game) throw new Error('chess mode did not start');
    const pawn = game.pieces.find(
      (piece) =>
        piece.side === 0 &&
        piece.kind === 'pawn' &&
        map.mask[piece.cell + 1] === '#' &&
        !game.pieces.some((other) => other.cell === piece.cell + 1),
    );
    if (!pawn) throw new Error('no pawn with a free cell ahead');
    const from = cellCentre(map.cols, map.rows, pawn.cell);
    const to = cellCentre(map.cols, map.rows, pawn.cell + 1);
    clickCell(from.x, from.y);
    clickCell(to.x, to.y);
    expect(getChess()?.turn).toBe(1);

    const newGame = document.querySelector('.panel-primary .button') as HTMLButtonElement;
    expect(newGame?.textContent).toBe('New game');
    newGame.click();
    const confirm = document.querySelector('.dialog .button-danger') as HTMLButtonElement;
    confirm.click();
    await Promise.resolve();
    flushFrames();

    const fresh = getChess();
    expect(fresh?.turn).toBe(0);
    expect(fresh?.round).toBe(0);
    expect(fresh?.pieces.find((p) => p.id === pawn.id)?.cell).toBe(pawn.cell);
  });

  it('shows where the selected piece may go', async () => {
    const { getChess, getHints } = await boot();
    expect(getHints()).toHaveLength(0);

    const map = getMap(1600);
    const game = getChess();
    if (!game) throw new Error('chess mode did not start');
    const pawn = game.pieces.find(
      (piece) =>
        piece.side === 0 &&
        piece.kind === 'pawn' &&
        map.mask[piece.cell + 1] === '#' &&
        !game.pieces.some((other) => other.cell === piece.cell + 1),
    );
    if (!pawn) throw new Error('no pawn with a free cell ahead');

    const at = cellCentre(map.cols, map.rows, pawn.cell);
    clickCell(at.x, at.y);

    const hints = getHints();
    expect(hints.length).toBeGreaterThan(0);
    expect(hints.map((hint) => hint.cell)).toContain(pawn.cell + 1);
    expect(hints.every((hint) => hint.kind === 'move' || hint.kind === 'capture')).toBe(true);

    // Clicking the same piece again lets it go, and the hints with it.
    clickCell(at.x, at.y);
    expect(getHints()).toHaveLength(0);
  });

  it('moves the camera to the side whose turn it is', async () => {
    const { getChess, getFocus } = await boot();
    expect(getFocus()).toBeNull();

    const map = getMap(1600);
    const game = getChess();
    if (!game) throw new Error('chess mode did not start');
    const pawn = game.pieces.find(
      (piece) => piece.side === 0 && piece.kind === 'pawn' && map.mask[piece.cell + 1] === '#',
    );
    const blackKing = game.pieces.find((piece) => piece.side === 1 && piece.kind === 'king');
    if (!pawn || !blackKing) throw new Error('no pawn or king');

    const from = cellCentre(map.cols, map.rows, pawn.cell);
    const to = cellCentre(map.cols, map.rows, pawn.cell + 1);
    clickCell(from.x, from.y);
    clickCell(to.x, to.y);

    // Black now has the move, so the view is sent to Black's king.
    expect(getChess()?.turn).toBe(1);
    expect(getFocus()).toBe(blackKing.cell);
  });

  it('says whose turn it is exactly once', async () => {
    const { getChess } = await boot();

    const marked = (): (string | null | undefined)[] =>
      [...document.querySelectorAll('.stat.to-move')].map(
        (node) => node.querySelector('.stat-label')?.textContent,
      );

    expect(marked()).toEqual(['White']);
    // The duplicate turn lines are gone: nothing claims both sides are to move.
    const body = document.body.textContent ?? '';
    expect(body).not.toContain('to move');

    // Play a pawn two squares, and the marker moves to the other side.
    const map = getMap(1600);
    const game = getChess();
    if (!game) throw new Error('chess mode did not start');
    const pawn = game.pieces.find(
      (piece) => piece.side === 0 && piece.kind === 'pawn' && map.mask[piece.cell + 2] === '#',
    );
    if (!pawn) throw new Error('no pawn with two free squares');
    const from = cellCentre(map.cols, map.rows, pawn.cell);
    const to = cellCentre(map.cols, map.rows, pawn.cell + 2);
    clickCell(from.x, from.y);
    clickCell(to.x, to.y);

    expect(getChess()?.turn).toBe(1);
    expect(marked()).toEqual(['Black']);
  });

  it('shows where the king could build when the build action is armed', async () => {
    const { getHints } = await boot();

    const build = document.querySelector('.build-bar .button') as HTMLButtonElement;
    expect(build?.textContent).toBe(`Tower · ${BALANCE.chess.towerCost}`);
    // The bar lives over the board, and the settings sheet no longer carries it.
    expect(document.querySelector('.panel-actions .build-action')).toBeNull();
    expect(document.querySelector('.build-bar')?.classList.contains('hidden')).toBe(false);
    build.click();
    flushFrames();

    const hints = getHints();
    expect(hints.length).toBeGreaterThan(0);
    expect(hints.every((hint) => hint.kind === 'build')).toBe(true);
  });

  it('arms the pawn recruit on your own tower', async () => {
    // Seeded rather than played: a tower now costs more than a side starts with,
    // so the position is written straight into the save.
    const map = getMap(1600);
    const base = createChessGame(1600, 7, {
      isLand: (cell) => map.mask[cell] === '#',
      elev: map.elev,
      rows: map.rows,
      cols: map.cols,
      cellCount: map.mask.length,
    });
    const taken = new Set(base.pieces.map((piece) => piece.cell));
    const freeNeighbour = (cell: number): number => {
      const col = cell % map.cols;
      const row = Math.floor(cell / map.cols);
      for (const [dr, dc] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const) {
        const next = (row + dr) * map.cols + (col + dc);
        if (map.mask[next] === '#' && !taken.has(next)) return next;
      }
      throw new Error('the king is boxed in');
    };
    const kingOf = (side: 0 | 1): number => {
      const king = base.pieces.find((piece) => piece.side === side && piece.kind === 'king');
      if (!king) throw new Error('no king');
      return king.cell;
    };
    const whiteTower = freeNeighbour(kingOf(0));
    const blackTower = freeNeighbour(kingOf(1));
    saveChessGame(localStorage, {
      ...base,
      coins: [BALANCE.chess.pawnCost, BALANCE.chess.pawnCost],
      towers: { [String(whiteTower)]: 0, [String(blackTower)]: 1 },
    });
    localStorage.setItem('eurasia.settings.v2', JSON.stringify({ mode: 'chess', size: 800 }));

    const { getChess, getHints } = await boot();
    flushFrames();

    const buttons = [...document.querySelectorAll('.build-bar .button')] as HTMLButtonElement[];
    const recruit = buttons.find((button) => button.textContent?.startsWith('Pawn · '));
    if (!recruit) throw new Error('the recruit action is missing');
    expect(recruit.textContent).toBe(`Pawn · ${BALANCE.chess.pawnCost}`);
    expect(getChess()?.towers[String(whiteTower)]).toBe(0);
    expect(getChess()?.towers[String(blackTower)]).toBe(1);

    // Both wallets show their own income: one tower each, so the same figure
    // twice. The mobile rule keys off these two classes, so they are pinned here.
    const perTurn = BALANCE.chess.coinsPerRound + BALANCE.chess.towerIncome;
    const incomes = [...document.querySelectorAll('.stat .stat-value')]
      .map((node) => node.textContent ?? '')
      .filter((text) => text.endsWith('/ turn'));
    expect(incomes).toHaveLength(2);
    expect(incomes).toEqual([`+${perTurn} / turn`, `+${perTurn} / turn`]);
    expect(document.querySelector('.app')?.classList.contains('chess')).toBe(true);
    expect(document.querySelector('.stats')?.classList.contains('multi')).toBe(true);

    recruit.click();
    flushFrames();

    const hints = getHints();
    // Only your own tower, and only the one of them: the enemy's is not yours.
    expect(hints).toEqual([{ cell: whiteTower, kind: 'recruit' }]);
  });

  it('draws a volcano for every one the game has, coloured by its stage', async () => {
    const map = getMap(1600);
    const base = createChessGame(1600, 17, {
      isLand: (cell) => map.mask[cell] === '#',
      elev: map.elev,
      rows: map.rows,
      cols: map.cols,
      cellCount: map.mask.length,
    });
    const land = [...map.mask].findIndex((char) => char === '#');
    saveChessGame(localStorage, {
      ...base,
      round: 6,
      // One cone that has just appeared, one that has been there for two rounds.
      volcanoes: { [String(land)]: 6, [String(land + 1)]: 4 },
    });
    localStorage.setItem('eurasia.settings.v2', JSON.stringify({ mode: 'chess' }));

    const { getVolcanoes } = await boot();
    flushFrames();

    const cones = getVolcanoes();
    expect(cones).toHaveLength(2);
    expect(cones.map((cone) => cone.cell)).toEqual([land, land + 1]);
    // The round is 6: the first is brand new (yellow), the second is at its last
    // warning (red).
    expect(cones[0]?.stage).toBe(0);
    expect(cones[1]?.stage).toBe(2);
  });

  it('builds a dock on the coast beside the king, for 700, and only there', async () => {
    const map = getMap(1600);
    const wet = (cell: number): boolean => map.mask[cell] !== '#';
    const neighbourCells = (cell: number): number[] => {
      const row = Math.floor(cell / map.cols);
      const col = cell % map.cols;
      const out: number[] = [];
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          if (dr === 0 && dc === 0) continue;
          const r = row + dr;
          const c = col + dc;
          if (r < 0 || c < 0 || r >= map.rows || c >= map.cols) continue;
          out.push(r * map.cols + c);
        }
      }
      return out;
    };

    const base = createChessGame(1600, 37, {
      isLand: (cell) => map.mask[cell] === '#',
      elev: map.elev,
      rows: map.rows,
      cols: map.cols,
      cellCount: map.mask.length,
    });
    const occupied = new Set(base.pieces.map((piece) => piece.cell));

    // A coastal cell D and a land neighbour K: the king goes to K, the dock to D.
    let coast = -1;
    let kingSpot = -1;
    for (let cell = 0; cell < map.mask.length && coast < 0; cell++) {
      if (map.mask[cell] !== '#' || occupied.has(cell)) continue;
      if (!neighbourCells(cell).some((next) => wet(next))) continue;
      const inland = neighbourCells(cell).find(
        (next) => map.mask[next] === '#' && !occupied.has(next),
      );
      if (inland === undefined) continue;
      coast = cell;
      kingSpot = inland;
    }
    if (coast < 0) throw new Error('the board has no usable coast');
    const inlandCell = [...map.mask].findIndex(
      (char, cell) =>
        char === '#' &&
        !occupied.has(cell) &&
        cell !== coast &&
        cell !== kingSpot &&
        neighbourCells(cell).every((next) => !wet(next)),
    );

    const pieces = base.pieces.map((piece) =>
      piece.side === 0 && piece.kind === 'king' ? { ...piece, cell: kingSpot } : piece,
    );
    saveChessGame(localStorage, { ...base, pieces, coins: [2000, 2000] });
    localStorage.setItem('eurasia.settings.v2', JSON.stringify({ mode: 'chess' }));

    const { getChess } = await boot();
    flushFrames();

    const dockButton = [...document.querySelectorAll('.build-bar .button')].find((button) =>
      button.textContent?.startsWith('Dock · '),
    ) as HTMLButtonElement;
    dockButton.click();
    flushFrames();

    // Inland: the app says no and nothing is built.
    const bad = cellCentre(map.cols, map.rows, inlandCell);
    clickCell(bad.x, bad.y);
    expect(getChess()?.docks[String(inlandCell)]).toBeUndefined();
    expect(getChess()?.coins[0]).toBe(2000);

    // The coast beside the king: built, paid for, and saved.
    const good = cellCentre(map.cols, map.rows, coast);
    clickCell(good.x, good.y);
    expect(getChess()?.docks[String(coast)]?.side).toBe(0);
    expect(getChess()?.coins[0]).toBe(2000 - BALANCE.chess.dockCost);

    const saved = JSON.parse(localStorage.getItem('eurasia.chess') ?? '{}') as {
      state?: { docks?: Record<string, { side: number; sea: number }> };
    };
    expect(saved.state?.docks?.[String(coast)]?.side).toBe(0);
  });

  it('launches a ship from a dock, onto the water beside it', async () => {
    const map = getMap(1600);
    const wet = (cell: number): boolean => map.mask[cell] !== '#';
    const around = (cell: number): number[] => {
      const row = Math.floor(cell / map.cols);
      const col = cell % map.cols;
      const out: number[] = [];
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          if (dr === 0 && dc === 0) continue;
          const r = row + dr;
          const c = col + dc;
          if (r < 0 || c < 0 || r >= map.rows || c >= map.cols) continue;
          out.push(r * map.cols + c);
        }
      }
      return out;
    };

    const base = createChessGame(1600, 41, {
      isLand: (cell) => map.mask[cell] === '#',
      elev: map.elev,
      rows: map.rows,
      cols: map.cols,
      cellCount: map.mask.length,
    });
    const occupied = new Set(base.pieces.map((piece) => piece.cell));

    // A coastal cell with open water beside it, free of pieces: that is the dock.
    let coast = -1;
    let sea = -1;
    for (let cell = 0; cell < map.mask.length && coast < 0; cell++) {
      if (map.mask[cell] !== '#' || occupied.has(cell)) continue;
      const water = around(cell).find((next) => wet(next));
      if (water === undefined) continue;
      coast = cell;
      sea = water;
    }
    if (coast < 0) throw new Error('the board has no coast');

    saveChessGame(localStorage, {
      ...base,
      coins: [BALANCE.chess.shipCost, 0],
      docks: { [String(coast)]: { side: 0 } },
    });
    localStorage.setItem('eurasia.settings.v2', JSON.stringify({ mode: 'chess' }));

    const { getChess } = await boot();
    flushFrames();

    const shipButton = [...document.querySelectorAll('.build-bar .button')].find((button) =>
      button.textContent?.startsWith('Ship · '),
    ) as HTMLButtonElement;
    shipButton.click();
    flushFrames();

    const at = cellCentre(map.cols, map.rows, sea);
    clickCell(at.x, at.y);

    const game = getChess();
    expect(game?.ships).toHaveLength(1);
    expect(game?.ships[0]?.cell).toBe(sea);
    expect(game?.coins[0]).toBe(0);
  });

  it('paints a burning cell as lava, under the cone that caused it', async () => {
    const map = getMap(1600);
    const base = createChessGame(1600, 23, {
      isLand: (cell) => map.mask[cell] === '#',
      elev: map.elev,
      rows: map.rows,
      cols: map.cols,
      cellCount: map.mask.length,
    });
    const land = [...map.mask].findIndex((char) => char === '#');
    saveChessGame(localStorage, {
      ...base,
      round: 5,
      lava: { [String(land + 1)]: 4, [String(land + 2)]: 5 },
    });
    localStorage.setItem('eurasia.settings.v2', JSON.stringify({ mode: 'chess' }));

    const { getLava } = await boot();
    flushFrames();

    expect(getLava()).toEqual([land + 1, land + 2]);
  });

  it('shows what a rocket base reaches, including the enemy’s', async () => {
    const map = getMap(1600);
    const ctx = {
      isLand: (cell: number) => map.mask[cell] === '#',
      elev: map.elev,
      rows: map.rows,
      cols: map.cols,
      cellCount: map.mask.length,
    };
    const base = createChessGame(1600, 21, ctx);
    const blackKing = base.pieces.find((piece) => piece.side === 1 && piece.kind === 'king');
    if (!blackKing) throw new Error('no black king');
    const taken = new Set(base.pieces.map((piece) => piece.cell));

    // An enemy base, right next to the enemy king: the side to move can look at it.
    const col = blackKing.cell % map.cols;
    const row = Math.floor(blackKing.cell / map.cols);
    let enemyBase = -1;
    for (const [dr, dc] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      const next = (row + dr) * map.cols + (col + dc);
      if (map.mask[next] === '#' && !taken.has(next)) enemyBase = next;
      if (enemyBase >= 0) break;
    }
    if (enemyBase < 0) throw new Error('the king is boxed in');

    saveChessGame(localStorage, {
      ...base,
      rockets: { [String(enemyBase)]: 1 },
    });
    localStorage.setItem('eurasia.settings.v2', JSON.stringify({ mode: 'chess' }));

    const { getReach, getInspect, getZone } = await boot();
    flushFrames();
    expect(getInspect()).toBeNull();

    const at = cellCentre(map.cols, map.rows, enemyBase);
    clickCell(at.x, at.y);

    // The base is the enemy's, and it is shown all the same.
    expect(getInspect()).toBe(enemyBase);
    const reach = getReach();
    expect(reach.length).toBeGreaterThan(1);
    expect(reach.some((entry) => entry.cell === enemyBase)).toBe(true);
    expect(reach.every((entry) => map.mask[entry.cell] === '#')).toBe(true);

    // Hovering a cell inside the reach shows the 3x3 a shot there would hit.
    const inside = reach.find((entry) => entry.cell !== enemyBase);
    if (!inside) throw new Error('reach is too small');
    const hover = cellCentre(map.cols, map.rows, inside.cell);
    document.querySelector('canvas')?.dispatchEvent(
      new PointerEvent('pointermove', {
        clientX: hover.x,
        clientY: hover.y,
        pointerType: 'mouse',
        bubbles: true,
      }),
    );
    flushFrames();
    expect(getZone().length).toBeGreaterThan(0);

    // Clicking the base again puts it away.
    clickCell(at.x, at.y);
    expect(getInspect()).toBeNull();
    expect(getReach()).toEqual([]);
  });

  it('offers the rocket base and aims it at enemy pieces in range', async () => {
    const map = getMap(1600);
    const base = createChessGame(1600, 11, {
      isLand: (cell) => map.mask[cell] === '#',
      elev: map.elev,
      rows: map.rows,
      cols: map.cols,
      cellCount: map.mask.length,
    });
    const taken = new Set(base.pieces.map((piece) => piece.cell));
    const freeNeighbour = (cell: number): number => {
      const col = cell % map.cols;
      const row = Math.floor(cell / map.cols);
      for (const [dr, dc] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const) {
        const next = (row + dr) * map.cols + (col + dc);
        if (map.mask[next] === '#' && !taken.has(next)) return next;
      }
      throw new Error('the king is boxed in');
    };
    const whiteKing = base.pieces.find((piece) => piece.side === 0 && piece.kind === 'king');
    if (!whiteKing) throw new Error('no white king');
    const rocketCell = freeNeighbour(whiteKing.cell);

    // One enemy close enough to shoot at: the two camps are a continent apart,
    // so a rocket in Europe has nothing of Black's within seven cells.
    const row = Math.floor(rocketCell / map.cols);
    const col = rocketCell % map.cols;
    let quarry = -1;
    for (let step = 2; step <= 5 && quarry < 0; step++) {
      const next = row * map.cols + (col + step);
      if (col + step < map.cols && map.mask[next] === '#' && !taken.has(next)) quarry = next;
    }
    if (quarry < 0) throw new Error('no room for a target');

    saveChessGame(localStorage, {
      ...base,
      coins: [0, 0],
      rockets: { [String(rocketCell)]: 0 },
      pieces: [
        ...base.pieces,
        { id: 900, side: 1, kind: 'rook', cell: quarry, promoted: false, moved: true },
      ],
    });
    localStorage.setItem('eurasia.settings.v2', JSON.stringify({ mode: 'chess', size: 800 }));

    const { getChess, getHints, getZone, getGlowCells } = await boot();
    flushFrames();

    const labels = [...document.querySelectorAll('.build-bar .button')].map(
      (button) => button.textContent,
    );
    expect(labels).toEqual([
      `Tower · ${BALANCE.chess.towerCost}`,
      `Dock · ${BALANCE.chess.dockCost}`,
      `Ship · ${BALANCE.chess.shipCost}`,
      `Rocket · ${BALANCE.chess.rocketCost}`,
      `University · ${BALANCE.chess.universityCost}`,
      `Pawn · ${BALANCE.chess.pawnCost}`,
      `Drill · ${BALANCE.chess.pawnUpgradeCost}`,
      `Fire · ${BALANCE.chess.rocketShotCost}`,
    ]);

    const fire = [...document.querySelectorAll('.build-bar .button')].find((button) =>
      button.textContent?.startsWith('Fire · '),
    ) as HTMLButtonElement;
    const game = getChess();
    if (!game) throw new Error('chess mode did not start');
    const inRange = new Set(
      game.pieces
        .filter((piece) => piece.side === 1)
        .filter((piece) => {
          const a = { row: Math.floor(rocketCell / map.cols), col: rocketCell % map.cols };
          const b = { row: Math.floor(piece.cell / map.cols), col: piece.cell % map.cols };
          return Math.max(Math.abs(a.row - b.row), Math.abs(a.col - b.col)) <= 7;
        })
        .map((piece) => piece.cell),
    );

    fire.click();
    flushFrames();

    // Arming the shot lights the side's own bases: the flame is where the rockets
    // will come from.
    expect(getGlowCells()).toEqual([rocketCell]);

    const hints = getHints();
    // Every piece in reach is offered, its own side's included: a rocket does not
    // check uniforms, so the list is "what could die here", not "what is hostile".
    expect(hints.every((hint) => hint.kind === 'fire')).toBe(true);
    expect(hints.map((hint) => hint.cell)).toContain(quarry);
    // A hint is "something can die here": a piece, a tower or a base.
    const occupied = new Set([
      ...game.pieces.map((piece) => piece.cell),
      ...Object.keys(game.towers).map(Number),
      ...Object.keys(game.rockets).map(Number),
    ]);
    for (const hint of hints) expect(occupied.has(hint.cell)).toBe(true);
    expect(hints.length).toBeGreaterThan(1);
    expect(inRange.has(quarry)).toBe(true);

    // The blast area follows the pointer: nine tiles, the middle one the good shot.
    const middle = 12 * map.cols + 20;
    const at = cellCentre(map.cols, map.rows, middle);
    document.querySelector('canvas')?.dispatchEvent(
      new PointerEvent('pointermove', {
        clientX: at.x,
        clientY: at.y,
        pointerType: 'mouse',
        bubbles: true,
      }),
    );
    flushFrames();

    const zone = getZone();
    expect(zone).toHaveLength(9);
    expect(zone.filter((tile) => tile.chance === BALANCE.chess.rocketCentreChance)).toHaveLength(1);
    expect(zone.find((tile) => tile.chance === BALANCE.chess.rocketCentreChance)?.cell).toBe(
      middle,
    );

    // Disarming puts the flames out.
    fire.click();
    flushFrames();
    expect(getGlowCells()).toEqual([]);
  });

  it('fires only on the second tap at the same cell', async () => {
    const map = getMap(1600);
    const base = createChessGame(1600, 13, {
      isLand: (cell) => map.mask[cell] === '#',
      elev: map.elev,
      rows: map.rows,
      cols: map.cols,
      cellCount: map.mask.length,
    });
    const taken = new Set(base.pieces.map((piece) => piece.cell));
    const freeNeighbour = (cell: number): number => {
      const col = cell % map.cols;
      const row = Math.floor(cell / map.cols);
      for (const [dr, dc] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const) {
        const next = (row + dr) * map.cols + (col + dc);
        if (map.mask[next] === '#' && !taken.has(next)) return next;
      }
      throw new Error('the king is boxed in');
    };
    const whiteKing = base.pieces.find((piece) => piece.side === 0 && piece.kind === 'king');
    if (!whiteKing) throw new Error('no white king');
    const rocketCell = freeNeighbour(whiteKing.cell);

    const row = Math.floor(rocketCell / map.cols);
    const col = rocketCell % map.cols;
    let quarry = -1;
    for (let step = 2; step <= 5 && quarry < 0; step++) {
      const next = row * map.cols + (col + step);
      if (col + step < map.cols && map.mask[next] === '#' && !taken.has(next)) quarry = next;
    }
    if (quarry < 0) throw new Error('no room for a target');

    saveChessGame(localStorage, {
      ...base,
      coins: [BALANCE.chess.rocketShotCost * 2, 0],
      rockets: { [String(rocketCell)]: 0 },
      pieces: [
        ...base.pieces,
        { id: 900, side: 1, kind: 'rook', cell: quarry, promoted: false, moved: true },
      ],
    });
    localStorage.setItem('eurasia.settings.v2', JSON.stringify({ mode: 'chess', size: 800 }));

    const { getChess, getZone, getBlast } = await boot();
    flushFrames();

    const fire = [...document.querySelectorAll('.build-bar .button')].find((button) =>
      button.textContent?.startsWith('Fire · '),
    ) as HTMLButtonElement;
    fire.click();
    flushFrames();

    expect(getBlast()).toHaveLength(0);

    const at = cellCentre(map.cols, map.rows, quarry);
    clickCell(at.x, at.y);

    // First tap: the zone is shown, nothing is paid, the turn has not moved.
    expect(getZone().length).toBeGreaterThan(0);
    expect(getChess()?.coins[0]).toBe(BALANCE.chess.rocketShotCost * 2);
    expect(getChess()?.turn).toBe(0);

    // Second tap on the same cell: the rockets go.
    clickCell(at.x, at.y);
    expect(getChess()?.coins[0]).toBe(BALANCE.chess.rocketShotCost);
    expect(getChess()?.turn).toBe(1);

    // And the explosion is played over the zone that was hit.
    const blast = getBlast();
    expect(blast).toHaveLength(9);
    expect(blast.find((tile) => tile.chance === BALANCE.chess.rocketCentreChance)?.cell).toBe(
      quarry,
    );
  });

  it('recovers after a refused shot instead of swallowing the next tap', async () => {
    const { getChess, getHints } = await boot();

    const fire = [...document.querySelectorAll('.build-bar .button')].find((button) =>
      button.textContent?.startsWith('Fire · '),
    ) as HTMLButtonElement;
    fire.click();
    flushFrames();
    expect(fire.classList.contains('armed')).toBe(true);

    // There is no base yet: the first tap only shows the zone, the second asks the
    // engine — which refuses, and the mode lets go instead of turning every later
    // tap into another refused shot.
    const map = getMap(1600);
    const game = getChess();
    const target = game?.pieces.find((piece) => piece.side === 1 && piece.kind === 'pawn');
    if (!target) throw new Error('no black pawn');
    const at = cellCentre(map.cols, map.rows, target.cell);
    clickCell(at.x, at.y);
    expect(fire.classList.contains('armed')).toBe(true);
    clickCell(at.x, at.y);

    expect(fire.classList.contains('armed')).toBe(false);

    // The next tap is a normal selection again.
    const mine = game?.pieces.find((piece) => piece.side === 0 && piece.kind === 'pawn');
    if (!mine) throw new Error('no white pawn');
    const own = cellCentre(map.cols, map.rows, mine.cell);
    clickCell(own.x, own.y);

    const hints = getHints();
    expect(hints.length).toBeGreaterThan(0);
    expect(hints.every((hint) => hint.kind === 'move' || hint.kind === 'capture')).toBe(true);
  });

  it('refuses a tower when the side cannot pay for one', async () => {
    const { getChess, getHints } = await boot();

    const game = getChess();
    if (!game) throw new Error('chess mode did not start');
    expect(game.coins[0]).toBe(BALANCE.chess.startCoins);
    expect(BALANCE.chess.startCoins).toBeLessThan(BALANCE.chess.towerCost);

    const build = document.querySelector('.build-bar .button') as HTMLButtonElement;
    build.click();
    const spot = getHints()[0];
    if (!spot) throw new Error('no build spot to try');
    const map = getMap(1600);
    const at = cellCentre(map.cols, map.rows, spot.cell);
    clickCell(at.x, at.y);

    // The turn is not spent and nothing is built: the wallet is simply too small.
    expect(getChess()?.towers[String(spot.cell)]).toBeUndefined();
    expect(getChess()?.coins[0]).toBe(BALANCE.chess.startCoins);
    expect(getChess()?.turn).toBe(0);
  });

  it('does not claim a building cell when Enter is pressed in chess', async () => {
    const { getChess, getState } = await boot();
    expect(getChess()).not.toBeNull();

    const canvas = document.querySelector('canvas');
    canvas?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    canvas?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    flushFrames();

    // The building game is behind the board and must stay untouched.
    expect(getState().claimed[0]).toBe(0);
    expect(getState().coins[0]).toBe(BALANCE.claim.startCoins);
  });

  it('resumes the chess game after a reload', async () => {
    const first = await boot();

    const map = getMap(1600);
    const game = first.getChess();
    if (!game) throw new Error('chess mode did not start');
    const pawn = game.pieces.find(
      (piece) =>
        piece.side === 0 &&
        piece.kind === 'pawn' &&
        map.mask[piece.cell + 1] === '#' &&
        !game.pieces.some((other) => other.cell === piece.cell + 1),
    );
    if (!pawn) throw new Error('no pawn with a free cell ahead');
    const from = cellCentre(map.cols, map.rows, pawn.cell);
    const to = cellCentre(map.cols, map.rows, pawn.cell + 1);
    clickCell(from.x, from.y);
    clickCell(to.x, to.y);

    const played = first.getChess();
    expect(played?.turn).toBe(1);

    // A reload is a fresh module with the same storage.
    const second = await boot();
    const resumed = second.getChess();
    expect(resumed).not.toBeNull();
    expect(resumed?.turn).toBe(1);
    expect(resumed?.round).toBe(played?.round);
    expect(resumed?.pieces.map((p) => [p.id, p.cell])).toEqual(
      played?.pieces.map((p) => [p.id, p.cell]),
    );
  });

  it('moves a chess piece by clicking it and then its destination', async () => {
    const { getChess } = await boot();

    // Chess is played on the 800-cell board whatever the building game uses.
    const map = getMap(1600);
    const game = getChess();
    if (!game) throw new Error('chess mode did not start');
    const pawn = game.pieces.find(
      (piece) =>
        piece.side === 0 &&
        piece.kind === 'pawn' &&
        map.mask[piece.cell + 1] === '#' &&
        !game.pieces.some((other) => other.cell === piece.cell + 1),
    );
    if (!pawn) throw new Error('no pawn with a free cell ahead');

    const from = cellCentre(map.cols, map.rows, pawn.cell);
    const to = cellCentre(map.cols, map.rows, pawn.cell + 1);
    clickCell(from.x, from.y);
    clickCell(to.x, to.y);

    const after = getChess();
    expect(after?.pieces.find((p) => p.id === pawn.id)?.cell).toBe(pawn.cell + 1);
    expect(after?.turn).toBe(1);
  });
});
