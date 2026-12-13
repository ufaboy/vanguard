// Builds the static SEO pages (site/src/pages) into dist/site together with an untouched copy of
// public/ (the game, CSS, images, maps, page scripts). Vite never bundles anything from public/.
import { defineConfig } from 'astro/config';

export default defineConfig({
  site: 'https://battletank.online',
  publicDir: '../public',
  outDir: '../dist/site',
  // Keeps today's files and URLs: about.html -> /about, es/index.html -> /es/.
  build: { format: 'preserve' },
  compressHTML: false,
  devToolbar: { enabled: false },
  vite: {
    plugins: [
      {
        name: 'battlefield-clean-url-dev',
        configureServer(server) {
          server.middlewares.use((req, res, next) => {
            if (req.url) {
              const workshopSlash = req.url.match(/^(\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?workshop)\/(\?.*)?$/);
              if (workshopSlash) {
                res.statusCode = 308;
                res.setHeader('Location', workshopSlash[1] + (workshopSlash[2] || ''));
                res.end();
                return;
              }
              req.url = req.url.replace(/^\/editor\/?(?=\?|$)/, '/editor/index.html');
            }
            if (req.url && /^\/battlefield(?:\?|$)/.test(req.url)) {
              req.url = req.url.replace(/^\/battlefield/, '/battlefield.html');
            }
            next();
          });
        },
      },
    ],
  },
});
