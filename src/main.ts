import './styles.css';
import { AD_EVIDENCE_TEXT, AD_STATUS_TEXT } from './core/ad-status.js';
import { evidenceForRendition } from './core/hls-playlist.js';
import { hasMvwAdHint } from './core/mediathekview.js';
import type {
  AdEvidence,
  AdSelection,
  AudioTrack,
  MediaItem,
  MediaSourceId,
  PlaybackPlan,
} from './core/types.js';
import {
  resolveMvwItem,
  resolvePastedUrl,
  searchMediathekView,
  type AdapterDeps,
} from './app/adapters.js';
import { AppError, userMessage } from './app/errors.js';
import { createMediaSession } from './app/media-session.js';
import { StreamPlayer } from './app/playback.js';
import { SleepTimer, type SleepStopReason } from './app/sleep-timer.js';
import { PlayerStore } from './app/storage.js';

type View = 'search' | 'player';

interface SearchResultView {
  item: MediaItem;
  hint: boolean;
}

const SOURCE_LABEL: Record<MediaSourceId, string> = {
  zdf: 'ZDF',
  kika: 'KiKA',
  mediathekview: 'MediathekViewWeb',
};

function byId<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing element #${id}`);
  return element as T;
}

const searchView = byId<HTMLElement>('view-search');
const playerView = byId<HTMLElement>('view-player');
const searchHeading = byId<HTMLHeadingElement>('search-heading');
const errorBanner = byId<HTMLDivElement>('error-banner');
const globalStatus = byId<HTMLParagraphElement>('global-status');
const searchForm = byId<HTMLFormElement>('search-form');
const searchInput = byId<HTMLInputElement>('search-input');
const searchButton = byId<HTMLButtonElement>('search-button');
const sourceZdf = byId<HTMLInputElement>('source-zdf');
const sourceKika = byId<HTMLInputElement>('source-kika');
const searchSummary = byId<HTMLParagraphElement>('search-summary');
const searchResults = byId<HTMLUListElement>('search-results');
const urlForm = byId<HTMLFormElement>('url-form');
const urlInput = byId<HTMLInputElement>('url-input');
const urlButton = byId<HTMLButtonElement>('url-button');

const playerEmpty = byId<HTMLDivElement>('player-empty');
const playerContent = byId<HTMLDivElement>('player-content');
const playerHeading = byId<HTMLHeadingElement>('player-heading');
const playerTitle = byId<HTMLHeadingElement>('player-title');
const playerMeta = byId<HTMLParagraphElement>('player-meta');
const playerNote = byId<HTMLParagraphElement>('player-note');
const selectionBanner = byId<HTMLDivElement>('selection-banner');
const selectionTitle = byId<HTMLElement>('selection-title');
const selectionDetail = byId<HTMLElement>('selection-detail');
const video = byId<HTMLVideoElement>('media');
const showVideoButton = byId<HTMLButtonElement>('show-video');
const timeCurrent = byId<HTMLSpanElement>('time-current');
const timeDuration = byId<HTMLSpanElement>('time-duration');
const seek = byId<HTMLInputElement>('seek');
const playToggle = byId<HTMLButtonElement>('play-toggle');
const skipBack = byId<HTMLButtonElement>('skip-back');
const skipForward = byId<HTMLButtonElement>('skip-forward');
const slower = byId<HTMLButtonElement>('slower');
const faster = byId<HTMLButtonElement>('faster');
const rateLabel = byId<HTMLSpanElement>('rate-label');
const tracksCard = byId<HTMLElement>('tracks-card');
const trackList = byId<HTMLUListElement>('track-list');
const sleepStatus = byId<HTMLParagraphElement>('sleep-status');
const sleepButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-sleep]'));
const progressStatus = byId<HTMLParagraphElement>('player-progress-status');
const navSearch = byId<HTMLButtonElement>('nav-search');
const navPlayer = byId<HTMLButtonElement>('nav-player');
const goSearch = byId<HTMLButtonElement>('go-search');
const liveRegion = byId<HTMLDivElement>('live-region');

const store = new PlayerStore();
let view: View = 'search';
let currentPlan: PlaybackPlan | null = null;
let currentTracks: AudioTrack[] = [];
let currentSelection: AdSelection | null = null;
let currentActiveIndex: number | null = null;
let currentSearchResults: SearchResultView[] = [];
let showVideo = false;
let busy = false;
let busyButton: HTMLButtonElement | null = null;
let busyButtonLabel = '';
let operationId = 0;
let activeController: AbortController | null = null;
let adapterTimeoutMs = 10_000;
let resumeAppliedForLoad = false;
let lastPositionSave = 0;
let isSeeking = false;

function announce(message: string): void {
  liveRegion.textContent = message;
}

function clearError(): void {
  errorBanner.textContent = '';
  errorBanner.hidden = true;
}

function showError(message: string): void {
  errorBanner.textContent = message;
  errorBanner.hidden = false;
  announce(message);
}

function sourceLabel(source: MediaSourceId): string {
  return SOURCE_LABEL[source] ?? source;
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

function truncate(text: string, maxLength: number): string {
  const clean = text.trim();
  if (clean.length <= maxLength) return clean;
  return `${clean.slice(0, maxLength - 1).trimEnd()}…`;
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
  onError: (message) => handlePlaybackError(message),
});

const mediaSession = createMediaSession({
  onPlay: () => playVideo(),
  onPause: () => video.pause(),
  onSkip: (delta) => skipBy(delta),
  onSeek: (seconds) => seekTo(seconds),
  onPrevious: () => announce('There is no previous item in this simple player.'),
  onNext: () => announce('There is no next item in this simple player.'),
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

function setBusy(
  value: boolean,
  message = '',
  button: HTMLButtonElement | null = null,
): void {
  busy = value;
  searchButton.disabled = value;
  urlButton.disabled = value;
  if (value) {
    if (button) {
      busyButton = button;
      busyButtonLabel = button.textContent ?? '';
      button.textContent = 'Working…';
    }
    globalStatus.textContent = message;
    if (message) announce(message);
  } else {
    if (busyButton) {
      busyButton.textContent = busyButtonLabel;
      busyButton = null;
      busyButtonLabel = '';
    }
    globalStatus.textContent = '';
  }
  searchResults.querySelectorAll<HTMLButtonElement>('button').forEach((buttonEl) => {
    buttonEl.disabled = value;
  });
}

function setView(next: View, { focus = true }: { focus?: boolean } = {}): void {
  view = next;
  searchView.hidden = next !== 'search';
  playerView.hidden = next !== 'player';
  navSearch.setAttribute('aria-pressed', String(next === 'search'));
  navPlayer.setAttribute('aria-pressed', String(next === 'player'));
  if (focus) {
    const target = next === 'search' ? searchHeading : currentPlan ? playerTitle : playerHeading;
    target.focus();
  }
}

function renderSearchResults(): void {
  searchResults.replaceChildren();
  for (const [index, result] of currentSearchResults.entries()) {
    const item = result.item;
    const title = item.title || 'Untitled';

    const li = document.createElement('li');
    li.className = 'result-card';
    const article = document.createElement('article');
    article.className = 'card result';

    const heading = document.createElement('h2');
    heading.className = 'result-title';
    heading.textContent = title;

    const meta = document.createElement('p');
    meta.className = 'meta';
    const metaParts = [sourceLabel(item.source)];
    if (item.series) metaParts.push(item.series);
    if (item.durationSeconds) metaParts.push(formatTime(item.durationSeconds));
    meta.textContent = metaParts.join(' · ');

    article.append(heading, meta);

    if (item.description) {
      const description = document.createElement('p');
      description.className = 'description';
      description.textContent = truncate(item.description, 220);
      article.append(description);
    }

    const chips = document.createElement('p');
    chips.className = 'chips';
    const statusChip = document.createElement('span');
    statusChip.className = 'chip';
    statusChip.textContent = AD_STATUS_TEXT[item.adStatus];
    chips.append(statusChip);
    if (result.hint) {
      const hintChip = document.createElement('span');
      hintChip.className = 'chip chip-hint';
      hintChip.textContent = 'Title or link mentions AD — hint only';
      chips.append(hintChip);
    }
    article.append(chips);

    const actions = document.createElement('div');
    actions.className = 'row';
    const playButton = document.createElement('button');
    playButton.type = 'button';
    playButton.className = 'primary';
    playButton.dataset.action = 'play-result';
    playButton.dataset.index = String(index);
    playButton.textContent = 'Play';
    playButton.setAttribute('aria-label', `Play ${title}`);
    playButton.disabled = busy;
    actions.append(playButton);
    article.append(actions);

    li.append(article);
    searchResults.append(li);
  }
}

function setSelectionTone(tone: 'ad' | 'standard' | 'neutral'): void {
  selectionBanner.classList.remove('ad', 'standard', 'neutral');
  selectionBanner.classList.add(tone);
}

function describeSelection(): { title: string; detail: string; tone: 'ad' | 'standard' | 'neutral' } {
  const plan = currentPlan;
  if (!plan) {
    return { title: 'No title loaded', detail: '', tone: 'neutral' };
  }

  if (plan.kind === 'hls') {
    const selection = currentSelection;
    if (!selection) {
      return { title: 'Loading stream…', detail: 'Checking audio tracks.', tone: 'neutral' };
    }

    if (selection.status === 'ad-selected') {
      const name = selection.selectedName || 'Audio description';
      return {
        title: `AD track: ${name}`,
        detail: `(source: ${AD_EVIDENCE_TEXT[selection.adEvidence]})`,
        tone: 'ad',
      };
    }

    if (selection.status === 'standard-fallback') {
      if (selection.adAvailable) {
        return {
          title: 'Standard audio selected',
          detail: 'An AD track is available in the audio track list below.',
          tone: 'standard',
        };
      }
      return {
        title: 'Standard audio — no AD track found in this stream',
        detail: '',
        tone: 'standard',
      };
    }

    return {
      title: 'Audio track list is not available',
      detail:
        'This browser or stream does not list separate audio tracks. Playback is not confirmed as AD.',
      tone: 'standard',
    };
  }

  if (plan.adEvidence !== 'none') {
    return {
      title: `AD audio (source: ${AD_EVIDENCE_TEXT[plan.adEvidence]})`,
      detail:
        'This is one audio stream without a track list, so an AD track cannot be selected separately.',
      tone: 'ad',
    };
  }

  return {
    title: 'AD not verified — this stream has no track list',
    detail: 'It plays as a single audio stream. No AD track evidence was found.',
    tone: 'standard',
  };
}

function renderSelection(): void {
  const description = describeSelection();
  setSelectionTone(description.tone);
  selectionTitle.textContent = description.title;
  selectionDetail.textContent = description.detail;
  selectionDetail.hidden = !description.detail;
}

function evidenceForTrack(track: AudioTrack, index: number): AdEvidence {
  const plan = currentPlan;
  if (!plan || !track.isAudioDescription) return 'none';
  if (plan.adEvidence !== 'none') return plan.adEvidence;

  const rendition = plan.manifestAudioRenditions[index];
  const evidence = evidenceForRendition({
    name: track.label,
    label: track.label,
    characteristics: rendition?.characteristics,
    isAudioDescription: true,
  });
  return evidence === 'none' ? 'manifest-label' : evidence;
}

function renderTracks(): void {
  if (!currentPlan || currentPlan.kind !== 'hls' || currentTracks.length === 0) {
    tracksCard.hidden = true;
    trackList.replaceChildren();
    return;
  }

  tracksCard.hidden = false;
  trackList.replaceChildren();

  currentTracks.forEach((track, index) => {
    const li = document.createElement('li');
    li.className = 'track-item';

    const info = document.createElement('div');
    info.className = 'track-info';

    const name = document.createElement('strong');
    name.className = 'track-name';
    name.textContent = track.label || `Track ${index + 1}`;
    info.append(name);

    const metaParts = [
      track.language || null,
      track.channels ? `${track.channels} channels` : null,
      track.codec || null,
      track.isDefault ? 'default' : null,
    ].filter((part): part is string => Boolean(part));
    if (metaParts.length > 0) {
      const meta = document.createElement('span');
      meta.className = 'track-meta';
      meta.textContent = metaParts.join(' · ');
      info.append(meta);
    }

    const chip = document.createElement('span');
    chip.className = 'chip';
    if (track.isAudioDescription) {
      chip.classList.add('chip-ad');
      chip.textContent = `AD track (source: ${AD_EVIDENCE_TEXT[evidenceForTrack(track, index)]})`;
    } else {
      chip.textContent = 'Standard audio';
    }
    info.append(chip);

    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.action = 'select-track';
    button.dataset.trackIndex = String(index);
    const isActive = currentActiveIndex === index;
    button.setAttribute('aria-pressed', String(isActive));
    button.setAttribute(
      'aria-label',
      `${isActive ? 'Selected' : 'Select'} audio track ${track.label || index + 1}`,
    );
    button.textContent = isActive ? 'Selected' : 'Select';

    li.append(info, button);
    trackList.append(li);
  });
}

function renderPlayerMetadata(): void {
  const plan = currentPlan;
  if (!plan) {
    playerEmpty.hidden = false;
    playerContent.hidden = true;
    showVideo = false;
    video.classList.remove('show');
    video.setAttribute('aria-hidden', 'true');
    video.setAttribute('tabindex', '-1');
    video.controls = false;
    mediaSession.updateMetadata(null);
    return;
  }

  playerEmpty.hidden = true;
  playerContent.hidden = false;
  playerTitle.textContent = plan.mediaItem.title || 'Untitled';

  const metaParts = [sourceLabel(plan.mediaItem.source)];
  if (plan.mediaItem.series) metaParts.push(plan.mediaItem.series);
  if (plan.mediaItem.episode) metaParts.push(plan.mediaItem.episode);
  if (plan.mediaItem.durationSeconds) metaParts.push(formatTime(plan.mediaItem.durationSeconds));
  playerMeta.textContent = metaParts.join(' · ');

  playerNote.textContent = plan.note ?? '';
  playerNote.hidden = !plan.note;

  showVideoButton.setAttribute('aria-pressed', String(showVideo));
  showVideoButton.textContent = showVideo ? 'Hide video' : 'Show video';
  video.classList.toggle('show', showVideo);
  video.setAttribute('aria-hidden', String(!showVideo));
  if (showVideo) video.removeAttribute('tabindex');
  else video.setAttribute('tabindex', '-1');
  video.controls = showVideo;

  mediaSession.updateMetadata(plan.mediaItem);
}

function renderSleepUi(): void {
  const mode = sleepTimer.mode;
  let text = 'No timer active.';
  if (mode === 'timer') {
    const remaining = sleepTimer.remainingSeconds();
    text = `Sleep timer: ${Number.isFinite(remaining) ? formatTime(Math.ceil(remaining)) : '…'} remaining.`;
  } else if (mode === 'episode') {
    const remaining = sleepTimer.remainingSeconds();
    text = Number.isFinite(remaining)
      ? `Sleep timer: stops at the end of the episode (${formatTime(Math.ceil(remaining))} remaining).`
      : 'Sleep timer: stops at the end of the episode.';
  }
  sleepStatus.textContent = text;

  for (const button of sleepButtons) {
    const option = button.dataset.sleep;
    const active =
      option === 'off' ? mode === 'off' : sleepTimer.activeOption === option;
    button.setAttribute('aria-pressed', String(active));
  }
}

function updatePlayPauseUi(): void {
  const paused = video.paused || video.ended;
  playToggle.textContent = paused ? '▶' : '⏸';
  playToggle.setAttribute('aria-label', paused ? 'Play' : 'Pause');
}

function updateProgressUi(): void {
  timeCurrent.textContent = formatTime(video.currentTime);
  const hasDuration = Number.isFinite(video.duration) && video.duration > 0;
  timeDuration.textContent = hasDuration ? formatTime(video.duration) : '–';

  if (!isSeeking) {
    const duration = hasDuration ? video.duration : 0;
    seek.max = String(Math.max(1, Math.floor(duration)));
    seek.value = String(
      Math.min(Math.max(0, Math.floor(video.currentTime)), Number(seek.max)),
    );
  }
  seek.disabled = !currentPlan || !hasDuration;
}

function updateSpeedUi(): void {
  const rate = video.playbackRate || 1;
  rateLabel.textContent = `${rate.toFixed(1)}×`;
  slower.disabled = rate <= 0.8;
  faster.disabled = rate >= 1.5;
}

function handleTracks(
  tracks: AudioTrack[],
  selection: AdSelection | null,
  activeIndex: number | null,
): void {
  currentTracks = tracks;
  currentSelection = selection;
  currentActiveIndex = activeIndex;
  renderTracks();
  renderSelection();
}

function handlePlaybackError(message: string): void {
  showError(message);
}

function handleSleepStop(reason: SleepStopReason): void {
  renderSleepUi();
  updatePlayPauseUi();
  if (reason === 'elapsed') {
    progressStatus.textContent = 'Sleep timer ended playback.';
    announce('Sleep timer ended. Playback paused.');
  } else if (reason === 'episode') {
    progressStatus.textContent = 'Sleep timer stopped at the end of the episode.';
    announce('Sleep timer: end of episode reached. Playback paused.');
  } else {
    announce('Sleep timer off.');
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
    progressStatus.textContent = `Resumed at ${formatTime(saved)}.`;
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

function playVideo(): void {
  if (!currentPlan) {
    announce('No title loaded.');
    return;
  }
  if (!currentPlan.streamUrl || player.mode === 'none') {
    showError('No playable stream is loaded.');
    return;
  }
  void video.play().catch((error: unknown) => {
    const name = (error as { name?: string } | null)?.name;
    if (name === 'AbortError') return;
    if (name === 'NotAllowedError') {
      showError('Playback was blocked by the browser. Press Play to try again.');
    } else {
      showError('Playback could not start. Try again.');
    }
  });
}

function togglePlay(): void {
  if (video.paused || video.ended) playVideo();
  else video.pause();
}

function setRate(rate: number): void {
  const next = Math.min(1.5, Math.max(0.8, Math.round(rate * 10) / 10));
  video.defaultPlaybackRate = next;
  video.playbackRate = next;
  store.setSpeed(next);
  updateSpeedUi();
  mediaSession.updatePosition(video);
}

function openPlan(
  plan: PlaybackPlan,
  { focus = true }: { focus?: boolean } = {},
): void {
  clearError();
  sleepTimer.cancel();
  currentPlan = plan;
  currentTracks = [];
  currentSelection = null;
  currentActiveIndex = null;
  showVideo = false;
  resumeAppliedForLoad = false;
  lastPositionSave = 0;
  progressStatus.textContent = '';

  setView('player', { focus });
  renderPlayerMetadata();
  renderSelection();
  renderTracks();
  updateProgressUi();
  updatePlayPauseUi();
  renderSleepUi();

  player.load(plan);
  video.defaultPlaybackRate = store.getSpeed();
  video.playbackRate = store.getSpeed();
  updateSpeedUi();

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
  clearError();

  const sources: Array<'zdf' | 'kika'> = [];
  if (sourceZdf.checked) sources.push('zdf');
  if (sourceKika.checked) sources.push('kika');
  if (sources.length === 0) {
    showError('Select at least one source.');
    return;
  }

  const { id, deps } = beginOperation();
  setBusy(true, 'Searching MediathekViewWeb…', searchButton);
  searchSummary.textContent = '';
  currentSearchResults = [];
  renderSearchResults();

  try {
    const items = await searchMediathekView(searchInput.value, { sources, deps });
    if (!isCurrentOperation(id)) return;
    currentSearchResults = items.map((item) => ({ item, hint: hasMvwAdHint(item) }));
    searchSummary.textContent = items.length
      ? `${items.length} results. AD labels stay unchecked until a stream is resolved.`
      : 'No results found. Try a different search term.';
    announce(searchSummary.textContent);
  } catch (error) {
    if (!isCurrentOperation(id)) return;
    if (error instanceof AppError && error.code === 'ABORT') return;
    currentSearchResults = [];
    searchSummary.textContent = '';
    showError(`Search failed: ${userMessage(error)}`);
  } finally {
    if (isCurrentOperation(id)) {
      setBusy(false);
      renderSearchResults();
    }
  }
}

async function openSearchResult(index: number, button: HTMLButtonElement): Promise<void> {
  if (busy) return;
  const result = currentSearchResults[index];
  if (!result) return;
  clearError();

  const { id, deps } = beginOperation();
  setBusy(true, 'Checking stream…', button);
  try {
    const plan = await resolveMvwItem(result.item, deps);
    if (!isCurrentOperation(id)) return;
    openPlan(plan, { focus: true });
  } catch (error) {
    if (!isCurrentOperation(id)) return;
    if (error instanceof AppError && error.code === 'ABORT') return;
    showError(`Could not play "${result.item.title || 'this item'}": ${userMessage(error)}`);
  } finally {
    if (isCurrentOperation(id)) setBusy(false);
  }
}

async function runUrlOpen(): Promise<void> {
  if (busy) return;
  clearError();
  const { id, deps } = beginOperation();
  setBusy(true, 'Checking stream…', urlButton);
  try {
    const plan = await resolvePastedUrl(urlInput.value, deps);
    if (!isCurrentOperation(id)) return;
    openPlan(plan, { focus: true });
  } catch (error) {
    if (!isCurrentOperation(id)) return;
    if (error instanceof AppError && error.code === 'ABORT') return;
    showError(`Could not play this link: ${userMessage(error)}`);
  } finally {
    if (isCurrentOperation(id)) setBusy(false);
  }
}

async function restoreLastItem(): Promise<void> {
  const last = store.getLastItem();
  if (!last) return;
  const { id, deps } = beginOperation();
  try {
    const plan = await resolvePastedUrl(last.publicUrl, deps);
    if (!isCurrentOperation(id)) return;
    openPlan(plan, { focus: false });
  } catch (error) {
    if (!isCurrentOperation(id)) return;
    if (error instanceof AppError && error.code === 'ABORT') return;
    store.setLastItem(null);
    showError(`Could not restore the last title: ${userMessage(error)}`);
  }
}

function startSleepSeconds(seconds: number): void {
  if (!currentPlan) return;
  sleepTimer.startSeconds(seconds, 'custom');
  renderSleepUi();
  announce(`Sleep timer set for ${seconds} seconds.`);
}

function wireEvents(): void {
  searchForm.addEventListener('submit', (event) => {
    event.preventDefault();
    void runSearch();
  });

  urlForm.addEventListener('submit', (event) => {
    event.preventDefault();
    void runUrlOpen();
  });

  searchResults.addEventListener('click', (event) => {
    const target = event.target as Element | null;
    const button = target?.closest<HTMLButtonElement>('[data-action="play-result"]');
    if (!button) return;
    const index = Number(button.dataset.index);
    if (!Number.isInteger(index)) return;
    void openSearchResult(index, button);
  });

  trackList.addEventListener('click', (event) => {
    const target = event.target as Element | null;
    const button = target?.closest<HTMLButtonElement>('[data-action="select-track"]');
    if (!button) return;
    const index = Number(button.dataset.trackIndex);
    if (!Number.isInteger(index)) return;
    if (!player.selectTrack(index)) return;
    const selection = player.currentSelection;
    if (selection?.status === 'ad-selected') {
      announce(
        `Selected AD track: ${selection.selectedName || 'Audio description'} (source: ${AD_EVIDENCE_TEXT[selection.adEvidence]}).`,
      );
    } else if (selection?.status === 'standard-fallback') {
      announce(`Selected standard audio track: ${selection.selectedName || 'standard audio'}.`);
    }
  });

  navSearch.addEventListener('click', () => setView('search'));
  navPlayer.addEventListener('click', () => setView('player'));
  goSearch.addEventListener('click', () => setView('search'));

  playToggle.addEventListener('click', togglePlay);
  skipBack.addEventListener('click', () => skipBy(-30));
  skipForward.addEventListener('click', () => skipBy(30));
  slower.addEventListener('click', () => setRate(video.playbackRate - 0.1));
  faster.addEventListener('click', () => setRate(video.playbackRate + 0.1));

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

  showVideoButton.addEventListener('click', () => {
    showVideo = !showVideo;
    renderPlayerMetadata();
    announce(showVideo ? 'Video is shown. Video data was already being transmitted.' : 'Video hidden.');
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
        showError('Open a title before starting the sleep timer.');
        return;
      }
      clearError();
      if (option === 'episode') {
        sleepTimer.startEpisode();
        announce('Sleep timer: stops at the end of the episode.');
      } else {
        const minutes = Number(option);
        if (Number.isFinite(minutes) && minutes > 0) {
          sleepTimer.startMinutes(minutes);
          announce(`Sleep timer set for ${minutes} minutes.`);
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
    progressStatus.textContent = 'Playback ended.';
    announce('Playback ended.');
    mediaSession.setPlaybackState('paused');
    if (sleepTimer.mode === 'episode') sleepTimer.tick();
    else if (sleepTimer.mode === 'timer') sleepTimer.cancel();
  });
  video.addEventListener('error', () => {
    if (!currentPlan) return;
    const code = video.error?.code;
    showError(
      code
        ? `The media player reported an error (code ${code}).`
        : 'The media player reported an error.',
    );
  });

  window.addEventListener('pagehide', () => savePositionNow());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') savePositionNow();
  });
}

function initialize(): void {
  wireEvents();
  video.defaultPlaybackRate = store.getSpeed();
  video.playbackRate = store.getSpeed();
  renderSearchResults();
  renderPlayerMetadata();
  renderSelection();
  renderTracks();
  updatePlayPauseUi();
  updateProgressUi();
  updateSpeedUi();
  renderSleepUi();
  setView('search', { focus: false });
  void restoreLastItem();
}

declare global {
  interface Window {
    __HM_TEST__?: {
      setFetchTimeoutMs(ms: number): void;
      startSleepSeconds(seconds: number): void;
      getState(): {
        view: View;
        selection: AdSelection | null;
        tracks: AudioTrack[];
        activeTrackIndex: number | null;
        planKind: PlaybackPlan['kind'] | null;
        adStatus: string | null;
        adEvidence: AdEvidence | null;
      };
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
    getState() {
      return {
        view,
        selection: currentSelection,
        tracks: currentTracks,
        activeTrackIndex: currentActiveIndex,
        planKind: currentPlan?.kind ?? null,
        adStatus: currentPlan?.adStatus ?? null,
        adEvidence: currentPlan?.adEvidence ?? null,
      };
    },
  };
}

initialize();
