import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, loadSettings, parseSettings, saveSettings } from './settings';
import { SETTINGS_KEY, type StorageLike } from './save';

class MemoryStorage implements StorageLike {
  readonly items = new Map<string, string>();
  getItem(key: string): string | null {
    return this.items.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.items.set(key, value);
  }
  removeItem(key: string): void {
    this.items.delete(key);
  }
}

describe('parseSettings', () => {
  it('returns defaults for anything that is not an object', () => {
    for (const value of [null, undefined, 42, 'x', []]) {
      expect(parseSettings(value)).toEqual(DEFAULT_SETTINGS);
    }
  });

  it('keeps valid fields and replaces invalid ones individually', () => {
    const parsed = parseSettings({ theme: 'dark', quality: 'ultra', size: 999 });
    expect(parsed.theme).toBe('dark');
    expect(parsed.quality).toBe(DEFAULT_SETTINGS.quality);
    expect(parsed.size).toBe(DEFAULT_SETTINGS.size);
  });

  it('ignores the switches the panel no longer has', () => {
    // An old save carries relief, glow, flood, mode, sides, speed and hurricanes.
    // None of them may come back: they are decisions now, not preferences.
    const parsed = parseSettings({
      relief: false,
      glow: false,
      flood: false,
      hurricanes: false,
      mode: 'build',
      sides: 'both',
      speed: 3,
      theme: 'light',
    });
    expect(parsed.theme).toBe('light');
    for (const gone of ['relief', 'glow', 'flood', 'hurricanes', 'mode', 'sides', 'speed']) {
      expect(gone in parsed).toBe(false);
    }
  });

  it('ignores the day/night key an older build wrote', () => {
    const parsed = parseSettings({ dayNight: 'night', theme: 'light' });
    expect(parsed.theme).toBe('light');
    expect('dayNight' in parsed).toBe(false);
  });

  it('accepts every advertised map size', () => {
    for (const size of [300, 500, 800]) {
      expect(parseSettings({ size }).size).toBe(size);
    }
  });

  it('keeps the map when a save from another region names a size it lacks', () => {
    // Europe has no 300-cell board: a Eurasian preference lands on one it does have.
    expect(parseSettings({ region: 'europe', size: 300 }).size).toBe(800);
  });
});

describe('storage', () => {
  it('round-trips through a storage', () => {
    const storage = new MemoryStorage();
    const settings = { ...DEFAULT_SETTINGS, theme: 'light' as const, size: 800 as const };
    saveSettings(storage, settings);
    expect(loadSettings(storage)).toEqual(settings);
  });

  it('falls back to defaults on broken JSON', () => {
    const storage = new MemoryStorage();
    storage.setItem(SETTINGS_KEY, '{{{');
    expect(loadSettings(storage)).toEqual(DEFAULT_SETTINGS);
  });

  it('falls back when the storage throws', () => {
    const hostile: StorageLike = {
      getItem: () => {
        throw new Error('no');
      },
      setItem: () => {
        throw new Error('no');
      },
      removeItem: () => undefined,
    };
    expect(loadSettings(hostile)).toEqual(DEFAULT_SETTINGS);
    expect(() => saveSettings(hostile, DEFAULT_SETTINGS)).not.toThrow();
  });
});
