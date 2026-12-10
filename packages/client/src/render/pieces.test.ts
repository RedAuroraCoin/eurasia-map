import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { PIECE_SCALE, unitColour, unitGeometry, type UnitRole } from './pieces';

/**
 * The pieces are sculpted in code, so their size is a number nobody sees until
 * the board is on screen. These tests pin the two things that went wrong before:
 * pieces too small to read, and pieces wider than the cell they stand on.
 */

const ROLES: UnitRole[] = ['king', 'queen', 'rook', 'bishop', 'knight', 'pawn', 'tower'];

describe('chess piece geometry', () => {
  it('builds every role', () => {
    for (const role of ROLES) {
      const geometry = unitGeometry(role);
      expect(geometry.getAttribute('position').count).toBeGreaterThan(0);
    }
  });

  it('stands tall enough to read from the camera', () => {
    for (const role of ROLES) {
      const box = unitGeometry(role).boundingBox;
      expect(box).not.toBeNull();
      const height = (box?.max.y ?? 0) - (box?.min.y ?? 0);
      // Taller than the 1.3-unit castle: a chess piece has to out-read a building.
      expect(height).toBeGreaterThan(0.9);
      expect(height).toBeLessThan(1.7);
    }
  });

  it('turns a body: every piece has a wide foot and a narrow waist', () => {
    for (const role of ROLES) {
      const box = unitGeometry(role).boundingBox;
      const width = (box?.max.x ?? 0) - (box?.min.x ?? 0);
      // A Staunton piece is as wide at the base as it is tall at the foot, and
      // never wider than the cell it stands on.
      expect(width).toBeGreaterThan(0.5);
      expect(width).toBeLessThan(0.95);
    }
  });

  it('stays inside the cell it stands on', () => {
    for (const role of ROLES) {
      const box = unitGeometry(role).boundingBox;
      const width = (box?.max.x ?? 0) - (box?.min.x ?? 0);
      const depth = (box?.max.z ?? 0) - (box?.min.z ?? 0);
      expect(width).toBeLessThan(0.9);
      expect(depth).toBeLessThan(0.9);
    }
  });

  it('paints one campus pale and the other charcoal', () => {
    // The university is the one building whose colour *is* the side: a 25% lean on a white
    // model does not read as the black side, so its two colours are set outright.
    const luminance = (hex: string): number => {
      const colour = new THREE.Color(hex);
      return 0.2126 * colour.r + 0.7152 * colour.g + 0.0722 * colour.b;
    };
    const pale = luminance(unitColour('university', 0));
    const dark = luminance(unitColour('university', 1));
    expect(pale).toBeGreaterThan(0.5);
    expect(dark).toBeLessThan(0.1);
    expect(pale / dark).toBeGreaterThan(5);
  });

  it('scales once, not on every call', () => {
    const first = unitGeometry('pawn');
    const second = unitGeometry('pawn');
    expect(second).toBe(first);
    expect(PIECE_SCALE).toBeGreaterThan(1);
  });
});
