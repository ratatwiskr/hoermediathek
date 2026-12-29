import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { DEFAULT_HLS_OUT, generateTestHls } from './generate-test-hls.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(root);
process.env.HM_TEST_HLS_DIR = DEFAULT_HLS_OUT;

generateTestHls({ outDir: DEFAULT_HLS_OUT });
console.log('Generated synthetic HLS fixtures.');

const server = await createServer({
  configFile: path.join(root, 'vite.config.ts'),
  server: { host: '127.0.0.1', port: 4173, strictPort: true },
  clearScreen: false,
});
await server.listen();
console.log('E2E server listening on http://127.0.0.1:4173');
