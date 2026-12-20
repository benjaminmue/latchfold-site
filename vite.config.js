import { defineConfig } from 'vite';

// Relative base so dist/ works from any static host path (GitHub Pages
// project page, custom domain or a plain file server).
export default defineConfig({
  base: './',
  build: {
    target: 'es2022',
    // three.js is one lazy chunk of about 570 kB (142 kB gzip).
    chunkSizeWarningLimit: 700,
  },
});
