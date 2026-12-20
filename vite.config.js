import { defineConfig } from 'vite';

// Everything is served from the site's own origin: no inline scripts or
// styles, no third-party hosts. The policy is only added to the build,
// because the dev server injects styles inline for hot reloading.
const CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

const contentSecurityPolicy = {
  name: 'latchfold-csp',
  apply: 'build',
  transformIndexHtml: () => [
    {
      tag: 'meta',
      attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP },
      injectTo: 'head-prepend',
    },
  ],
};

// Relative base so dist/ works from any static host path (GitHub Pages
// project page, custom domain or a plain file server).
export default defineConfig({
  base: './',
  plugins: [contentSecurityPolicy],
  build: {
    target: 'es2022',
    // The three.js renderer is one lazy chunk well above the default
    // 500 kB warning limit; it cannot be split further in a useful way.
    chunkSizeWarningLimit: 700,
  },
});
