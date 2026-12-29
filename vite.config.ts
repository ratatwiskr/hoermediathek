import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';

const TEST_HLS_PREFIX = '/__hls/';

function contentType(filePath: string): string {
  if (filePath.endsWith('.m3u8')) return 'application/vnd.apple.mpegurl';
  if (filePath.endsWith('.ts')) return 'video/mp2t';
  if (filePath.endsWith('.mp4')) return 'video/mp4';
  if (filePath.endsWith('.json')) return 'application/json; charset=utf-8';
  return 'application/octet-stream';
}

/**
 * The local test harness serves generated synthetic HLS media under /__hls/.
 * It is active only when HM_TEST_HLS_DIR is set. Production builds never include it.
 */
function localTestHlsServer(): Plugin {
  function middleware(
    req: { url?: string },
    res: {
      statusCode: number;
      setHeader(name: string, value: string): void;
      end(body?: string | Buffer): void;
    },
    next: () => void,
  ) {
    const baseDir = process.env.HM_TEST_HLS_DIR;
    if (!baseDir || !req.url?.startsWith(TEST_HLS_PREFIX)) {
      next();
      return;
    }

    const relative = decodeURIComponent(req.url.split('?')[0].slice(TEST_HLS_PREFIX.length));
    const root = path.resolve(baseDir);
    const filePath = path.resolve(root, relative);
    if (!filePath.startsWith(`${root}${path.sep}`) || !fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
      res.statusCode = 404;
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.end('Not found');
      return;
    }

    res.statusCode = 200;
    res.setHeader('Content-Type', contentType(filePath));
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.end(fs.readFileSync(filePath));
  }

  return {
    name: 'hoermediathek-local-test-hls',
    configureServer(server) {
      server.middlewares.use(middleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware);
    },
  };
}

export default defineConfig({
  // Relative URLs let the built app run at a domain root or a GitHub Pages project subpath.
  base: './',
  plugins: [localTestHlsServer()],
  server: {
    host: '127.0.0.1',
    port: 5173,
  },
  preview: {
    host: '127.0.0.1',
    port: 4173,
  },
  build: {
    target: 'es2022',
  },
});
