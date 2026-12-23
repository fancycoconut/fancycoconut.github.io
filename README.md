# fancycoconut.github.io

A raft drifting forever on an open ocean, with a day/night cycle. Plain HTML + ES modules + Three.js from a CDN, so there is no build step: GitHub Pages serves it as is.

## Run locally

```sh
python3 -m http.server 8000   # then open http://localhost:8000
```

Handy URL params: `?t=0.48` (start time: 0 sunrise, 0.25 noon, 0.5 sunset, 0.75 midnight), `?speed=20`, `?day=60`, `?visitors=5` (seconds until visitors appear), `?sea=choppy` (force a sea state: glassy, calm, normal, choppy, rough, storm, shallow), `?weather=fog` (force weather: clear, fair, breezy, overcast, fog, rain, storm).

Cheat keys: hold Shift + Alt (Option on Mac) and press 1–7 to force a sea state (0 hands it back to the weather), Q W E R T Y U to force a weather (P for automatic), L for a lightning strike, Z X C V B N to bring in a landmark (island, iceberg, garbage patch, volcano, cruise ship, tanker) and M to send it away. Landmarks are otherwise very rare: about one every 25–35 scene days (~2–3 hours of viewing). See `plans/weather-and-sea-states.md`.

## Configure

Edit `src/config.js`: LinkedIn URL, day length (default 5 minutes), bottle messages, drift speed, cloud cover, visitor timing.

## Add a visitor

Create `src/visitors/<name>.js` exporting `{ id, weight, canAppear(env), create(ctx) }`, where `create` returns an object with `update(dt, env)` (return `false` when it has left) and `dispose()`. Register it in `src/visitors/index.js`. Only one visitor is on screen at a time, and the gap timer only runs while the ocean is empty.
