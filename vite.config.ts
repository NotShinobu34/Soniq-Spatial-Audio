import { defineConfig, type Plugin, type Connect } from 'vite';
import type { ServerResponse } from 'node:http';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import {
  handleMusicEntityRequest,
  handleMusicSearchRequest,
  handleMusicSuggestionsRequest,
} from './server/ytMusicBackend';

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

export default defineConfig({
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
});
