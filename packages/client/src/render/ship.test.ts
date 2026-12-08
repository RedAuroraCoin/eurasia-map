import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { SHIP_HEIGHT, SHIP_LENGTH, createShipGeometry } from './ship';
import { unitGeometry } from './pieces';

/**
 * A ship is geometry, so it can be measured without a GPU: how long it is, where its
 * waterline sits, and — the point of the last change — that the two sides are white and
 * black rather than one hull tinted twice.
 */

const ivory = createShipGeometry(0);
const black = createShipGeometry(1);

const extentOf = (geometry: THREE.BufferGeometry): THREE.Vector3 => {
  geometry.computeBoundingBox();
  const size = new THREE.Vector3();
  (geometry.boundingBox as THREE.Box3).getSize(size);
  return size;
};

const boundsOf = (geometry: THREE.BufferGeometry): THREE.Box3 => {
  geometry.computeBoundingBox();
  return geometry.boundingBox as THREE.Box3;
};

/** Mean linear luminance of a geometry's vertex colours. */
const luminance = (geometry: THREE.BufferGeometry): number => {
  const colour = geometry.getAttribute('color');
  let sum = 0;
  for (let i = 0; i < colour.count; i++) {
    sum += 0.2126 * colour.getX(i) + 0.7152 * colour.getY(i) + 0.0722 * colour.getZ(i);
  }
  return sum / colour.count;
};

describe.each([
  [0, ivory],
  [1, black],
] as const)('ship (side %i)', (_side, geometry) => {
  it('is longer than the cell it stands on', () => {
    const size = extentOf(geometry);
    // 1.4 cells: bigger than the 0.95-cell galleon it replaces, so a fleet reads at range.
    expect(size.x).toBeCloseTo(SHIP_LENGTH, 2);
    expect(size.x).toBeGreaterThan(1.2);
    // Beam stays inside a cell and a bit, so two hulls side by side do not merge.
    expect(size.z).toBeLessThan(0.7);
  });

  it('floats: the keel is under the waterline, the deck over it', () => {
    const bounds = boundsOf(geometry);
    expect(bounds.min.y).toBeLessThan(0);
    expect(bounds.min.y).toBeGreaterThan(-0.2);
    expect(bounds.max.y).toBeLessThanOrEqual(SHIP_HEIGHT + 0.001);
    // A hull that is mostly under water would be a submarine.
    expect(bounds.max.y).toBeGreaterThan(0.6);
  });

  it('is a ship and not a slab: masts rise above the hull', () => {
    const position = geometry.getAttribute('position');
    let high = 0;
    for (let i = 0; i < position.count; i++) if (position.getY(i) > 0.5) high++;
    // Masts and sails, not just the gunwale at 0.2.
    expect(high).toBeGreaterThan(20);
  });

  it('stays a couple of hundred triangles', () => {
    const position = geometry.getAttribute('position');
    const triangles = (geometry.index ? geometry.index.count : position.count) / 3;
    expect(triangles).toBeGreaterThan(30);
    expect(triangles).toBeLessThan(600);
  });
});

describe('the two sides', () => {
  it('are white and black, not tinted twice', () => {
    // Linear luminance: an ivory hull with pale sails averages 0.40, a black one 0.09.
    // The gap is the whole point — at cell scale the fleets must separate by brightness,
    // not by a hue nobody can name from the default camera.
    const pale = luminance(ivory);
    const dark = luminance(black);
    expect(pale).toBeGreaterThan(0.3);
    expect(dark).toBeLessThan(0.15);
    expect(pale / dark).toBeGreaterThan(3);
  });

  it('both keep their own colours on the vertex attribute', () => {
    for (const geometry of [ivory, black]) {
      expect(geometry.getAttribute('color')).toBeDefined();
      expect(geometry.getAttribute('color').count).toBe(geometry.getAttribute('position').count);
    }
  });

  it('survive the piece scale the scene applies', () => {
    for (const side of [0, 1] as const) {
      const drawn = unitGeometry('ship', side);
      const size = extentOf(drawn);
      // Authored in cells, so after PIECE_SCALE it must still be about 1.4 cells long.
      expect(size.x).toBeCloseTo(SHIP_LENGTH, 1);
      expect(size.x).toBeLessThan(1.6);
    }
  });
});
