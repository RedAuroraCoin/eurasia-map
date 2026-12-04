import { ALL_MAP_SIZES, REGIONS, sizeFor, type MapSize, type RegionId } from '@eurasia/shared';
import { SETTINGS_KEY, type StorageLike } from './save';

export type Theme = 'auto' | 'light' | 'dark';
export type Quality = 'auto' | 'high' | 'low';

/**
 * Only what a player can still choose.
 *
 * Everything else is a decision now: the game is chess, the relief is raised, both sides
 * are drawn, the glow is on and the sea rises. A switch that can only be left alone is
 * not a setting — it is one more thing to explain and one more way to break a screenshot.
 */
export interface Settings {
  readonly theme: Theme;
  readonly quality: Quality;
  /**
   * Which part of the world. Both regions are built by the same pipeline at the
   * same land counts, so switching one for the other is a display choice plus a
   * separate save, not a different game.
   */
  readonly region: RegionId;
  readonly size: MapSize;
}

export const DEFAULT_SETTINGS: Settings = {
  region: 'eurasia',
  theme: 'auto',
  quality: 'auto',
  size: 500,
};

const pick = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T =>
  typeof value === 'string' && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : fallback;

/**
 * Every field is validated independently, so one corrupt entry costs one setting rather
 * than the whole panel. Fields that no longer exist — relief, glow, flood, mode, sides,
 * speed, hurricanes — are ignored: an old save keeps its map and its theme.
 */
export function parseSettings(raw: unknown): Settings {
  if (typeof raw !== 'object' || raw === null) return DEFAULT_SETTINGS;
  const source = raw as Record<string, unknown>;

  const size = Number(source.size);
  const region = pick<RegionId>(source.region, REGIONS, DEFAULT_SETTINGS.region);

  return {
    theme: pick<Theme>(source.theme, ['auto', 'light', 'dark'], DEFAULT_SETTINGS.theme),
    quality: pick<Quality>(source.quality, ['auto', 'high', 'low'], DEFAULT_SETTINGS.quality),
    region,
    // A size has to exist on the chosen map: Europe has no 300-cell board, so a
    // preference carried over from Eurasia lands on the nearest one it does have.
    size:
      source.size === undefined
        ? sizeFor(region, DEFAULT_SETTINGS.size)
        : sizeFor(
            region,
            (ALL_MAP_SIZES as readonly number[]).includes(size)
              ? (size as MapSize)
              : DEFAULT_SETTINGS.size,
          ),
  };
}

export function loadSettings(storage: StorageLike): Settings {
  try {
    const text = storage.getItem(SETTINGS_KEY);
    if (!text) return DEFAULT_SETTINGS;
    return parseSettings(JSON.parse(text));
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(storage: StorageLike, settings: Settings): void {
  try {
    storage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // not worth interrupting the game over
  }
}

/** The settings with the size clamped to one the region actually builds. */
export const withRegion = (settings: Settings, region: RegionId): Settings => ({
  ...settings,
  region,
  size: sizeFor(region, settings.size),
});
