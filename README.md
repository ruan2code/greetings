# Neujahrsgruß von der Nordsee

A small New Year's card: an East Frisian beach at night. A click on the lighthouse starts the fireworks and shows the greeting; after that, a click anywhere launches a rocket.
Plain HTML, CSS and JavaScript with [Three.js](https://threejs.org) 0.188.0 (MIT, in `vendor/`). No build step, tracking or external requests.

## Add your name

Append `?von=` to the link:

    https://<user>.github.io/<repo>/?von=Anna

For two names: `?von=Anna%20und%20Jan`. The name is part of the link, so anyone with the link can read it.

## Run locally

    npx http-server -c-1

Then open http://localhost:8080/?von=Anna. Opening `index.html` directly as a file does not work, because browsers block JavaScript modules there.

## Publish on GitHub Pages

Push to `main`, then choose **Settings → Pages → Deploy from a branch → `main` / `(root)`**.

## Files

- `index.html`, `style.css`: page and text
- `main.js`: name, clicks, mute button
- `scene.js`: beach and fireworks
- `sound.js`: waves and bangs
- `vendor/three.module.min.js`: made from the npm package with `esbuild build/three.module.js --bundle --minify --format=esm`
