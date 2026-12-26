// Builds the filming stage (stage.html and phone.html) into BUILD_DIR, outside the site. See README.md.
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';

const here = (f) => fileURLToPath(new URL(f, import.meta.url));

export default defineConfig({
  root: here('.'),
  base: './',
  logLevel: 'warn',
  publicDir: here('public'),
  plugins: [preact()],
  define: { 'import.meta.env.PROD': 'false' }, // no service worker on set
  build: {
    outDir: process.env.BUILD_DIR ?? '/tmp/tq-howto/stage',
    emptyOutDir: true,
    target: 'esnext',
    minify: false,
    chunkSizeWarningLimit: 5000,
    rollupOptions: { input: { stage: here('stage.html'), phone: here('phone.html') } },
  },
});
