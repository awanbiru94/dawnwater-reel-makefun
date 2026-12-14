// Dawnwater Reel — a sunrise fishing game in one canvas.
// Hold to charge a cast, release to throw, strike when the bobber dives,
// then work the tension needle: hold to reel, ease off when the fish surges.
// Every catch is weighed, priced and entered in the species log; coins buy
// better tackle at the dock shop before the sun is fully up.
const cv = document.getElementById('game');
const ctx = cv.getContext('2d');
const statusEl = document.getElementById('status');
const W = 1280, H = 720, WATER_Y = 330;
let scale = 1, ox = 0, oy = 0;
function resize() {
  cv.width = innerWidth * devicePixelRatio; cv.height = innerHeight * devicePixelRatio;
  scale = Math.min(cv.width / W, cv.height / H);
  ox = (cv.width - W * scale) / 2; oy = (cv.height - H * scale) / 2;
}
addEventListener('resize', resize); resize();

// Seeded RNG so screenshot poses and playtests are reproducible.
const params = new URLSearchParams(location.search);
let seed = Number(params.get('seed') || 20261214) >>> 0;
function rnd() { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }
const rr = (a, b) => a + rnd() * (b - a);
const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;

const SPECIES = [
  { name: 'Sunperch',    kg: [0.2, 0.9],  price: 14,  fight: 0.55, rare: 0, body: '#f2b04e', fin: '#d97b2f', deep: 0.15 },
  { name: 'Reed Minnow', kg: [0.1, 0.4],  price: 8,   fight: 0.4,  rare: 0, body: '#b8d98a', fin: '#7fa653', deep: 0.1 },
  { name: 'Bluegill',    kg: [0.3, 1.2],  price: 20,  fight: 0.7,  rare: 0, body: '#5e9fd6', fin: '#2f6da3', deep: 0.3 },
  { name: 'Mudcat',      kg: [0.8, 2.6],  price: 34,  fight: 0.95, rare: 1, body: '#8a7a5f', fin: '#5f5240', deep: 0.75 },
  { name: 'Glass Pike',  kg: [1.0, 3.4],  price: 52,  fight: 1.15, rare: 1, body: '#9fd8d2', fin: '#4d9a94', deep: 0.45 },
  { name: 'Ember Trout', kg: [0.6, 2.0],  price: 58,  fight: 1.05, rare: 1, body: '#e2703a', fin: '#a63d1e', deep: 0.35 },
  { name: 'Moon Carp',   kg: [1.6, 4.8],  price: 76,  fight: 1.25, rare: 2, body: '#e8e3d0', fin: '#b3a888', deep: 0.6 },
  { name: 'Storm Eel',   kg: [1.2, 3.8],  price: 95,  fight: 1.45, rare: 2, body: '#4a5f8a', fin: '#2c3a5c', deep: 0.85 },
  { name: 'Golden Koi',  kg: [0.9, 2.8],  price: 160, fight: 1.3,  rare: 3, body: '#ffd94d', fin: '#e09a1f', deep: 0.4 },
  { name: 'Old Dawnfather', kg: [4.5, 8.0], price: 320, fight: 1.8, rare: 3, body: '#c95f8a', fin: '#8a2f57', deep: 0.9 },
];
const SHOP = [
  { id: 'rod',  name: 'Split-cane Rod',  desc: 'Reel 25% faster, gentler tension', base: 90 },
  { id: 'line', name: 'Braided Line',    desc: 'Line snaps at far higher tension', base: 80 },
  { id: 'bait', name: 'Glow Bait',       desc: 'Rare fish bite much more often',   base: 70 },
];
const QUESTS = [
  { id: 'five',  text: 'Land 5 fish',        goal: 5,   reward: 60,  get: (s) => s.caught },
  { id: 'rare',  text: 'Land a rare fish',   goal: 1,   reward: 80,  get: (s) => s.rareCaught },
  { id: 'rich',  text: 'Earn 350 coins',     goal: 350, reward: 120, get: (s) => s.earned },
];

const S = {
  phase: 'title', t: 0, dayLeft: 210, coins: 40, earned: 0, caught: 0, rareCaught: 0,
  log: {}, best: null, questsDone: {}, shopOpen: false, logOpen: false,
  power: 0, charging: false, aimX: 820,
  bobber: null, fish: [], hooked: null, biteT: 0, biteWindow: 0, nibble: 0,
  tension: 0, reel: 0, surge: 0, surgeT: 0, holding: false,
  card: null, banner: null, msg: '', particles: [], ripples: [], splashes: [],
  upgrades: { rod: 0, line: 0, bait: 0 }, frozen: false, castAnim: 0,
};
window.DAWNWATER = S;

function announce(t) { statusEl.textContent = t; }
function banner(text, sub) { S.banner = { text, sub, t: 2.6 }; announce(text + '. ' + sub); }
function msg(t) { S.msg = t; announce(t); }

function spawnFish() {
  const sp = pick(SPECIES);
  const dir = rnd() < 0.5 ? 1 : -1;
  return {
    sp, x: rr(430, 1220), y: WATER_Y + 40 + sp.deep * 300 + rr(-25, 25),
    dir, speed: rr(18, 42), phase: rr(0, 6.28), size: rr(0.75, 1.3),
    state: 'swim', interest: 0,
  };
}
for (let i = 0; i < 11; i++) S.fish.push(spawnFish());

// ---- audio: tiny synthesized plucks and splashes, no files ----
let AC = null;
function audio() { if (!AC) { try { AC = new (window.AudioContext || window.webkitAudioContext)(); } catch { AC = null; } } if (AC && AC.state === 'suspended') AC.resume(); }
function tone(f, d = 0.12, type = 'sine', g = 0.06, slide = 0) {
  if (!AC) return;
  const o = AC.createOscillator(), gn = AC.createGain(), t = AC.currentTime;
  o.type = type; o.frequency.setValueAtTime(f, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(40, f + slide), t + d);
  gn.gain.setValueAtTime(g, t); gn.gain.exponentialRampToValueAtTime(0.0001, t + d);
  o.connect(gn).connect(AC.destination); o.start(t); o.stop(t + d);
}
const sfx = {
  cast: () => tone(620, 0.18, 'sine', 0.04, -380),
  splash: () => tone(210, 0.16, 'triangle', 0.07, -120),
  nibble: () => tone(880, 0.06, 'sine', 0.035),
  bite: () => { tone(1175, 0.1, 'square', 0.045); setTimeout(() => tone(1568, 0.14, 'square', 0.04), 80); },
  snap: () => tone(1400, 0.2, 'sawtooth', 0.05, -1100),
  catch: () => [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => tone(f, 0.16, 'triangle', 0.06), i * 90)),
  coin: () => { tone(1319, 0.08, 'square', 0.03); setTimeout(() => tone(1760, 0.14, 'square', 0.03), 60); },
  buy: () => [784, 988, 1319].forEach((f, i) => setTimeout(() => tone(f, 0.12, 'triangle', 0.05), i * 70)),
};

// ---- core flow ----
function startDay() {
  S.phase = 'aim'; S.dayLeft = 210; S.coins = 40; S.earned = 0; S.caught = 0;
  S.rareCaught = 0; S.log = {}; S.best = null; S.questsDone = {};
  S.upgrades = { rod: 0, line: 0, bait: 0 }; S.bobber = null; S.hooked = null; S.card = null;
  banner('FIRST LIGHT', 'Hold to charge, release to cast. Fill the log before full sun.');
}
function cast() {
  const dist = 0.25 + (S.power / 100) * 0.75;
  const targetX = clamp(360 + dist * 860, 400, 1240);
  S.bobber = { x: 300, y: 250, tx: targetX, t: 0, landed: false, dip: 0 };
  S.phase = 'casting'; S.castAnim = 1; sfx.cast();
  msg('Cast away…');
}
function chooseBiter() {
  // Distance and bait tilt the odds: far casts and glow bait draw rarer fish.
  const far = (S.bobber.tx - 400) / 840;
  const weights = SPECIES.map((sp) => {
    let w = [26, 22, 18, 11, 9, 8, 5, 4, 2.2, 0.8][SPECIES.indexOf(sp)];
    w *= 1 + far * sp.rare * 0.9 + S.upgrades.bait * sp.rare * 0.55;
    return w;
  });
  let sum = weights.reduce((a, b) => a + b, 0), roll = rnd() * sum;
  for (let i = 0; i < SPECIES.length; i++) { roll -= weights[i]; if (roll <= 0) return SPECIES[i]; }
  return SPECIES[0];
}
function scheduleBite() {
  S.biteT = rr(1.6, 4.6) / (1 + S.upgrades.bait * 0.18);
  S.nibble = 0;
}
function strike() {
  if (S.phase === 'waiting') {
    if (S.biteWindow > 0) {
      const sp = chooseBiter();
      S.hooked = { sp, kg: rr(sp.kg[0], sp.kg[1]), x: S.bobber.x, y: WATER_Y + 60 + sp.deep * 240, phase: 0 };
      S.phase = 'reeling'; S.tension = 32; S.reel = 0; S.surge = 0; S.surgeT = rr(1.2, 2.2);
      splash(S.bobber.x, WATER_Y, 26); sfx.bite();
      banner('HOOKED!', 'Hold to reel. Ease off when it surges — watch the needle.');
    } else {
      S.phase = 'aim'; S.bobber = null; msg('Too soon — you scared it off. Cast again.');
      tone(300, 0.15, 'triangle', 0.05, -120);
    }
  }
}
function landFish() {
  const { sp, kg } = S.hooked;
  const value = Math.round(sp.price * (0.55 + kg / sp.kg[1]));
  S.coins += value; S.earned += value; S.caught++;
  if (sp.rare >= 2) S.rareCaught++;
  const e = S.log[sp.name] || { count: 0, bestKg: 0 };
  e.count++; e.bestKg = Math.max(e.bestKg, kg); S.log[sp.name] = e;
  if (!S.best || kg > S.best.kg) S.best = { name: sp.name, kg };
  S.card = { sp, kg, value, t: 3.4, isNew: e.count === 1 };
  S.hooked = null; S.bobber = null; S.phase = 'aim'; S.power = 0;
  splash(330, WATER_Y, 30); sfx.catch(); setTimeout(sfx.coin, 320);
  banner((e.count === 1 ? 'NEW SPECIES — ' : '') + sp.name.toUpperCase(),
    kg.toFixed(2) + ' kg · sold for ' + value + ' coins');
  for (const q of QUESTS) {
    if (!S.questsDone[q.id] && q.get(S) >= q.goal) {
      S.questsDone[q.id] = true; S.coins += q.reward;
      setTimeout(() => banner('QUEST DONE', q.text + ' — +' + q.reward + ' coins'), 900);
    }
  }
}
function loseFish(why) {
  S.hooked = null; S.bobber = null; S.phase = 'aim'; S.power = 0;
  if (why === 'snap') { sfx.snap(); banner('LINE SNAPPED!', 'The needle hit the red. Braided line would hold more.'); }
  else banner('IT SLIPPED AWAY', 'Keep some tension on — slack line loses fish.');
}
function splash(x, y, n) {
  for (let i = 0; i < n; i++) S.particles.push({
    x, y, vx: rr(-90, 90), vy: rr(-230, -40), life: rr(0.35, 0.8), r: rr(1.5, 3.6),
  });
  S.ripples.push({ x, y, r: 6, life: 1 });
}
function buy(i) {
  const item = SHOP[i], lvl = S.upgrades[item.id];
  if (lvl >= 3) { msg(item.name + ' is already maxed.'); return; }
  const cost = Math.round(item.base * (1 + lvl * 0.9));
  if (S.coins < cost) { msg('Not enough coins for ' + item.name + ' (' + cost + ').'); tone(220, 0.15, 'triangle', 0.05); return; }
  S.coins -= cost; S.upgrades[item.id]++; sfx.buy();
  msg(item.name + ' upgraded to level ' + S.upgrades[item.id] + '.');
}

// ---- update ----
function update(dt) {
  S.t += dt;
  if (S.banner) { S.banner.t -= dt; if (S.banner.t <= 0) S.banner = null; }
  if (S.card) { S.card.t -= dt; if (S.card.t <= 0) S.card = null; }
  for (const p of S.particles) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 620 * dt; p.life -= dt; }
  S.particles = S.particles.filter((p) => p.life > 0);
  for (const r of S.ripples) { r.r += 46 * dt; r.life -= dt * 0.7; }
  S.ripples = S.ripples.filter((r) => r.life > 0);
  // ambient fish drift; one or two drift toward a landed bobber
  for (const f of S.fish) {
    f.phase += dt * 6;
    let tx = null;
    if (S.phase === 'waiting' && S.bobber && Math.abs(f.x - S.bobber.x) < 330) tx = S.bobber.x;
    if (tx !== null) {
      f.dir = tx > f.x ? 1 : -1;
      f.x += f.dir * f.speed * 1.5 * dt;
      f.y += ((WATER_Y + 46) - f.y) * dt * 0.7;
    } else {
      f.x += f.dir * f.speed * dt;
      f.y += Math.sin(f.phase * 0.6) * 7 * dt;
      if (f.x > 1250) f.dir = -1; if (f.x < 400) f.dir = 1;
      const homeY = WATER_Y + 40 + f.sp.deep * 300;
      f.y += (homeY - f.y) * dt * 0.25;
    }
  }
  if (S.phase === 'title' || S.phase === 'dayEnd' || S.frozen) return;
  if (!S.shopOpen && !S.logOpen) {
    S.dayLeft -= dt;
    if (S.dayLeft <= 0) {
      S.dayLeft = 0; S.phase = 'dayEnd'; S.bobber = null; S.hooked = null;
      banner('FULL SUN', 'The pond goes quiet. Press Enter for another dawn.');
      return;
    }
  }
  if (S.phase === 'aim' && S.charging) S.power = clamp(S.power + dt * 95, 0, 100);
  if (S.phase === 'casting' && S.bobber) {
    const b = S.bobber; b.t += dt * 1.5;
    const t = Math.min(1, b.t);
    b.x = lerp(300, b.tx, t);
    b.y = lerp(250, WATER_Y + 4, t) - Math.sin(t * Math.PI) * (120 + S.power);
    if (t >= 1 && !b.landed) {
      b.landed = true; S.phase = 'waiting'; splash(b.x, WATER_Y + 4, 14); sfx.splash();
      scheduleBite(); msg('Waiting… strike the instant the bobber dives.');
    }
  }
  if (S.phase === 'waiting' && S.bobber) {
    S.bobber.dip = Math.max(0, S.bobber.dip - dt * 3);
    if (S.biteWindow > 0) {
      S.biteWindow -= dt; S.bobber.dip = 1;
      if (S.biteWindow <= 0) { S.phase = 'aim'; S.bobber = null; msg('It spat the hook. Cast again.'); }
    } else {
      S.biteT -= dt;
      if (S.biteT < 0.9 && S.nibble === 0) { S.nibble = 1; S.bobber.dip = 0.55; sfx.nibble(); }
      if (S.biteT < 0.45 && S.nibble === 1) { S.nibble = 2; S.bobber.dip = 0.8; sfx.nibble(); }
      if (S.biteT <= 0) { S.biteWindow = 1.1; sfx.bite(); msg('STRIKE! Press Space / click NOW!'); }
    }
  }
  if (S.phase === 'reeling' && S.hooked) {
    const sp = S.hooked.sp;
    S.hooked.phase += dt * 9;
    S.surgeT -= dt;
    if (S.surgeT <= 0) { S.surge = rr(0.7, 1.5); S.surgeT = rr(1.4, 2.8); splash(S.hooked.x, WATER_Y, 10); }
    S.surge = Math.max(0, S.surge - dt);
    const snapAt = 100 + S.upgrades.line * 16;
    if (S.holding) {
      S.reel += dt * (15 + S.upgrades.rod * 3.2) / sp.fight;
      S.tension += dt * (26 * sp.fight + (S.surge > 0 ? 34 * sp.fight : 0)) / (1 + S.upgrades.rod * 0.22);
    } else {
      S.reel -= dt * 3.2;
      S.tension -= dt * 42;
      if (S.surge > 0) S.tension += dt * 10 * sp.fight;
    }
    S.tension = clamp(S.tension, 0, snapAt + 5);
    S.reel = clamp(S.reel, 0, 100);
    S.hooked.x = lerp(S.hooked.x, 360 + (100 - S.reel) * 6.2, dt * 2.2);
    S.hooked.y = WATER_Y + 55 + Math.sin(S.hooked.phase) * 26 + sp.deep * 90;
    if (S.tension >= snapAt) loseFish('snap');
    else if (S.reel >= 100) landFish();
    else if (S.reel <= 0 && S.tension < 4) loseFish('slack');
  }
  S.castAnim = Math.max(0, S.castAnim - dt * 2.2);
}

// ---- drawing helpers ----
function rr2(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function text(t, x, y, size = 18, color = '#fff', align = 'left', weight = 700) {
  ctx.font = weight + ' ' + size + 'px system-ui, sans-serif';
  ctx.textAlign = align; ctx.fillStyle = color; ctx.fillText(t, x, y);
}
function drawFishShape(x, y, len, sp, dir, wiggle, alpha = 1) {
  ctx.save(); ctx.translate(x, y); ctx.scale(dir, 1); ctx.globalAlpha = alpha;
  const h = len * 0.34, w = Math.sin(wiggle) * len * 0.08;
  ctx.fillStyle = sp.fin;
  ctx.beginPath(); // tail
  ctx.moveTo(-len * 0.42, 0); ctx.lineTo(-len * 0.68, -h * 0.85 + w); ctx.lineTo(-len * 0.68, h * 0.85 + w);
  ctx.closePath(); ctx.fill();
  ctx.beginPath(); // dorsal fin
  ctx.moveTo(-len * 0.1, -h * 0.42); ctx.quadraticCurveTo(len * 0.08, -h * 1.05, len * 0.3, -h * 0.4);
  ctx.closePath(); ctx.fill();
  const g = ctx.createLinearGradient(0, -h, 0, h);
  g.addColorStop(0, sp.body); g.addColorStop(1, sp.fin);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(-len * 0.48, 0);
  ctx.quadraticCurveTo(-len * 0.1, -h, len * 0.34, -h * 0.55);
  ctx.quadraticCurveTo(len * 0.55, 0, len * 0.34, h * 0.55);
  ctx.quadraticCurveTo(-len * 0.1, h, -len * 0.48, 0);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.lineWidth = 2;
  for (let i = 0; i < 3; i++) {
    ctx.beginPath();
    ctx.arc(len * (0.12 - i * 0.16), 0, h * 0.62, -1.1, 1.1); ctx.stroke();
  }
  ctx.fillStyle = '#10222e';
  ctx.beginPath(); ctx.arc(len * 0.36, -h * 0.18, Math.max(2, len * 0.045), 0, 6.29); ctx.fill();
  ctx.restore();
}
function drawScene() {
  const dayT = 1 - S.dayLeft / 210; // 0 dawn -> 1 full sun
  const sky = ctx.createLinearGradient(0, 0, 0, WATER_Y);
  sky.addColorStop(0, dayT < 0.5 ? '#2c4a72' : '#4a90c4');
  sky.addColorStop(0.65, dayT < 0.5 ? '#e88a5a' : '#a8d4ec');
  sky.addColorStop(1, '#ffd9a0');
  ctx.fillStyle = sky; ctx.fillRect(0, 0, W, WATER_Y);
  // sun rising
  const sunX = 1010, sunY = lerp(318, 92, dayT);
  const sg = ctx.createRadialGradient(sunX, sunY, 8, sunX, sunY, 130);
  sg.addColorStop(0, 'rgba(255,236,170,.95)'); sg.addColorStop(0.35, 'rgba(255,196,110,.55)');
  sg.addColorStop(1, 'rgba(255,180,90,0)');
  ctx.fillStyle = sg; ctx.fillRect(sunX - 140, sunY - 140, 280, 280);
  ctx.fillStyle = '#fff3c4'; ctx.beginPath(); ctx.arc(sunX, sunY, 34, 0, 6.29); ctx.fill();
  // far hills + pines
  ctx.fillStyle = 'rgba(38,74,84,.75)';
  ctx.beginPath(); ctx.moveTo(0, WATER_Y);
  for (let x = 0; x <= W; x += 80) ctx.lineTo(x, WATER_Y - 46 - Math.sin(x * 0.011 + 2) * 34 - (x > 700 ? 26 : 0));
  ctx.lineTo(W, WATER_Y); ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(24,54,58,.9)';
  for (let i = 0; i < 26; i++) {
    const x = 30 + i * 50 + Math.sin(i * 7.3) * 12, h = 34 + (i % 5) * 9, y = WATER_Y - 18 - Math.sin(x * 0.011 + 2) * 30;
    ctx.beginPath(); ctx.moveTo(x, y - h); ctx.lineTo(x - 11, y); ctx.lineTo(x + 11, y); ctx.closePath(); ctx.fill();
  }
  // birds
  ctx.strokeStyle = 'rgba(20,40,55,.8)'; ctx.lineWidth = 2.4;
  for (let i = 0; i < 5; i++) {
    const bx = ((S.t * 22 + i * 260) % 1400) - 60, by = 74 + i * 26 + Math.sin(S.t * 2 + i) * 6;
    const f = Math.sin(S.t * 9 + i * 2) * 6;
    ctx.beginPath(); ctx.moveTo(bx - 13, by + f); ctx.quadraticCurveTo(bx, by - 5, bx + 1, by);
    ctx.quadraticCurveTo(bx + 8, by - 5, bx + 15, by + f); ctx.stroke();
  }
  // water body (cross-section so fish are visible)
  const wg = ctx.createLinearGradient(0, WATER_Y, 0, H);
  wg.addColorStop(0, '#3d8fa8'); wg.addColorStop(0.25, '#256b87'); wg.addColorStop(1, '#123a52');
  ctx.fillStyle = wg; ctx.fillRect(0, WATER_Y, W, H - WATER_Y);
  // light rays + caustic shimmer
  ctx.fillStyle = 'rgba(255,240,190,.10)';
  for (let i = 0; i < 6; i++) {
    const x = 520 + i * 130 + Math.sin(S.t * 0.7 + i) * 18;
    ctx.beginPath(); ctx.moveTo(x, WATER_Y); ctx.lineTo(x + 44, WATER_Y);
    ctx.lineTo(x - 30, H); ctx.lineTo(x - 90, H); ctx.closePath(); ctx.fill();
  }
  // pond floor, rocks, weeds
  ctx.fillStyle = '#0e2c3e';
  ctx.beginPath(); ctx.moveTo(0, H);
  for (let x = 0; x <= W; x += 64) ctx.lineTo(x, H - 26 - Math.sin(x * 0.017) * 14);
  ctx.lineTo(W, H); ctx.closePath(); ctx.fill();
  for (let i = 0; i < 16; i++) {
    const x = 380 + i * 56 + Math.sin(i * 3.1) * 16;
    ctx.strokeStyle = 'rgba(64,160,110,.75)'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(x, H - 30);
    ctx.quadraticCurveTo(x + Math.sin(S.t * 1.6 + i) * 14, H - 90, x + Math.sin(S.t * 1.6 + i + 1) * 22, H - 128 - (i % 4) * 16);
    ctx.stroke();
  }
  // surface sparkle + sun glitter path
  ctx.strokeStyle = 'rgba(255,255,255,.5)'; ctx.lineWidth = 2;
  for (let i = 0; i < 34; i++) {
    const x = (i * 173 + S.t * 30) % W, y = WATER_Y + 3 + (i % 4) * 5;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 18 + (i % 3) * 9, y); ctx.stroke();
  }
  ctx.fillStyle = 'rgba(255,220,150,.28)';
  for (let i = 0; i < 22; i++) {
    const y = WATER_Y + 8 + i * 15, w = 26 + i * 5 + Math.sin(S.t * 3 + i) * 12;
    ctx.fillRect(sunX - w / 2 + Math.sin(i * 2.7 + S.t) * 9, y, w, 3);
  }
  // lily pads + reeds right
  for (const [x, y, r] of [[1120, WATER_Y + 10, 30], [1188, WATER_Y + 22, 22], [1052, WATER_Y + 26, 18]]) {
    ctx.fillStyle = '#3f9a5f'; ctx.beginPath(); ctx.ellipse(x, y, r, r * 0.32, 0, 0.4, 5.9); ctx.fill();
  }
  ctx.fillStyle = '#ffb7c9'; ctx.beginPath(); ctx.arc(1120, WATER_Y + 2, 8, 0, 6.29); ctx.fill();
  // dock + angler
  ctx.fillStyle = '#6e4a2f'; ctx.fillRect(0, WATER_Y + 26, 330, 16);
  ctx.fillStyle = '#59391f';
  for (let x = 8; x < 330; x += 42) ctx.fillRect(x, WATER_Y + 26, 5, 16);
  ctx.fillRect(36, WATER_Y + 42, 14, 90); ctx.fillRect(282, WATER_Y + 42, 14, 90);
  // tackle box + bucket of catch
  ctx.fillStyle = '#c94f4f'; rr2(66, WATER_Y - 4, 58, 32, 5); ctx.fill();
  ctx.fillStyle = '#8a3232'; ctx.fillRect(66, WATER_Y + 8, 58, 5);
  ctx.fillStyle = '#7d8b96'; ctx.beginPath();
  ctx.moveTo(150, WATER_Y - 2); ctx.lineTo(196, WATER_Y - 2); ctx.lineTo(190, WATER_Y + 28); ctx.lineTo(156, WATER_Y + 28);
  ctx.closePath(); ctx.fill();
  if (S.caught > 0) drawFishShape(173, WATER_Y - 6, 44, SPECIES[0], 1, S.t * 7);
  drawAngler();
  // ambient fish (silhouettes deepen with depth)
  for (const f of S.fish) {
    if (S.hooked && Math.abs(f.x - S.hooked.x) < 4) continue;
    drawFishShape(f.x, f.y, 54 * f.size, f.sp, f.dir, f.phase, 0.92);
  }
  // ripples + particles
  for (const r of S.ripples) {
    ctx.strokeStyle = 'rgba(255,255,255,' + (0.55 * r.life) + ')'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(r.x, r.y, r.r, r.r * 0.28, 0, 0, 6.29); ctx.stroke();
  }
  ctx.fillStyle = 'rgba(230,248,255,.92)';
  for (const p of S.particles) { ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.29); ctx.fill(); }
}
function rodTip() {
  const bend = S.phase === 'reeling' ? S.tension / 100 * 46 : S.charging ? S.power * 0.22 : 0;
  const swing = S.castAnim > 0 ? Math.sin(S.castAnim * Math.PI) * -38 : 0;
  return { x: 322 + swing, y: 196 + bend };
}
function drawAngler() {
  const x = 232, y = WATER_Y + 26; // feet on dock
  ctx.fillStyle = 'rgba(0,0,0,.18)'; ctx.beginPath(); ctx.ellipse(x, y + 4, 44, 8, 0, 0, 6.29); ctx.fill();
  // legs + boots
  ctx.strokeStyle = '#33506b'; ctx.lineWidth = 13; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(x - 4, y - 52); ctx.lineTo(x - 12, y - 4); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(x + 8, y - 52); ctx.lineTo(x + 16, y - 4); ctx.stroke();
  ctx.fillStyle = '#26313a'; ctx.fillRect(x - 24, y - 8, 24, 8); ctx.fillRect(x + 6, y - 8, 24, 8);
  // jacket body
  ctx.fillStyle = '#2e7d6b'; rr2(x - 22, y - 118, 46, 72, 14); ctx.fill();
  ctx.fillStyle = '#f2b04e'; ctx.fillRect(x - 22, y - 66, 46, 9); // belt stripe
  ctx.fillStyle = '#256857'; rr2(x - 16, y - 104, 15, 20, 4); ctx.fill(); rr2(x + 5, y - 104, 15, 20, 4); ctx.fill();
  // head + cap
  ctx.fillStyle = '#f0c297'; ctx.beginPath(); ctx.arc(x + 3, y - 136, 19, 0, 6.29); ctx.fill();
  ctx.fillStyle = '#c94f4f'; ctx.beginPath(); ctx.arc(x + 3, y - 142, 20, Math.PI, 6.29); ctx.fill();
  ctx.fillRect(x + 12, y - 146, 30, 6);
  ctx.fillStyle = '#26313a'; ctx.beginPath(); ctx.arc(x + 13, y - 134, 2.6, 0, 6.29); ctx.fill();
  ctx.strokeStyle = '#b87a52'; ctx.lineWidth = 2.4;
  ctx.beginPath(); ctx.arc(x + 10, y - 126, 7, 0.25, 1.5); ctx.stroke();
  // arms to rod grip
  ctx.strokeStyle = '#2e7d6b'; ctx.lineWidth = 12;
  ctx.beginPath(); ctx.moveTo(x + 14, y - 104); ctx.lineTo(x + 52, y - 76); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(x + 8, y - 92); ctx.lineTo(x + 42, y - 62); ctx.stroke();
  ctx.fillStyle = '#f0c297';
  ctx.beginPath(); ctx.arc(x + 54, y - 76, 8, 0, 6.29); ctx.fill();
  ctx.beginPath(); ctx.arc(x + 44, y - 62, 8, 0, 6.29); ctx.fill();
  // rod
  const tip = rodTip();
  ctx.strokeStyle = '#4a3220'; ctx.lineWidth = 5;
  ctx.beginPath(); ctx.moveTo(x + 30, y - 48);
  ctx.quadraticCurveTo(x + 84, y - 118, tip.x, tip.y); ctx.stroke();
  ctx.strokeStyle = '#8a6238'; ctx.lineWidth = 2.4;
  ctx.beginPath(); ctx.moveTo(x + 30, y - 48);
  ctx.quadraticCurveTo(x + 84, y - 118, tip.x, tip.y); ctx.stroke();
  // reel
  ctx.fillStyle = '#d9dee3'; ctx.beginPath(); ctx.arc(x + 48, y - 58, 10, 0, 6.29); ctx.fill();
  ctx.fillStyle = '#7d8b96'; ctx.beginPath(); ctx.arc(x + 48, y - 58, 4.5, 0, 6.29); ctx.fill();
}
function drawLineAndBobber() {
  const tip = rodTip();
  let end = null;
  if (S.phase === 'reeling' && S.hooked) end = { x: S.hooked.x + 18, y: S.hooked.y - 6 };
  else if (S.bobber) end = { x: S.bobber.x, y: S.bobber.y + (S.bobber.dip || 0) * 13 };
  else if (S.phase === 'aim') end = { x: tip.x + 6, y: tip.y + 44 + Math.sin(S.t * 2.4) * 5 };
  if (!end) return;
  ctx.strokeStyle = 'rgba(245,250,255,.85)'; ctx.lineWidth = 1.8;
  ctx.beginPath(); ctx.moveTo(tip.x, tip.y);
  const sag = S.phase === 'reeling' ? 6 : 42;
  ctx.quadraticCurveTo((tip.x + end.x) / 2, Math.max(tip.y, end.y) + sag, end.x, end.y);
  ctx.stroke();
  if (S.phase !== 'reeling') {
    // bobber: red top, white bottom
    ctx.fillStyle = '#e2453c'; ctx.beginPath(); ctx.arc(end.x, end.y - 3, 9, Math.PI, 6.29); ctx.fill();
    ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(end.x, end.y - 3, 9, 0, Math.PI); ctx.fill();
    ctx.fillStyle = '#26313a'; ctx.fillRect(end.x - 1.6, end.y - 22, 3.2, 12);
    if (S.biteWindow > 0) {
      text('!', end.x, end.y - 34, 44, '#ffe14d', 'center', 900);
      ctx.strokeStyle = '#ffe14d'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.ellipse(end.x, WATER_Y + 6, 30 + Math.sin(S.t * 18) * 6, 9, 0, 0, 6.29); ctx.stroke();
    }
  } else if (S.hooked) {
    drawFishShape(S.hooked.x, S.hooked.y, 62 + S.hooked.kg * 13, S.hooked.sp,
      S.hooked.x > 420 ? -1 : 1, S.hooked.phase);
    if (S.surge > 0) text('SURGE!', S.hooked.x, S.hooked.y - 52, 24, '#ffe14d', 'center', 900);
  }
}
function panel(x, y, w, h, alpha = 0.86) {
  ctx.fillStyle = 'rgba(10,32,46,' + alpha + ')'; rr2(x, y, w, h, 14); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,.22)'; ctx.lineWidth = 1.6; rr2(x, y, w, h, 14); ctx.stroke();
}
function drawHUD() {
  panel(18, 16, 430, 86);
  text('DAWNWATER REEL', 38, 48, 25, '#ffe9b8', 'left', 900);
  const mins = Math.max(0, Math.ceil(S.dayLeft));
  text('☀ ' + Math.floor(mins / 60) + ':' + String(mins % 60).padStart(2, '0') + ' to full sun', 38, 78, 17, '#cfe9f5');
  text('🪙 ' + S.coins, 300, 48, 24, '#ffd94d', 'left', 900);
  text('🎣 ' + S.caught + ' caught', 300, 78, 17, '#cfe9f5');
  // quests top-right
  panel(948, 16, 314, 104);
  text('MORNING QUESTS', 968, 42, 15, '#ffe9b8', 'left', 900);
  QUESTS.forEach((q, i) => {
    const done = S.questsDone[q.id];
    const prog = Math.min(q.goal, Math.floor(q.get(S)));
    text((done ? '✓ ' : '• ') + q.text + '  ' + prog + '/' + q.goal + '  (+' + q.reward + ')',
      968, 66 + i * 22, 15.5, done ? '#8fe3a8' : '#e6f2f8', 'left', 600);
  });
  // message bar
  if (S.msg && S.phase !== 'title') {
    panel(340, 662, 600, 42, 0.78);
    text(S.msg, 640, 689, 18, '#ffffff', 'center', 700);
  }
  text('[B] Shop   [L] Species log   [M] ' + (AC ? 'sound on' : 'sound'), 640, 34, 15, 'rgba(255,255,255,.92)', 'center', 700);
  if (S.phase === 'aim') {
    // power meter
    panel(470, 560, 340, 66, 0.8);
    text(S.charging ? 'RELEASE TO CAST!' : 'HOLD SPACE / MOUSE TO CHARGE', 640, 586, 16, '#ffe9b8', 'center', 900);
    ctx.fillStyle = 'rgba(255,255,255,.18)'; rr2(492, 596, 296, 16, 8); ctx.fill();
    const pg = ctx.createLinearGradient(492, 0, 788, 0);
    pg.addColorStop(0, '#57c785'); pg.addColorStop(0.65, '#ffd94d'); pg.addColorStop(1, '#e2453c');
    ctx.fillStyle = pg; rr2(492, 596, 296 * S.power / 100, 16, 8); ctx.fill();
    text('farther cast = rarer fish', 640, 548, 14.5, 'rgba(255,255,255,.9)', 'center', 600);
  }
  if (S.phase === 'reeling') {
    panel(390, 540, 500, 104, 0.88);
    text('TENSION', 420, 570, 16, '#ffe9b8', 'left', 900);
    text(S.holding ? 'REELING…' : 'HOLD TO REEL', 860, 570, 16, S.holding ? '#8fe3a8' : '#ffffff', 'right', 900);
    const snapAt = 100 + S.upgrades.line * 16;
    ctx.fillStyle = 'rgba(255,255,255,.16)'; rr2(420, 580, 440, 20, 9); ctx.fill();
    ctx.fillStyle = 'rgba(87,199,133,.5)'; rr2(420, 580, 440 * 0.62, 20, 9); ctx.fill();
    ctx.fillStyle = 'rgba(226,69,60,.55)'; rr2(420 + 440 * 0.84, 580, 440 * 0.16, 20, 9); ctx.fill();
    const nx = 420 + 440 * clamp(S.tension / snapAt, 0, 1);
    ctx.fillStyle = '#fff'; ctx.beginPath();
    ctx.moveTo(nx, 576); ctx.lineTo(nx - 8, 562); ctx.lineTo(nx + 8, 562); ctx.closePath(); ctx.fill();
    ctx.fillRect(nx - 2.4, 578, 4.8, 24);
    text('LINE IN', 420, 630, 15, '#cfe9f5', 'left', 800);
    ctx.fillStyle = 'rgba(255,255,255,.16)'; rr2(500, 616, 360, 14, 7); ctx.fill();
    ctx.fillStyle = '#57b8e8'; rr2(500, 616, 360 * S.reel / 100, 14, 7); ctx.fill();
  }
  if (S.card && S.phase === 'aim') {
    panel(880, 470, 362, 168, 0.92);
    text(S.card.isNew ? '★ NEW SPECIES ★' : 'CAUGHT!', 1061, 502, 17, '#ffd94d', 'center', 900);
    drawFishShape(1061, 548, 150, S.card.sp, 1, S.t * 6);
    text(S.card.sp.name, 1061, 596, 24, '#ffffff', 'center', 900);
    text(S.card.kg.toFixed(2) + ' kg · +' + S.card.value + ' coins', 1061, 622, 17, '#cfe9f5', 'center', 700);
  }
  if (S.banner) {
    ctx.globalAlpha = clamp(S.banner.t / 0.5, 0, 1);
    text(S.banner.text, 640, 168, 46, '#ffffff', 'center', 900);
    text(S.banner.sub, 640, 202, 20, '#ffe9b8', 'center', 700);
    ctx.globalAlpha = 1;
  }
}
function drawShop() {
  ctx.fillStyle = 'rgba(6,22,34,.62)'; ctx.fillRect(0, 0, W, H);
  panel(330, 130, 620, 440, 0.96);
  text('🛒 DOCK SHOP', 640, 182, 34, '#ffe9b8', 'center', 900);
  text('Coins: ' + S.coins + '   ·   press 1 / 2 / 3 to buy, B or Esc to close', 640, 214, 17, '#cfe9f5', 'center', 600);
  SHOP.forEach((item, i) => {
    const y = 244 + i * 96, lvl = S.upgrades[item.id];
    const cost = Math.round(item.base * (1 + lvl * 0.9));
    ctx.fillStyle = 'rgba(255,255,255,.07)'; rr2(366, y, 548, 82, 12); ctx.fill();
    text((i + 1) + '. ' + item.name, 390, y + 32, 22, '#ffffff', 'left', 900);
    text(item.desc, 390, y + 58, 16, '#cfe9f5', 'left', 600);
    for (let p = 0; p < 3; p++) {
      ctx.fillStyle = p < lvl ? '#ffd94d' : 'rgba(255,255,255,.22)';
      ctx.beginPath(); ctx.arc(760 + p * 26, y + 30, 9, 0, 6.29); ctx.fill();
    }
    text(lvl >= 3 ? 'MAX' : '🪙 ' + cost, 888, y + 62, 21, lvl >= 3 ? '#8fe3a8' : (S.coins >= cost ? '#ffd94d' : '#e88a8a'), 'right', 900);
  });
  text('Better tackle = rarer fish, faster reels, fewer snapped lines.', 640, 548, 16, '#9fc6d8', 'center', 600);
}
function drawLog() {
  ctx.fillStyle = 'rgba(6,22,34,.62)'; ctx.fillRect(0, 0, W, H);
  panel(250, 96, 780, 528, 0.96);
  const found = Object.keys(S.log).length;
  text('📖 SPECIES LOG — ' + found + ' / ' + SPECIES.length, 640, 142, 32, '#ffe9b8', 'center', 900);
  text('Caught ' + S.caught + ' fish · earned ' + S.earned + ' coins' +
    (S.best ? ' · best: ' + S.best.name + ' ' + S.best.kg.toFixed(2) + ' kg' : '') +
    '   ·   L or Esc to close', 640, 172, 16.5, '#cfe9f5', 'center', 600);
  SPECIES.forEach((sp, i) => {
    const col = i % 2, row = Math.floor(i / 2);
    const x = 292 + col * 386, y = 196 + row * 82;
    const e = S.log[sp.name];
    ctx.fillStyle = 'rgba(255,255,255,.06)'; rr2(x, y, 360, 70, 11); ctx.fill();
    drawFishShape(x + 66, y + 36, 92, sp, 1, S.t * 5 + i, e ? 1 : 0.16);
    text(e ? sp.name : '???', x + 128, y + 30, 19, e ? '#ffffff' : '#7d99a8', 'left', 900);
    text(e ? ('×' + e.count + ' · best ' + e.bestKg.toFixed(2) + ' kg') :
      ('rarity ' + '★'.repeat(sp.rare + 1) + ' · not yet caught'),
      x + 128, y + 54, 15, '#cfe9f5', 'left', 600);
    text('★'.repeat(sp.rare + 1), x + 344, y + 30, 15, '#ffd94d', 'right', 800);
  });
}
function drawTitle() {
  ctx.fillStyle = 'rgba(6,22,34,.38)'; ctx.fillRect(0, 0, W, H);
  text('DAWNWATER', 640, 196, 88, '#ffffff', 'center', 900);
  text('R E E L', 640, 262, 64, '#ffd94d', 'center', 900);
  text('One pond. One sunrise. Every fish counts.', 640, 306, 24, '#ffe9b8', 'center', 700);
  panel(360, 340, 560, 196, 0.88);
  const lines = [
    '🎣  HOLD Space / mouse to charge — release to cast',
    '❗  Press again the instant the bobber dives',
    '🧵  HOLD to reel, ease off on surges — mind the needle',
    '🛒  Sell fish, buy tackle [B], fill the log [L]',
  ];
  lines.forEach((l, i) => text(l, 640, 382 + i * 38, 19.5, '#eaf5fb', 'center', 700));
  const pulse = 0.72 + Math.sin(S.t * 4) * 0.28;
  ctx.globalAlpha = pulse;
  text('PRESS ENTER OR CLICK TO FISH', 640, 596, 27, '#ffffff', 'center', 900);
  ctx.globalAlpha = 1;
}
function drawDayEnd() {
  ctx.fillStyle = 'rgba(6,22,34,.55)'; ctx.fillRect(0, 0, W, H);
  panel(340, 150, 600, 420, 0.95);
  text('☀ FULL SUN ☀', 640, 216, 46, '#ffe9b8', 'center', 900);
  text('The morning catch is weighed and sold.', 640, 252, 19, '#cfe9f5', 'center', 600);
  const rows = [
    ['Fish landed', S.caught],
    ['Species found', Object.keys(S.log).length + ' / ' + SPECIES.length],
    ['Coins earned', S.earned],
    ['Coins in pocket', S.coins],
    ['Best fish', S.best ? S.best.name + ' · ' + S.best.kg.toFixed(2) + ' kg' : '—'],
    ['Quests done', Object.keys(S.questsDone).length + ' / ' + QUESTS.length],
  ];
  rows.forEach(([k, v], i) => {
    text(k, 430, 306 + i * 40, 20, '#cfe9f5', 'left', 600);
    text(String(v), 850, 306 + i * 40, 20, '#ffffff', 'right', 900);
  });
  text('PRESS ENTER FOR ANOTHER DAWN', 640, 540, 23, '#ffd94d', 'center', 900);
}
function draw() {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#0b2233'; ctx.fillRect(0, 0, cv.width, cv.height);
  ctx.setTransform(scale, 0, 0, scale, ox, oy);
  drawScene();
  drawLineAndBobber();
  if (S.phase !== 'title') drawHUD();
  if (S.shopOpen) drawShop();
  if (S.logOpen) drawLog();
  if (S.phase === 'title') drawTitle();
  if (S.phase === 'dayEnd') drawDayEnd();
}

// ---- input ----
function press() {
  audio();
  if (S.shopOpen || S.logOpen) return;
  if (S.phase === 'title' || S.phase === 'dayEnd') { startDay(); return; }
  S.holding = true;
  if (S.phase === 'aim') { S.charging = true; S.power = 0; }
  else if (S.phase === 'waiting') strike();
}
function release() {
  S.holding = false;
  if (S.phase === 'aim' && S.charging) { S.charging = false; cast(); }
}
addEventListener('keydown', (e) => {
  if (e.repeat) return;
  const k = e.key.toLowerCase();
  if (k === ' ' || k === 'enter') { e.preventDefault(); press(); }
  else if (k === 'b') { audio(); S.shopOpen = !S.shopOpen; S.logOpen = false; }
  else if (k === 'l') { audio(); S.logOpen = !S.logOpen; S.shopOpen = false; }
  else if (k === 'escape') { S.shopOpen = false; S.logOpen = false; }
  else if (S.shopOpen && ['1', '2', '3'].includes(k)) buy(Number(k) - 1);
  else if (k === 'm') { audio(); msg(AC ? 'Sound on.' : 'Sound unavailable.'); }
});
addEventListener('keyup', (e) => { if (e.key === ' ' || e.key === 'Enter') release(); });
cv.addEventListener('pointerdown', (e) => { e.preventDefault(); press(); });
addEventListener('pointerup', release);

// ---- screenshot poses: real states, staged deterministically ----
const shot = params.get('shot');
if (shot) {
  S.frozen = true;
  if (shot === 'title') { S.phase = 'title'; }
  else {
    startDay(); S.banner = null;
    S.coins = 186; S.earned = 412; S.caught = 7; S.rareCaught = 1; S.dayLeft = 118;
    S.log = { Sunperch: { count: 3, bestKg: 0.81 }, Bluegill: { count: 2, bestKg: 1.04 },
      'Glass Pike': { count: 1, bestKg: 2.42 }, 'Ember Trout': { count: 1, bestKg: 1.36 } };
    S.best = { name: 'Glass Pike', kg: 2.42 };
    S.questsDone = { five: true };
    S.upgrades = { rod: 1, line: 1, bait: 1 };
    if (shot === 'play') {
      S.phase = 'reeling';
      S.hooked = { sp: SPECIES[8], kg: 2.31, x: 760, y: WATER_Y + 120, phase: 2.2 };
      S.tension = 58; S.reel = 46; S.holding = true; S.surge = 0.8;
      S.msg = 'Golden Koi on the line — ease off, it is surging!';
    } else if (shot === 'catch') {
      S.phase = 'aim'; S.power = 64;
      S.card = { sp: SPECIES[6], kg: 3.87, value: 71, t: 99, isNew: true };
      S.banner = { text: 'NEW SPECIES — MOON CARP', sub: '3.87 kg · sold for 71 coins', t: 99 };
      S.msg = 'Hold to charge the next cast — farther means rarer.';
    } else if (shot === 'shop') {
      S.phase = 'aim'; S.shopOpen = true; S.msg = '';
    } else if (shot === 'log') {
      S.phase = 'aim'; S.logOpen = true; S.msg = '';
    }
  }
}
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (!S.frozen) update(dt); else { S.t += dt; }
  draw();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
