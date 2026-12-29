import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DEFAULT_HLS_OUT = path.join(root, 'tests', '.generated', 'hls');

const DURATION_SECONDS = 100;
const SEGMENT_SECONDS = 5;

function runFfmpeg(args) {
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], {
    stdio: ['ignore', 'ignore', 'pipe'],
  });
}

function generateVideo(outDir) {
  const videoDir = path.join(outDir, 'video');
  mkdirSync(videoDir, { recursive: true });
  runFfmpeg([
    '-f', 'lavfi',
    '-i', `testsrc2=size=320x180:rate=25`,
    '-t', String(DURATION_SECONDS),
    '-an',
    '-c:v', 'libx264',
    '-preset', 'ultrafast',
    '-profile:v', 'baseline',
    '-level', '3.0',
    '-pix_fmt', 'yuv420p',
    '-g', '50',
    '-keyint_min', '50',
    '-sc_threshold', '0',
    '-f', 'hls',
    '-hls_time', String(SEGMENT_SECONDS),
    '-hls_playlist_type', 'vod',
    '-hls_list_size', '0',
    '-hls_segment_filename', path.join(videoDir, '%03d.ts'),
    path.join(videoDir, 'index.m3u8'),
  ]);
}

function generateAudio(outDir, name, frequency) {
  const audioDir = path.join(outDir, 'audio');
  mkdirSync(audioDir, { recursive: true });
  runFfmpeg([
    '-f', 'lavfi',
    '-i', `sine=frequency=${frequency}:sample_rate=48000:duration=${DURATION_SECONDS}`,
    '-vn',
    '-c:a', 'aac',
    '-b:a', '48k',
    '-ac', '2',
    '-f', 'hls',
    '-hls_time', String(SEGMENT_SECONDS),
    '-hls_playlist_type', 'vod',
    '-hls_list_size', '0',
    '-hls_segment_filename', path.join(audioDir, `${name}-%03d.ts`),
    path.join(audioDir, `${name}.m3u8`),
  ]);
}

function generateFallbackMp4(outDir) {
  runFfmpeg([
    '-f', 'lavfi',
    '-i', 'testsrc2=size=320x180:rate=25',
    '-f', 'lavfi',
    '-i', 'sine=frequency=440:sample_rate=48000:duration=20',
    '-t', '20',
    '-c:v', 'libx264',
    '-preset', 'ultrafast',
    '-profile:v', 'baseline',
    '-pix_fmt', 'yuv420p',
    '-c:a', 'aac',
    '-b:a', '64k',
    '-shortest',
    '-movflags', '+faststart',
    path.join(outDir, 'fallback.mp4'),
  ]);
}

function mediaLine(name, uri, { ad = false, characteristic = false, isDefault = false, language = 'de' } = {}) {
  const parts = [
    'TYPE=AUDIO',
    'GROUP-ID="audio0"',
    `NAME="${name}"`,
    `LANGUAGE="${language}"`,
    `DEFAULT=${isDefault ? 'YES' : 'NO'}`,
    `AUTOSELECT=${isDefault ? 'YES' : 'NO'}`,
    'CHANNELS="2"',
  ];
  if (characteristic) parts.push('CHARACTERISTICS="public.accessibility.describes-video"');
  parts.push(`URI="${uri}"`);
  return `#EXT-X-MEDIA:${parts.join(',')}`;
}

function master({ lines }) {
  return [
    '#EXTM3U',
    '#EXT-X-VERSION:3',
    '#EXT-X-INDEPENDENT-SEGMENTS',
    ...lines,
    '#EXT-X-STREAM-INF:BANDWIDTH=500000,AVERAGE-BANDWIDTH=400000,RESOLUTION=320x180,FRAME-RATE=25.000,CODECS="avc1.42c01e,mp4a.40.2",AUDIO="audio0",CLOSED-CAPTIONS=NONE',
    'video/index.m3u8',
    '',
  ].join('\n');
}

export function generateTestHls({ outDir = DEFAULT_HLS_OUT } = {}) {
  if (existsSync(outDir)) rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });

  try {
    generateVideo(outDir);
    generateAudio(outDir, 'standard', 440);
    generateAudio(outDir, 'ad', 880);
    generateAudio(outDir, 'original', 220);
    generateFallbackMp4(outDir);
  } catch (error) {
    const detail = error?.stderr ? String(error.stderr) : String(error?.message ?? error);
    throw new Error(`Could not generate synthetic HLS test media with ffmpeg. Install ffmpeg and retry. ${detail}`);
  }

  const labelledMaster = master({
    lines: [
      mediaLine('TV Ton', 'audio/standard.m3u8', { isDefault: true }),
      mediaLine('Audiodeskription', 'audio/ad.m3u8'),
      mediaLine('Originalton englisch', 'audio/original.m3u8', { language: 'en' }),
    ],
  });
  writeFileSync(path.join(outDir, 'master-ad.m3u8'), labelledMaster);

  const defaultAdMaster = master({
    lines: [
      mediaLine('Audiodeskription', 'audio/ad.m3u8', { isDefault: true }),
      mediaLine('TV Ton', 'audio/standard.m3u8'),
      mediaLine('Originalton englisch', 'audio/original.m3u8', { language: 'en' }),
    ],
  });
  writeFileSync(path.join(outDir, 'master-ad-default.m3u8'), defaultAdMaster);

  const characteristicMaster = master({
    lines: [
      mediaLine('Deutsch', 'audio/standard.m3u8', { isDefault: true }),
      mediaLine('Deutsch', 'audio/ad.m3u8', { characteristic: true }),
    ],
  });
  writeFileSync(path.join(outDir, 'master-characteristics.m3u8'), characteristicMaster);

  const standardMaster = master({
    lines: [mediaLine('TV Ton', 'audio/standard.m3u8', { isDefault: true })],
  });
  writeFileSync(path.join(outDir, 'master-standard.m3u8'), standardMaster);

  return {
    outDir,
    durationSeconds: DURATION_SECONDS,
    masters: [
      'master-ad.m3u8',
      'master-ad-default.m3u8',
      'master-characteristics.m3u8',
      'master-standard.m3u8',
    ],
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = generateTestHls();
  console.log(`Generated synthetic HLS fixtures in ${result.outDir}`);
}
