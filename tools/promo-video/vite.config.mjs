// Builds the promo videos' phone (rig.html) and the app on it (the how-to-play video's phone.html) into BUILD_DIR.
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';

const here = (f) => fileURLToPath(new URL(f, import.meta.url));

export default defineConfig({
  root: here('..'),
  base: './',
  logLevel: 'warn',
  publicDir: here('../howto-video/public'),
  plugins: [preact()],
  define: { 'import.meta.env.PROD': 'false' }, // no service worker on set
  build: {
    outDir: process.env.BUILD_DIR ?? '/tmp/promo/stage',
    emptyOutDir: true,
    target: 'esnext',
    minify: false,
    chunkSizeWarningLimit: 5000,
    rollupOptions: { input: { rig: here('rig.html'), phone: here('../howto-video/phone.html') } },
  },
});
