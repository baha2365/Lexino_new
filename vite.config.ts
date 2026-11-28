import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Virtual module "virtual:audio-manifest": scans public/audio/<folder>/<name>.<ext>
 * and exposes { "<folder>/<name>": "./audio/<folder>/<name>.<ext>" }.
 * Recordings in a language (public/audio/kk/<folder>/…, ru/, en/) get the key "<lang>/<folder>/<name>".
 * Drop a recording in the right folder and it is picked up - no code or extension to configure.
 */
function audioManifest(): Plugin {
  const ID = 'virtual:audio-manifest';
  const RESOLVED = '\0' + ID;
  const root = path.resolve('public/audio');
  const EXT = /\.(mp3|wav|m4a|aac|ogg|oga|opus|webm)$/i;

  const LANGS = ['en', 'kk', 'ru'];

  function scanDir(dir: string, prefix: string, out: Record<string, string>) {
    for (const folder of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!folder.isDirectory()) continue;
      if (!prefix && LANGS.includes(folder.name)) {
        scanDir(path.join(dir, folder.name), `${folder.name}/`, out);
        continue;
      }
      for (const file of fs.readdirSync(path.join(dir, folder.name))) {
        if (!EXT.test(file)) continue;
        const key = `${prefix}${folder.name}/${file.replace(EXT, '')}`.toLowerCase();
        out[key] = `./audio/${prefix}${folder.name}/${file}`;
      }
    }
  }

  function scan(): Record<string, string> {
    const out: Record<string, string> = {};
    if (fs.existsSync(root)) scanDir(root, '', out);
    return out;
  }

  return {
    name: 'lexino-audio-manifest',
    resolveId: (id) => (id === ID ? RESOLVED : null),
    load: (id) => (id === RESOLVED ? `export default ${JSON.stringify(scan())};` : null),
    configureServer(server) {
      fs.mkdirSync(root, { recursive: true });
      server.watcher.add(root);
      const refresh = (file: string) => {
        if (!file.startsWith(root)) return;
        const mod = server.moduleGraph.getModuleById(RESOLVED);
        if (mod) {
          server.moduleGraph.invalidateModule(mod);
          server.ws.send({ type: 'full-reload' });
        }
      };
      server.watcher.on('add', refresh).on('unlink', refresh);
    },
  };
}

/**
 * Serves MediaPipe's WASM engine (Smart mirror face tracking) from the app itself at ./mediapipe/,
 * straight from node_modules: in dev through the dev server, in the build as emitted files.
 * No CDN, so no third party ever sees a request from the child's device.
 */
function mediapipeWasm(): Plugin {
  const dir = path.resolve('node_modules/@mediapipe/tasks-vision/wasm');
  const FILES = ['vision_wasm_internal.js', 'vision_wasm_internal.wasm'];
  const type = (f: string) => (f.endsWith('.wasm') ? 'application/wasm' : 'text/javascript');
  return {
    name: 'lexino-mediapipe-wasm',
    configureServer(server) {
      server.middlewares.use('/mediapipe', (req, res, next) => {
        const name = (req.url ?? '').split('?')[0].replace(/^\//, '');
        if (!FILES.includes(name)) return next();
        res.setHeader('Content-Type', type(name));
        fs.createReadStream(path.join(dir, name)).pipe(res);
      });
    },
    generateBundle() {
      for (const f of FILES) this.emitFile({ type: 'asset', fileName: `mediapipe/${f}`, source: fs.readFileSync(path.join(dir, f)) });
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [
    react(),
    audioManifest(),
    mediapipeWasm(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg'],
      manifest: {
        name: 'Lexino',
        short_name: 'Lexino',
        description: 'Speech games for little talkers',
        theme_color: '#ffc83d',
        background_color: '#c4e9ff',
        display: 'standalone',
        orientation: 'any',
        start_url: './',
        icons: [
          { src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        globIgnores: ['mediapipe/**'], // big engine files: cached on first use (below), not precached at install
        runtimeCaching: [
          {
            urlPattern: ({ url }) => /\/(audio|images|models|mediapipe)\//.test(url.pathname),
            handler: 'CacheFirst',
            options: { cacheName: 'lexino-media', expiration: { maxEntries: 800 } },
          },
        ],
      },
    }),
  ],
  test: { environment: 'node' },
});
