# Frame rate

Status: planned, not started.

## Problem

Nearly all the frame time is the water's per-pixel shader. Scripting outside rendering takes about 0.1 ms a frame, so faster JavaScript or WebAssembly would not help.

Median frame times at 1920×1080 on an Intel UHD 770 (60 fps needs under 16.7 ms):

| | Normal sea | Storm | Shallow reef |
|---|---|---|---|
| Now | 26 ms | 62 ms | 38 ms |
| Without water | 7 ms | 12 ms | 18 ms |
| MSAA off | 20 ms | 42 ms | not tested |
| 75% resolution | 17 ms | 40 ms | 27 ms |
| Both | 13 ms | 27 ms | not tested |

## Goals

- 60 fps in normal seas on integrated graphics, and at least 30 fps in storms.
- Fast devices keep full quality.
- No build step.

## Steps

Each step ships on its own. Measure before and after, and compare screenshots.

1. **Adaptive resolution** (`src/main.js`). Watch the frame time over a second or two. When it is slow, lower the pixel ratio a step; raise it again when there is clear room. Leave a gap between the two limits so it never flips back and forth, set a floor of about 0.6, and ignore the first seconds and hidden tabs. `splash.setViewport` has to follow the new ratio.
2. **MSAA off.** Compare the raft's ropes, mast and edges first. If they look too jagged, keep it on only for low-density screens; it can only be chosen when the page loads.
3. **Cheaper water noise** (`src/water.js`, `src/glsl.js`). Read the noise for ripples, foam and clouds from a small repeating texture instead of computing it for every pixel. This is the largest job, and it should help storms most. The gain is not measured yet, so try the foam and the rain rings first.
4. **Lighter reef** (`src/reef/`). Shallow water goes from about 330,000 to 940,000 triangles. Simplify distant coral further, and use fewer patches on slow devices.

## Decided against

- **WebAssembly**: the CPU is not the limit.
- **WebGPU**: a port of every shader for about the same cost per pixel.
- **Drawing the sky after the water**: saves only about 2 ms.

## How to measure

Stop the animation loop, render the same frame repeatedly, and force the GPU to finish each time with a 1-pixel `gl.readPixels`. Take medians and alternate the variants. Counting frames with the frame limit off gave misleading numbers. Check which graphics card the browser uses at `chrome://gpu`.
