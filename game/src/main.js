// House & Hammer — match flow and input.
//
// A four-end match against the AI skip, six stones a side per end,
// alternating throws with the hammer (last stone) going to the team that
// lost the previous end. Delivery: mouse places the skip's broom, drag
// down and release sets the weight, Q/E picks the handle, and sweeping
// (hold mouse / SPACE, or mash S) carries and straightens your stone.

import {
  SHEET, FRICTION, makeStone, throwStone, stepStones, settleStones,
  simulateShot, scoreBoard, houseDistance, speedOf, anyMoving, weightName,
} from './physics.js';
import { chooseShot } from './ai.js';
import { createRenderer, unprojectAim, VIEW_W, VIEW_H } from './render.js';
import * as audio from './audio.js';

const params = new URLSearchParams(location.search);
const seed = parseInt(params.get('seed') || '20261228', 10) || 20261228;
const shotScene = params.get('shot');

let rngState = seed >>> 0;
function rng() {
  rngState |= 0; rngState = (rngState + 0x6d2b79f5) | 0;
  let t = Math.imul(rngState ^ (rngState >>> 15), 1 | rngState);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

const canvas = document.getElementById('game');
const renderer = createRenderer(canvas, seed);

const STONES_PER_END = 6;
const REGULATION_ENDS = 4;
const MIN_POWER = 3.3;
const MAX_POWER = 8.8;
const TIME_SCALE = 1.3; // slides play a touch faster than real time

const S = {
  phase: 'title', // title | aim | slide | aiThink | settle | endPause | over
  difficulty: 0, // 0 Club, 1 Pro
  stones: [],
  end: 1,
  endScores: [],
  totals: [0, 0],
  hammer: 0, // player starts with the hammer in end 1
  thrownCount: 0,
  aimX: -0.55,
  curl: 1,
  power: 4.55,
  dragging: false,
  dragStartY: 0,
  charging: false,
  activeStone: null,
  sweepLevel: 0,
  sweeping: false,
  sweepHeld: false,
  aiTimer: 0,
  aiShot: null,
  settleTimer: 0,
  banner: null,
  bannerTimer: 0,
  callText: '',
  hintText: '',
  measure: null,
  highlightId: -1,
  overlay: null,
  helpReturn: null,
  previewCache: '',
  preview: null,
  previewHit: null,
  lastShotInfo: null,
  matchLabel: 'Club match · 4 ends',
  endsTotal: REGULATION_ENDS,
  stonesPerEnd: STONES_PER_END,
};

function turnTeam() {
  // Non-hammer throws first; throws alternate; hammer throws last.
  return S.thrownCount % 2 === 0 ? 1 - S.hammer : S.hammer;
}

function stonesLeft() {
  const left = [STONES_PER_END, STONES_PER_END];
  for (let i = 0; i < S.thrownCount; i++) {
    left[i % 2 === 0 ? 1 - S.hammer : S.hammer]--;
  }
  return left;
}

function countingText() {
  const sc = scoreBoard(S.stones);
  if (sc.scorer === -1) return 'House is empty — draw one in.';
  const who = sc.scorer === 0 ? 'You lie' : 'AI lies';
  return `${who} ${sc.points} · shot stone ${(sc.best[sc.scorer]).toFixed(2)} m`;
}

function showBanner(text, sub, seconds = 2.4) {
  S.banner = { text, sub, alpha: 0 };
  S.bannerTimer = seconds;
  S.bannerTotal = seconds;
}

function startMatch(difficulty) {
  S.difficulty = difficulty;
  S.matchLabel = difficulty === 1 ? 'Pro match · 4 ends' : 'Club match · 4 ends';
  S.end = 1;
  S.endScores = [];
  S.totals = [0, 0];
  S.hammer = 0;
  S.thrownCount = 0;
  S.stones = [];
  S.overlay = null;
  S.measure = null;
  S.highlightId = -1;
  beginTurn();
  showBanner('End 1', 'You have the hammer — AI throws first', 2.2);
}

function beginTurn() {
  S.activeStone = null;
  S.sweepLevel = 0;
  S.sweeping = false;
  S.measure = null;
  S.highlightId = -1;
  S.previewCache = '';
  const team = turnTeam();
  if (team === 0) {
    S.phase = 'aim';
    S.power = 4.55;
    S.callText = callSuggestion();
    S.hintText = 'Drag down & release to deliver. Q/E handle · H help';
  } else {
    S.phase = 'aiThink';
    S.aiTimer = 1.15;
    S.aiShot = null;
    S.callText = 'The AI skip is reading the ice…';
    S.hintText = 'Watch the broom — that is the AI’s line.';
  }
}

// A friendly suggested call based on the board, like a skip would shout.
function callSuggestion() {
  const sc = scoreBoard(S.stones);
  const left = stonesLeft()[0];
  if (S.thrownCount === 0) return 'First stone of the end. A centre guard sets the table.';
  if (sc.scorer === 1 && sc.points >= 2) return 'They lie two — a takeout is on. Hit it square!';
  if (sc.scorer === 1) return 'They lie one. Draw around the guard or take it out.';
  if (sc.scorer === 0 && left > 1) return 'You lie shot. A guard out front protects it.';
  if (sc.scorer === 0) return 'You lie shot with hammer. Draw for another.';
  return 'House is open — draw to the button.';
}

function aimAngle() {
  return Math.atan2(S.aimX, SHEET.teeY - 0.4);
}

function updatePreview() {
  if (S.phase !== 'aim') {
    S.preview = null;
    S.previewHit = null;
    return;
  }
  const key = [S.aimX.toFixed(3), S.power.toFixed(3), S.curl, S.stones.length,
    S.stones.map((s) => `${s.x.toFixed(2)},${s.y.toFixed(2)},${s.dead}`).join(';')].join('|');
  if (key === S.previewCache) return;
  S.previewCache = key;
  const sim = simulateShot(S.stones, 0, aimAngle(), S.power, S.curl);
  S.preview = sim.path;
  S.previewHit = sim.firstHit ? { x: sim.firstHit.x, y: sim.firstHit.y } : null;
}

function deliver(team, angle, power, curl, label) {
  const before = {
    oppInHouse: S.stones.filter((s) => s.team !== team && houseDistance(s) < Infinity).length,
    oppAlive: S.stones.filter((s) => s.team !== team && !s.dead).length,
    score: scoreBoard(S.stones),
  };
  const stone = throwStone(team, angle, power, curl);
  S.stones.push(stone);
  S.activeStone = stone;
  S.thrownCount++;
  S.phase = 'slide';
  S.sweepLevel = 0;
  S.lastShotInfo = { team, label, before };
  S.callText = team === 0 ? 'Away it goes…' : `AI plays: ${label}.`;
  S.hintText = team === 0
    ? 'SWEEP: hold mouse / SPACE, or mash S. Sweeping = farther + straighter.'
    : 'Their sweepers are ready…';
}

function finishShot() {
  const events = [];
  settleStones(S.stones, events);
  const info = S.lastShotInfo;
  const stone = S.activeStone;
  const hogged = events.some((e) => e.type === 'hogged' && e.stone === stone);
  const oppAliveNow = S.stones.filter((s) => s.team !== info.team && !s.dead).length;
  const removed = info.before.oppAlive - oppAliveNow;
  const sc = scoreBoard(S.stones);
  const d = houseDistance(stone);
  const who = info.team === 0 ? 'You' : 'AI';

  let headline = null;
  let sub = '';
  if (hogged) {
    headline = 'HOGGED!';
    sub = `${who === 'You' ? 'Your' : 'Their'} stone never crossed the hog line — removed.`;
  } else if (removed >= 2) {
    headline = 'DOUBLE TAKEOUT!';
    sub = `${who} cleared two stones with one shot.`;
    audio.crowdSwell(true);
  } else if (removed === 1) {
    headline = 'TAKEOUT!';
    sub = `${who} removed a stone from play.`;
    audio.crowdSwell(false);
  } else if (!stone.dead && d < 0.3) {
    headline = 'ON THE BUTTON!';
    sub = `${who} froze it ${d.toFixed(2)} m from the pin.`;
    audio.crowdSwell(true);
  } else if (stone.dead) {
    headline = 'THROUGH THE HOUSE';
    sub = 'Too much weight — that one is gone.';
  }
  if (headline) showBanner(headline, sub, 2.1);

  // Highlight and measure the shot stone.
  if (sc.scorer !== -1) {
    const shotStone = S.stones
      .filter((s) => !s.dead && houseDistance(s) < Infinity)
      .sort((a, b) => houseDistance(a) - houseDistance(b))[0];
    if (shotStone) {
      S.highlightId = shotStone.id;
      S.measure = { stone: shotStone, text: `${houseDistance(shotStone).toFixed(2)} m` };
    }
  }

  S.phase = 'settle';
  S.settleTimer = headline ? 2.0 : 1.15;
  S.sweeping = false;
}

function endComplete() {
  return S.thrownCount >= STONES_PER_END * 2;
}

function scoreEnd() {
  const sc = scoreBoard(S.stones);
  const points = [0, 0];
  if (sc.scorer !== -1) points[sc.scorer] = sc.points;
  S.endScores[S.end - 1] = points;
  S.totals[0] += points[0];
  S.totals[1] += points[1];
  audio.chime(sc.scorer === 0);

  const matchDecided = S.end >= REGULATION_ENDS && S.totals[0] !== S.totals[1];
  if (sc.scorer === -1) {
    showBanner('BLANK END', `No score. Hammer stays with ${S.hammer === 0 ? 'you' : 'the AI'}.`, 3);
  } else {
    showBanner(
      sc.scorer === 0 ? `YOU SCORE ${sc.points}` : `AI SCORES ${sc.points}`,
      `End ${S.end}: ${points[0]}–${points[1]} · Match ${S.totals[0]}–${S.totals[1]}`,
      3,
    );
  }
  // Loser of the end takes the hammer; a blank keeps it where it was.
  if (sc.scorer !== -1) S.hammer = 1 - sc.scorer;

  S.phase = 'endPause';
  S.settleTimer = 3.1;
  S.pendingMatchEnd = matchDecided;
}

function nextEndOrFinish() {
  if (S.pendingMatchEnd) {
    S.phase = 'over';
    const won = S.totals[0] > S.totals[1];
    audio.crowdSwell(true);
    S.overlay = {
      kind: 'result',
      title: won ? '🏆 YOU WIN!' : 'AI TAKES IT',
      sub: `Final score ${S.totals[0]} – ${S.totals[1]} over ${S.end} ends`,
      lines: [
        won
          ? 'The hammer was yours when it mattered. The crowd loves it.'
          : 'The AI skip read the ice a shade better today.',
        S.end > REGULATION_ENDS ? 'It took an extra end to separate you.' : 'Four ends, decided on the last stones.',
      ],
      buttons: [
        { id: 'again-club', label: 'Rematch · Club', x: 440, y: 500, w: 190, h: 52, primary: true },
        { id: 'again-pro', label: 'Rematch · Pro', x: 650, y: 500, w: 190, h: 52, primary: false },
      ],
    };
    return;
  }
  S.end++;
  S.endsTotal = Math.max(REGULATION_ENDS, S.end);
  S.stones = [];
  S.thrownCount = 0;
  S.measure = null;
  S.highlightId = -1;
  beginTurn();
  showBanner(
    S.end > REGULATION_ENDS ? 'EXTRA END' : `End ${S.end}`,
    S.hammer === 0 ? 'You hold the hammer.' : 'AI holds the hammer.',
    2.2,
  );
}

// ------------------------------------------------------------ update loop

let lastTime = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;
  // Screenshot scenes hold their pose; only the preview is refreshed.
  if (shotScene) updatePreview();
  else update(dt);
  renderer.draw(viewState());
  requestAnimationFrame(frame);
}

function update(dt) {
  if (S.banner) {
    S.bannerTimer -= dt;
    const t = S.bannerTotal - S.bannerTimer;
    S.banner.alpha = Math.min(1, t * 4, Math.max(0, S.bannerTimer * 2.2));
    if (S.bannerTimer <= 0) S.banner = null;
  }

  if (S.phase === 'aiThink') {
    if (!S.aiShot) {
      S.aiShot = chooseShot(S.stones, 1, {
        stonesLeft: stonesLeft()[1],
        hammer: S.hammer === 1,
        difficulty: S.difficulty,
      }, rng);
      S.aimX = Math.tan(S.aiShot.angle) * (SHEET.teeY - 0.4);
      S.curl = S.aiShot.curl;
    }
    S.aiTimer -= dt;
    if (S.aiTimer <= 0) {
      const shot = S.aiShot;
      S.aiShot = null;
      deliver(1, shot.angle, shot.power, shot.curl, shot.label);
    }
  }

  if (S.phase === 'slide') {
    updateSweeping(dt);
    const steps = Math.max(1, Math.round(dt * TIME_SCALE * 240));
    const h = (dt * TIME_SCALE) / steps;
    for (let i = 0; i < steps; i++) {
      const events = [];
      stepStones(S.stones, h, S.sweepLevel, S.activeStone ? S.activeStone.id : -1, events);
      for (const e of events) {
        if (e.type === 'hit' && e.force > 0.25) audio.clack(e.force);
      }
    }
    const fastest = Math.max(0, ...S.stones.filter((s) => !s.dead).map(speedOf));
    audio.updateRumble(fastest, S.sweeping);
    if (S.sweeping) audio.swish();
    if (!anyMoving(S.stones)) {
      audio.updateRumble(0, false);
      finishShot();
    }
  } else {
    audio.updateRumble(0, false);
  }

  if (S.phase === 'settle' || S.phase === 'endPause') {
    // Removed stones fade away.
    for (const s of S.stones) if (s.dead && s.fade > 0) s.fade = Math.max(0, s.fade - dt * 1.4);
    S.settleTimer -= dt;
    if (S.settleTimer <= 0) {
      S.stones = S.stones.filter((s) => !s.dead);
      if (S.phase === 'endPause') nextEndOrFinish();
      else if (endComplete()) scoreEnd();
      else beginTurn();
    }
  }

  if (S.charging && S.phase === 'aim') {
    S.power += dt * 2.4;
    if (S.power > MAX_POWER) S.power = MIN_POWER + (S.power - MAX_POWER);
    S.previewCache = '';
  }
  updatePreview();
}

function updateSweeping(dt) {
  const stone = S.activeStone;
  if (!stone || stone.dead) {
    S.sweeping = false;
    S.sweepLevel = 0;
    return;
  }
  let want = false;
  if (stone.team === 0) {
    want = S.sweepHeld;
  } else {
    // AI sweepers judge the weight: sweep when the stone projects short
    // of the house and is still travelling.
    const sp = speedOf(stone);
    const projectedStop = stone.y + (sp * sp) / (2 * FRICTION);
    want = sp > 0.7 && stone.y > 8 && projectedStop < SHEET.teeY - 0.25;
  }
  S.sweeping = want && speedOf(stone) > 0.25;
  const target = S.sweeping ? 1 : 0;
  S.sweepLevel += (target - S.sweepLevel) * Math.min(1, dt * (S.sweeping ? 7 : 3.5));
  if (stone.team === 0 && speedOf(stone) > 0.4 && stone.y > 6) {
    const sp = speedOf(stone);
    const projectedStop = stone.y + (sp * sp) / (2 * FRICTION);
    if (projectedStop < SHEET.hogY + 0.3 && !stone.crossedHog) {
      S.callText = 'It’s light — SWEEP or it hogs!';
    } else if (projectedStop < SHEET.teeY - 1.4 && stone.y > SHEET.hogY) {
      S.callText = 'Sweep! Carry it into the house!';
    }
  }
}

// ------------------------------------------------------------ view state

function viewState() {
  const team = S.phase === 'title' || S.phase === 'over' ? 0 : turnTeam();
  const left = stonesLeft();
  const buttons = [
    { id: 'curl-left', label: '◀ curl left', x: 1004, y: 248, w: 112, h: 38, active: S.curl === -1 },
    { id: 'curl-right', label: 'curl right ▶', x: 1128, y: 248, w: 112, h: 38, active: S.curl === 1 },
    { id: 'help', label: 'Help', x: 1004, y: 364, w: 72, h: 34, active: false },
    { id: 'mute', label: audio.isMuted() ? 'Sound off' : 'Sound on', x: 1084, y: 364, w: 80, h: 34, active: audio.isMuted() },
    { id: 'restart', label: 'Restart', x: 1172, y: 364, w: 68, h: 34, active: false },
  ];
  S.buttons = buttons;
  return {
    stones: S.stones,
    end: S.end,
    endsTotal: S.endsTotal,
    endScores: S.endScores,
    totals: S.totals,
    hammer: S.hammer,
    stonesLeft: left,
    stonesPerEnd: STONES_PER_END,
    matchLabel: S.matchLabel,
    countingText: countingText(),
    turnTeam: S.phase === 'slide' && S.activeStone ? S.activeStone.team : team,
    turnText: turnText(),
    callText: S.callText,
    hintText: S.hintText,
    powerFrac: S.phase === 'aim' ? (S.power - MIN_POWER) / (MAX_POWER - MIN_POWER) : null,
    weightText: S.phase === 'aim' ? `${weightName(S.power)} · ${S.power.toFixed(2)} m/s` : '',
    buttons,
    preview: S.preview,
    previewHit: S.previewHit,
    aimX: S.phase === 'aim' || S.phase === 'aiThink' ? S.aimX : null,
    sweeping: S.sweeping && S.sweepLevel > 0.25,
    sweepLevel: S.sweepLevel,
    sweepStone: S.activeStone,
    sweepers: S.phase === 'slide' && S.activeStone && S.activeStone.y > 2.5,
    thrower: throwerState(),
    banner: S.banner,
    overlay: S.overlay,
    measure: S.measure,
    highlightId: S.highlightId,
  };
}

function turnText() {
  if (S.phase === 'title') return 'Welcome';
  if (S.phase === 'over') return 'Match over';
  if (S.phase === 'endPause') return 'End complete';
  if (S.phase === 'slide' && S.activeStone) {
    return S.activeStone.team === 0 ? 'Your stone…' : 'AI stone…';
  }
  if (S.phase === 'settle') return 'Settling…';
  return turnTeam() === 0 ? 'Your throw' : 'AI to throw';
}

function throwerState() {
  if (S.phase === 'aim') return { team: 0, x: -0.12, y: 0.15, pose: 'slide' };
  if (S.phase === 'aiThink') return { team: 1, x: -0.12, y: 0.15, pose: 'slide' };
  if (S.phase === 'slide' && S.activeStone && S.activeStone.y < 4) {
    return { team: S.activeStone.team, x: -0.12, y: 0.15, pose: 'slide' };
  }
  return null;
}

// ------------------------------------------------------------ input

function canvasPos(event) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: ((event.clientX - rect.left) / rect.width) * VIEW_W,
    y: ((event.clientY - rect.top) / rect.height) * VIEW_H,
  };
}

function hitButton(buttons, pos) {
  return buttons.find((b) => pos.x >= b.x && pos.x <= b.x + b.w && pos.y >= b.y && pos.y <= b.y + b.h);
}

canvas.addEventListener('pointermove', (event) => {
  const pos = canvasPos(event);
  if (S.phase === 'aim' && !S.overlay) {
    if (S.dragging) {
      const drag = Math.max(0, pos.y - S.dragStartY);
      S.power = Math.min(MAX_POWER, MIN_POWER + (drag / 300) * (MAX_POWER - MIN_POWER));
      S.previewCache = '';
    } else {
      S.aimX = Math.max(-2.3, Math.min(2.3, unprojectAim(pos.x)));
      S.previewCache = '';
    }
  }
});

canvas.addEventListener('pointerdown', (event) => {
  audio.initAudio();
  const pos = canvasPos(event);
  if (S.overlay) {
    const btn = hitButton(S.overlay.buttons || [], pos);
    if (btn) handleButton(btn.id);
    return;
  }
  const btn = hitButton(S.buttons || [], pos);
  if (btn) {
    handleButton(btn.id);
    return;
  }
  if (S.phase === 'aim') {
    S.dragging = true;
    S.dragStartY = pos.y;
    S.power = MIN_POWER;
    S.previewCache = '';
  } else if (S.phase === 'slide' && S.activeStone && S.activeStone.team === 0) {
    S.sweepHeld = true;
  } else if (S.phase === 'settle' || S.phase === 'endPause') {
    S.settleTimer = Math.min(S.settleTimer, 0.05);
  }
});

window.addEventListener('pointerup', () => {
  if (S.dragging && S.phase === 'aim' && !S.overlay) {
    S.dragging = false;
    deliver(0, aimAngle(), S.power, S.curl, 'your call');
  }
  S.sweepHeld = false;
});

function handleButton(id) {
  if (id === 'curl-left') { S.curl = -1; S.previewCache = ''; }
  if (id === 'curl-right') { S.curl = 1; S.previewCache = ''; }
  if (id === 'help') openHelp();
  if (id === 'close-help') { S.overlay = S.helpReturn; S.helpReturn = null; }
  if (id === 'mute') audio.setMuted(!audio.isMuted());
  if (id === 'restart') showTitle();
  if (id === 'start-club') startMatch(0);
  if (id === 'start-pro') startMatch(1);
  if (id === 'again-club') startMatch(0);
  if (id === 'again-pro') startMatch(1);
}

function openHelp() {
  if (S.overlay && S.overlay.kind === 'help') return;
  S.helpReturn = S.overlay;
  S.overlay = {
    kind: 'help',
    buttons: [{ id: 'close-help', label: 'Back to the ice', x: 540, y: 636, w: 200, h: 46, primary: true }],
  };
}

function showTitle() {
  S.phase = 'title';
  S.overlay = {
    kind: 'title',
    buttons: [
      { id: 'start-club', label: '▶  Club match', x: 415, y: 470, w: 200, h: 56, primary: true },
      { id: 'start-pro', label: 'Pro match', x: 635, y: 470, w: 200, h: 56, primary: false },
      { id: 'help', label: 'How to play', x: 540, y: 545, w: 200, h: 48, primary: false },
    ],
  };
  S.callText = 'Four ends against the AI skip.';
  S.hintText = 'Pick a difficulty to begin.';
}

window.addEventListener('keydown', (event) => {
  const key = event.key.toLowerCase();
  if (key === 'm') { audio.initAudio(); audio.setMuted(!audio.isMuted()); }
  if (key === 'h') { S.overlay && S.overlay.kind === 'help' ? handleButton('close-help') : openHelp(); }
  if (key === 'r' && S.phase !== 'title') showTitle();
  if (S.overlay) return;
  if (key === 'q') { S.curl = -1; S.previewCache = ''; }
  if (key === 'e') { S.curl = 1; S.previewCache = ''; }
  if (key === 'arrowleft') { S.aimX = Math.max(-2.3, S.aimX - 0.06); S.previewCache = ''; event.preventDefault(); }
  if (key === 'arrowright') { S.aimX = Math.min(2.3, S.aimX + 0.06); S.previewCache = ''; event.preventDefault(); }
  if (key === 'arrowup') { S.power = Math.min(MAX_POWER, S.power + 0.07); S.previewCache = ''; event.preventDefault(); }
  if (key === 'arrowdown') { S.power = Math.max(MIN_POWER, S.power - 0.07); S.previewCache = ''; event.preventDefault(); }
  if (key === ' ') {
    audio.initAudio();
    event.preventDefault();
    if (S.phase === 'aim' && !event.repeat) {
      S.charging = true;
      S.power = MIN_POWER;
      S.previewCache = '';
    }
    if (S.phase === 'slide' && S.activeStone && S.activeStone.team === 0) S.sweepHeld = true;
  }
  if (key === 's' && S.phase === 'slide' && S.activeStone && S.activeStone.team === 0) {
    // Mashing S builds sweeping effort in bursts.
    S.sweepLevel = Math.min(1, S.sweepLevel + 0.45);
    S.sweeping = true;
    audio.swish();
  }
});

window.addEventListener('keyup', (event) => {
  if (event.key === ' ') {
    if (S.charging && S.phase === 'aim' && !S.overlay) {
      S.charging = false;
      deliver(0, aimAngle(), S.power, S.curl, 'your call');
    }
    S.charging = false;
    S.sweepHeld = false;
  }
});

// ------------------------------------------------------------ screenshot staging

function placeStone(team, x, y, spin) {
  const s = makeStone(team, x, y);
  s.crossedHog = true;
  s.spin = spin;
  S.stones.push(s);
  return s;
}

function stageScene(name) {
  S.endScores = [[2, 0], [0, 1], [1, 0]];
  S.totals = [3, 1];
  S.end = 4;
  S.hammer = 0;
  S.matchLabel = 'Club match · 4 ends';
  if (name === 'cover') {
    S.thrownCount = 8;
    placeStone(1, 0.12, 21.1, 0.6);
    placeStone(0, -0.5, 20.35, 2.1);
    placeStone(0, 0.75, 21.75, 4.0);
    placeStone(1, -0.15, 18.4, 1.2); // guard
    placeStone(0, 0.3, 17.6, 5.1); // guard
    placeStone(1, 1.25, 20.1, 2.8);
    placeStone(0, -1.15, 21.9, 0.2);
    placeStone(1, -0.85, 19.6, 3.3);
    showTitle();
    S.callText = 'End 4 — AI lies one, hammer in your hand.';
    S.hintText = 'Drag down & release to deliver.';
  } else if (name === 'aim') {
    S.thrownCount = 7; // AI threw first this end, player to throw
    S.hammer = 0;
    placeStone(1, 0.1, 21.05, 0.6);
    placeStone(0, -0.65, 20.5, 2.1);
    placeStone(1, -0.1, 18.3, 1.2);
    placeStone(0, 0.85, 21.8, 4.0);
    placeStone(1, 1.3, 20.2, 2.8);
    placeStone(0, -1.2, 19.9, 0.2);
    placeStone(1, -0.9, 22.3, 3.3);
    S.phase = 'aim';
    S.overlay = null;
    S.aimX = -0.95;
    S.curl = 1;
    S.power = 4.55;
    S.callText = 'They lie one behind the guard. Curl around it — draw weight.';
    S.hintText = 'Drag down & release to deliver. Q/E handle · H help';
    S.previewCache = '';
  } else if (name === 'sweep') {
    S.thrownCount = 9;
    placeStone(1, 0.15, 21.0, 0.6);
    placeStone(0, -0.55, 20.4, 2.1);
    placeStone(1, -0.2, 18.5, 1.2);
    placeStone(0, 0.8, 21.7, 4.0);
    placeStone(1, 1.2, 20.3, 2.8);
    const travelling = placeStone(0, -0.35, 10.4, 1.9);
    travelling.vx = 0.12;
    travelling.vy = 2.6;
    travelling.curl = 1;
    S.activeStone = travelling;
    S.phase = 'slide';
    S.overlay = null;
    S.sweeping = true;
    S.sweepLevel = 1;
    S.sweepHeld = true;
    S.callText = 'Sweep! Carry it into the house!';
    S.hintText = 'SWEEP: hold mouse / SPACE, or mash S. Farther + straighter.';
  } else if (name === 'house') {
    S.thrownCount = 12;
    S.endScores = [[2, 0], [0, 1], [1, 0], [2, 0]];
    S.totals = [5, 1];
    placeStone(0, 0.08, 21.12, 0.6);
    placeStone(0, -0.42, 20.55, 2.1);
    placeStone(1, 0.55, 21.5, 4.0);
    placeStone(1, -0.95, 21.85, 1.2);
    placeStone(0, 0.95, 20.15, 5.1);
    placeStone(1, -0.15, 18.45, 2.8);
    placeStone(0, 0.25, 17.7, 0.2);
    placeStone(1, 1.45, 22.2, 3.3);
    placeStone(0, -1.35, 20.3, 4.4);
    placeStone(1, -1.6, 19.4, 1.7);
    S.phase = 'endPause';
    S.settleTimer = 999;
    S.overlay = null;
    S.callText = 'Last stone drawn to the button — measure it!';
    S.hintText = 'Click to continue.';
    const shot = S.stones[0];
    S.highlightId = shot.id;
    S.measure = { stone: shot, text: `${houseDistance(shot).toFixed(2)} m` };
    showBanner('YOU SCORE 2', 'End 4: 2–0 · Match 5–1', 99);
    S.banner.alpha = 1;
  }
}

if (shotScene) {
  stageScene(shotScene);
} else {
  // A welcoming board behind the title screen.
  S.thrownCount = 0;
  placeStone(0, -0.3, 20.7, 0.8);
  placeStone(1, 0.35, 21.3, 2.4);
  placeStone(0, 0.1, 18.2, 4.1);
  showTitle();
}

requestAnimationFrame(frame);
