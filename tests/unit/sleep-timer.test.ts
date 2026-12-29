import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SleepTimer, type SleepStopReason, type SleepVideo } from '../../src/app/sleep-timer.js';

function fakeVideo(overrides: Partial<SleepVideo> = {}): SleepVideo {
  return {
    volume: 1,
    currentTime: 0,
    duration: 100,
    pausedCount: 0,
    pause() {
      this.pausedCount += 1;
      this.paused = true;
    },
    paused: false,
    ...overrides,
  } as SleepVideo & { pausedCount: number; paused: boolean };
}

describe('sleep timer', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('fades during the final 20 seconds and pauses at zero', () => {
    const video = fakeVideo() as SleepVideo & { pausedCount: number };
    let now = 0;
    const stops: SleepStopReason[] = [];
    const timer = new SleepTimer(video, {
      now: () => now,
      onStop: (reason) => stops.push(reason),
    });

    timer.startSeconds(30);
    expect(timer.mode).toBe('timer');
    expect(timer.remainingSeconds()).toBe(30);
    timer.tick();
    expect(video.volume).toBe(1);

    now = 15_000;
    timer.tick();
    expect(video.volume).toBeCloseTo(0.75);
    expect(video.pausedCount).toBe(0);

    now = 29_000;
    timer.tick();
    expect(video.volume).toBeCloseTo(0.05);

    now = 30_000;
    timer.tick();
    expect(video.pausedCount).toBe(1);
    expect(video.volume).toBe(1);
    expect(timer.mode).toBe('off');
    expect(stops).toEqual(['elapsed']);
  });

  it('stops at the end of the episode', () => {
    const video = fakeVideo() as SleepVideo & { pausedCount: number };
    const stops: SleepStopReason[] = [];
    const timer = new SleepTimer(video, { onStop: (reason) => stops.push(reason) });

    timer.startEpisode();
    video.currentTime = 90;
    timer.tick();
    expect(video.volume).toBeCloseTo(0.5);
    expect(video.pausedCount).toBe(0);

    video.currentTime = 100;
    timer.tick();
    expect(video.pausedCount).toBe(1);
    expect(timer.mode).toBe('off');
    expect(stops).toEqual(['episode']);
  });

  it('turns off and restores volume when stopped by the user', () => {
    const video = fakeVideo() as SleepVideo & { pausedCount: number };
    const stops: SleepStopReason[] = [];
    const timer = new SleepTimer(video, { onStop: (reason) => stops.push(reason) });

    timer.startMinutes(15);
    expect(timer.activeOption).toBe('15');
    timer.tick();
    video.volume = 0.2;
    timer.stop();
    expect(timer.mode).toBe('off');
    expect(timer.activeOption).toBeNull();
    expect(video.volume).toBe(1);
    expect(video.pausedCount).toBe(0);
    expect(stops).toEqual(['off']);
  });

  it('cancels silently when an item changes', () => {
    const video = fakeVideo() as SleepVideo & { pausedCount: number };
    const stops: SleepStopReason[] = [];
    const timer = new SleepTimer(video, { onStop: (reason) => stops.push(reason) });

    timer.startMinutes(15);
    timer.cancel();
    expect(timer.mode).toBe('off');
    expect(video.volume).toBe(1);
    expect(stops).toEqual([]);
  });

  it('uses the injected ticker interval', () => {
    const video = fakeVideo() as SleepVideo & { pausedCount: number };
    const timer = new SleepTimer(video, { now: () => 0 });
    timer.startSeconds(1);
    vi.advanceTimersByTime(500);
    expect(timer.mode).toBe('timer');
    timer.cancel();
  });
});
