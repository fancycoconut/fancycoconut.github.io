# fancycoconut.github.io

A raft drifting forever on an open ocean, with a day/night cycle. Plain HTML + ES modules + Three.js from a CDN, so there is no build step: GitHub Pages serves it as is.

## Run locally

```sh
python3 -m http.server 8000   # then open http://localhost:8000
```

Handy URL params: `?t=0.48` (start time: 0 sunrise, 0.25 noon, 0.5 sunset, 0.75 midnight), `?speed=20`, `?day=60`, `?visitors=5` (seconds until visitors appear).

## Configure

Edit `src/config.js`: LinkedIn URL, day length (default 5 minutes), bottle messages, drift speed, cloud cover, visitor timing.

## Add a visitor

Create `src/visitors/<name>.js` exporting `{ id, weight, canAppear(env), create(ctx) }`, where `create` returns an object with `update(dt, env)` (return `false` when it has left) and `dispose()`. Register it in `src/visitors/index.js`. Only one visitor is on screen at a time, and the gap timer only runs while the ocean is empty.
