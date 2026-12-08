import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * A ship, built in code: one hull, two masts, square sails — and two palettes, an ivory
 * ship for one side and a black one for the other.
 *
 * It replaces `models/ship.glb`, a galleon fitted to 0.95 of a cell that read as a toy
 * next to the castles and the rocket base. This one is 1.4 cells long — half again the
 * board footprint, so a fleet is visible from the default camera — with the waterline at
 * y = 0, which means the scene can put it straight on the sea plane without a draft fudge.
 *
 * The sides are not tinted variants of one model: white and black are the entire point of
 * the separation, and a tint towards blue or amber would blur exactly that.
 */

/** Length along +x, in cells. Longer than the cell it stands on, like a real hull. */
export const SHIP_LENGTH = 1.4;
/** Hull beam: narrow enough to read as a ship from above, wide enough to see sails. */
export const SHIP_BEAM = 0.42;
/** Nothing rises higher than this above the waterline. */
export const SHIP_HEIGHT = 0.95;

/** How much of the hull is below the water: the keel is under, the deck is over. */
export const SHIP_DRAFT = 0.09;

export type ShipSide = 0 | 1;

/**
 * Side 0 is ivory: a pale hull, a light deck, cream sails. Side 1 is black: a charcoal
 * hull with near-black sails and pale trim, so it is a silhouette rather than a hole in
 * the water.
 */
const PALETTES = [
  {
    hull: '#efe7d6',
    hullShade: '#cfc5b1',
    gunwale: '#a99e88',
    deck: '#d6c9ad',
    mast: '#8c7350',
    sail: '#fbf6ea',
    sailShade: '#e2d9c6',
    trim: '#3c3f45',
    pennant: '#b8452f',
  },
  {
    hull: '#22252a',
    hullShade: '#15171b',
    gunwale: '#3d424a',
    deck: '#33373d',
    mast: '#4a4038',
    sail: '#111317',
    sailShade: '#1c1f24',
    trim: '#9aa2ad',
    pennant: '#d8d2c4',
  },
] as const;

const SEGMENTS = 10;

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

/** A tapered solid along +x: the bow. Four sides, so it reads as a stem, not a cone. */
function wedge(length: number, radius: number, x: number, y: number): THREE.BufferGeometry {
  const geometry = new THREE.CylinderGeometry(radius, 0.0001, length, 4);
  geometry.rotateZ(-Math.PI / 2);
  geometry.translate(x + length / 2, y, 0);
  return geometry;
}

function mast(x: number, height: number): THREE.BufferGeometry {
  const geometry = new THREE.CylinderGeometry(0.018, 0.024, height, SEGMENTS);
  geometry.translate(x, height / 2, 0);
  return geometry;
}

/**
 * A square sail on its yard: a thin sheet across the hull (z), a spar on top, and a slight
 * belly so it is not a flat card. `x` is the mast it hangs from.
 */
function sail(
  x: number,
  top: number,
  height: number,
  width: number,
  colour: string,
  yard: string,
): THREE.BufferGeometry[] {
  const sheet = box(0.012, height, width, x + 0.02, top - height / 2, 0);
  const spar = new THREE.CylinderGeometry(0.012, 0.012, width + 0.06, 6);
  spar.rotateX(Math.PI / 2);
  spar.translate(x + 0.02, top, 0);
  return [paint(sheet, colour), paint(spar, yard)];
}

export function createShipGeometry(side: ShipSide): THREE.BufferGeometry {
  const palette = PALETTES[side === 1 ? 1 : 0];
  const parts: THREE.BufferGeometry[] = [];

  const half = SHIP_LENGTH / 2;

  // --- the hull -------------------------------------------------------------
  // A keel under the waterline, a body above it, and a gunwale that flares wider than the
  // body: nothing says "hull" from above faster than a rim that overhangs the deck.
  parts.push(paint(box(1.0, 0.06, 0.1, -0.05, -SHIP_DRAFT, 0), palette.hullShade));
  parts.push(paint(box(1.0, 0.18, SHIP_BEAM, -0.05, 0.09, 0), palette.hull));
  parts.push(paint(box(0.94, 0.06, SHIP_BEAM + 0.06, -0.05, 0.2, 0), palette.gunwale));
  parts.push(paint(box(0.9, 0.02, SHIP_BEAM - 0.06, -0.05, 0.23, 0), palette.deck));

  // Bow and stern: the bow tapers to a stem, the stern is cut square but narrows.
  parts.push(paint(wedge(0.3, SHIP_BEAM / 2 - 0.01, 0.45, 0.09), palette.hull));
  parts.push(paint(box(0.12, 0.2, SHIP_BEAM - 0.06, -0.6, 0.11, 0), palette.hullShade));
  // A small aftercastle: the one asymmetry that says which end is the front.
  parts.push(paint(box(0.2, 0.12, SHIP_BEAM - 0.1, -0.46, 0.3, 0), palette.hull));
  parts.push(paint(box(0.24, 0.03, SHIP_BEAM - 0.06, -0.46, 0.37, 0), palette.deck));

  // A pale strake along the waterline keeps a black hull from melting into the sea.
  for (const z of [1, -1] as const) {
    parts.push(paint(box(0.96, 0.035, 0.02, -0.05, 0.02, (z * SHIP_BEAM) / 2), palette.trim));
  }

  // --- masts and sails ------------------------------------------------------
  const foreMast = 0.16;
  const mainMast = -0.24;
  const foreTop = 0.62;
  const mainTop = SHIP_HEIGHT - 0.06;

  parts.push(paint(mast(foreMast, foreTop), palette.mast));
  parts.push(paint(mast(mainMast, mainTop), palette.mast));
  parts.push(...sail(foreMast, foreTop - 0.02, 0.26, 0.4, palette.sail, palette.mast));
  parts.push(
    ...sail(mainMast, mainTop - 0.02, 0.32, 0.46, palette.sail, palette.mast),
    ...sail(mainMast, mainTop - 0.36, 0.22, 0.34, palette.sailShade, palette.mast),
  );

  // The bowsprit leans out over the water, forward of the stem.
  const sprit = box(0.4, 0.03, 0.03, 0, 0, 0);
  sprit.rotateZ(0.22);
  sprit.translate(half - 0.06, 0.28, 0);
  parts.push(paint(sprit, palette.mast));

  // A pennant at the masthead: the cheapest way to show the wind is not from the side.
  const pennant = box(0.1, 0.05, 0.012, 0, 0, 0);
  pennant.translate(mainMast + 0.05, mainTop - 0.01, 0);
  parts.push(paint(pennant, palette.pennant));

  const merged = mergeGeometries(parts, false);
  // The bowsprit overshoots the hull, so the assembled ship is measured and fitted to the
  // length the rest of the code promises — centred on its cell, with the waterline at 0.
  merged.computeBoundingBox();
  const bounds = merged.boundingBox;
  if (!bounds) return merged;
  const centreX = (bounds.min.x + bounds.max.x) / 2;
  const centreZ = (bounds.min.z + bounds.max.z) / 2;
  merged.translate(-centreX, 0, -centreZ);
  const length = bounds.max.x - bounds.min.x;
  const fit = length > 1e-6 ? SHIP_LENGTH / length : 1;
  merged.scale(fit, fit, fit);
  merged.computeBoundingBox();
  return merged;
}
