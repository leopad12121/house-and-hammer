// Canvas rendering for House & Hammer: a broadcast-style view down the
// sheet. The static arena (stands, crowd, boards, pebbled ice, painted
// house) is pre-rendered once to an offscreen canvas; each frame draws
// stones, figures, the aim preview, sweeping sheen and the HUD panels.
//
// World -> screen: x across the sheet, y from hack (0) to house (21).
// The vertical axis is compressed and the width tapers with distance,
// giving a gentle perspective while keeping the house readable.

import { SHEET, houseDistance } from './physics.js';

export const VIEW_W = 1280;
export const VIEW_H = 720;
const CX = 640;

export function project(x, y) {
  const w = 118 - y * 2.35; // px per metre across, tapering away
  return { x: CX + x * w, y: 678 - y * 24, w };
}

export function unprojectAim(screenX) {
  // Mouse x -> world x at house depth, for aiming.
  const w = 118 - SHEET.teeY * 2.35;
  return (screenX - CX) / w;
}

const TEAM = [
  { name: 'YOU', main: '#d7263d', dark: '#8f1626', light: '#ff8296', jacket: '#b91f35' },
  { name: 'AI', main: '#1d6fd1', dark: '#114a8c', light: '#7db9f2', jacket: '#175fae' },
];

function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function createRenderer(canvas, seed) {
  const ctx = canvas.getContext('2d');
  const rng = mulberry(seed);
  const backdrop = document.createElement('canvas');
  backdrop.width = VIEW_W;
  backdrop.height = VIEW_H;
  paintBackdrop(backdrop.getContext('2d'), rng);
  let frame = 0;

  function draw(state) {
    frame++;
    ctx.drawImage(backdrop, 0, 0);
    drawSweepSheen(state);
    drawPreview(state);
    drawStonesAndFigures(state);
    drawPanels(state);
    drawBanner(state);
    if (state.overlay) drawOverlay(state);
  }

  // ---------------------------------------------------------- dynamic bits

  function drawSweepSheen(state) {
    if (!state.sweeping || !state.sweepStone || state.sweepStone.dead) return;
    const s = state.sweepStone;
    const p = project(s.x, s.y);
    const len = 90 + state.sweepLevel * 70;
    const grad = ctx.createLinearGradient(p.x, p.y, p.x, p.y - len);
    grad.addColorStop(0, 'rgba(255,255,255,0.52)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.ellipse(p.x, p.y - len / 2, p.w * 0.34, len / 2, 0, 0, Math.PI * 2);
    ctx.fill();
    // Broom strokes: short bright arcs flicking side to side.
    ctx.strokeStyle = 'rgba(255,255,255,0.8)';
    ctx.lineWidth = 3;
    for (let i = 0; i < 5; i++) {
      const yy = p.y - 14 - i * 16;
      const sway = Math.sin(frame * 0.9 + i * 1.7) * p.w * 0.22;
      ctx.beginPath();
      ctx.moveTo(p.x - p.w * 0.26 + sway, yy);
      ctx.lineTo(p.x + p.w * 0.26 + sway, yy - 5);
      ctx.stroke();
    }
  }

  function drawPreview(state) {
    if (!state.preview || state.preview.length < 2) return;
    const pts = state.preview;
    // Dotted predicted path, fading with distance travelled. Dots rather
    // than a dashed line read better over bright ice and show the curl.
    for (let i = 1; i < pts.length; i++) {
      const b = project(pts[i].x, pts[i].y);
      const fade = 1 - i / pts.length;
      ctx.fillStyle = `rgba(230,150,0,${0.25 + fade * 0.7})`;
      ctx.beginPath();
      ctx.arc(b.x, b.y, 2.2 + fade * 2.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = `rgba(255,220,120,${0.3 + fade * 0.6})`;
      ctx.beginPath();
      ctx.arc(b.x, b.y, 1.1 + fade * 1.1, 0, Math.PI * 2);
      ctx.fill();
    }
    // Predicted resting place: a ghost stone ring.
    const end = pts[pts.length - 1];
    const ep = project(end.x, end.y);
    const r = SHEET.stoneR * ep.w;
    ctx.strokeStyle = 'rgba(255,196,0,0.95)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.ellipse(ep.x, ep.y, r, r * 0.78, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,196,0,0.9)';
    ctx.beginPath();
    ctx.arc(ep.x, ep.y, 2.6, 0, Math.PI * 2);
    ctx.fill();
    if (state.previewHit) {
      const hp = project(state.previewHit.x, state.previewHit.y);
      ctx.strokeStyle = 'rgba(255,90,60,0.95)';
      ctx.lineWidth = 2.5;
      const s = 11;
      ctx.beginPath();
      ctx.moveTo(hp.x - s, hp.y - s); ctx.lineTo(hp.x + s, hp.y + s);
      ctx.moveTo(hp.x + s, hp.y - s); ctx.lineTo(hp.x - s, hp.y + s);
      ctx.stroke();
    }
    // The skip's broom target at house depth.
    if (state.aimX !== null && state.aimX !== undefined) {
      const bp = project(state.aimX, SHEET.teeY);
      drawBroom(bp.x, bp.y + 4, 30, '#ffd34d');
      ctx.strokeStyle = 'rgba(255,211,77,0.5)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(CX, project(0, 0.4).y);
      ctx.lineTo(bp.x, bp.y);
      ctx.stroke();
    }
  }

  function drawBroom(x, y, size, color) {
    ctx.strokeStyle = '#5a4632';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(x + size * 0.35, y - size);
    ctx.lineTo(x, y);
    ctx.stroke();
    ctx.fillStyle = color;
    roundRect(ctx, x - size * 0.42, y - 3, size * 0.84, 8, 3);
    ctx.fill();
  }

  function drawStone(s, highlight) {
    const p = project(s.x, s.y);
    const r = SHEET.stoneR * p.w * 1.22; // a touch oversized, for readability
    const team = TEAM[s.team];
    ctx.save();
    ctx.globalAlpha = s.fade;
    // Shadow and icy reflection.
    ctx.fillStyle = 'rgba(20,40,70,0.28)';
    ctx.beginPath();
    ctx.ellipse(p.x + r * 0.22, p.y + r * 0.52, r * 1.02, r * 0.4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.beginPath();
    ctx.ellipse(p.x, p.y + r * 0.95, r * 0.8, r * 0.3, 0, 0, Math.PI * 2);
    ctx.fill();
    // Granite body.
    const body = ctx.createRadialGradient(p.x - r * 0.35, p.y - r * 0.45, r * 0.15, p.x, p.y, r * 1.15);
    body.addColorStop(0, '#c9d2da');
    body.addColorStop(0.55, '#8d99a5');
    body.addColorStop(1, '#57636e');
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, r, r * 0.8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(30,40,52,0.55)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    // Striking band.
    ctx.strokeStyle = 'rgba(240,246,250,0.75)';
    ctx.lineWidth = Math.max(1.4, r * 0.16);
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, r * 0.93, r * 0.74, 0, 0.15 * Math.PI, 0.85 * Math.PI);
    ctx.stroke();
    // Coloured top plate and handle, turning with the stone's spin.
    ctx.fillStyle = team.main;
    ctx.beginPath();
    ctx.ellipse(p.x, p.y - r * 0.16, r * 0.58, r * 0.44, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = team.dark;
    ctx.beginPath();
    ctx.ellipse(p.x, p.y - r * 0.16, r * 0.34, r * 0.25, 0, 0, Math.PI * 2);
    ctx.fill();
    const hx = Math.cos(s.spin) * r * 0.34;
    const hy = Math.sin(s.spin) * r * 0.2;
    ctx.strokeStyle = team.light;
    ctx.lineWidth = Math.max(2, r * 0.2);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(p.x - hx, p.y - r * 0.22 - hy);
    ctx.lineTo(p.x + hx, p.y - r * 0.22 + hy);
    ctx.stroke();
    // Specular glint.
    ctx.fillStyle = 'rgba(255,255,255,0.65)';
    ctx.beginPath();
    ctx.ellipse(p.x - r * 0.42, p.y - r * 0.42, r * 0.2, r * 0.1, -0.6, 0, Math.PI * 2);
    ctx.fill();
    if (highlight) {
      ctx.strokeStyle = 'rgba(255,211,77,0.95)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, r * 1.28, r * 1.02, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  // A stylised curler: jacket, head, legs in a slide or standing, broom.
  function drawFigure(x, y, h, teamIdx, pose, phase) {
    const team = TEAM[teamIdx];
    const bob = pose === 'sweep' ? Math.abs(Math.sin(phase)) * h * 0.05 : Math.sin(phase * 0.6) * h * 0.012;
    const hipY = y - h * 0.46 - bob;
    const shoulderY = y - h * 0.82 - bob;
    ctx.lineCap = 'round';
    // Legs.
    ctx.strokeStyle = '#232a33';
    ctx.lineWidth = h * 0.11;
    ctx.beginPath();
    if (pose === 'slide') {
      ctx.moveTo(x, hipY);
      ctx.lineTo(x + h * 0.1, y - h * 0.06); // sliding foot forward
      ctx.moveTo(x, hipY);
      ctx.lineTo(x - h * 0.34, y - h * 0.16); // trailing leg stretched back
    } else if (pose === 'sweep') {
      const step = Math.sin(phase) * h * 0.14;
      ctx.moveTo(x, hipY);
      ctx.lineTo(x + step, y);
      ctx.moveTo(x, hipY);
      ctx.lineTo(x - step, y);
    } else {
      ctx.moveTo(x, hipY);
      ctx.lineTo(x - h * 0.13, y);
      ctx.moveTo(x, hipY);
      ctx.lineTo(x + h * 0.13, y);
    }
    ctx.stroke();
    // Torso (team jacket), leaning into the shot when sliding/sweeping.
    const lean = pose === 'stand' ? 0 : h * 0.16;
    ctx.strokeStyle = team.jacket;
    ctx.lineWidth = h * 0.2;
    ctx.beginPath();
    ctx.moveTo(x, hipY);
    ctx.lineTo(x + lean, shoulderY);
    ctx.stroke();
    // Head.
    ctx.fillStyle = '#e8b98d';
    ctx.beginPath();
    ctx.arc(x + lean * 1.15, shoulderY - h * 0.13, h * 0.115, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = team.dark;
    ctx.beginPath();
    ctx.arc(x + lean * 1.15, shoulderY - h * 0.16, h * 0.12, Math.PI * 0.95, Math.PI * 2.05);
    ctx.fill();
    // Arms + broom.
    ctx.strokeStyle = team.jacket;
    ctx.lineWidth = h * 0.085;
    if (pose === 'slide') {
      ctx.beginPath();
      ctx.moveTo(x + lean, shoulderY);
      ctx.lineTo(x + h * 0.34, y - h * 0.3); // delivering arm to the stone
      ctx.moveTo(x + lean, shoulderY);
      ctx.lineTo(x - h * 0.2, y - h * 0.42);
      ctx.stroke();
      drawBroom(x - h * 0.26, y - h * 0.05, h * 0.55, '#c8ccd2');
    } else if (pose === 'sweep') {
      const sway = Math.sin(phase * 1.6) * h * 0.16;
      ctx.beginPath();
      ctx.moveTo(x + lean, shoulderY);
      ctx.lineTo(x + h * 0.3 + sway, y - h * 0.34);
      ctx.stroke();
      drawBroom(x + h * 0.34 + sway, y - h * 0.02, h * 0.6, team.main);
    } else {
      ctx.beginPath();
      ctx.moveTo(x + lean, shoulderY);
      ctx.lineTo(x + h * 0.22, y - h * 0.4);
      ctx.stroke();
      drawBroom(x + h * 0.26, y - h * 0.02, h * 0.62, team.main);
    }
  }

  function figureH(y) {
    const w = 118 - y * 2.35;
    return 30 + w * 0.52;
  }

  function drawStonesAndFigures(state) {
    // Skips stand beside the house, calling the shot.
    const skipY = SHEET.teeY + 1.4;
    const sp0 = project(-2.95, skipY);
    const sp1 = project(2.95, skipY);
    drawFigure(sp0.x, sp0.y + 26, figureH(skipY), 0, 'stand', frame * 0.05);
    drawFigure(sp1.x, sp1.y + 26, figureH(skipY), 1, 'stand', frame * 0.05 + 2);

    // The thrower at the hack while aiming / just delivered.
    if (state.thrower) {
      const t = state.thrower;
      const p = project(t.x, t.y);
      drawFigure(p.x - 14, p.y + 16, figureH(t.y) * 1.06, t.team, t.pose, frame * 0.12);
    }

    // Sweepers flank the travelling stone.
    if (state.sweepers && state.sweepStone && !state.sweepStone.dead) {
      const s = state.sweepStone;
      const p = project(s.x, s.y);
      const h = figureH(s.y);
      const active = state.sweeping;
      drawFigure(p.x - p.w * 0.62, p.y + 8, h, s.team, active ? 'sweep' : 'stand', frame * 0.55);
      drawFigure(p.x + p.w * 0.62, p.y + 8, h, s.team, active ? 'sweep' : 'stand', frame * 0.55 + 1.4);
    }

    const sorted = [...state.stones].sort((a, b) => b.y - a.y);
    for (const s of sorted) {
      drawStone(s, state.highlightId === s.id);
    }

    // Measurement line to the shot stone when the end settles.
    if (state.measure && state.measure.stone && !state.measure.stone.dead) {
      const tee = project(0, SHEET.teeY);
      const sp = project(state.measure.stone.x, state.measure.stone.y);
      ctx.strokeStyle = 'rgba(255,211,77,0.9)';
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(tee.x, tee.y);
      ctx.lineTo(sp.x, sp.y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#ffd34d';
      ctx.font = 'bold 15px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(state.measure.text, (tee.x + sp.x) / 2, Math.min(tee.y, sp.y) - 12);
    }
  }

  // ---------------------------------------------------------- HUD panels

  function panel(x, y, w, h) {
    ctx.fillStyle = 'rgba(10,22,40,0.82)';
    roundRect(ctx, x, y, w, h, 14);
    ctx.fill();
    ctx.strokeStyle = 'rgba(140,190,240,0.35)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  function drawPanels(state) {
    // Left: scoreboard.
    panel(22, 22, 272, 330);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffd34d';
    ctx.font = 'bold 21px Georgia, serif';
    ctx.fillText('HOUSE & HAMMER', 40, 56);
    ctx.fillStyle = 'rgba(210,230,250,0.75)';
    ctx.font = '13px system-ui, sans-serif';
    ctx.fillText(state.matchLabel, 40, 78);

    const ends = state.endsTotal;
    const colW = 30;
    const tableX = 118;
    ctx.font = 'bold 13px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(210,230,250,0.8)';
    for (let e = 0; e < ends; e++) ctx.fillText(String(e + 1), tableX + e * colW + 6, 106);
    ctx.fillText('Σ', tableX + ends * colW + 6, 106);
    for (let t = 0; t < 2; t++) {
      const y = 134 + t * 34;
      ctx.fillStyle = TEAM[t].main;
      ctx.beginPath();
      ctx.arc(48, y - 5, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#eef6ff';
      ctx.font = 'bold 15px system-ui, sans-serif';
      ctx.fillText(TEAM[t].name, 62, y);
      if (state.hammer === t) {
        ctx.fillStyle = '#ffd34d';
        ctx.font = '14px system-ui, sans-serif';
        ctx.fillText('🔨', 96, y);
      }
      ctx.font = '15px system-ui, sans-serif';
      for (let e = 0; e < ends; e++) {
        const v = state.endScores[e] ? state.endScores[e][t] : null;
        ctx.fillStyle = e === state.end - 1 ? '#ffd34d' : 'rgba(238,246,255,0.85)';
        ctx.fillText(v === null || v === undefined ? '·' : String(v), tableX + e * colW + 6, y);
      }
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 19px system-ui, sans-serif';
      ctx.fillText(String(state.totals[t]), tableX + ends * colW + 4, y);
    }

    ctx.strokeStyle = 'rgba(140,190,240,0.25)';
    ctx.beginPath();
    ctx.moveTo(40, 208);
    ctx.lineTo(276, 208);
    ctx.stroke();

    // Stones remaining this end, as little handles.
    ctx.fillStyle = 'rgba(210,230,250,0.85)';
    ctx.font = '13px system-ui, sans-serif';
    ctx.fillText(`End ${Math.min(state.end, ends)} of ${ends} · stones left`, 40, 232);
    for (let t = 0; t < 2; t++) {
      const y = 256 + t * 30;
      ctx.fillStyle = TEAM[t].main;
      ctx.font = 'bold 13px system-ui, sans-serif';
      ctx.fillText(TEAM[t].name, 40, y + 4);
      for (let i = 0; i < state.stonesPerEnd; i++) {
        const x = 92 + i * 27;
        const left = i < state.stonesLeft[t];
        ctx.globalAlpha = left ? 1 : 0.18;
        ctx.fillStyle = '#9aa7b4';
        ctx.beginPath();
        ctx.ellipse(x, y, 10, 8, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = TEAM[t].main;
        ctx.beginPath();
        ctx.ellipse(x, y - 2, 6, 4.5, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      }
    }
    ctx.fillStyle = '#ffd34d';
    ctx.font = 'bold 15px system-ui, sans-serif';
    ctx.fillText(state.countingText, 40, 332);

    // Right: shot panel.
    panel(986, 22, 272, 330);
    ctx.fillStyle = state.turnTeam === 0 ? TEAM[0].light : TEAM[1].light;
    ctx.font = 'bold 19px system-ui, sans-serif';
    ctx.fillText(state.turnText, 1004, 58);
    ctx.fillStyle = 'rgba(238,246,255,0.92)';
    ctx.font = '15px system-ui, sans-serif';
    wrapText(state.callText, 1004, 86, 238, 20, 3);

    // Power meter with weight zones.
    const meterY = 158;
    ctx.fillStyle = 'rgba(210,230,250,0.85)';
    ctx.font = '13px system-ui, sans-serif';
    ctx.fillText('WEIGHT', 1004, meterY - 8);
    const zones = [
      [0, 0.3, '#3d5a80', 'guard'],
      [0.3, 0.52, '#2e8b6e', 'draw'],
      [0.52, 0.68, '#c9a227', 'back'],
      [0.68, 1, '#b23a48', 'takeout'],
    ];
    for (const [a, b, color, label] of zones) {
      ctx.fillStyle = color;
      ctx.fillRect(1004 + a * 236, meterY, (b - a) * 236 - 2, 16);
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.font = '10px system-ui, sans-serif';
      ctx.fillText(label, 1008 + a * 236, meterY + 12);
    }
    if (state.powerFrac !== null && state.powerFrac !== undefined) {
      const mx = 1004 + Math.min(1, state.powerFrac) * 236;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(mx - 6, meterY - 4);
      ctx.lineTo(mx + 6, meterY - 4);
      ctx.lineTo(mx, meterY + 4);
      ctx.fill();
      ctx.fillRect(mx - 1.5, meterY, 3, 16);
    }
    ctx.fillStyle = '#ffd34d';
    ctx.font = 'bold 14px system-ui, sans-serif';
    ctx.fillText(state.weightText || '', 1004, meterY + 40);

    // Curl selector.
    ctx.fillStyle = 'rgba(210,230,250,0.85)';
    ctx.font = '13px system-ui, sans-serif';
    ctx.fillText('HANDLE (curl)', 1004, 238);
    for (const btn of state.buttons) {
      const active = btn.active;
      ctx.fillStyle = active ? '#ffd34d' : 'rgba(60,90,130,0.65)';
      roundRect(ctx, btn.x, btn.y, btn.w, btn.h, 9);
      ctx.fill();
      ctx.fillStyle = active ? '#1a2433' : '#eef6ff';
      ctx.font = 'bold 14px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(btn.label, btn.x + btn.w / 2, btn.y + btn.h / 2 + 5);
      ctx.textAlign = 'left';
    }
    ctx.fillStyle = 'rgba(210,230,250,0.75)';
    ctx.font = '12.5px system-ui, sans-serif';
    wrapText(state.hintText, 1004, 322, 238, 17, 2);
  }

  function wrapText(text, x, y, maxW, lineH, maxLines) {
    const words = String(text).split(' ');
    let line = '';
    let lines = 0;
    for (const word of words) {
      const trial = line ? `${line} ${word}` : word;
      if (ctx.measureText(trial).width > maxW && line) {
        ctx.fillText(line, x, y + lines * lineH);
        lines++;
        if (lines >= maxLines) return;
        line = word;
      } else {
        line = trial;
      }
    }
    if (line && lines < maxLines) ctx.fillText(line, x, y + lines * lineH);
  }

  function drawBanner(state) {
    if (!state.banner) return;
    const { text, sub, alpha } = state.banner;
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
    ctx.textAlign = 'center';
    ctx.font = 'bold 54px Georgia, serif';
    ctx.fillStyle = 'rgba(8,18,34,0.55)';
    const w = ctx.measureText(text).width + 90;
    roundRect(ctx, CX - w / 2, 288, w, sub ? 118 : 88, 18);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,211,77,0.65)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#ffd34d';
    ctx.fillText(text, CX, 352);
    if (sub) {
      ctx.font = '19px system-ui, sans-serif';
      ctx.fillStyle = '#eef6ff';
      ctx.fillText(sub, CX, 386);
    }
    ctx.restore();
  }

  function drawOverlay(state) {
    const o = state.overlay;
    ctx.fillStyle = 'rgba(5,12,24,0.62)';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    ctx.textAlign = 'center';
    if (o.kind === 'title') {
      ctx.fillStyle = '#ffd34d';
      ctx.font = 'bold 62px Georgia, serif';
      ctx.fillText('HOUSE & HAMMER', CX, 215);
      ctx.fillStyle = '#eef6ff';
      ctx.font = '21px Georgia, serif';
      ctx.fillText('A curling match against the AI skip — four ends, six stones each.', CX, 262);
      ctx.font = '18px system-ui, sans-serif';
      ctx.fillStyle = 'rgba(220,238,255,0.92)';
      const lines = [
        'Move the mouse to place the skip’s broom. Drag down and release to deliver.',
        'Choose the handle to curl left or right; sweep with mouse or SPACE as it slides.',
        'Closest stone to the button scores — one point per stone inside the opponent’s best.',
      ];
      lines.forEach((l, i) => ctx.fillText(l, CX, 322 + i * 30));
      for (const btn of o.buttons) drawBigButton(btn);
    } else if (o.kind === 'help') {
      panel(340, 92, 600, 536);
      ctx.fillStyle = '#ffd34d';
      ctx.font = 'bold 34px Georgia, serif';
      ctx.fillText('How to play', CX, 152);
      ctx.textAlign = 'left';
      ctx.fillStyle = '#eef6ff';
      ctx.font = '17px system-ui, sans-serif';
      const lines = [
        'Aim — move the mouse: the broom marks your line at the house.',
        'The dotted path previews the curl at the current weight.',
        'Deliver — press and drag down (or hold SPACE): the farther',
        'the drag, the heavier the stone. Release to throw.',
        'Handle — Q / E or the buttons pick in-turn / out-turn,',
        'bending the stone right or left as it slows.',
        'Sweep — hold the mouse or mash S / SPACE while your stone',
        'slides: sweeping carries it farther and straightens the curl.',
        '',
        'Rules — stones must fully cross the far hog line or they are',
        'removed (“hogged”). Only the team lying closest scores, one',
        'point for each stone closer than the opponent’s best. The',
        'team that loses an end takes the hammer (last stone) next.',
        'Four ends, six stones a side. Tied? An extra end decides it.',
        '',
        'Keys — H help · M mute · R restart · ←/→ fine aim · ↑/↓ weight',
      ];
      lines.forEach((l, i) => ctx.fillText(l, 386, 196 + i * 27));
      for (const btn of o.buttons) drawBigButton(btn);
    } else if (o.kind === 'result') {
      ctx.fillStyle = '#ffd34d';
      ctx.font = 'bold 68px Georgia, serif';
      ctx.fillText(o.title, CX, 258);
      ctx.fillStyle = '#eef6ff';
      ctx.font = '26px system-ui, sans-serif';
      ctx.fillText(o.sub, CX, 312);
      ctx.font = '19px system-ui, sans-serif';
      ctx.fillStyle = 'rgba(220,238,255,0.9)';
      o.lines.forEach((l, i) => ctx.fillText(l, CX, 362 + i * 30));
      for (const btn of o.buttons) drawBigButton(btn);
    }
    ctx.textAlign = 'left';
  }

  function drawBigButton(btn) {
    ctx.fillStyle = btn.primary ? '#ffd34d' : 'rgba(40,70,110,0.9)';
    roundRect(ctx, btn.x, btn.y, btn.w, btn.h, 12);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = btn.primary ? '#1a2433' : '#eef6ff';
    ctx.font = 'bold 20px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(btn.label, btn.x + btn.w / 2, btn.y + btn.h / 2 + 7);
  }

  return { draw };
}

// ------------------------------------------------------------ backdrop

function paintBackdrop(ctx, rng) {
  // Arena darkness with a lit bowl over the sheet.
  const bg = ctx.createLinearGradient(0, 0, 0, VIEW_H);
  bg.addColorStop(0, '#0a1626');
  bg.addColorStop(0.45, '#12283f');
  bg.addColorStop(1, '#0a1a2c');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);

  paintStands(ctx, rng);
  paintBoards(ctx);
  paintIce(ctx, rng);

  // Floodlight glows.
  for (const [lx, ly] of [[210, 60], [1070, 60], [640, 26]]) {
    const glow = ctx.createRadialGradient(lx, ly, 4, lx, ly, 230);
    glow.addColorStop(0, 'rgba(255,246,214,0.35)');
    glow.addColorStop(1, 'rgba(255,246,214,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(lx - 230, ly - 230, 460, 460);
  }
}

function paintStands(ctx, rng) {
  // Tiered stands across the top and down both sides, dotted with crowd.
  ctx.fillStyle = '#16293f';
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(VIEW_W, 0);
  ctx.lineTo(VIEW_W, 128);
  ctx.lineTo(900, 96);
  ctx.lineTo(380, 96);
  ctx.lineTo(0, 128);
  ctx.closePath();
  ctx.fill();
  const palette = ['#c8553d', '#e8c872', '#7fa8c9', '#e6e2d8', '#8a9a5b', '#b56576', '#4a6fa5', '#d9a441'];
  for (let row = 0; row < 7; row++) {
    const y = 14 + row * 13;
    const inset = row * 26;
    for (let x = 8 + inset * 0.4; x < VIEW_W - 8 - inset * 0.4; x += 11) {
      if (rng() < 0.14) continue; // empty seats
      const jx = x + (rng() - 0.5) * 5;
      const jy = y + (rng() - 0.5) * 4;
      ctx.fillStyle = palette[Math.floor(rng() * palette.length)];
      ctx.globalAlpha = 0.55 + rng() * 0.45;
      ctx.beginPath();
      ctx.arc(jx, jy, 3.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#e8b98d';
      ctx.beginPath();
      ctx.arc(jx, jy - 3.6, 2.1, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
  // Championship banner.
  ctx.fillStyle = '#8f1626';
  roundRect(ctx, 470, 6, 340, 34, 6);
  ctx.fill();
  ctx.fillStyle = '#ffe9a8';
  ctx.font = 'bold 19px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.fillText('★ GRANITE CLASSIC ★', CX, 30);
  ctx.textAlign = 'left';
}

function sheetCorners() {
  return {
    bl: project(-SHEET.halfWidth - 0.55, -1.6),
    br: project(SHEET.halfWidth + 0.55, -1.6),
    tr: project(SHEET.halfWidth + 0.55, SHEET.backY + 0.9),
    tl: project(-SHEET.halfWidth - 0.55, SHEET.backY + 0.9),
  };
}

function paintBoards(ctx) {
  const c = sheetCorners();
  // Advertising boards hugging the sheet edges.
  const sponsors = ['GRANITE', 'HOUSE & HAMMER', 'PEBBLE ICE Co.', 'SWEEP!', 'BUTTON', 'HOG LINE'];
  for (const side of [-1, 1]) {
    const near = project(side * (SHEET.halfWidth + 0.62), -1.4);
    const far = project(side * (SHEET.halfWidth + 0.62), SHEET.backY + 0.8);
    const outerNear = { x: near.x + side * 46, y: near.y + 10 };
    const outerFar = { x: far.x + side * 26, y: far.y - 4 };
    ctx.fillStyle = side < 0 ? '#173d63' : '#5c1a28';
    ctx.beginPath();
    ctx.moveTo(near.x, near.y);
    ctx.lineTo(far.x, far.y);
    ctx.lineTo(outerFar.x, outerFar.y);
    ctx.lineTo(outerNear.x, outerNear.y);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    // Sponsor words running up the board, shrinking with distance.
    ctx.save();
    ctx.fillStyle = 'rgba(255,255,255,0.88)';
    ctx.textAlign = 'center';
    for (let i = 0; i < 3; i++) {
      const t = 0.18 + i * 0.32;
      const x = near.x + (far.x - near.x) * t + side * (34 - t * 14);
      const y = near.y + (far.y - near.y) * t;
      const size = 21 - t * 10;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.atan2(far.y - near.y, far.x - near.x) + (side < 0 ? 0 : Math.PI));
      if (side > 0) ctx.rotate(Math.PI);
      ctx.font = `bold ${size}px system-ui, sans-serif`;
      ctx.fillText(sponsors[i * 2 + (side > 0 ? 1 : 0)], 0, size * 0.35);
      ctx.restore();
    }
    ctx.restore();
  }
  // Far-end board behind the house.
  ctx.fillStyle = '#173d63';
  ctx.beginPath();
  ctx.moveTo(c.tl.x - 24, c.tl.y - 2);
  ctx.lineTo(c.tr.x + 24, c.tr.y - 2);
  ctx.lineTo(c.tr.x + 34, c.tr.y - 34);
  ctx.lineTo(c.tl.x - 34, c.tl.y - 34);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.font = 'bold 17px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('· HOUSE & HAMMER ·', CX, c.tl.y - 14);
  ctx.textAlign = 'left';
}

function paintIce(ctx, rng) {
  const c = sheetCorners();
  const ice = ctx.createLinearGradient(0, c.tl.y, 0, c.bl.y);
  ice.addColorStop(0, '#dfeaf2');
  ice.addColorStop(0.5, '#eef5fa');
  ice.addColorStop(1, '#d7e6f0');
  ctx.fillStyle = ice;
  ctx.beginPath();
  ctx.moveTo(c.bl.x, c.bl.y);
  ctx.lineTo(c.br.x, c.br.y);
  ctx.lineTo(c.tr.x, c.tr.y);
  ctx.lineTo(c.tl.x, c.tl.y);
  ctx.closePath();
  ctx.fill();

  ctx.save();
  ctx.clip();

  // Pebble texture: thousands of tiny frozen droplets catching the light.
  for (let i = 0; i < 2600; i++) {
    const y = -1.5 + rng() * (SHEET.backY + 2.4);
    const x = (rng() * 2 - 1) * (SHEET.halfWidth + 0.5);
    const p = project(x, y);
    ctx.fillStyle = rng() < 0.5 ? 'rgba(255,255,255,0.5)' : 'rgba(150,180,205,0.35)';
    ctx.beginPath();
    ctx.arc(p.x, p.y, 0.8 + rng() * 1.5, 0, Math.PI * 2);
    ctx.fill();
  }
  // Skate scratches and old stone tracks.
  ctx.strokeStyle = 'rgba(160,190,215,0.4)';
  for (let i = 0; i < 70; i++) {
    const x = (rng() * 2 - 1) * SHEET.halfWidth;
    const y = rng() * SHEET.backY;
    const len = 0.6 + rng() * 2.4;
    const a = project(x, y);
    const b = project(x + (rng() - 0.5) * 0.3, y + len);
    ctx.lineWidth = 0.8 + rng();
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }
  // A soft sheen down the middle where the lights reflect.
  const sheen = ctx.createLinearGradient(CX - 190, 0, CX + 190, 0);
  sheen.addColorStop(0, 'rgba(255,255,255,0)');
  sheen.addColorStop(0.5, 'rgba(255,255,255,0.20)');
  sheen.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = sheen;
  ctx.fillRect(CX - 190, 60, 380, VIEW_H);

  paintHouse(ctx);
  paintLines(ctx);
  ctx.restore();

  // Sheet edge.
  ctx.strokeStyle = 'rgba(90,130,165,0.8)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(c.bl.x, c.bl.y);
  ctx.lineTo(c.br.x, c.br.y);
  ctx.lineTo(c.tr.x, c.tr.y);
  ctx.lineTo(c.tl.x, c.tl.y);
  ctx.closePath();
  ctx.stroke();
}

function ringEllipse(ctx, radiusM) {
  const centre = project(0, SHEET.teeY);
  const rx = radiusM * centre.w;
  const ry = radiusM * 24; // vertical px per metre
  ctx.beginPath();
  ctx.ellipse(centre.x, centre.y, rx, ry, 0, 0, Math.PI * 2);
}

function paintHouse(ctx) {
  // Painted under the ice, so slightly translucent: blue 12-foot, white,
  // red 4-foot, white button surround.
  const rings = [
    [SHEET.houseR, 'rgba(35,95,175,0.88)'],
    [1.22, 'rgba(248,251,253,0.95)'],
    [0.61, 'rgba(198,40,55,0.9)'],
    [0.15, 'rgba(248,251,253,0.97)'],
  ];
  for (const [r, color] of rings) {
    ctx.fillStyle = color;
    ringEllipse(ctx, r);
    ctx.fill();
  }
  ctx.strokeStyle = 'rgba(70,100,130,0.5)';
  ctx.lineWidth = 1.5;
  ringEllipse(ctx, SHEET.houseR);
  ctx.stroke();
  // The button.
  const tee = project(0, SHEET.teeY);
  ctx.fillStyle = '#c62837';
  ctx.beginPath();
  ctx.ellipse(tee.x, tee.y, 0.07 * tee.w, 0.07 * 24, 0, 0, Math.PI * 2);
  ctx.fill();
}

function paintLines(ctx) {
  const line = (y, color, width, x0 = -SHEET.halfWidth, x1 = SHEET.halfWidth) => {
    const a = project(x0, y);
    const b = project(x1, y);
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  };
  // Centre line the length of the sheet.
  const c0 = project(0, -1.4);
  const c1 = project(0, SHEET.backY + 0.8);
  ctx.strokeStyle = 'rgba(90,140,190,0.45)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(c0.x, c0.y);
  ctx.lineTo(c1.x, c1.y);
  ctx.stroke();

  line(SHEET.hogY, 'rgba(198,40,55,0.9)', 5); // far hog line
  line(SHEET.teeY, 'rgba(70,110,160,0.65)', 3); // tee line
  line(SHEET.backY, 'rgba(70,110,160,0.8)', 3.5); // back line
  line(SHEET.teeY - SHEET.houseR, 'rgba(120,160,200,0.35)', 2); // front of house

  // Hog line label.
  const hog = project(-SHEET.halfWidth + 0.12, SHEET.hogY);
  ctx.fillStyle = 'rgba(160,30,45,0.85)';
  ctx.font = 'bold 12px system-ui, sans-serif';
  ctx.fillText('HOG LINE', hog.x, hog.y - 7);

  // The hack: two footholds in the ice at the delivery end.
  for (const side of [-1, 1]) {
    const p = project(side * 0.24, SHEET.hackY);
    ctx.fillStyle = '#33414f';
    roundRect(ctx, p.x - 17, p.y - 6, 34, 13, 5);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.25)';
    roundRect(ctx, p.x - 17, p.y - 6, 34, 5, 3);
    ctx.fill();
  }
  const hackLabel = project(0.62, SHEET.hackY);
  ctx.fillStyle = 'rgba(70,100,130,0.8)';
  ctx.font = 'bold 12px system-ui, sans-serif';
  ctx.fillText('HACK', hackLabel.x, hackLabel.y + 4);
}
