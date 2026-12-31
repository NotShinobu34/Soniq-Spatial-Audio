import { defineConfig, loadEnv, type Plugin, type Connect } from 'vite';
import type { ServerResponse } from 'node:http';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import {
  handleMusicEntityRequest,
  handleMusicSearchRequest,
  handleMusicSuggestionsRequest,
} from './server/ytMusicBackend';
import {
  handleYouTubeConfigStatusRequest,
  handleYouTubeEntityRequest,
  handleYouTubeSearchRequest,
} from './server/youtubeDataApiBackend';

function soniqMusicApiPlugin(): Plugin {
  const attachMiddleware = (middlewares: Connect.Server) => {
    middlewares.use(
      '/api/music',
      async (req: Connect.IncomingMessage, res: ServerResponse, next: Connect.NextFunction) => {
        try {
          const target = req.originalUrl || req.url || '/';
          const url = new URL(target, 'http://localhost:5173');
          let webRes: Response;

          if (url.pathname.endsWith('/suggestions')) {
            webRes = await handleMusicSuggestionsRequest(url);
          } else if (url.pathname.endsWith('/search')) {
            webRes = await handleMusicSearchRequest(url);
          } else if (url.pathname.endsWith('/entity')) {
            webRes = await handleMusicEntityRequest(url);
          } else {
            next();
            return;
          }

          res.statusCode = webRes.status;
          webRes.headers.forEach((val, key) => {
            res.setHeader(key, val);
          });
          res.end(await webRes.text());
        } catch (err) {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json');
          res.end(
            JSON.stringify({
              error: err instanceof Error ? err.message : 'Music API error',
            })
          );
        }
      }
    );

    middlewares.use(
      '/api/youtube',
      async (req: Connect.IncomingMessage, res: ServerResponse, next: Connect.NextFunction) => {
        try {
          const target = req.originalUrl || req.url || '/';
          const url = new URL(target, 'http://localhost:5173');
          let webRes: Response;

          if (url.pathname.endsWith('/status')) {
            webRes = handleYouTubeConfigStatusRequest();
          } else if (url.pathname.endsWith('/search')) {
            webRes = await handleYouTubeSearchRequest(url);
          } else if (url.pathname.endsWith('/entity')) {
            webRes = await handleYouTubeEntityRequest(url);
          } else {
            next();
            return;
          }

          res.statusCode = webRes.status;
          webRes.headers.forEach((val, key) => {
            res.setHeader(key, val);
          });
          res.end(await webRes.text());
        } catch (err) {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json');
          res.end(
            JSON.stringify({
              error: err instanceof Error ? err.message : 'YouTube API error',
            })
          );
        }
      }
    );
  };

  return {
    name: 'soniq-music-api-middleware',
    configureServer(server) {
      attachMiddleware(server.middlewares);
    },
    configurePreviewServer(server) {
      attachMiddleware(server.middlewares);
    },
  };
}

/**
 * Loads ONLY server-side `YOUTUBE_DATA_API_*` variables from `.env*` into
 * `process.env` without overriding pre-existing shell variables and without
 * exposing any secret to Vite's client bundle (`VITE_*` untouched).
 */
function hydrateServerYouTubeEnv(mode: string): void {
  const loaded = loadEnv(mode, process.cwd(), ['YOUTUBE_DATA_API_']);
  for (const [k, v] of Object.entries(loaded)) {
    if (!process.env[k] && typeof v === 'string' && v.trim()) {
      process.env[k] = v.trim();
    }
  }
}

export default defineConfig(({ mode }) => {
  hydrateServerYouTubeEnv(mode);
  return {
    plugins: [react(), tailwindcss(), soniqMusicApiPlugin()],
    build: {
      rollupOptions: {
        output: {
          manualChunks: {
            'vendor-react': ['react', 'react-dom', 'motion', 'lucide-react'],
            'vendor-three': ['three', '@react-three/fiber', '@react-three/drei'],
            'vendor-scroll': ['gsap', 'lenis'],
          },
        },
      },
    },
  };
});
