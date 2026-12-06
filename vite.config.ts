import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig, loadEnv } from 'vite';
import { handleScan } from './server/scanHandler.ts';

const BUILD_ID = Date.now().toString(36);
const MAX_SCAN_BODY_BYTES = 2 * 1024 * 1024;

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');

  return {
    plugins: [
      react(),
      tailwindcss(),
      {
        name: 'inject-build-id',
        transformIndexHtml(html) {
          return html.replace('</head>', `<meta name="build-id" content="${BUILD_ID}"></head>`);
        },
      },
      {
        name: 'scan-api-dev',
        configureServer(server) {
          server.middlewares.use((req, res, next) => {
            if (req.method !== 'POST' || req.url?.split('?')[0] !== '/api/scan') {
              next();
              return;
            }

            const send = (status: number, body: unknown) => {
              res.statusCode = status;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify(body));
            };

            const chunks: Buffer[] = [];
            let size = 0;
            let aborted = false;

            req.on('data', (chunk: Buffer) => {
              if (aborted) return;
              size += chunk.length;
              if (size > MAX_SCAN_BODY_BYTES) {
                aborted = true;
                send(413, { error: 'Ukuran gambar terlalu besar.' });
                return;
              }
              chunks.push(chunk);
            });

            req.on('end', async () => {
              if (aborted) return;
              let body: unknown;
              try {
                body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
              } catch {
                send(400, { error: 'Permintaan tidak valid.' });
                return;
              }
              const authHeader = req.headers.authorization ?? '';
              const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
              try {
                const result = await handleScan(body, idToken, {
                  geminiApiKey: env.GEMINI_API_KEY,
                  geminiModel: env.GEMINI_MODEL,
                });
                send(result.status, result.body);
              } catch (error) {
                console.error('[scan] Unexpected error', error);
                send(500, { error: 'Terjadi kesalahan di server.' });
              }
            });

            req.on('error', () => {
              if (aborted) return;
              aborted = true;
              send(400, { error: 'Permintaan tidak valid.' });
            });
          });
        },
      },
    ],
    define: {
      __BUILD_ID__: JSON.stringify(BUILD_ID),
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
