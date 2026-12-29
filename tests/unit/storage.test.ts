import { describe, expect, it } from 'vitest';
import {
  migrateState,
  PlayerStore,
  STORAGE_KEY,
  type StoredState,
} from '../../src/app/storage.js';

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map<string, string>(Object.entries(initial));
  return {
    data,
    getItem(key: string) {
      return data.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      data.set(key, value);
    },
  };
}

describe('state migration', () => {
  it('returns defaults for missing or invalid data', () => {
    expect(migrateState(null)).toEqual({ version: 1, positions: {}, speed: 1 });
    expect(migrateState('bad')).toEqual({ version: 1, positions: {}, speed: 1 });
  });

  it('keeps valid positions, clamps speed and accepts only public HTTP(S) last items', () => {
    const migrated = migrateState({
      version: 0,
      positions: { good: 42.9, bad: -3, text: 'nope' },
      settings: { speed: 9 },
      lastItem: {
        id: 'zdf-1',
        source: 'zdf',
        title: 'Title',
        publicUrl: 'https://www.zdf.de/video/x-100',
      },
    });
    expect(migrated.positions).toEqual({ good: 42 });
    expect(migrated.speed).toBe(1.5);
    expect(migrated.lastItem?.id).toBe('zdf-1');

    const badLast = migrateState({
      lastItem: {
        id: 'x',
        source: 'zdf',
        title: 'Title',
        publicUrl: 'javascript:alert(1)',
      },
    });
    expect(badLast.lastItem).toBeUndefined();
  });
});

describe('player storage', () => {
  it('stores positions, speed and page metadata without stream URLs', () => {
    const storage = memoryStorage();
    const store = new PlayerStore(storage);
    store.setPosition('item-1', 12.8);
    store.setSpeed(1.24);
    store.setLastItem({
      id: 'item-1',
      source: 'zdf',
      title: 'Title',
      publicUrl: 'https://www.zdf.de/video/x-100',
    });

    expect(store.getPosition('item-1')).toBe(12);
    expect(store.getSpeed()).toBe(1.2);
    expect(store.getLastItem()?.publicUrl).toBe('https://www.zdf.de/video/x-100');

    const raw = storage.data.get(STORAGE_KEY) ?? '';
    expect(raw).toContain('item-1');
    expect(raw).not.toContain('.m3u8');

    const restored = new PlayerStore(storage);
    expect(restored.getPosition('item-1')).toBe(12);
    expect(restored.getSpeed()).toBe(1.2);
    expect(restored.getLastItem()?.id).toBe('item-1');
  });

  it('clears positions below three seconds and on request', () => {
    const storage = memoryStorage();
    const store = new PlayerStore(storage);
    store.setPosition('item-1', 30);
    store.setPosition('item-1', 2.5);
    expect(store.getPosition('item-1')).toBeUndefined();

    store.setPosition('item-1', 30);
    store.clearPosition('item-1');
    expect(store.getPosition('item-1')).toBeUndefined();
  });

  it('does not fail when storage throws', () => {
    const broken = {
      getItem() {
        throw new Error('blocked');
      },
      setItem() {
        throw new Error('blocked');
      },
    };
    const store = new PlayerStore(broken);
    expect(() => store.setPosition('x', 40)).not.toThrow();
    // The current session keeps its state in memory even when persistence is blocked.
    expect(store.getPosition('x')).toBe(40);
    expect(store.getSpeed()).toBe(1);
  });

  it('ignores invalid saved JSON', () => {
    const storage = memoryStorage({ [STORAGE_KEY]: '{not json' });
    const store = new PlayerStore(storage);
    const state: StoredState = migrateState(null);
    expect(store.getSpeed()).toBe(state.speed);
    expect(store.getPosition('x')).toBeUndefined();
  });
});
