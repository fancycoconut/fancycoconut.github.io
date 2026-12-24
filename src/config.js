// All the knobs for the scene. URL params override some of them for testing:
//   ?t=0.48       start time of day (0 sunrise, 0.25 noon, 0.5 sunset, 0.75 midnight)
//   ?speed=20     time multiplier for the day/night cycle
//   ?day=60       day length in seconds
//   ?visitors=5   seconds until the first visitor (and between visitors)
//   ?visitor=dolphins  always pick this visitor (bottle, gulls, dolphins, flying-fish, whale)
//   ?landmarks=5  seconds until the first landmark (island, ship...) and between them
//   ?landmark=iceberg  always pick this landmark (island, iceberg, garbage, cruise, tanker, plane, ufo)
//   ?weather=rain force a weather (clear, fair, breezy, overcast, fog, rain, storm)
//   ?guests=5     seconds until the first special guest (gull, mermaid, tiger) and between them
//   ?guest=tiger  always pick this guest (gull, mermaid, tiger)
//   ?closeup      start with the close-up camera on the raft (cheat key Shift+Alt+F)
//   ?wreck        put the sunken pirate ship in view (with ?sea=shallow)
//   ?sea=choppy   force a sea state (glassy, calm, normal, choppy, rough, storm, shallow)
export const CONFIG = {
  dayLengthSeconds: 300,
  startTimeOfDay: 0.12,

  linkedinUrl: 'https://www.linkedin.com/in/kawaiw/',
  githubUrl: 'https://github.com/fancycoconut', // opened by the lantern
  cvUrl: 'https://fancycoconut.github.io/cv/', // opened by the poster on the sail

  // Every so often something clickable lights up and shows its name (src/hints.js). Seconds.
  hints: {
    firstDelay: 4,
    firstRound: 3,        // the raft's poster, crate and lantern, one after another
    firstRoundGap: 1.5,
    showSeconds: 3,
    gap: [40, 70],        // between reminders after that
  },

  // Messages carried by floating bottles; one is picked at random.
  bottleMessages: [
    { label: 'My CV', url: 'https://fancycoconut.github.io/cv/' },
    { label: 'My Software Factory - Code Foundry', url: 'https://github.com/fancycoconut/code-foundry-oss' },
  ],

  // How likely each spell of shallow water is to have a sunken pirate ship in it (src/reef/wreck/).
  wreckChance: 0.35,

  // How fast the raft drifts across the water (m/s). Water and floating things move the other way.
  drift: { x: 0.35, z: 0.06 },

  cloudCover: 0.38,     // starting cloud cover; the weather takes over from here (src/weather.js)
  cloudWind: { x: 0.004, z: 0.0015 },

  // Visitors (bottles, gulls, dolphins, fish, a whale) are rare, like the real open ocean.
  // Timers only run while nothing else is visiting.
  visitors: {
    firstDelay: [35, 80],
    gap: [80, 220],
  },

  // The countdowns to landmarks and guests carry on over visits (src/savedWait.js).
  // Landmarks far out: islands, icebergs, a garbage patch, ships, a plane, a UFO (src/landmarks/).
  landmarks: {
    // Super rare: roughly once a "month" of scene days (see dayLengthSeconds).
    firstDelayDays: [10, 30],
    gapDays: [25, 35],
    distance: [110, 220],   // metres from the camera
    crossSeconds: [100, 180],
  },

  // Special guests that come aboard the raft (src/guests/): a gull that lands on the crate,
  // a mermaid who sits on the edge, a tiger. Rarer than landmarks; the gull is the least rare.
  guests: {
    firstDelayDays: [40, 80],
    gapDays: [50, 90],
  },

  maxPixelRatio: 2,
};
