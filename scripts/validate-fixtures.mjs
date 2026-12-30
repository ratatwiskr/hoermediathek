import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Ajv from 'ajv';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fixturesDir = path.join(root, 'fixtures');
const schemaDir = path.join(fixturesDir, 'schema');

const checks = [
  {
    schema: 'zdf-futura.schema.json',
    files: ['zdf/futura-die-last-der-luegen-2026-12-29.json'],
  },
  {
    schema: 'kika-channel.schema.json',
    files: ['kika/ackley-videos-mit-hoerfassung-2026-12-29.json'],
  },
  {
    schema: 'kika-assets.schema.json',
    files: ['kika/assets-peterchens-mondfahrt-2026-12-29.json'],
  },
  {
    schema: 'mvw-query.schema.json',
    files: [
      'mediathekview/query-ad-and-standard-2026-12-29.json',
      'mediathekview/query-title-patterns-2026-12-30.json',
      'mediathekview/query-duplicates-page-1-2026-12-30.json',
      'mediathekview/query-duplicates-page-2-2026-12-30.json',
    ],
  },
];

const ajv = new Ajv({ allErrors: true, strict: false });
const failures = [];
let jsonCount = 0;

for (const check of checks) {
  const schemaPath = path.join(schemaDir, check.schema);
  const schema = JSON.parse(fs.readFileSync(schemaPath, 'utf8'));
  const validate = ajv.compile(schema);
  for (const relativeFile of check.files) {
    const filePath = path.join(fixturesDir, relativeFile);
    const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    jsonCount += 1;
    if (!validate(data)) {
      const details = (validate.errors ?? [])
        .map((error) => `${error.instancePath || '/'} ${error.message}`)
        .join('; ');
      failures.push(`${relativeFile} does not match ${check.schema}: ${details}`);
    } else {
      console.log(`ok  fixtures/${relativeFile} (${check.schema})`);
    }
  }
}

function collectHlsFiles(dir) {
  const found = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...collectHlsFiles(full));
    else if (entry.isFile() && entry.name.endsWith('.m3u8')) found.push(full);
  }
  return found;
}

let hlsCount = 0;
for (const filePath of collectHlsFiles(fixturesDir).sort()) {
  const relative = path.relative(fixturesDir, filePath).split(path.sep).join('/');
  const text = fs.readFileSync(filePath, 'utf8');
  hlsCount += 1;
  if (!/^\s*#EXTM3U/.test(text)) {
    failures.push(`${relative}: missing #EXTM3U header`);
    continue;
  }
  if (!text.includes('#EXT-X-STREAM-INF:')) {
    failures.push(`${relative}: missing #EXT-X-STREAM-INF variant`);
    continue;
  }
  if (!/#EXT-X-MEDIA:TYPE=AUDIO,[^\n]*URI="/.test(text)) {
    failures.push(`${relative}: missing audio rendition with URI`);
    continue;
  }
  console.log(`ok  fixtures/${relative} (HLS master structure)`);
}

if (failures.length > 0) {
  console.error('\nFixture validation failed:');
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}

console.log(`\nValidated ${jsonCount} JSON fixtures and ${hlsCount} HLS fixtures.`);
