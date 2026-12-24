// Register new visitors here. Each one exports:
//   id         unique name
//   weight     relative chance of being picked
//   canAppear  (env) => boolean, env has sunElevation, night (0..1), shallow (0..1) and weather (a WEATHER name)
//   create     (ctx, env) => { update(dt, env) -> stillAlive, dispose() }
import bottle from './bottle.js';
import gulls from './gulls.js';
import dolphins from './dolphins.js';
import flyingFish from './flyingFish.js';
import whale from './whale.js';

export const VISITORS = [bottle, gulls, dolphins, flyingFish, whale];
