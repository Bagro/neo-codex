// NEO v2.0.2 seeded Canvas art by Hugh Howey. See NEO-COVER-LICENSE.txt.
// Source: https://github.com/hughhowey/neo/blob/bd76b79f59f52078150bd72580930df3aa75b3be/covers.js

// Tiles are 104×150 CSS px. Paint at 2× so retina shelves stay crisp.
const W = 208;
const H = 300;

// ---------- deterministic randomness ----------
function hash(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = (r, arr) => arr[Math.floor(r() * arr.length)];
const between = (r, a, b) => a + r() * (b - a);

// ---------- palettes ----------
// Modern and a little muted: one base hue, a neighbour, and a single accent.
function palette(r) {
  const base = Math.floor(r() * 360);
  const scheme = pick(r, ['analogous', 'split', 'mono', 'duotone']);
  const sat = between(r, 28, 62);
  const dark = r() < 0.7; // most covers sit on a deep ground; some go bright
  const L = dark ? [10, 22] : [78, 92];
  const hsl = (h, s, l) => `hsl(${((h % 360) + 360) % 360}, ${s.toFixed(0)}%, ${l.toFixed(0)}%)`;
  let hues;
  if (scheme === 'analogous') hues = [base, base + 30, base - 25];
  else if (scheme === 'split') hues = [base, base + 150, base + 210];
  else if (scheme === 'mono') hues = [base, base + 8, base - 8];
  else hues = [base, base + 180, base + 180];
  return {
    dark,
    ground: hsl(hues[0], sat * 0.8, between(r, L[0], L[1])),
    ground2: hsl(hues[1], sat * 0.7, dark ? between(r, 6, 18) : between(r, 70, 86)),
    mid: hsl(hues[1], sat, dark ? between(r, 30, 48) : between(r, 45, 62)),
    accent: hsl(hues[2], Math.min(90, sat + 30), dark ? between(r, 52, 68) : between(r, 38, 55)),
    pale: hsl(hues[0], sat * 0.5, dark ? between(r, 60, 80) : between(r, 20, 34)),
    hsl
  };
}

// ---------- painting ----------
function grain(ctx, r, amount) {
  const img = ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (r() - 0.5) * amount;
    d[i] += n; d[i + 1] += n; d[i + 2] += n;
  }
  ctx.putImageData(img, 0, 0);
}

function ground(ctx, r, p) {
  const angle = between(r, 0, Math.PI * 2);
  const g = ctx.createLinearGradient(
    W / 2 - Math.cos(angle) * W, H / 2 - Math.sin(angle) * H,
    W / 2 + Math.cos(angle) * W, H / 2 + Math.sin(angle) * H);
  g.addColorStop(0, p.ground);
  g.addColorStop(1, p.ground2);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
}

const STYLES = {
  // soft blurred spheres of colour drifting on a dark ground
  orbs(ctx, r, p) {
    ground(ctx, r, p);
    const n = 2 + Math.floor(r() * 3);
    for (let i = 0; i < n; i++) {
      const x = between(r, -20, W + 20), y = between(r, -20, H + 20);
      const rad = between(r, 50, 150);
      const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
      const c = i === 0 ? p.accent : (r() < 0.5 ? p.mid : p.pale);
      g.addColorStop(0, c);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.globalAlpha = between(r, 0.45, 0.85);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    }
    ctx.globalAlpha = 1;
  },
  // a flat horizon, a glow along it, sometimes a small sun
  horizon(ctx, r, p) {
    ground(ctx, r, p);
    const y = between(r, H * 0.45, H * 0.75);
    const g = ctx.createLinearGradient(0, y - 60, 0, y);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, p.accent);
    ctx.globalAlpha = 0.55;
    ctx.fillStyle = g;
    ctx.fillRect(0, y - 60, W, 60);
    ctx.globalAlpha = 1;
    ctx.fillStyle = p.ground2;
    ctx.fillRect(0, y, W, H - y);
    if (r() < 0.6) {
      ctx.fillStyle = p.accent;
      ctx.beginPath();
      ctx.arc(between(r, 40, W - 40), y - between(r, 10, 50), between(r, 8, 22), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = p.pale;
    ctx.globalAlpha = 0.5;
    ctx.fillRect(0, y - 1, W, 1.5);
    ctx.globalAlpha = 1;
  },
  // one big ring or disc, off-centre, and a thin crossing line
  ring(ctx, r, p) {
    ground(ctx, r, p);
    const x = between(r, W * 0.3, W * 0.7), y = between(r, H * 0.25, H * 0.7);
    const rad = between(r, 40, 85);
    ctx.strokeStyle = p.accent;
    ctx.fillStyle = p.accent;
    if (r() < 0.5) {
      ctx.lineWidth = between(r, 2, 9);
      ctx.beginPath(); ctx.arc(x, y, rad, 0, Math.PI * 2); ctx.stroke();
    } else {
      ctx.globalAlpha = 0.9;
      ctx.beginPath(); ctx.arc(x, y, rad, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 1;
    }
    ctx.strokeStyle = p.pale;
    ctx.globalAlpha = 0.5;
    ctx.lineWidth = 1;
    const a = between(r, -0.5, 0.5);
    ctx.beginPath();
    ctx.moveTo(-10, y + Math.tan(a) * (x + 10));
    ctx.lineTo(W + 10, y - Math.tan(a) * (W - x + 10));
    ctx.stroke();
    ctx.globalAlpha = 1;
  },
  // Bauhaus bands of related colour
  bands(ctx, r, p) {
    ground(ctx, r, p);
    const vertical = r() < 0.5;
    const cols = [p.mid, p.accent, p.ground2, p.pale];
    let pos = between(r, -20, 30);
    const limit = vertical ? W : H;
    while (pos < limit + 20) {
      const w = between(r, 10, 70);
      ctx.fillStyle = pick(r, cols);
      ctx.globalAlpha = between(r, 0.5, 1);
      if (vertical) ctx.fillRect(pos, 0, w, H); else ctx.fillRect(0, pos, W, w);
      pos += w + between(r, 0, 40);
    }
    ctx.globalAlpha = 1;
  },
  // overlapping translucent shards
  shards(ctx, r, p) {
    ground(ctx, r, p);
    const n = 3 + Math.floor(r() * 3);
    for (let i = 0; i < n; i++) {
      ctx.fillStyle = pick(r, [p.mid, p.accent, p.pale, p.ground2]);
      ctx.globalAlpha = between(r, 0.35, 0.8);
      ctx.beginPath();
      ctx.moveTo(between(r, -30, W + 30), between(r, -30, H + 30));
      ctx.lineTo(between(r, -30, W + 30), between(r, -30, H + 30));
      ctx.lineTo(between(r, -30, W + 30), between(r, -30, H + 30));
      ctx.closePath();
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  },
  // stacked sine lines, like a topographic map or a signal
  waves(ctx, r, p) {
    ground(ctx, r, p);
    const rows = 6 + Math.floor(r() * 10);
    const amp = between(r, 6, 26);
    const freq = between(r, 0.02, 0.06);
    const phase = between(r, 0, 6);
    ctx.lineWidth = between(r, 1, 2.5);
    for (let i = 0; i < rows; i++) {
      const y0 = (H / (rows + 1)) * (i + 1);
      ctx.strokeStyle = i % 3 === 0 ? p.accent : p.pale;
      ctx.globalAlpha = between(r, 0.35, 0.9);
      ctx.beginPath();
      for (let x = -2; x <= W + 2; x += 3) {
        const y = y0 + Math.sin(x * freq + phase + i * 0.6) * amp * Math.sin(i / rows * Math.PI);
        if (x === -2) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  },
  // a lone small form in a great deal of space
  solitary(ctx, r, p) {
    ground(ctx, r, p);
    ctx.fillStyle = p.accent;
    const x = between(r, W * 0.25, W * 0.75), y = between(r, H * 0.3, H * 0.65);
    const s = between(r, 10, 26);
    const kind = pick(r, ['square', 'dot', 'tri', 'bar']);
    ctx.beginPath();
    if (kind === 'square') ctx.rect(x - s / 2, y - s / 2, s, s);
    else if (kind === 'dot') ctx.arc(x, y, s / 2, 0, Math.PI * 2);
    else if (kind === 'tri') { ctx.moveTo(x, y - s / 2); ctx.lineTo(x + s / 2, y + s / 2); ctx.lineTo(x - s / 2, y + s / 2); ctx.closePath(); }
    else ctx.rect(x - s * 1.5, y - 2, s * 3, 4);
    ctx.fill();
  }
};

// Paint the abstract for a seed onto a canvas of any size: the styles draw
// in tile coordinates under a scale, so a KDP-sized export is the same
// picture, crisp, not a blown-up thumbnail.
function paintInto(canvas, seed) {
  const ctx = canvas.getContext('2d');
  const r = rng(hash(seed));
  const p = palette(r);
  const style = pick(r, Object.keys(STYLES));
  ctx.save();
  ctx.scale(canvas.width / W, canvas.height / H);
  STYLES[style](ctx, r, p);
  ctx.restore();
  const amount = between(r, 6, 22);
  // full-size grain is subtler per pixel, so it reads the same at a glance
  grain(ctx, r, amount * Math.min(1, W / canvas.width * 2));
  return style;
}

export function abstractCover(seed) {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  canvas.setAttribute('aria-hidden', 'true');
  paintInto(canvas, String(seed));
  return canvas;
}
