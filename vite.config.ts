import { defineConfig, type Plugin } from 'vite';
import preact from '@preact/preset-vite';
import { SITE_URL, aiFiles, guideHtml, jsonLd } from './src/ai/guide';
import { promoPages } from './src/promo/page';

/**
 * The guide to Tag Quest for AI assistants and search engines (src/ai/guide.ts), built from the game's own rules:
 * llms.txt, llms-full.txt, index.md, robots.txt and sitemap.xml at the site root, plus the same guide inside
 * index.html (in <noscript>, for readers that don't run JavaScript) and JSON-LD in its head.
 */
function aiGuide(): Plugin {
  const builtAt = new Date();
  const types: Record<string, string> = { txt: 'text/plain; charset=utf-8', md: 'text/markdown; charset=utf-8', xml: 'application/xml; charset=utf-8' };
  return {
    name: 'tq-ai-guide',
    transformIndexHtml: {
      order: 'pre',
      handler(html) {
        const ld = JSON.stringify(jsonLd()).replace(/</g, '\\u003c');
        return html
          .replaceAll('{{SITE}}', SITE_URL)
          .replace('<!-- ai:jsonld -->', `<script type="application/ld+json">${ld}</script>`)
          .replace('<!-- ai:guide -->', guideHtml(builtAt));
      },
    },
    generateBundle() {
      for (const [fileName, source] of Object.entries(aiFiles(builtAt))) this.emitFile({ type: 'asset', fileName, source });
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const name = (req.url ?? '').split('?')[0].replace(/^\//, '');
        const file = aiFiles(builtAt)[name];
        if (file === undefined) return next();
        res.setHeader('Content-Type', types[name.split('.').pop() ?? ''] ?? 'text/plain; charset=utf-8');
        res.end(file);
      });
    },
  };
}

/** A page of its own for each promo video, to send to people (src/promo/page.ts). */
function promoVideoPages(): Plugin {
  return {
    name: 'tq-promo-pages',
    generateBundle(_, bundle) {
      const font = Object.keys(bundle).find((f) => /inter-latin-wght-normal-.*\.woff2$/.test(f));
      for (const [fileName, source] of Object.entries(promoPages(font))) this.emitFile({ type: 'asset', fileName, source });
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const page = promoPages()[`${(req.url ?? '').split('?')[0].replace(/^\//, '').replace(/\.html$/, '')}.html`];
        if (page === undefined) return next();
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.end(page);
      });
    },
  };
}

// Relative base so the same build works on GitHub Pages (/tagquest/), any sub-path, or a custom domain.
export default defineConfig({
  base: './',
  plugins: [preact(), aiGuide(), promoVideoPages()],
  build: {
    target: 'es2020',
    sourcemap: true,
    chunkSizeWarningLimit: 1500,
    rollupOptions: {
      output: {
        manualChunks: { maplibre: ['maplibre-gl'] },
      },
    },
  },
  server: { host: true, port: 5173 },
  preview: { host: true, port: 4173 },
});
