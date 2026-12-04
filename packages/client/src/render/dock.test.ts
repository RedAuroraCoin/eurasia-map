// The dock model is a real file from a CC0 pack, so this test reads it from disk the
// same way the browser fetches it: through the loader, into the unit box the scene uses.
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';
import {
  DOCK_DECK_FRACTION,
  DOCK_LENGTH,
  SHIP_DRAFT,
  SHIP_LENGTH,
  mergeObject,
  normalizeDock,
  normalizeShip,
} from './model';
import { DOCK_LEAN, DOCK_LIFT, dockPlacement, shipPlacement } from './dock';

/**
 * The Quaternius port (`Port_FirstAge_Level1`), measured: it has to arrive as one
 * geometry with vertex colours and, after the dock fit, still read as a waterfront
 * building rather than as a second tower.
 */

const loadDock = async (): Promise<THREE.BufferGeometry> => {
  const buffer = readFileSync(new URL('../../public/models/dock.glb', import.meta.url));
  const gltf = await new GLTFLoader().parseAsync(
    buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer,
    '',
  );
  const merged = mergeObject(gltf.scene);
  if (!merged) throw new Error('the dock model did not merge');
  return normalizeDock(merged);
};

describe('where a pier stands', () => {
  const height = 1.4;

  it('leans out over the water, with its land end just inside the shore', () => {
    const spot = dockPlacement({ x: 0, z: 0 }, { x: 1, z: 0 }, 0, height);
    // Past the midpoint, towards the water cell.
    expect(spot.x).toBeCloseTo(0.5 + DOCK_LEAN, 5);
    expect(spot.z).toBeCloseTo(0, 5);

    // The far end of the model lands just inside the land cell: touching the bank, not
    // buried in it, and not short of it either.
    const landEnd = spot.x - DOCK_LENGTH / 2;
    expect(landEnd).toBeGreaterThan(-0.25);
    expect(landEnd).toBeLessThan(0.25);
  });

  it('turns its long axis from the land cell towards the water', () => {
    // East: no rotation at all, because the model's long axis is its own +x.
    expect(dockPlacement({ x: 0, z: 0 }, { x: 1, z: 0 }, 0, height).angle).toBeCloseTo(0, 5);
    // South (+z): a quarter turn the other way.
    expect(dockPlacement({ x: 0, z: 0 }, { x: 0, z: 1 }, 0, height).angle).toBeCloseTo(
      -Math.PI / 2,
      5,
    );
    // And the rotation really does send +x along the land -> sea direction.
    const spot = dockPlacement({ x: 2, z: -3 }, { x: 2, z: 4 }, 0, height);
    const dir = { x: Math.cos(spot.angle), z: -Math.sin(spot.angle) };
    expect(dir.x).toBeCloseTo(0, 5);
    expect(dir.z).toBeCloseTo(1, 5);
  });

  it('puts a ship a draft deep, not on top of the sea', () => {
    const height = 1.9;
    const spot = shipPlacement({ x: 0, z: 0 }, { x: 1, z: 0 }, 0.02, height);
    // The base is below the waterline by the draft...
    expect(spot.y).toBeCloseTo(0.02 - height * SHIP_DRAFT, 5);
    // ...and the same line out from the shore as a pier.
    expect(spot.x).toBeCloseTo(0.5 + DOCK_LEAN, 5);
    expect(spot.angle).toBeCloseTo(0, 5);
  });

  it('puts the deck on the waterline, with the pilings under it', () => {
    const spot = dockPlacement({ x: 0, z: 0 }, { x: 1, z: 0 }, 0.02, height);
    const deck = spot.y + height * DOCK_DECK_FRACTION;
    expect(deck).toBeCloseTo(0.02 + DOCK_LIFT, 5);
    expect(spot.y).toBeLessThan(deck);
  });
});

describe('the ship model', () => {
  const load = async (): Promise<THREE.BufferGeometry> => {
    const buffer = readFileSync(new URL('../../public/models/ship.glb', import.meta.url));
    const gltf = await new GLTFLoader().parseAsync(
      buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer,
      '',
    );
    const merged = mergeObject(gltf.scene);
    if (!merged) throw new Error('the ship model did not merge');
    return normalizeShip(merged);
  };

  it('turns its long axis to x, so the pier maths can place it', async () => {
    const ship = await load();
    ship.computeBoundingBox();
    const box = ship.boundingBox as THREE.Box3;
    const width = box.max.x - box.min.x;
    const depth = box.max.z - box.min.z;
    expect(width).toBeCloseTo(SHIP_LENGTH, 2);
    expect(width).toBeGreaterThan(depth);
    expect(box.min.y).toBeCloseTo(0, 3);
  });

  it('is a tall ship: its masts are about as tall as its hull is long', async () => {
    const ship = await load();
    ship.computeBoundingBox();
    const box = ship.boundingBox as THREE.Box3;
    const height = box.max.y - box.min.y;
    // That is the model, not a scaling bug — a galleon's mast is its length.
    expect(height).toBeGreaterThan(SHIP_LENGTH * 0.8);
    expect(height).toBeLessThan(SHIP_LENGTH * 1.1);
    // A little of the hull has to be under the water, or the ship sits on the sea.
    expect(SHIP_DRAFT).toBeGreaterThan(0.05);
    expect(SHIP_DRAFT).toBeLessThan(0.3);
  });
});

describe('the dock model', () => {
  it('merges into one geometry with vertex colours', async () => {
    const geometry = await loadDock();
    expect(geometry.getAttribute('position').count).toBeGreaterThan(100);
    expect(geometry.getAttribute('color')).toBeDefined();
    // No textures anywhere: the whole pipeline is vertex colour.
    expect(geometry.getAttribute('uv')).toBeUndefined();
  });

  it('is fitted by its footprint, and reads as a pier, not as a tower', async () => {
    const dock = await loadDock();
    dock.computeBoundingBox();
    const box = dock.boundingBox as THREE.Box3;
    const width = box.max.x - box.min.x;
    const depth = box.max.z - box.min.z;

    // Two cells: the long axis covers the land half and the water half.
    expect(Math.max(width, depth)).toBeCloseTo(DOCK_LENGTH, 2);
    expect(Math.min(width, depth)).toBeGreaterThan(0.6);
    // The deck sits at the model's deck line, which is what the scene puts on the
    // waterline — so it has to be a real fraction of the height, not the top.
    expect(DOCK_DECK_FRACTION).toBeGreaterThan(0.25);
    expect(DOCK_DECK_FRACTION).toBeLessThan(0.6);
    expect(box.min.y).toBeCloseTo(0, 3);
  });
});
