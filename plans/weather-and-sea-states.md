# Sea states and weather

## Problem

`src/waves.js` used six fixed Gerstner waves: same directions, lengths and steepness forever, so the sea reads as one repeating pattern.

## Goals

- The sea has distinct states (glassy, calm, normal, choppy, rough, storm) that blend smoothly.
- Even within one state the sea never looks static: sets of bigger waves, slowly shifting wind.
- A weather system changes on its own, **rarely and randomly**. Fair weather is the norm; bad weather is an occasional event and storms are rare.
- Cheat keys let the owner force any sea state or weather for testing.

## Sea states

| State | Swell | Wind sea | Spread | Ripples | Foam |
|---|---|---|---|---|---|
| Glassy | low, long | almost none | narrow | very faint | none |
| Calm | gentle | light | narrow | soft | little |
| Normal | moderate | moderate | medium | normal | normal |
| Choppy | moderate | strong, short | wide | strong | whitecaps |
| Rough | big | strong | medium | strong | heavy |
| Storm | very big | very strong | wide | strongest | very heavy |
| Shallow | small | light | medium | soft | little |

**Shallow** is drifting over a reef: the water turns clear and turquoise near the raft, and a rippled sandy seabed shows through, with rock outcrops covered in coral (staghorn, table, brain, boulder, sea fans, tube sponges), seagrass meadows and small schools of fish. The surface ripples bend the view, caustics play over everything, the reef and raft cast shadows on the sand, and the water absorbs red with depth. Code is in `src/reef/`: `shapes.js` (geometry), `textures.js` (baked detail and caustics), `shaders.js`, `index.js` (planting, culling, shadows). The reef scrolls with the drift and fades into deep water with distance. It comes up rarely on its own (about 6% of automatic picks), and in step 2 clear or fair weather can lead to it.

Rough and storm are only reached through weather (or cheats).

### How it works (step 1)

- Waves are split into a **swell** group (long, steady direction) and a **wind sea** group (shorter, spread in direction).
- Wavelengths and directions are fixed, so phases never jump. Only each wave's steepness changes over time:
  - **Preset blend:** the current state eases towards the target state (about 25 s; cheats are faster).
  - **Wind alignment:** a wind angle drifts slowly; wind waves aligned with it get stronger, so the dominant direction shifts over minutes. Spread controls how much off-wind waves stay.
  - **Wave groups:** each wave's amplitude breathes on its own slow period (45–110 s), so sets of bigger waves come and go.
  - Total steepness is capped so Gerstner crests never loop over.
- The shader and the CPU buoyancy (`sampleWater`) read the same per-frame values, so the raft and floating things stay on the surface.
- Ripple strength and foam amount come from the state as uniforms.

## Weather (steps 2–4)

A weather director, like the visitors director, owns the current weather and sets the target sea state, cloud cover, cloud wind and fog.

| Weather | Sea | Clouds | Extras |
|---|---|---|---|
| Clear | glassy / calm | 0.1–0.3 | bright glint |
| Fair (default) | normal / calm | 0.3–0.5 | current scene |
| Breezy | choppy | 0.4–0.6, faster | whitecaps |
| Overcast | calm / normal | 0.8–1.0 | flat grey light |
| Fog | calm | — | thick distance fog |
| Rain | choppy | 0.9 | rain streaks, rain rings, drips on raft |
| Storm | rough / storm | 1.0, dark | heavy rain, lightning, gusts |

### Rarity

- Holds are long (2–10 minutes depending on the weather) with about 30 s blends.
- Transitions (`NEXT` in `src/weather.js`) heavily favour fair and clear. Bad weather only escalates step by step (fair → overcast → rain → storm) and falls back to fair, overcast or breezy; a storm only grows out of rain and always settles back to rain.
- Simulated over 2000 hours: fair 44%, clear 21%, overcast 10%, breezy 10%, rain 7%, fog 5%, **storm 1.8%: about one storm every 3 hours**, lasting 2–4 minutes.
- Fog is three times as likely around dawn.
- Visitors check the weather: gulls stay away in rain, fog and storms; dolphins and flying fish skip storms.
- Weather also greys and darkens the sky, sun and water (gloom), drives cloud cover and cloud speed, and fog closes the horizon in on everything.

## Cheats

Hold **Shift + Alt** (Shift + Option on Mac):

| Key | Effect |
|---|---|
| 1–7 | Sea: glassy, calm, normal, choppy, rough, storm, shallow |
| 0 | Sea back to automatic |
| Q W E R T Y U | Weather: clear, fair, breezy, overcast, fog, rain, storm |
| P | Weather back to automatic |
| L | Lightning strike now |

A small on-screen label shows what was forced. URL params do the same: `?sea=choppy`, `?weather=storm`. A forced sea state wins over the weather's choice until 0 hands it back.

## Steps

1. **Sea states** ✅: presets, blending, wind drift, wave groups, sea cheats and `?sea=`. Shallow added as a seventh state.
2. **Weather director** ✅: drives sea state, clouds, gloom, fog; weather cheats and `?weather=`. Rain and lightning amounts are already blended, ready for steps 3–4.
3. **Rain** ✅: 9000 shader-animated streaks that lean with the wind (rain uses ~65%, storms all of them), expanding rain rings in the water shader, and small splashes on the raft deck.
4. **Storm** ✅: lightning every 4–16 s (1–3 flickers, ~60% with a forked bolt on the horizon) that lights the clouds, their reflection and the raft; gusts that surge the wind, cloud speed, rain slant and spray; foam streaks along the wind and spray torn off crests. Shift+Alt+L strikes on demand.
5. **Fog** ✅: drifting fog banks (fog thickness varies in patches over the water and in height around the horizon, moving with the wind), fog that breathes so the horizon opens up now and then, low mist wisps drifting over the water, and a lantern halo plus lantern-lit mist around the raft at night in fog or rain.
