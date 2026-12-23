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

**Shallow** is drifting over a reef: the water turns clear and turquoise near the raft, and a sandy seabed (ripples, rocks, seagrass, caustics) with 3D coral (brain, branching, fans, tubes, swaying weed) shows through. The reef scrolls with the drift and fades into deep water with distance. It comes up rarely on its own (about 6% of automatic picks), and in step 2 clear or fair weather can lead to it.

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

- Holds are long (about 4–10 minutes) with about 30 s blends.
- Next weather is drawn from weighted transitions that heavily favour fair, clear and calm: roughly fair 45%, clear 20%, overcast 12%, breezy 10%, fog 7%, rain 5%, storm ~1%.
- Bad weather only escalates step by step (fair → overcast → rain → storm) and always falls back to fair afterwards; a storm can't follow straight from clear.
- Storm needs rain to be the current weather and has a low roll; expected about once an hour or less.
- Fog is more likely around dawn.
- Visitors check the weather: gulls skip storms, dolphins prefer calm.

## Cheats

Hold **Shift + Alt** (Shift + Option on Mac):

| Key | Effect |
|---|---|
| 1–7 | Sea: glassy, calm, normal, choppy, rough, storm, shallow |
| 0 | Sea back to automatic |
| Q W E R T Y U | Weather: clear, fair, breezy, overcast, fog, rain, storm (step 2) |
| P | Weather back to automatic (step 2) |

A small on-screen label shows what was forced. URL params do the same: `?sea=choppy`, `?weather=storm` (step 2).

## Steps

1. **Sea states**: presets, blending, wind drift, wave groups, sea cheats and `?sea=`. Until weather exists, the sea wanders on its own between glassy, calm, normal, choppy and shallow (mostly normal and calm).
2. **Weather director**: drives sea state, clouds, fog; weather cheats and `?weather=`.
3. **Rain**: particles and rain rings on the water.
4. **Storm**: lightning, gusts, heavy foam.
