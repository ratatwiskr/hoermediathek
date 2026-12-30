import './styles.css';
import { AD_EVIDENCE_TEXT } from './core/ad-status.js';
import type {
  AdEvidence,
  AdSelection,
  AudioTrack,
  MediaItem,
  PlaybackPlan,
} from './core/types.js';
import {
  resolveMvwItem,
  resolvePastedUrl,
  resolveRestoredItem,
  searchMediathekView,
  type AdapterDeps,
} from './app/adapters.js';
import { AppError, userMessage } from './app/errors.js';
import { createMediaSession } from './app/media-session.js';
import { StreamPlayer } from './app/playback.js';
import { SleepTimer, type SleepStopReason } from './app/sleep-timer.js';
import { PlayerStore } from './app/storage.js';

type View = 'search' | 'player';

interface Message {
  kind: 'status' | 'alert';
  text: string;
}

interface SearchResultView {
  item: MediaItem;
}

function byId<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing element #${id}`);
  return element as T;
}

const searchView = byId<HTMLElement>('view-search');
const playerView = byId<HTMLElement>('view-player');
const searchForm = byId<HTMLFormElement>('search-form');
const searchInput = byId<HTMLInputElement>('search-input');
const searchButton = byId<HTMLButtonElement>('search-button');
const searchMessage = byId<HTMLParagraphElement>('search-message');
const searchResults = byId<HTMLUListElement>('search-results');

const backToSearch = byId<HTMLButtonElement>('back-to-search');
const playerTitle = byId<HTMLHeadingElement>('player-title');
const audioType = byId<HTMLParagraphElement>('audio-type');
const playerMessage = byId<HTMLParagraphElement>('player-message');
const video = byId<HTMLVideoElement>('media');
const timeCurrent = byId<HTMLSpanElement>('time-current');
const timeDuration = byId<HTMLSpanElement>('time-duration');
const seek = byId<HTMLInputElement>('seek');
const playToggle = byId<HTMLButtonElement>('play-toggle');
const skipBack = byId<HTMLButtonElement>('skip-back');
const skipForward = byId<HTMLButtonElement>('skip-forward');
const sleepStatus = byId<HTMLParagraphElement>('sleep-status');
const sleepButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-sleep]'));
const progressStatus = byId<HTMLParagraphElement>('player-progress-status');
const liveRegion = byId<HTMLDivElement>('live-region');

const store = new PlayerStore();
let view: View = 'search';
let currentPlan: PlaybackPlan | null = null;
let currentTracks: AudioTrack[] = [];
let currentSelection: AdSelection | null = null;
let currentActiveIndex: number | null = null;
let currentSearchResults: SearchResultView[] = [];
let searchMessageState: Message | null = null;
let playerMessageState: string | null = null;
const resultMessages = new Map<number, Message>();
let busy = false;
let operationId = 0;
let activeController: AbortController | null = null;
let adapterTimeoutMs = 10_000;
let resumeAppliedForLoad = false;
let lastPositionSave = 0;
let isSeeking = false;
let pendingAutoplay = false;

function announce(message: string): void {
  liveRegion.textContent = '';
  liveRegion.textContent = message;
}

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${minutes}:${String(secs).padStart(2, '0')}`;
}

function applyMessage(element: HTMLElement, message: Message | null): void {
  if (!message) {
    element.textContent = '';
    element.hidden = true;
    element.setAttribute('role', 'status');
    element.classList.remove('error');
    return;
  }
  element.textContent = message.text;
  element.hidden = false;
  element.setAttribute('role', message.kind === 'alert' ? 'alert' : 'status');
  element.classList.toggle('error', message.kind === 'alert');
}

function setSearchMessage(message: Message | null): void {
  searchMessageState = message;
  applyMessage(searchMessage, searchMessageState);
}

function setPlayerMessage(text: string | null): void {
  playerMessageState = text;
  applyMessage(playerMessage, playerMessageState ? { kind: 'alert', text: playerMessageState } : null);
}

function setResultMessage(index: number, message: Message | null): void {
  if (message) resultMessages.set(index, message);
  else resultMessages.delete(index);
  const item = searchResults.querySelector<HTMLLIElement>(
    `li[data-result-index="${index}"]`,
  );
  const element = item?.querySelector<HTMLParagraphElement>('.result-message');
  if (element) applyMessage(element, resultMessages.get(index) ?? null);
}

function setBusy(value: boolean): void {
  busy = value;
  searchButton.disabled = value;
  searchResults.querySelectorAll<HTMLButtonElement>('button.result-row').forEach((button) => {
    button.disabled = value;
  });
}

function setView(next: View, { focus = true }: { focus?: boolean } = {}): void {
  view = next;
  searchView.hidden = next !== 'search';
  playerView.hidden = next !== 'player';
  if (focus) {
    if (next === 'search') searchInput.focus();
    else playerTitle.focus();
  }
}

function sleepVideo() {
  return {
    get volume() {
      return video.volume;
    },
    set volume(value: number) {
      video.volume = value;
    },
    get currentTime() {
      return video.currentTime;
    },
    get duration() {
      return video.duration;
    },
    pause() {
      video.pause();
    },
  };
}

const sleepTimer = new SleepTimer(sleepVideo(), {
  onTick: () => renderSleepUi(),
  onStop: (reason) => handleSleepStop(reason),
});

const player = new StreamPlayer(video, {
  onTracks: (tracks, selection, activeIndex) => handleTracks(tracks, selection, activeIndex),
  onError: () => handlePlaybackError(),
  onReady: () => handlePlayerReady(),
});

const mediaSession = createMediaSession({
  onPlay: () => playVideo(),
  onPause: () => video.pause(),
  onSkip: (delta) => skipBy(delta),
  onSeek: (seconds) => seekTo(seconds),
  onPrevious: () => announce('Es gibt keinen vorherigen Titel.'),
  onNext: () => announce('Es gibt keinen nächsten Titel.'),
});

function beginOperation(): { id: number; deps: AdapterDeps } {
  activeController?.abort();
  const controller = new AbortController();
  activeController = controller;
  operationId += 1;
  return {
    id: operationId,
    deps: {
      fetchImpl: globalThis.fetch.bind(globalThis),
      timeoutMs: adapterTimeoutMs,
      signal: controller.signal,
    },
  };
}

function isCurrentOperation(id: number): boolean {
  return id === operationId;
}

function renderSearchResults(): void {
  searchResults.replaceChildren();
  for (const [index, result] of currentSearchResults.entries()) {
    const item = result.item;
    const title = item.title || 'Ohne Titel';

    const li = document.createElement('li');
    li.className = 'result-item';
    li.dataset.resultIndex = String(index);

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'result-row';
    button.dataset.action = 'play-result';
    button.dataset.index = String(index);
    button.disabled = busy;

    const titleSpan = document.createElement('span');
    titleSpan.className = 'result-title';
    titleSpan.textContent = title;
    button.append(titleSpan);

    const metaParts: string[] = [];
    if (item.series) metaParts.push(item.series);
    if (item.durationSeconds) metaParts.push(formatTime(item.durationSeconds));
    if (metaParts.length > 0) {
      const meta = document.createElement('span');
      meta.className = 'result-meta';
      meta.textContent = metaParts.join(' · ');
      button.append(meta);
    }

    const message = document.createElement('p');
    message.className = 'result-message message';
    applyMessage(message, resultMessages.get(index) ?? null);

    li.append(button, message);
    searchResults.append(li);
  }
}

function describeAudioType(): string {
  const plan = currentPlan;
  if (!plan) return '';

  if (plan.kind === 'hls') {
    const selection = currentSelection;
    if (!selection) return 'Audio wird geprüft …';

    if (selection.status === 'ad-selected') {
      const name = selection.selectedName || 'Audiodeskription';
      return `AD-Track: ${name} (Quelle: ${AD_EVIDENCE_TEXT[selection.adEvidence]})`;
    }

    if (selection.status === 'standard-fallback') {
      if (selection.adAvailable) return 'Normalton (AD-Track verfügbar)';
      return 'Normalton – kein AD-Track in diesem Stream';
    }

    return 'Audio-Trackliste nicht verfügbar – AD nicht bestätigt';
  }

  if (plan.kind === 'progressive') {
    if (plan.adEvidence !== 'none') {
      return `AD-Audio (Quelle: ${AD_EVIDENCE_TEXT[plan.adEvidence]}) – keine separate Trackliste`;
    }
    return 'AD nicht bestätigt – dieser Stream hat keine Trackliste';
  }

  return '';
}

function renderAudioType(): void {
  audioType.textContent = describeAudioType();
  audioType.dataset.status =
    currentPlan?.kind === 'hls'
      ? currentSelection?.status ?? 'loading'
      : currentPlan?.kind === 'progressive'
        ? 'progressive'
        : '';
}

function renderPlayerMetadata(): void {
  const plan = currentPlan;
  if (!plan) {
    mediaSession.updateMetadata(null);
    return;
  }
  playerTitle.textContent = plan.mediaItem.title || 'Ohne Titel';
  mediaSession.updateMetadata(plan.mediaItem);
}

function renderSleepUi(): void {
  const mode = sleepTimer.mode;
  let text = 'Kein Timer aktiv.';
  if (mode === 'timer') {
    const remaining = sleepTimer.remainingSeconds();
    text = `Schlaf-Timer: noch ${Number.isFinite(remaining) ? formatTime(Math.ceil(remaining)) : '…'}.`;
  } else if (mode === 'episode') {
    const remaining = sleepTimer.remainingSeconds();
    text = Number.isFinite(remaining)
      ? `Schlaf-Timer: stoppt am Ende (noch ${formatTime(Math.ceil(remaining))}).`
      : 'Schlaf-Timer: stoppt am Ende der Sendung.';
  }
  sleepStatus.textContent = text;

  for (const button of sleepButtons) {
    const option = button.dataset.sleep;
    const active = option === 'off' ? mode === 'off' : sleepTimer.activeOption === option;
    button.setAttribute('aria-pressed', String(active));
  }
}

function updatePlayPauseUi(): void {
  const paused = video.paused || video.ended;
  playToggle.textContent = paused ? '▶' : '⏸';
  playToggle.setAttribute('aria-label', paused ? 'Abspielen' : 'Pause');
}

function updateProgressUi(): void {
  timeCurrent.textContent = formatTime(video.currentTime);
  const hasDuration = Number.isFinite(video.duration) && video.duration > 0;
  timeDuration.textContent = hasDuration ? formatTime(video.duration) : '–';

  if (!isSeeking) {
    const duration = hasDuration ? video.duration : 0;
    seek.max = String(Math.max(1, Math.floor(duration)));
    seek.value = String(Math.min(Math.max(0, Math.floor(video.currentTime)), Number(seek.max)));
  }
  seek.disabled = !currentPlan || !hasDuration;
}

function handleTracks(
  tracks: AudioTrack[],
  selection: AdSelection | null,
  activeIndex: number | null,
): void {
  currentTracks = tracks;
  currentSelection = selection;
  currentActiveIndex = activeIndex;
  renderAudioType();
}

function handlePlayerReady(): void {
  if (!pendingAutoplay) return;
  attemptAutoplay();
}

function handlePlaybackError(): void {
  setPlayerMessage('Der Stream geht gerade nicht. Bitte nochmal versuchen.');
}

function handleSleepStop(reason: SleepStopReason): void {
  renderSleepUi();
  updatePlayPauseUi();
  if (reason === 'elapsed') {
    progressStatus.textContent = 'Der Schlaf-Timer hat die Wiedergabe beendet.';
    announce('Der Schlaf-Timer hat die Wiedergabe beendet.');
  } else if (reason === 'episode') {
    progressStatus.textContent = 'Der Schlaf-Timer hat am Ende der Sendung gestoppt.';
    announce('Der Schlaf-Timer hat am Ende der Sendung gestoppt.');
  } else {
    announce('Schlaf-Timer aus.');
  }
}

function savePositionNow(): void {
  const plan = currentPlan;
  if (!plan) return;
  const itemId = plan.mediaItem.id;
  const position = video.currentTime;
  if (!Number.isFinite(position)) return;
  const ended = Number.isFinite(video.duration) && position >= video.duration - 1;
  if (position < 3 || ended) {
    store.clearPosition(itemId);
  } else {
    store.setPosition(itemId, position);
  }
}

function applyStoredPosition(): void {
  if (resumeAppliedForLoad || !currentPlan) return;
  resumeAppliedForLoad = true;
  const saved = store.getPosition(currentPlan.mediaItem.id);
  if (
    saved === undefined ||
    saved < 5 ||
    !Number.isFinite(video.duration) ||
    saved >= video.duration - 5
  ) {
    return;
  }
  try {
    video.currentTime = saved;
    progressStatus.textContent = `Fortgesetzt bei ${formatTime(saved)}.`;
    announce(progressStatus.textContent);
  } catch {
    // If the browser cannot seek yet, playback starts at the beginning.
  }
}

function seekTo(seconds: number): void {
  if (!currentPlan) return;
  const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : null;
  const max = duration ?? 1_000_000_000;
  const target = Math.min(max, Math.max(0, seconds));
  if (!Number.isFinite(target)) return;
  try {
    video.currentTime = target;
  } catch {
    return;
  }
  if (target < 3) store.clearPosition(currentPlan.mediaItem.id);
  else if (duration === null || target < duration - 1) {
    store.setPosition(currentPlan.mediaItem.id, target);
  }
  updateProgressUi();
  mediaSession.updatePosition(video);
}

function skipBy(deltaSeconds: number): void {
  if (!currentPlan) return;
  seekTo(video.currentTime + deltaSeconds);
}

function requestPlay(): void {
  const result = video.play();
  if (!result) return;
  void result.catch((error: unknown) => {
    const name = (error as { name?: string } | null)?.name;
    if (name === 'AbortError') return;
    if (name === 'NotAllowedError') {
      setPlayerMessage(
        'Der Browser hat das Abspielen noch nicht erlaubt. Tippe auf den großen Abspielen-Knopf.',
      );
      playToggle.focus();
      return;
    }
    setPlayerMessage('Das Abspielen geht gerade nicht. Bitte nochmal versuchen.');
  });
}

function attemptAutoplay(): void {
  if (!pendingAutoplay || !currentPlan) return;
  pendingAutoplay = false;
  if (!currentPlan.streamUrl || player.mode === 'none') return;
  requestPlay();
}

function playVideo(): void {
  if (!currentPlan) {
    announce('Kein Titel geladen.');
    return;
  }
  if (!currentPlan.streamUrl || player.mode === 'none') {
    setPlayerMessage('Das geht gerade nicht. Bitte nochmal versuchen.');
    return;
  }
  setPlayerMessage(null);
  requestPlay();
}

function togglePlay(): void {
  if (video.paused || video.ended) playVideo();
  else video.pause();
}

function openPlan(
  plan: PlaybackPlan,
  {
    focus = true,
    switchView = true,
    autoplay = false,
  }: { focus?: boolean; switchView?: boolean; autoplay?: boolean } = {},
): void {
  setPlayerMessage(null);
  sleepTimer.cancel();
  currentPlan = plan;
  currentTracks = [];
  currentSelection = null;
  currentActiveIndex = null;
  resumeAppliedForLoad = false;
  lastPositionSave = 0;
  pendingAutoplay = autoplay;
  progressStatus.textContent = '';

  if (switchView) setView('player', { focus });
  renderPlayerMetadata();
  renderAudioType();
  updateProgressUi();
  updatePlayPauseUi();
  renderSleepUi();

  player.load(plan);
  const rate = store.getSpeed();
  video.defaultPlaybackRate = rate;
  video.playbackRate = rate;

  const item = plan.mediaItem;
  if (item.publicUrl && /^https?:\/\//i.test(item.publicUrl)) {
    store.setLastItem({
      id: item.id,
      source: item.source,
      title: item.title,
      publicUrl: item.publicUrl,
    });
  } else {
    store.setLastItem(null);
  }
}

async function runSearch(): Promise<void> {
  if (busy) return;
  setSearchMessage(null);
  resultMessages.clear();
  currentSearchResults = [];
  renderSearchResults();

  const { id, deps } = beginOperation();
  setBusy(true);
  setSearchMessage({ kind: 'status', text: 'Suche läuft …' });

  try {
    const items = await searchMediathekView(searchInput.value, { deps });
    if (!isCurrentOperation(id)) return;
    currentSearchResults = items.map((item) => ({ item }));
    renderSearchResults();
    setSearchMessage(
      items.length ? null : { kind: 'status', text: 'Nichts gefunden. Versuch es mit einem anderen Wort.' },
    );
  } catch (error) {
    if (!isCurrentOperation(id)) return;
    if (error instanceof AppError && error.code === 'ABORT') return;
    currentSearchResults = [];
    resultMessages.clear();
    renderSearchResults();
    setSearchMessage({ kind: 'alert', text: userMessage(error) });
  } finally {
    if (isCurrentOperation(id)) setBusy(false);
  }
}

async function openSearchResult(index: number): Promise<void> {
  if (busy) return;
  const result = currentSearchResults[index];
  if (!result) return;
  setSearchMessage(null);
  setResultMessage(index, { kind: 'status', text: 'Wird geladen …' });

  const { id, deps } = beginOperation();
  setBusy(true);
  try {
    const plan = await resolveMvwItem(result.item, deps);
    if (!isCurrentOperation(id)) return;
    setResultMessage(index, null);
    openPlan(plan, { focus: true, switchView: true, autoplay: true });
  } catch (error) {
    if (!isCurrentOperation(id)) return;
    if (error instanceof AppError && error.code === 'ABORT') return;
    setResultMessage(index, { kind: 'alert', text: userMessage(error) });
  } finally {
    if (isCurrentOperation(id)) setBusy(false);
  }
}

async function restoreLastItem(): Promise<void> {
  const last = store.getLastItem();
  if (!last) return;
  const { id, deps } = beginOperation();
  try {
    const plan = await resolveRestoredItem(last, deps);
    if (!isCurrentOperation(id)) return;
    openPlan(plan, { focus: false, switchView: false, autoplay: false });
  } catch (error) {
    if (!isCurrentOperation(id)) return;
    if (error instanceof AppError && error.code === 'ABORT') return;
    // A failed restore stays silent on the search screen and keeps the saved title.
  }
}

function startSleepSeconds(seconds: number): void {
  if (!currentPlan) return;
  sleepTimer.startSeconds(seconds, 'custom');
  renderSleepUi();
  announce(`Schlaf-Timer für ${seconds} Sekunden gestellt.`);
}

function wireEvents(): void {
  searchForm.addEventListener('submit', (event) => {
    event.preventDefault();
    void runSearch();
  });

  searchResults.addEventListener('click', (event) => {
    const target = event.target as Element | null;
    const button = target?.closest<HTMLButtonElement>('[data-action="play-result"]');
    if (!button) return;
    const index = Number(button.dataset.index);
    if (!Number.isInteger(index)) return;
    void openSearchResult(index);
  });

  backToSearch.addEventListener('click', () => setView('search'));

  playToggle.addEventListener('click', togglePlay);
  skipBack.addEventListener('click', () => skipBy(-30));
  skipForward.addEventListener('click', () => skipBy(30));

  seek.addEventListener('pointerdown', () => {
    isSeeking = true;
  });
  window.addEventListener('pointerup', () => {
    if (!isSeeking) return;
    isSeeking = false;
    seekTo(Number(seek.value));
  });
  seek.addEventListener('input', () => {
    seekTo(Number(seek.value));
  });

  for (const button of sleepButtons) {
    button.addEventListener('click', () => {
      const option = button.dataset.sleep;
      if (!option) return;
      if (option === 'off') {
        sleepTimer.stop();
        return;
      }
      if (!currentPlan) {
        setPlayerMessage('Öffne zuerst einen Titel.');
        return;
      }
      setPlayerMessage(null);
      if (option === 'episode') {
        sleepTimer.startEpisode();
        announce('Schlaf-Timer: stoppt am Ende der Sendung.');
      } else {
        const minutes = Number(option);
        if (Number.isFinite(minutes) && minutes > 0) {
          sleepTimer.startMinutes(minutes);
          announce(`Schlaf-Timer für ${minutes} Minuten gestellt.`);
        }
      }
      renderSleepUi();
    });
  }

  video.addEventListener('loadedmetadata', () => {
    applyStoredPosition();
    updateProgressUi();
    mediaSession.updatePosition(video);
  });

  video.addEventListener('durationchange', () => updateProgressUi());
  video.addEventListener('timeupdate', () => {
    updateProgressUi();
    if (currentPlan && !video.paused && !video.ended) {
      const now = Date.now();
      if (now - lastPositionSave >= 1000) {
        lastPositionSave = now;
        savePositionNow();
      }
    }
    mediaSession.updatePosition(video);
  });
  video.addEventListener('play', () => {
    updatePlayPauseUi();
    mediaSession.setPlaybackState('playing');
    renderSleepUi();
  });
  video.addEventListener('pause', () => {
    updatePlayPauseUi();
    mediaSession.setPlaybackState('paused');
    savePositionNow();
  });
  video.addEventListener('ended', () => {
    updatePlayPauseUi();
    if (currentPlan) store.clearPosition(currentPlan.mediaItem.id);
    progressStatus.textContent = 'Wiedergabe beendet.';
    announce('Wiedergabe beendet.');
    mediaSession.setPlaybackState('paused');
    if (sleepTimer.mode === 'episode') sleepTimer.tick();
    else if (sleepTimer.mode === 'timer') sleepTimer.cancel();
  });
  video.addEventListener('error', () => {
    if (!currentPlan) return;
    setPlayerMessage('Der Stream geht gerade nicht. Bitte nochmal versuchen.');
  });

  window.addEventListener('pagehide', () => savePositionNow());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') savePositionNow();
  });
}

function initialize(): void {
  wireEvents();
  const rate = store.getSpeed();
  video.defaultPlaybackRate = rate;
  video.playbackRate = rate;
  renderSearchResults();
  renderAudioType();
  renderSleepUi();
  updatePlayPauseUi();
  updateProgressUi();
  setView('search', { focus: false });
  void restoreLastItem();
}

declare global {
  interface Window {
    __HM_TEST__?: {
      setFetchTimeoutMs(ms: number): void;
      startSleepSeconds(seconds: number): void;
      openUrl(url: string): Promise<void>;
      getState(): {
        view: View;
        title: string | null;
        selection: AdSelection | null;
        tracks: AudioTrack[];
        activeTrackIndex: number | null;
        planKind: PlaybackPlan['kind'] | null;
        adStatus: string | null;
        adEvidence: AdEvidence | null;
        fallbackUsed: boolean;
        note: string | null;
      };
      getSearchResults(): Array<{
        title: string;
        source: string;
        adStatus: string;
        publicUrl: string;
      }>;
    };
  }
}

if (import.meta.env.DEV) {
  window.__HM_TEST__ = {
    setFetchTimeoutMs(ms: number) {
      if (Number.isFinite(ms)) adapterTimeoutMs = Math.max(10, Math.min(30_000, Math.round(ms)));
    },
    startSleepSeconds(seconds: number) {
      startSleepSeconds(seconds);
    },
    async openUrl(url: string) {
      const { deps } = beginOperation();
      const plan = await resolvePastedUrl(url, deps);
      openPlan(plan, { focus: true, switchView: true, autoplay: false });
    },
    getState() {
      return {
        view,
        title: currentPlan?.mediaItem.title ?? null,
        selection: currentSelection,
        tracks: currentTracks,
        activeTrackIndex: currentActiveIndex,
        planKind: currentPlan?.kind ?? null,
        adStatus: currentPlan?.adStatus ?? null,
        adEvidence: currentPlan?.adEvidence ?? null,
        fallbackUsed: currentPlan?.fallbackUsed === true,
        note: currentPlan?.note ?? null,
      };
    },
    getSearchResults() {
      return currentSearchResults.map(({ item }) => ({
        title: item.title,
        source: item.source,
        adStatus: item.adStatus,
        publicUrl: item.publicUrl,
      }));
    },
  };
}

initialize();
