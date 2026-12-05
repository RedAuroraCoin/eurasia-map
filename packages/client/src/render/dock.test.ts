import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { DOCK_DECK_Y, DOCK_HEIGHT, DOCK_SIZE, createDockGeometry } from './dock';
import { unitGeometry } from './pieces';

/**
 * The dock is geometry, so it can be measured without a GPU: it fits one cell, it stands
 * on the ground, it is a harbour and not a slab, and it costs almost nothing.
 */

const dock = createDockGeometry();
const position = dock.getAttribute('position');
dock.computeBoundingBox();
const bounds = dock.boundingBox as THREE.Box3;
const extent = new THREE.Vector3();
bounds.getSize(extent);

describe('procedural dock', () => {
  it('fits in one cell', () => {
    // A cell is 1 x 1; the deck is a hair narrower so two neighbours do not touch.
    expect(extent.x).toBeLessThanOrEqual(1);
    expect(extent.z).toBeLessThanOrEqual(1);
    expect(extent.x).toBeGreaterThanOrEqual(DOCK_SIZE - 0.02);
    expect(extent.z).toBeGreaterThanOrEqual(DOCK_SIZE - 0.02);
  });

  it('stands on the ground, not through it', () => {
    expect(bounds.min.y).toBeGreaterThanOrEqual(-0.001);
    expect(bounds.min.y).toBeLessThan(0.02);
  });

  it('is a low building, not a monument', () => {
    // Taller than a pawn's plinth so it reads as a structure, well under a tower so it
    // never hides the piece standing behind it.
    expect(bounds.max.y).toBeGreaterThan(0.6);
    expect(bounds.max.y).toBeLessThanOrEqual(DOCK_HEIGHT + 0.001);
  });

  it('has a deck standing clear of the ground', () => {
    // Vertices at deck height: the wharf is up on posts rather than a box on the sand.
    const deckTop = DOCK_DECK_Y + 0.035;
    let atDeck = 0;
    for (let i = 0; i < position.count; i++) {
      if (Math.abs(position.getY(i) - deckTop) < 0.01) atDeck++;
    }
    expect(atDeck).toBeGreaterThan(4);
  });

  it('carries its own timber colours', () => {
    const colour = dock.getAttribute('color');
    expect(colour).toBeDefined();
    expect(colour?.count).toBe(position.count);
    // More than one colour: deck, posts, walls, roof and crane are not one flat material.
    const seen = new Set<string>();
    for (let i = 0; i < colour!.count; i += 7) {
      seen.add(
        `${colour!.getX(i).toFixed(2)}/${colour!.getY(i).toFixed(2)}/${colour!.getZ(i).toFixed(2)}`,
      );
    }
    expect(seen.size).toBeGreaterThan(3);
  });

  it('survives the piece scale the scene applies', () => {
    // The scene draws `unitGeometry('dock')`, not `createDockGeometry()`: every piece is
    // built in piece units and scaled by PIECE_SCALE once. Measured raw, the harbour
    // looked fine and still covered a 2x2 block of the board.
    const drawn = unitGeometry('dock');
    drawn.computeBoundingBox();
    const box = drawn.boundingBox as THREE.Box3;
    const drawnSize = new THREE.Vector3();
    box.getSize(drawnSize);
    expect(drawnSize.x).toBeLessThanOrEqual(1);
    expect(drawnSize.z).toBeLessThanOrEqual(1);
    expect(drawnSize.x).toBeGreaterThan(0.5);
    expect(drawnSize.z).toBeGreaterThan(0.5);
    expect(box.max.y).toBeLessThanOrEqual(DOCK_HEIGHT + 0.001);
  });

  it('is a placeholder, not a port: a few hundred triangles', () => {
    const triangles = (dock.index ? dock.index.count : position.count) / 3;
    expect(triangles).toBeGreaterThan(20);
    expect(triangles).toBeLessThan(600);
  });
});
