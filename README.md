# LatchFold site

Product site for [LatchFold](https://github.com/benjaminmue/latchfold), built for GitHub Pages at `latchfold.bebamu.ch`. One page: a scroll-driven three.js scene of the folder being locked and unlocked, followed by plain sections for screenshots, features, how it works, the security model, limits and installation.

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
| `src/main.js` | Scroll mapping, text reveal (pinned beside the folder from 1100 x 740 px, scrolling past below that), lazy loading and pausing of the scene |
| `src/timeline.js` | Pure function from scroll progress to the pose of the folder (no three.js) |
| `src/scene/` | The three.js scene: `model.js` (geometry and materials), `geometry.js`, `textures.js`, `index.js` (renderer, lighting, springs) |
| `src/style.css` | Styles for both layouts, light and dark |
| `public/screens/` | Screenshots of Finder and of the app's windows for the story and the “In use” section |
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
npm run shots -- hq http://localhost:4318/         # review screenshots, outside the repository
```

Review screenshots, the video and the measurements are not part of the repository. The script writes them to `../latchfold-site-review/hq-shots/` (or to `$LATCHFOLD_REVIEW_DIR/hq-shots/`). `checks.json` there holds the measured Touch ID button size per frame, the frame rate during a scroll and the transfer size. `console.json` lists console errors and failed checks and has to be empty. `npm run shots -- screens <url>` takes only the pictures of the screenshots section.

## Screenshots of the app

The pictures in `public/screens/` are real, not generated:

- **App windows** (`wizard-recovery-codes`, `unlock-panel`, `settings-wrong-password`): the snapshots the app's own end-to-end check draws (`scripts/e2e-check.sh --snapshots` in the app repository, `dist/snapshots/en/`), at 1x. The line under the title showed the temporary folder of that check; it was redrawn as `/…/Projects` by moving the app's own glyphs. The settings picture is cropped, the narrow variant shows the rule rows only. `settings-auto-lock` is a crop of the three options of the auto-lock section; that snapshot shows no path.
- **Finder** (`finder-before`, `finder-locked`): window captures of a demo folder, cropped to the icons so that no sidebar, toolbar or path is in the picture. The locked item is an empty demo package with the `.latchfold` extension; macOS draws it with the icon of the installed app. Its label was taken from the first capture, because the capturing Mac shows all filename extensions and LatchFold hides this one.
- **Right-click menu:** drawn in HTML and CSS and labelled as a drawing.
- **Key diagram** (story, “Encrypted”): HTML and CSS, no picture. Its statements come from the security model in the app's README.

Rules for new pictures: demo names only, no user name, no home path, no sidebar, no menu bar, no Dock, no wallpaper, and no metadata in the file (`cwebp -lossless -metadata none`).

## Security

The build adds a Content-Security-Policy that allows only the site's own origin (`vite.config.js`). The page has no inline scripts or styles, no third-party requests, no cookies and no analytics.

## Licence

[MIT](LICENSE). Copyright (c) 2026 Benjamin Müller.
