# LatchFold site

Product site for [LatchFold](https://github.com/benjaminmue/latchfold), built for GitHub Pages at `latchfold.bebamu.ch`. One page: a scroll-driven three.js scene of the folder being locked and unlocked, followed by plain sections for features, how it works, the security model, limits and installation.

## Commands

```sh
npm ci
npm run dev        # dev server
npm run build      # production build in dist/
npm run preview    # serve dist/
```

## Structure

| Path | Contents |
|---|---|
| `index.html` | All text content and meta tags |
| `public/boot.js` | Runs before first paint and decides between the 3D stage and the static layout |
| `src/main.js` | Scroll mapping, text reveal, lazy loading and pausing of the scene |
| `src/timeline.js` | Pure function from scroll progress to the pose of the folder (no three.js) |
| `src/scene/` | The three.js scene: `model.js` (geometry and materials), `geometry.js`, `textures.js`, `index.js` (renderer, lighting, springs) |
| `src/style.css` | Styles for both layouts, light and dark |
| `scripts/shots.mjs` | Renders the stills, the social card and the icons; takes the review screenshots |
| `.github/workflows/pages.yml` | Build and deploy to GitHub Pages |

## How the page degrades

- **3D stage:** used when WebGL is available and the visitor has not asked for reduced motion. three.js is loaded as one lazy chunk after the text has painted.
- **Static layout:** used with `prefers-reduced-motion`, without WebGL, without JavaScript and after a lost WebGL context. Each section shows a pre-rendered still from `public/stills/`.

## Regenerating the rendered assets

The stills (`public/stills/beat-N.webp`), the social card (`public/og.png`) and the PNG icons are rendered from the scene and the SVG icon. After changing the scene:

```sh
npm run build && npm run preview -- --port 4318 &
npm run shots -- assets http://localhost:4318/
npm run build                                      # picks up the new files
npm run shots -- hq http://localhost:4318/         # review screenshots in hq-shots/
```

`hq-shots/checks.json` holds the measured Touch ID button size per frame, the frame rate during a scroll and the transfer size. `hq-shots/console.json` lists console errors and failed checks and has to be empty.

## Security

The build adds a Content-Security-Policy that allows only the site's own origin (`vite.config.js`). The page has no inline scripts or styles, no third-party requests, no cookies and no analytics.

## Licence

[MIT](LICENSE). Copyright (c) 2026 Benjamin Müller.
