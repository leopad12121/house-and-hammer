// The AI skip. Rather than scripting shot types, it searches: candidate
// angles, weights and curl directions are each simulated on the real
// physics, the resulting board is valued from the AI's side, and the best
// few are refined. Draws, guards, freezes, takeouts and peels all fall out
// of the valuation. A human-like release error is then added, wider on
// Club difficulty, tighter on Pro, so matches stay close but beatable.

import { SHEET, simulateShot, scoreBoard, houseDistance } from './physics.js';

// How good is this board for `team`? Points counting dominate, then shot
// stone proximity, stones in the house, and guards standing in front of
// the rings. A wasted stone (hogged or through the house) costs a little.
export function evaluate(stones, team, thrownStone = null) {
  const opp = 1 - team;
  const score = scoreBoard(stones);
  let value = 0;
  if (score.scorer === team) value += score.points * 1.15;
  if (score.scorer === opp) value -= score.points * 1.15;
  // Shot stone: being closest matters even before points are counted.
  if (score.best[team] < Infinity) value += 0.55 * Math.exp(-score.best[team] * 1.6);
  if (score.best[opp] < Infinity) value -= 0.55 * Math.exp(-score.best[opp] * 1.6);

  let guards = [0, 0];
  for (const s of stones) {
    if (s.dead) continue;
    const d = houseDistance(s);
    if (d < Infinity) {
      const w = 0.34 * (1 - d / (SHEET.houseR + 0.4));
      value += s.team === team ? w : -w;
      // A stone tucked behind the tee is hard to remove: worth extra.
      if (s.y > SHEET.teeY + 0.25) value += s.team === team ? 0.1 : -0.1;
    } else if (s.y > SHEET.hogY && s.y < SHEET.teeY - SHEET.houseR + 0.3 && Math.abs(s.x) < 1.35) {
      guards[s.team]++;
    }
  }
  // Guards only help the side that is counting (or wants to draw behind).
  if (score.scorer === team) value += Math.min(2, guards[team]) * 0.22;
  if (score.scorer === opp) value -= Math.min(2, guards[opp]) * 0.22;
  if (score.scorer === -1) value += Math.min(1, guards[team]) * 0.08;

  if (thrownStone && thrownStone.dead) value -= 0.18;
  return value;
}

function gaussian(rng) {
  // Box–Muller, driven by the game's seeded RNG for reproducibility.
  let u = 0;
  while (u === 0) u = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng());
}

const WEIGHTS = [3.82, 4.02, 4.22, 4.4, 4.55, 4.72, 4.95, 5.5, 6.3, 7.4];

// Choose a shot for `team`. context: { stonesLeft, hammer, difficulty }
// difficulty 0 = Club (loose), 1 = Pro (tight).
export function chooseShot(board, team, context, rng) {
  const live = board.filter((s) => !s.dead);
  const candidates = [];
  const tryShot = (angle, power, curl) => {
    const result = simulateShot(live, team, angle, power, curl);
    let value = evaluate(result.stones, team, result.thrown);
    // With the hammer and few stones left, blanking beats a risky single:
    // nudge against leaving the opponent counting late in the end.
    if (context.hammer && context.stonesLeft <= 2) {
      const sc = scoreBoard(result.stones);
      if (sc.scorer === 1 - team) value -= 0.35;
    }
    candidates.push({ angle, power, curl, value, result });
    return value;
  };

  // Coarse sweep of the whole shot space.
  for (const curl of [1, -1]) {
    for (let a = -0.105; a <= 0.1051; a += 0.015) {
      for (const power of WEIGHTS) tryShot(a, power, curl);
    }
  }
  candidates.sort((x, y) => y.value - x.value);

  // Refine around the best few distinct ideas (different curl or weight
  // band), so a draw and a takeout both get polished before choosing.
  const seeds = [];
  for (const c of candidates) {
    if (seeds.length >= 4) break;
    if (seeds.some((s) => s.curl === c.curl && Math.abs(s.power - c.power) < 0.35 && Math.abs(s.angle - c.angle) < 0.03)) continue;
    seeds.push(c);
  }
  const refined = [...seeds];
  for (const seed of seeds) {
    for (let da = -0.014; da <= 0.0141; da += 0.0035) {
      for (let dp = -0.16; dp <= 0.1601; dp += 0.04) {
        const angle = seed.angle + da;
        const power = Math.max(3.4, seed.power + dp);
        const result = simulateShot(live, team, angle, power, seed.curl);
        refined.push({
          angle, power, curl: seed.curl,
          value: evaluate(result.stones, team, result.thrown),
          result,
        });
      }
    }
  }
  refined.sort((x, y) => y.value - x.value);
  const best = refined[0];

  // Human error. Heavier shots are harder to hold the line on.
  const pro = context.difficulty === 1;
  const angleSigma = (pro ? 0.0028 : 0.0052) * (1 + Math.max(0, best.power - 5) * 0.18);
  const powerSigma = pro ? 0.016 : 0.03;
  const angle = best.angle + gaussian(rng) * angleSigma;
  const power = Math.max(3.2, best.power + gaussian(rng) * powerSigma);

  return { angle, power, curl: best.curl, label: labelShot(best, live, team), value: best.value };
}

// Name the shot the way a commentator would, from what the simulation did.
function labelShot(shot, before, team) {
  const { result } = shot;
  const thrown = result.thrown;
  const oppBefore = before.filter((s) => s.team !== team && !s.dead).length;
  const oppAfter = result.stones.filter((s) => s.team !== team && !s.dead).length;
  if (result.firstHit && oppAfter < oppBefore) {
    return shot.power > 6.4 ? 'peel — clearing the house' : 'takeout';
  }
  if (result.firstHit && result.firstHit.team === team) return 'raise / tap-back';
  if (result.firstHit) return 'hit and roll';
  if (thrown.dead) return 'through the house';
  const d = houseDistance(thrown);
  if (d < 0.45) return 'draw to the button';
  if (d < Infinity) return thrown.y > SHEET.teeY ? 'draw behind the tee' : 'draw into the house';
  if (thrown.y > SHEET.hogY && thrown.y < SHEET.teeY - SHEET.houseR) return 'guard out front';
  return 'draw';
}
