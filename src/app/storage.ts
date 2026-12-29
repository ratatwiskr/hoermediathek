import type { MediaSourceId } from '../core/types.js';

export const STORAGE_KEY = 'hoermediathek.player.v1';
export const STORAGE_VERSION = 1;

export interface LastItem {
  id: string;
  source: MediaSourceId;
  title: string;
  publicUrl: string;
}

export interface StoredState {
  version: number;
  positions: Record<string, number>;
  speed: number;
  lastItem?: LastItem;
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

const SOURCES: readonly MediaSourceId[] = ['zdf', 'kika', 'mediathekview'];

export function defaultState(): StoredState {
  return { version: STORAGE_VERSION, positions: {}, speed: 1 };
}

function isHttpUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

export function migrateState(raw: unknown): StoredState {
  if (!raw || typeof raw !== 'object') return defaultState();
  const input = raw as Partial<StoredState> & { settings?: { speed?: unknown } };
  const positions: Record<string, number> = {};
  if (input.positions && typeof input.positions === 'object') {
    for (const [key, value] of Object.entries(input.positions)) {
      if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
        positions[key] = Math.floor(value);
      }
    }
  }

  const rawSpeed = input.speed ?? input.settings?.speed;
  const speed =
    typeof rawSpeed === 'number' && Number.isFinite(rawSpeed)
      ? Math.min(1.5, Math.max(0.8, Math.round(rawSpeed * 10) / 10))
      : 1;

  let lastItem: LastItem | undefined;
  const candidate = input.lastItem;
  if (
    candidate &&
    typeof candidate === 'object' &&
    typeof candidate.id === 'string' &&
    candidate.id.length > 0 &&
    typeof candidate.title === 'string' &&
    SOURCES.includes(candidate.source as MediaSourceId) &&
    isHttpUrl(candidate.publicUrl)
  ) {
    lastItem = {
      id: candidate.id,
      source: candidate.source as MediaSourceId,
      title: candidate.title,
      publicUrl: candidate.publicUrl,
    };
  }

  return {
    version: STORAGE_VERSION,
    positions,
    speed,
    ...(lastItem ? { lastItem } : {}),
  };
}

function getDefaultStorage(): StorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
  } catch {
    return null;
  }
  return null;
}

/**
 * Stores only playback positions, speed, and the last public page metadata.
 * Stream URLs are never written to storage.
 */
export class PlayerStore {
  private readonly storage: StorageLike | null;
  private state: StoredState;

  constructor(storage: StorageLike | null = getDefaultStorage()) {
    this.storage = storage;
    this.state = defaultState();
    try {
      const raw = storage?.getItem(STORAGE_KEY);
      if (raw) this.state = migrateState(JSON.parse(raw));
    } catch {
      this.state = defaultState();
    }
  }

  private persist(): void {
    try {
      this.storage?.setItem(STORAGE_KEY, JSON.stringify(this.state));
    } catch {
      // Storage can be full or blocked. Playback still works without it.
    }
  }

  getSpeed(): number {
    return this.state.speed;
  }

  setSpeed(speed: number): void {
    if (!Number.isFinite(speed)) return;
    this.state.speed = Math.min(1.5, Math.max(0.8, Math.round(speed * 10) / 10));
    this.persist();
  }

  getPosition(itemId: string): number | undefined {
    return this.state.positions[itemId];
  }

  setPosition(itemId: string, seconds: number): void {
    if (!itemId || !Number.isFinite(seconds)) return;
    if (seconds < 3) {
      delete this.state.positions[itemId];
    } else {
      this.state.positions[itemId] = Math.floor(seconds);
    }
    this.persist();
  }

  clearPosition(itemId: string): void {
    if (!itemId) return;
    delete this.state.positions[itemId];
    this.persist();
  }

  getLastItem(): LastItem | undefined {
    return this.state.lastItem;
  }

  setLastItem(item: LastItem | null): void {
    if (item && isHttpUrl(item.publicUrl)) {
      this.state.lastItem = { ...item };
    } else {
      delete this.state.lastItem;
    }
    this.persist();
  }
}
