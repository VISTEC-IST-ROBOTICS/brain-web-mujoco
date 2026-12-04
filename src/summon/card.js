// The robot card: a trading card of a summoned robot in its colour variant,
// to collect, share and print as a lab souvenir. Poker-card shaped
// (63.5 x 88.9 mm, 2.5 x 3.5 in): at the default scale it is 1500 x 2100
// px, 600 dpi at that size.
//
//   the frame        its tier's colour, as a foil: brushed silver (Common),
//                    blue (Rare), purple (Epic) or gold (Legendary); Epic and
//                    Legendary cards get a rainbow holo sheen, Legendary
//                    sparkles too
//   the header       the variant's name over the robot's, stars and tier
//   the picture      the robot on the summon pedestal, over a glow in its
//                    colour and a network of nodes (the BRAIN lab's neurons)
//   the ribbon       the finish, and how rare the card is (1 in N summons)
//   the rest         the robot's description and stats (motors, mass,
//                    size), the lab logos, the card's number in the set,
//                    and a QR code that opens the robot in this colour
//
// drawCard() draws it; saveCard() saves (or on phones shares) it as a PNG.
import { qrRows } from './qr.js';
import { TIERS, VARIANTS } from './variants.js';

// The card in design units; drawn `scale` times bigger.
const W = 750;
const H = 1050;
const RADIUS = 34;
const FRAME = 24; // the foil frame's width
const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const SITE = 'https://vistec-ist-robotics.github.io/brain-web-mujoco/';
const YEAR = 2026;

// Each tier's foil: colour stops along the diagonal, and its sheen.
const FOILS = {
  common: { stops: ['#f1f4f7', '#a3adb8', '#e3e8ed', '#7e8a97', '#d0d7de'], holo: 0, ink: '#1b2430' },
  rare: { stops: ['#d4f1ff', '#45aef0', '#a8e2ff', '#1b5fae', '#6cc4ff'], holo: 0, ink: '#0b2a4a' },
  epic: { stops: ['#f6e3ff', '#a463ec', '#e6bcff', '#5b1a9e', '#c98cff'], holo: 0.4, ink: '#2a0b48' },
  legendary: { stops: ['#fffbe0', '#f5b700', '#ffe98a', '#a86d00', '#ffd84d'], holo: 0.55, ink: '#3d2700' },
};

const logos = ['assets/brain_logo_v2.webp', 'assets/vistec_logo.svg'].map((src) => {
  const image = new Image();
  image.src = src;
  return image;
});

// The finish in words, from the variant's material.
function finishName(v) {
  if (v.prism) return 'Prismatic';
  if (v.glow) return 'Glowing';
  if (v.metalness >= 0.9) return 'Metallic';
  if (v.roughness < 0.3) return 'Gloss';
  return 'Matte';
}

// 1 in how many summons gives this robot in this variant (leaving out the
// pity counter's help).
function oneIn(variant, robotCount) {
  const weights = Object.values(TIERS).reduce((sum, t) => sum + t.weight, 0);
  const sameTier = VARIANTS.filter((v) => v.tier === variant.tier).length;
  const p = TIERS[variant.tier].weight / weights / sameTier / robotCount;
  return Math.round(1 / p);
}

// A link that opens the robot in this colour (as Take it for a walk).
export function cardUrl(robot, variant) {
  return `${SITE}?robot=${encodeURIComponent(robot.name)}&variant=${variant.id}`;
}

// A deterministic random number generator, so the same card always looks
// the same.
function seeded(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

// Draws the card for `robot` (a robot menu card) in `variant` into a new
// canvas.
//   picture   the robot on the pedestal: a canvas the shape of the picture
//             window, PICTURE.w x PICTURE.h times `scale` (stage.snapshot)
//   stats     { motors, mass (kg), size (m) }, from prepareRobot
//   number    the card's number in the set (1-based), of `total`
//   robotCount  how many robots can be summoned (for the odds)
export const PICTURE = { x: 46, y: 136, w: 658, h: 530 };
export async function drawCard({ robot, variant, picture, stats, number, total, robotCount, scale = 2 }) {
  const tier = TIERS[variant.tier];
  const foil = FOILS[variant.tier];
  const canvas = document.createElement('canvas');
  canvas.width = W * scale;
  canvas.height = H * scale;
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);
  const random = seeded(number * 7919 + 17);
  await Promise.all(logos.map((im) => im.decode().catch(() => {})));

  // ---- the foil frame
  ctx.save();
  rounded(ctx, 0, 0, W, H, RADIUS);
  ctx.clip();
  const foilGradient = ctx.createLinearGradient(0, 0, W, H);
  foil.stops.forEach((c, i) => foilGradient.addColorStop(i / (foil.stops.length - 1), c));
  ctx.fillStyle = foilGradient;
  ctx.fillRect(0, 0, W, H);
  // Brushed: fine diagonal lines.
  ctx.globalAlpha = 0.08;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1;
  for (let x = -H; x < W; x += 5) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + H, H);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  if (foil.holo) holo(ctx, 0, 0, W, H, foil.holo);
  shine(ctx, W, H, 0.35);
  ctx.restore();
  // An engraved line just inside the edge.
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
  ctx.lineWidth = 1.5;
  rounded(ctx, 7, 7, W - 14, H - 14, RADIUS - 7);
  ctx.stroke();

  // ---- the panel inside the frame
  const inner = { x: FRAME, y: FRAME, w: W - 2 * FRAME, h: H - 2 * FRAME };
  ctx.save();
  rounded(ctx, inner.x, inner.y, inner.w, inner.h, 20);
  ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
  ctx.shadowBlur = 10;
  const panel = ctx.createLinearGradient(0, inner.y, 0, inner.y + inner.h);
  panel.addColorStop(0, '#141b24');
  panel.addColorStop(1, '#0b1016');
  ctx.fillStyle = panel;
  ctx.fill();
  ctx.restore();
  ctx.save();
  rounded(ctx, inner.x, inner.y, inner.w, inner.h, 20);
  ctx.clip();
  // The tier's colour, faintly, from the top.
  const tint = ctx.createRadialGradient(W / 2, inner.y, 0, W / 2, inner.y, 700);
  tint.addColorStop(0, `${tier.color}30`);
  tint.addColorStop(1, `${tier.color}00`);
  ctx.fillStyle = tint;
  ctx.fillRect(inner.x, inner.y, inner.w, inner.h);
  ctx.restore();

  // ---- header: names on the left, stars and tier on the right
  const left = 50;
  const right = W - 50;
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'right';
  ctx.font = `30px ${FONT}`;
  const stars = '★'.repeat(tier.stars);
  const empty = '★'.repeat(4 - tier.stars);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.fillText(empty, right, 78);
  ctx.fillStyle = tier.color;
  ctx.shadowColor = tier.color;
  ctx.shadowBlur = tier.stars >= 3 ? 12 : 0;
  ctx.fillText(stars, right - ctx.measureText(empty).width, 78);
  ctx.shadowBlur = 0;
  ctx.font = `800 17px ${FONT}`;
  ctx.letterSpacing = '3px';
  ctx.fillText(tier.label.toUpperCase(), right + 3, 112);
  const tierWidth = Math.max(ctx.measureText(tier.label.toUpperCase()).width, 130);

  ctx.textAlign = 'left';
  const nameWidth = right - left - tierWidth - 20;
  ctx.font = `800 19px ${FONT}`;
  ctx.fillStyle = variant.prism ? '#ff8ae6' : lighten(variant.glow ?? variant.color);
  ctx.fillText(variant.name.toUpperCase(), left + 2, 72, nameWidth);
  ctx.letterSpacing = '0px';
  ctx.font = `900 44px ${FONT}`;
  ctx.fillStyle = '#f4f7fa';
  ctx.fillText(robot.title, left, 116, nameWidth);

  // ---- the picture
  const P = PICTURE;
  ctx.save();
  rounded(ctx, P.x, P.y, P.w, P.h, 14);
  ctx.clip();
  drawBackdrop(ctx, P, variant, tier, random);
  if (picture) ctx.drawImage(picture, P.x, P.y, P.w, P.h);
  // Vignette, and the holo over the picture too (lighter).
  const vignette = ctx.createRadialGradient(P.x + P.w / 2, P.y + P.h * 0.55, P.h * 0.35, P.x + P.w / 2, P.y + P.h * 0.55, P.w * 0.75);
  vignette.addColorStop(0, 'rgba(0, 0, 0, 0)');
  vignette.addColorStop(1, 'rgba(0, 0, 0, 0.5)');
  ctx.fillStyle = vignette;
  ctx.fillRect(P.x, P.y, P.w, P.h);
  if (foil.holo) holo(ctx, P.x, P.y, P.w, P.h, foil.holo * 0.35);
  if (variant.tier === 'legendary') sparkles(ctx, P, random, 14);
  ctx.restore();
  // Its frame: a thin line in the tier's colour.
  ctx.strokeStyle = tier.color;
  ctx.lineWidth = 3;
  rounded(ctx, P.x, P.y, P.w, P.h, 14);
  ctx.stroke();

  // ---- the ribbon: swatch, variant and finish, and the odds
  const R = { x: P.x, y: P.y + P.h + 14, w: P.w, h: 44 };
  const ribbon = ctx.createLinearGradient(R.x, 0, R.x + R.w, 0);
  ribbon.addColorStop(0, `${tier.color}38`);
  ribbon.addColorStop(0.6, `${tier.color}14`);
  ribbon.addColorStop(1, `${tier.color}38`);
  rounded(ctx, R.x, R.y, R.w, R.h, 22);
  ctx.fillStyle = ribbon;
  ctx.fill();
  ctx.strokeStyle = `${tier.color}70`;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  // The swatch: a ball in the variant's colour (a rainbow for Prism).
  const sx = R.x + 26;
  const sy = R.y + R.h / 2;
  const ball = ctx.createRadialGradient(sx - 5, sy - 5, 1, sx, sy, 14);
  if (variant.prism) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(sx, sy, 13, 0, 2 * Math.PI);
    ctx.clip();
    const rainbow = ctx.createConicGradient(0, sx, sy);
    ['#ff4f6d', '#ffcc33', '#5ee6b0', '#3aa0e8', '#a98bf0', '#ff4fd8', '#ff4f6d'].forEach((c, i, a) => rainbow.addColorStop(i / (a.length - 1), c));
    ctx.fillStyle = rainbow;
    ctx.fillRect(sx - 14, sy - 14, 28, 28);
    ctx.restore();
  } else {
    ball.addColorStop(0, lighten(variant.color, 0.55));
    ball.addColorStop(0.5, variant.color);
    ball.addColorStop(1, darken(variant.color));
    ctx.beginPath();
    ctx.arc(sx, sy, 13, 0, 2 * Math.PI);
    ctx.fillStyle = ball;
    ctx.fill();
  }
  if (variant.glow) {
    ctx.beginPath();
    ctx.arc(sx, sy, 15, 0, 2 * Math.PI);
    ctx.strokeStyle = variant.glow;
    ctx.lineWidth = 2;
    ctx.shadowColor = variant.glow;
    ctx.shadowBlur = 10;
    ctx.stroke();
    ctx.shadowBlur = 0;
  }
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#eef2f6';
  ctx.font = `700 19px ${FONT}`;
  ctx.fillText(`${variant.name} · ${finishName(variant)} finish`, sx + 26, sy + 1, R.w - 260);
  ctx.textAlign = 'right';
  ctx.font = `600 16px ${FONT}`;
  ctx.fillStyle = '#c4ccd5';
  ctx.fillText(`Found 1 in ${oneIn(variant, robotCount).toLocaleString('en')} summons`, R.x + R.w - 22, sy + 1);

  // ---- description
  const D = { x: P.x + 4, y: R.y + R.h + 22, w: P.w - 8 };
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.font = `20px ${FONT}`;
  ctx.fillStyle = '#b9c3ce';
  wrap(ctx, robot.description ?? '', D.w, 2).forEach((line, i) => ctx.fillText(line, D.x, D.y + i * 28));

  // ---- the QR code (right) and the stats, logos and set number (left)
  const qrSize = 168;
  const Q = { x: W - FRAME - 22 - qrSize, y: H - FRAME - 22 - qrSize - 30, s: qrSize };
  rounded(ctx, Q.x, Q.y, Q.s, Q.s + 30, 14);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  const rows = qrRows(cardUrl(robot, variant));
  const quiet = 2.5; // modules of white around it (the white card adds more)
  const module = Q.s / (rows.length + 2 * quiet);
  ctx.fillStyle = '#0b1016';
  rows.forEach((row, y) => row.forEach((dark, x) => {
    // (A hair wider than a module, so neighbours join without seams.)
    if (dark) ctx.fillRect(Q.x + (quiet + x) * module, Q.y + (quiet + y) * module, module + 0.05, module + 0.05);
  }));
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `800 13px ${FONT}`;
  ctx.letterSpacing = '1.5px';
  ctx.fillStyle = foil.ink;
  ctx.fillText('SCAN TO WALK ME', Q.x + Q.s / 2 + 1, Q.y + Q.s + 12);
  ctx.letterSpacing = '0px';

  const S = { x: P.x, y: Q.y, w: Q.x - P.x - 18 };
  const items = [
    ['MOTORS', String(stats?.motors ?? '–')],
    ['MASS', stats ? formatMass(stats.mass) : '–'],
    ['SIZE', stats ? `${Math.round(stats.size * 100)} cm` : '–'],
  ];
  const gap = 10;
  const boxW = (S.w - gap * (items.length - 1)) / items.length;
  items.forEach(([label, value], i) => {
    const x = S.x + i * (boxW + gap);
    rounded(ctx, x, S.y, boxW, 84, 12);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.05)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = tier.color;
    ctx.font = `800 13px ${FONT}`;
    ctx.letterSpacing = '2px';
    ctx.fillText(label, x + boxW / 2 + 1, S.y + 28);
    ctx.letterSpacing = '0px';
    ctx.fillStyle = '#f4f7fa';
    ctx.font = `800 30px ${FONT}`;
    ctx.fillText(value, x + boxW / 2, S.y + 66, boxW - 12);
  });

  // The logos on a white badge, and the set line.
  const shown = logos.filter((im) => im.naturalWidth);
  const badgeY = S.y + 84 + 18;
  if (shown.length) {
    const h = 34;
    const pad = 12;
    const between = 12; // each side of the divider
    const widths = shown.map((im) => (h * im.naturalWidth) / im.naturalHeight);
    const bw = widths.reduce((a, b) => a + b, 0) + 2 * between * (shown.length - 1) + 2 * pad;
    rounded(ctx, S.x, badgeY, bw, h + 16, 10);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    let x = S.x + pad;
    shown.forEach((im, i) => {
      if (i > 0) {
        x += between;
        ctx.fillStyle = 'rgba(0, 0, 0, 0.15)';
        ctx.fillRect(x - 0.75, badgeY + 8, 1.5, h);
        x += between;
      }
      ctx.drawImage(im, x, badgeY + 8, widths[i], h);
      x += widths[i];
    });
  }
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#e8edf2';
  ctx.font = `800 17px ${FONT}`;
  ctx.fillText(`${String(number).padStart(3, '0')} / ${String(total).padStart(3, '0')}`, S.x, Q.y + Q.s + 30 - 4);
  const setWidth = ctx.measureText(`${String(number).padStart(3, '0')} / ${String(total).padStart(3, '0')}`).width;
  ctx.fillStyle = '#8693a1';
  ctx.font = `600 14px ${FONT}`;
  ctx.fillText(`Robot Summon · BRAIN Lab, VISTEC · ${YEAR}`, S.x + setWidth + 14, Q.y + Q.s + 30 - 5, S.w - setWidth - 14);

  // Rounded corners: clear what's outside them.
  ctx.globalCompositeOperation = 'destination-in';
  rounded(ctx, 0, 0, W, H, RADIUS);
  ctx.fill();
  ctx.globalCompositeOperation = 'source-over';
  return canvas;
}

// The picture's background: a glow in the variant's colour, rays behind
// Epic and Legendary robots, and a faint network of nodes.
function drawBackdrop(ctx, P, variant, tier, random) {
  const cx = P.x + P.w / 2;
  const cy = P.y + P.h * 0.5;
  ctx.fillStyle = '#0c1118';
  ctx.fillRect(P.x, P.y, P.w, P.h);
  const glowColor = variant.prism ? '#b45cff' : variant.glow ?? variant.color;
  const glow = ctx.createRadialGradient(cx, cy, 10, cx, cy, P.w * 0.62);
  glow.addColorStop(0, `${mix(glowColor, '#ffffff', 0.15)}88`);
  glow.addColorStop(0.45, `${glowColor}38`);
  glow.addColorStop(1, `${glowColor}00`);
  ctx.fillStyle = glow;
  ctx.fillRect(P.x, P.y, P.w, P.h);
  if (variant.prism) {
    const rainbow = ctx.createConicGradient(0.3, cx, cy);
    ['#ff4f6d', '#ffcc33', '#5ee6b0', '#3aa0e8', '#a98bf0', '#ff4fd8', '#ff4f6d'].forEach((c, i, a) => rainbow.addColorStop(i / (a.length - 1), c));
    ctx.globalAlpha = 0.22;
    ctx.fillStyle = rainbow;
    ctx.fillRect(P.x, P.y, P.w, P.h);
    ctx.globalAlpha = 1;
  }
  if (tier.stars >= 3) {
    // Rays from behind the robot.
    ctx.save();
    ctx.translate(cx, cy + 40);
    const rays = 28;
    for (let i = 0; i < rays; i++) {
      const a = (i / rays) * 2 * Math.PI;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, P.w, a, a + Math.PI / rays);
      ctx.closePath();
      ctx.fillStyle = `${tier.color}${tier.stars === 4 ? '1c' : '12'}`;
      ctx.fill();
    }
    ctx.restore();
  }
  // The network: nodes joined to their near neighbours.
  const nodes = Array.from({ length: 46 }, () => [P.x + random() * P.w, P.y + random() * P.h, 1 + random() * 2.2]);
  ctx.lineWidth = 1;
  nodes.forEach(([x, y], i) => {
    for (let j = i + 1; j < nodes.length; j++) {
      const [x2, y2] = nodes[j];
      const d = Math.hypot(x - x2, y - y2);
      if (d > 120) continue;
      ctx.strokeStyle = `rgba(255, 255, 255, ${0.11 * (1 - d / 120)})`;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }
  });
  nodes.forEach(([x, y, r]) => {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 2 * Math.PI);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.fill();
  });
}

// A rainbow holo sheen, in diagonal bands.
function holo(ctx, x, y, w, h, strength) {
  ctx.save();
  ctx.globalCompositeOperation = 'overlay';
  ctx.globalAlpha = strength;
  const g = ctx.createLinearGradient(x, y, x + w, y + h);
  const colors = ['#ff5f8f', '#ffd36b', '#7cffb2', '#6bd0ff', '#b98cff', '#ff5f8f'];
  for (let i = 0; i <= 10; i++) g.addColorStop(i / 10, colors[i % (colors.length - 1)]);
  ctx.fillStyle = g;
  ctx.fillRect(x, y, w, h);
  ctx.restore();
}

// A diagonal streak of light, as on glossy card.
function shine(ctx, w, h, strength) {
  ctx.save();
  ctx.globalCompositeOperation = 'soft-light';
  const g = ctx.createLinearGradient(0, 0, w, h);
  g.addColorStop(0.25, 'rgba(255, 255, 255, 0)');
  g.addColorStop(0.42, `rgba(255, 255, 255, ${strength})`);
  g.addColorStop(0.5, 'rgba(255, 255, 255, 0)');
  g.addColorStop(0.62, `rgba(255, 255, 255, ${strength * 0.6})`);
  g.addColorStop(0.7, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
}

// Four-pointed sparkles.
function sparkles(ctx, P, random, n) {
  ctx.save();
  ctx.fillStyle = '#fff8d6';
  ctx.shadowColor = '#ffd84d';
  ctx.shadowBlur = 8;
  for (let i = 0; i < n; i++) {
    const x = P.x + 20 + random() * (P.w - 40);
    const y = P.y + 20 + random() * (P.h * 0.55);
    const r = 4 + random() * 9;
    ctx.beginPath();
    ctx.moveTo(x, y - r);
    ctx.quadraticCurveTo(x, y, x + r * 0.7, y);
    ctx.quadraticCurveTo(x, y, x, y + r);
    ctx.quadraticCurveTo(x, y, x - r * 0.7, y);
    ctx.quadraticCurveTo(x, y, x, y - r);
    ctx.globalAlpha = 0.55 + random() * 0.45;
    ctx.fill();
  }
  ctx.restore();
}

function rounded(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

// Splits text into at most `max` lines of `width`.
function wrap(ctx, text, width, max) {
  const lines = [];
  let line = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width <= width || !line) line = next;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  if (lines.length > max) {
    lines.length = max;
    lines[max - 1] = `${lines[max - 1].replace(/\s+\S*$/, '')}…`;
  }
  return lines;
}

function formatMass(kg) {
  return kg < 1 ? `${Math.round(kg * 1000)} g` : `${kg.toFixed(kg < 10 ? 1 : 0)} kg`;
}

// Colour helpers, on #rrggbb.
function mix(a, b, t) {
  const pa = parseInt(a.slice(1), 16);
  const pb = parseInt(b.slice(1), 16);
  const ch = (p, s) => (p >> s) & 255;
  const c = [16, 8, 0].map((s) => Math.round(ch(pa, s) + (ch(pb, s) - ch(pa, s)) * t));
  return `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}
function lighten(c, t = 0.3) {
  // Dark colours (Graphite) lighten more, so the name stays readable.
  const p = parseInt(c.slice(1), 16);
  const luma = (0.3 * ((p >> 16) & 255) + 0.59 * ((p >> 8) & 255) + 0.11 * (p & 255)) / 255;
  return mix(c, '#ffffff', luma < 0.3 ? 0.6 : t);
}
function darken(c) {
  return mix(c, '#000000', 0.45);
}

// Saves the card as a PNG; on phones, the share sheet opens instead when the
// browser can share files (straight to Photos or a chat).
export async function saveCard(canvas, robot, variant) {
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  const file = new File([blob], `robot-card-${variant.id}-${robot.name}.png`.replace(/_/g, '-'), { type: 'image/png' });
  const phone = matchMedia('(pointer: coarse)').matches;
  if (phone && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: `${variant.name} ${robot.title}` });
      return;
    } catch (err) {
      if (err.name === 'AbortError') return; // closed the share sheet
      // otherwise fall back to a download
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
