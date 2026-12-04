import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * A dock, built in code: a placeholder while the real harbour waits for a model.
 *
 * The GLB it replaces was a whole port — quay, warehouse, cranes — 11 830 triangles
 * fitted across two cells. That is far too much building for one square on a 66-wide
 * board, and it only read from one angle. This is the other extreme on purpose: a timber
 * wharf on four posts, a shed with a pitched roof, a crane with a crate on the hook. It
 * fits one cell exactly, stands under a unit tall, and says "harbour" from above without
 * a single texture.
 */

/** Deck minus a hair, so two neighbours do not touch. */
export const DOCK_SIZE = 0.9;
/** How high the deck stands on its posts: high enough to read as a quay, low enough to walk. */
export const DOCK_DECK_Y = 0.3;
/** Nothing sticks out higher than this, so a dock never hides the piece behind it. */
export const DOCK_HEIGHT = 0.85;

const PALETTE = {
  post: '#5b4030',
  deck: '#a8834f',
  seam: '#7d5c38',
  wall: '#c3a271',
  roof: '#8c4a37',
  iron: '#4a4640',
  rope: '#d9cdb2',
  crate: '#7b5936',
} as const;

/** Vertex colours must be in the renderer's working space, not sRGB. */
function paint(geometry: THREE.BufferGeometry, hex: string): THREE.BufferGeometry {
  const color = new THREE.Color(hex);
  const count = geometry.getAttribute('position').count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    colors[i * 3] = color.r;
    colors[i * 3 + 1] = color.g;
    colors[i * 3 + 2] = color.b;
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geometry;
}

function box(
  width: number,
  height: number,
  depth: number,
  x: number,
  y: number,
  z: number,
): THREE.BufferGeometry {
  const geometry = new THREE.BoxGeometry(width, height, depth);
  geometry.translate(x, y, z);
  return geometry;
}

/** A piling: a stubby cylinder, rounder at the corners than a bevelled box. */
function piling(x: number, z: number, height: number): THREE.BufferGeometry {
  const geometry = new THREE.CylinderGeometry(0.045, 0.05, height, 8);
  geometry.translate(x, height / 2, z);
  return geometry;
}

export function createDockGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  // --- the wharf ------------------------------------------------------------
  const deckTop = DOCK_DECK_Y + 0.035;
  for (const [x, z] of [
    [0.36, 0.36],
    [-0.36, 0.36],
    [0.36, -0.36],
    [-0.36, -0.36],
  ] as const) {
    parts.push(paint(piling(x, z, DOCK_DECK_Y), PALETTE.post));
  }
  parts.push(paint(box(DOCK_SIZE, 0.07, DOCK_SIZE, 0, DOCK_DECK_Y, 0), PALETTE.deck));
  // Two darker joints across the planking: detail that costs a dozen triangles.
  for (const z of [-0.18, 0.18]) {
    parts.push(paint(box(DOCK_SIZE, 0.012, 0.03, 0, deckTop, z), PALETTE.seam));
  }

  // --- the shed -------------------------------------------------------------
  const shedX = -0.19;
  const shedZ = -0.02;
  const wallHeight = 0.24;
  parts.push(
    paint(box(0.34, wallHeight, 0.3, shedX, deckTop + wallHeight / 2, shedZ), PALETTE.wall),
  );
  // A pitched roof: two slabs leaning into each other, so the ridge reads from above.
  const ridgeY = deckTop + wallHeight + 0.015;
  for (const side of [-1, 1] as const) {
    const slab = box(0.24, 0.03, 0.34, 0, 0, 0);
    slab.rotateZ(side * 0.5);
    slab.translate(shedX + side * 0.06, ridgeY, shedZ);
    parts.push(paint(slab, PALETTE.roof));
  }

  // --- the crane ------------------------------------------------------------
  const craneX = 0.22;
  const craneZ = 0.26;
  const mastTop = deckTop + 0.5;
  parts.push(paint(box(0.06, 0.5, 0.06, craneX, deckTop + 0.25, craneZ), PALETTE.iron));
  // The jib reaches across the deck, from the mast to the edge of the cell.
  parts.push(paint(box(0.42, 0.045, 0.045, craneX + 0.01, mastTop - 0.02, craneZ), PALETTE.post));
  const hookX = craneX + 0.21;
  parts.push(paint(box(0.012, 0.17, 0.012, hookX, mastTop - 0.11, craneZ), PALETTE.rope));
  parts.push(paint(box(0.09, 0.09, 0.09, hookX, mastTop - 0.24, craneZ), PALETTE.crate));

  return mergeGeometries(parts, false);
}
