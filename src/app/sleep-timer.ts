export type SleepStopReason = 'off' | 'elapsed' | 'episode';

export interface SleepVideo {
  volume: number;
  currentTime: number;
  duration: number;
  pause(): void;
}

export interface SleepTimerOptions {
  now?: () => number;
  fadeSeconds?: number;
  tickMs?: number;
  onTick?: () => void;
  onStop?: (reason: SleepStopReason) => void;
}

export class SleepTimer {
  private readonly video: SleepVideo;
  private readonly now: () => number;
  private readonly fadeSeconds: number;
  private readonly tickMs: number;
  private readonly onTick?: () => void;
  private readonly onStop?: (reason: SleepStopReason) => void;
  private ticker: ReturnType<typeof setInterval> | null = null;
  private endsAt: number | null = null;
  private _mode: 'off' | 'timer' | 'episode' = 'off';
  private _activeOption: string | null = null;

  constructor(video: SleepVideo, options: SleepTimerOptions = {}) {
    this.video = video;
    this.now = options.now ?? (() => Date.now());
    this.fadeSeconds = options.fadeSeconds ?? 20;
    this.tickMs = options.tickMs ?? 500;
    this.onTick = options.onTick;
    this.onStop = options.onStop;
  }

  get mode(): 'off' | 'timer' | 'episode' {
    return this._mode;
  }

  /** UI option id: `15`, `30`, `45`, `60`, `episode`, `custom`, or null. */
  get activeOption(): string | null {
    return this._activeOption;
  }

  startMinutes(minutes: number): void {
    this.startSeconds(minutes * 60, String(minutes));
  }

  startSeconds(seconds: number, option: string | null = 'custom'): void {
    if (!Number.isFinite(seconds) || seconds <= 0) return;
    this.cancelTicker();
    this._mode = 'timer';
    this._activeOption = option;
    this.endsAt = this.now() + seconds * 1000;
    this.startTicker();
    this.onTick?.();
  }

  startEpisode(): void {
    this.cancelTicker();
    this._mode = 'episode';
    this._activeOption = 'episode';
    this.endsAt = null;
    this.startTicker();
    this.onTick?.();
  }

  remainingSeconds(): number {
    if (this._mode === 'off') return 0;
    if (this._mode === 'episode') {
      const { duration, currentTime } = this.video;
      if (!Number.isFinite(duration) || duration <= 0) return Infinity;
      return Math.max(0, duration - currentTime);
    }
    if (this.endsAt === null) return 0;
    return Math.max(0, (this.endsAt - this.now()) / 1000);
  }

  tick(): void {
    if (this._mode === 'off') return;
    const remaining = this.remainingSeconds();
    if (remaining <= 0) {
      const reason: SleepStopReason = this._mode === 'timer' ? 'elapsed' : 'episode';
      this.cancelTicker();
      this._mode = 'off';
      this._activeOption = null;
      this.endsAt = null;
      this.video.pause();
      this.video.volume = 1;
      this.onTick?.();
      this.onStop?.(reason);
      return;
    }

    if (Number.isFinite(remaining)) {
      this.video.volume =
        remaining <= this.fadeSeconds ? Math.max(0, remaining / this.fadeSeconds) : 1;
    }
    this.onTick?.();
  }

  /** User turned the timer off. */
  stop(): void {
    const wasActive = this._mode !== 'off';
    this.cancel();
    if (wasActive) this.onStop?.('off');
  }

  /** Silent cleanup when another item is loaded. */
  cancel(): void {
    this.cancelTicker();
    this._mode = 'off';
    this._activeOption = null;
    this.endsAt = null;
    this.video.volume = 1;
    this.onTick?.();
  }

  private startTicker(): void {
    this.ticker = setInterval(() => this.tick(), this.tickMs);
  }

  private cancelTicker(): void {
    if (this.ticker !== null) {
      clearInterval(this.ticker);
      this.ticker = null;
    }
  }
}
