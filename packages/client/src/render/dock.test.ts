// The dock model is a real file from a CC0 pack, so this test reads it from disk the
// same way the browser fetches it: through the loader, into the unit box the scene uses.
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';
import { DOCK_DECK_FRACTION, DOCK_LENGTH, mergeObject, normalizeDock } from './model';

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
