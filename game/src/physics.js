// House & Hammer — sheet geometry and stone physics.
//
// The world is measured in metres on a compressed curling sheet: the hack
// (throwing footholds) sits at y = 0, the far hog line at y = 15, the tee
// (centre of the house) at y = 21 and the back line just behind the house.
// x runs across the sheet, 0 on the centre line. Stones are thrown in the
// +y direction. Everything here is pure: the same step function drives the
// live game, the aim preview and the AI's shot search, so what the preview
// draws is what the ice will actually do.

export const SHEET = {
  halfWidth: 2.375, // sheet is 4.75 m wide
  hackY: 0,
  hogY: 15, // far hog line: a thrown stone must fully cross it
  teeY: 21, // centre of the house
  backY: 23.35, // back line behind the house
  houseR: 1.83, // outer (12-foot) ring radius
  stoneR: 0.145,
};

export const FRICTION = 0.5; // m/s^2 of deceleration on unswept ice
const CURL_K = 0.105; // lateral accel = CURL_K / (speed + 0.55), so curl grows late
const RESTITUTION = 0.93; // granite on granite keeps most of the energy
const STOP_SPEED = 0.035; // below this a stone is at rest

let nextId = 1;

export function makeStone(team, x, y) {
  return {
    id: nextId++,
    team, // 0 = player (red), 1 = AI (blue)
    x, y,
    vx: 0, vy: 0,
    curl: 1, // +1 curls right, -1 curls left
    spin: Math.random() * Math.PI * 2, // handle orientation, purely visual
    spinRate: 0,
    crossedHog: y - SHEET.stoneR > SHEET.hogY,
    touchedStone: false,
    dead: false, // removed from play (out of bounds / hogged)
    fade: 1, // removal animation
    thrown: false,
  };
}

export function cloneStones(stones) {
  return stones.map((s) => ({ ...s }));
}

export function speedOf(s) {
  return Math.hypot(s.vx, s.vy);
}

export function anyMoving(stones) {
  return stones.some((s) => !s.dead && speedOf(s) > STOP_SPEED);
}

// Advance every live stone by dt seconds. `sweep` is 0..1 of sweeping effort
// applied to `sweepStoneId` (the stone currently being swept for). Events
// (collisions, stones leaving play) are pushed into `events` when given.
export function stepStones(stones, dt, sweep = 0, sweepStoneId = -1, events = null) {
  const R = SHEET.stoneR;
  for (const s of stones) {
    if (s.dead) continue;
    const sp = speedOf(s);
    if (sp <= STOP_SPEED) {
      s.vx = 0; s.vy = 0;
      continue;
    }
    const swept = s.id === sweepStoneId ? sweep : 0;
    // Friction opposes motion; sweeping warms the ice and cuts it hard.
    const fric = FRICTION * (1 - 0.24 * swept);
    // Curl: a lateral acceleration perpendicular to travel, in the direction
    // of rotation. It is feeble at delivery speed and bites as the stone
    // slows, which is what bends the last metres of a draw. Sweeping
    // straightens the stone as well as carrying it farther.
    const curlAcc = (s.curl * CURL_K) / (sp + 0.55) * (1 - 0.55 * swept);
    const px = -s.vy / sp; // left-hand perpendicular of travel
    const py = s.vx / sp;
    // curl +1 (clockwise handle, in-turn for a right-hander) bends right,
    // which is the negative left-perpendicular.
    s.vx += (-px * curlAcc) * dt;
    s.vy += (-py * curlAcc) * dt;
    const sp2 = speedOf(s);
    const slowed = Math.max(0, sp2 - fric * dt);
    if (sp2 > 0) {
      s.vx *= slowed / sp2;
      s.vy *= slowed / sp2;
    }
    s.x += s.vx * dt;
    s.y += s.vy * dt;
    s.spin += s.spinRate * dt;
    if (s.y - R > SHEET.hogY) s.crossedHog = true;
    // Leaving the sheet: fully over a side line or the back line.
    if (Math.abs(s.x) - R > SHEET.halfWidth || s.y - R > SHEET.backY || s.y + R < -1.2) {
      s.dead = true;
      if (events) events.push({ type: 'out', stone: s });
    }
  }

  // Stone-on-stone: equal masses, near-elastic, with a whisper of tangential
  // grip so a glancing hit drags the shooter sideways a touch.
  for (let i = 0; i < stones.length; i++) {
    const a = stones[i];
    if (a.dead) continue;
    for (let j = i + 1; j < stones.length; j++) {
      const b = stones[j];
      if (b.dead) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.hypot(dx, dy);
      const minDist = R * 2;
      if (dist >= minDist || dist === 0) continue;
      const nx = dx / dist;
      const ny = dy / dist;
      // Separate the overlap so stones never interpenetrate.
      const push = (minDist - dist) / 2;
      a.x -= nx * push; a.y -= ny * push;
      b.x += nx * push; b.y += ny * push;
      const rvx = b.vx - a.vx;
      const rvy = b.vy - a.vy;
      const closing = rvx * nx + rvy * ny;
      if (closing < 0) {
        const impulse = (-(1 + RESTITUTION) / 2) * closing;
        a.vx -= impulse * nx; a.vy -= impulse * ny;
        b.vx += impulse * nx; b.vy += impulse * ny;
        // Tangential grip: exchange a little sideways velocity.
        const tx = -ny, ty = nx;
        const relT = (b.vx - a.vx) * tx + (b.vy - a.vy) * ty;
        const grip = relT * 0.06;
        a.vx += grip * tx; a.vy += grip * ty;
        b.vx -= grip * tx; b.vy -= grip * ty;
        a.touchedStone = true;
        b.touchedStone = true;
        if (events) events.push({ type: 'hit', a, b, force: Math.abs(closing) });
      }
    }
  }
}

// After everything stops: apply the hog-line rule. A thrown stone that never
// fully crossed the far hog line and never touched another stone is removed.
export function settleStones(stones, events = null) {
  for (const s of stones) {
    if (s.dead) continue;
    s.vx = 0; s.vy = 0;
    if (!s.crossedHog && !s.touchedStone) {
      s.dead = true;
      if (events) events.push({ type: 'hogged', stone: s });
    }
  }
}

// Throw a fresh stone from the hack. angle is radians from straight up-sheet
// (positive aims right), power is the release speed in m/s.
export function throwStone(team, angle, power, curl) {
  const s = makeStone(team, 0, SHEET.hackY + 0.4);
  s.vx = Math.sin(angle) * power;
  s.vy = Math.cos(angle) * power;
  s.curl = curl;
  s.spinRate = curl * 0.9; // handle turns slowly as it travels
  s.thrown = true;
  return s;
}

// Simulate a whole shot on a clone of the board. Returns the resulting
// stones, the thrown stone's path (for the aim preview), and what it hit.
export function simulateShot(board, team, angle, power, curl, sweep = 0) {
  const stones = cloneStones(board.filter((s) => !s.dead));
  const thrown = throwStone(team, angle, power, curl);
  stones.push(thrown);
  const path = [{ x: thrown.x, y: thrown.y }];
  let firstHit = null;
  let hitAt = null;
  const dt = 1 / 120;
  let t = 0;
  let sample = 0;
  while (anyMoving(stones) && t < 30) {
    const events = [];
    stepStones(stones, dt, sweep, thrown.id, events);
    for (const e of events) {
      if (e.type === 'hit' && !firstHit && (e.a === thrown || e.b === thrown)) {
        firstHit = e.a === thrown ? e.b : e.a;
        hitAt = { x: thrown.x, y: thrown.y };
      }
    }
    t += dt;
    sample += dt;
    if (sample >= 0.09) {
      sample = 0;
      path.push({ x: thrown.x, y: thrown.y });
    }
  }
  settleStones(stones);
  path.push({ x: thrown.x, y: thrown.y });
  return { stones, thrown, path, firstHit, hitAt, seconds: t };
}

// Distance from the tee, or Infinity when the stone is not in the house.
export function houseDistance(s) {
  if (s.dead) return Infinity;
  const d = Math.hypot(s.x, s.y - SHEET.teeY);
  return d <= SHEET.houseR + SHEET.stoneR ? d : Infinity;
}

// Who is counting, and by how much. Only the team with the closest stone
// scores: one point per stone closer than the opponent's best.
export function scoreBoard(stones) {
  let best = [Infinity, Infinity];
  for (const s of stones) {
    const d = houseDistance(s);
    if (d < best[s.team]) best[s.team] = d;
  }
  if (best[0] === Infinity && best[1] === Infinity) {
    return { scorer: -1, points: 0, best, counting: [] };
  }
  const scorer = best[0] < best[1] ? 0 : 1;
  const otherBest = best[1 - scorer];
  const counting = stones.filter(
    (s) => s.team === scorer && houseDistance(s) < otherBest,
  );
  return { scorer, points: counting.length, best, counting };
}

// Release speed that, unswept and unimpeded, stops a stone at distance d
// from the hack — the yardstick for naming shot weights.
export function speedToReach(d) {
  return Math.sqrt(2 * FRICTION * Math.max(0, d - 0.4));
}

export function weightName(power) {
  const stopY = 0.4 + (power * power) / (2 * FRICTION);
  if (stopY < SHEET.hogY + 0.4) return 'hog weight — too light!';
  if (stopY < SHEET.teeY - SHEET.houseR) return 'guard weight';
  if (stopY < SHEET.teeY + 0.95) return 'draw weight';
  if (stopY < SHEET.backY + 0.6) return 'back-house weight';
  if (stopY < SHEET.backY + 4.5) return 'takeout weight';
  return 'peel weight — full blast';
}
