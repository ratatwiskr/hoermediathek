import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const SKIP_DIRS = new Set([
  '.generated',
  '.git',
  '.freebuff',
  '.hoermediathek_references',
  '.playwright-browsers',
  '.tmp',
  'artifacts',
  'build',
  'coverage',
  'dist',
  'node_modules',
  'playwright-report',
  'test-results',
]);
const SKIP_FILES = new Set([
  'package-lock.json',
  '_start_freebuff_with_nono.sh',
]);
const BINARY_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.ts', '.mp4', '.m4s', '.zip', '.gz', '.woff', '.woff2', '.pdf',
]);

const PATTERNS = [
  {
    name: 'private-key',
    regex: /-----BEGIN (?:RSA |EC |OPENSSH |PGP |DSA )?PRIVATE KEY-----/,
  },
  {
    name: 'cloud-access-key',
    regex: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/,
  },
  {
    name: 'github-token',
    regex: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{30,}\b|\bgithub_pat_[A-Za-z0-9_]{20,}\b/,
  },
  {
    name: 'api-secret-token',
    regex: /\bsk-[A-Za-z0-9_-]{20,}\b|\bxox[baprs]-[A-Za-z0-9-]{10,}\b/,
  },
  {
    name: 'assigned-secret',
    regex: /\b(?:api[_-]?key|client[_-]?secret|secret[_-]?key|password|passwd|access[_-]?token|auth[_-]?token|refresh[_-]?token)\s*[:=]\s*['"][^'"\s]{8,}['"]/i,
  },
  {
    name: 'bearer-token',
    regex: /\bAuthorization\s*:\s*Bearer\s+[A-Za-z0-9._~+/=-]{12,}/i,
  },
  {
    name: 'url-credentials',
    regex: /https?:\/\/[^/\s:@]+:[^/\s@]+@/i,
  },
  {
    name: 'private-network-url',
    regex: /https?:\/\/(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)[^\s)]+/i,
  },
  {
    name: 'personal-absolute-path',
    regex: /(?:\/home\/[a-z0-9._-]+\/|\/Users\/[A-Za-z0-9._-]+\/|[A-Za-z]:\\Users\\[^\\\s]+\\)/,
  },
];

function collectFiles(dir, relative = '') {
  const files = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = relative ? `${relative}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      files.push(...collectFiles(path.join(dir, entry.name), rel));
      continue;
    }
    if (!entry.isFile()) continue;
    if (SKIP_FILES.has(rel)) continue;
    if (BINARY_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) continue;
    files.push(rel);
  }
  return files;
}

const files = collectFiles(root).sort();
const findings = [];

for (const relative of files) {
  const base = path.basename(relative);
  if (base === '.env' || (base.startsWith('.env.') && base !== '.env.example')) {
    findings.push({ file: relative, line: 0, pattern: 'env-file-present' });
    continue;
  }

  const full = path.join(root, relative);
  let text;
  try {
    text = fs.readFileSync(full, 'utf8');
  } catch {
    continue;
  }
  if (text.includes('\u0000')) continue;

  const lines = text.split(/\r?\n/);
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    for (const pattern of PATTERNS) {
      if (pattern.regex.test(line)) {
        findings.push({ file: relative, line: index + 1, pattern: pattern.name });
      }
    }
  }
}

if (findings.length > 0) {
  console.error('Secret/private-URL scan failed. Values are not printed:');
  for (const finding of findings) {
    console.error(`- ${finding.file}:${finding.line} (${finding.pattern})`);
  }
  process.exit(1);
}

console.log(`Secret/private-URL scan passed for ${files.length} files.`);
