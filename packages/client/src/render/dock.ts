import { DOCK_DECK_FRACTION, SHIP_DRAFT } from './model';

/**
 * Where a pier goes, as pure arithmetic: the scene only feeds in cell centres.
 *
 * The coast of this map is a step, not a beach: measured on the 1600-cell Eurasia board
 * the land beside the water stands 1.4 to 2.6 units above the sea, while the port model
 * is 1.4 tall. A pier laid across the middle of that step is either buried in the bank or
 * hanging two units over the water, and both read as a mistake.
 *
 * So the pier stands **in the water at the foot of the coast**: the model leans out from
 * the shore, its land end disappears into the bank, and its deck rides just above the
 * waterline. That is what a harbour on a steep coast looks like from above.
 */

/** How far the pier leans out over the water: 0 is the midpoint, 0.5 is the sea cell. */
export const DOCK_LEAN = 0.35;
/** The deck rides this far above the sea plane, so it is not swallowed by the water. */
export const DOCK_LIFT = 0.15;

export interface Point2 {
  readonly x: number;
  readonly z: number;
}

export interface DockPlacement {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Y rotation that turns the model's long axis from the land cell to the water cell. */
  readonly angle: number;
}

/**
 * A ship in the same slot: the same line out from the shore, but its hull sits in the
 * water instead of on it — `SHIP_DRAFT` of the height is below the surface, which is what
 * makes it look afloat rather than parked.
 */
export function shipPlacement(
  land: Point2,
  sea: Point2,
  seaY: number,
  modelHeight: number,
): DockPlacement {
  const pier = dockPlacement(land, sea, seaY, modelHeight);
  const height = modelHeight > 0 ? modelHeight : 1;
  return { ...pier, y: seaY - height * SHIP_DRAFT };
}

export function dockPlacement(
  land: Point2,
  sea: Point2,
  seaY: number,
  modelHeight: number,
): DockPlacement {
  const dx = sea.x - land.x;
  const dz = sea.z - land.z;
  // Rotating +x by this angle lands on the land -> sea direction.
  const angle = Math.atan2(-dz, dx);
  const t = 0.5 + DOCK_LEAN;
  const height = modelHeight > 0 ? modelHeight : 1;
  return {
    x: land.x + dx * t,
    z: land.z + dz * t,
    // The deck, not the base, sits on the waterline: the pilings below it are the part
    // that belongs under the sea.
    y: seaY + DOCK_LIFT - height * DOCK_DECK_FRACTION,
    angle,
  };
}
