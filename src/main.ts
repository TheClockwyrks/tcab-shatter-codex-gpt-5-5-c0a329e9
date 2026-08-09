import "./styles.css";

const W = 1280;
const H = 720;
const CX = 640;
const CY = 360;
const DT = 1 / 120;
const MU = 4_500_000;
const CORE = 30;
const TAU = Math.PI * 2;
const FONT = "'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, monospace";

type Screen = "title" | "howto" | "playing" | "paused" | "gameover";
type RockSize = "large" | "medium" | "small";
type Body = { x: number; y: number; vx: number; vy: number };
type Bullet = Body & { life: number; trail: { x: number; y: number }[]; enemy?: boolean };
type Rock = Body & { size: RockSize; radius: number; spin: number; rot: number; shape: number[] };
type Saucer = Body & { age: number; traveled: number; fire: number; weave: number; dir: number };

const rockInfo = {
  large: { r: 46, score: 20, min: 60, max: 110 },
  medium: { r: 26, score: 50, min: 90, max: 150 },
  small: { r: 14, score: 100, min: 130, max: 210 },
} satisfies Record<RockSize, { r: number; score: number; min: number; max: number }>;

class Rng {
  s: number;
  constructor(seed = 123456789) {
    this.s = seed >>> 0 || 1;
  }
  next() {
    this.s = (1664525 * this.s + 1013904223) >>> 0;
    return this.s / 4294967296;
  }
  range(a: number, b: number) {
    return a + (b - a) * this.next();
  }
  pick<T>(items: T[]) {
    return items[Math.floor(this.next() * items.length)];
  }
}

class AudioBus {
  ctx: AudioContext | null = null;
  master: GainNode | null = null;
  thrustOsc: OscillatorNode | null = null;
  thrustGain: GainNode | null = null;
  muted = false;

  unlock() {
    if (this.ctx) return;
    const AudioCtor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtor) return;
    this.ctx = new AudioCtor();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.22;
    this.master.connect(this.ctx.destination);
  }
  setMuted(v: boolean) {
    this.muted = v;
    if (this.master) this.master.gain.value = v ? 0 : 0.22;
  }
  blip(kind: "fire" | "rock" | "death" | "saucer" | "life") {
    this.unlock();
    if (!this.ctx || !this.master || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = kind === "rock" ? "sawtooth" : kind === "death" ? "square" : "triangle";
    const start = kind === "fire" ? 720 : kind === "rock" ? 180 : kind === "saucer" ? 360 : kind === "life" ? 880 : 90;
    const end = kind === "death" ? 35 : kind === "saucer" ? 180 : start * 1.6;
    osc.frequency.setValueAtTime(start, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, end), now + 0.18);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(kind === "death" ? 0.75 : 0.35, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, now + (kind === "saucer" ? 0.45 : 0.18));
    osc.connect(gain).connect(this.master);
    osc.start(now);
    osc.stop(now + 0.5);
  }
  thrust(on: boolean) {
    this.unlock();
    if (!this.ctx || !this.master || this.muted) return;
    const now = this.ctx.currentTime;
    if (on && !this.thrustOsc) {
      this.thrustOsc = this.ctx.createOscillator();
      this.thrustGain = this.ctx.createGain();
      this.thrustOsc.type = "sawtooth";
      this.thrustOsc.frequency.value = 72;
      this.thrustGain.gain.value = 0.001;
      this.thrustGain.gain.exponentialRampToValueAtTime(0.12, now + 0.04);
      this.thrustOsc.connect(this.thrustGain).connect(this.master);
      this.thrustOsc.start();
    } else if (!on && this.thrustOsc && this.thrustGain) {
      this.thrustGain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
      this.thrustOsc.stop(now + 0.06);
      this.thrustOsc = null;
      this.thrustGain = null;
    }
  }
}

class Game {
  rng = new Rng();
  screen: Screen = "title";
  menuIndex = 0;
  score = 0;
  nextLifeAt = 10000;
  lives = 3;
  wave = 0;
  waveBanner = false;
  banner = 0;
  bannerWave = 1;
  simTime = 0;
  autoStep = true;
  muted = false;
  debug = false;
  keys = new Set<string>();
  fireCooldown = 0;
  saucerTimer = 18;
  extraLifeFlash = 0;
  ship = { x: 640, y: 560, vx: 0, vy: 0, angle: Math.PI * 1.5, thrusting: false, invuln: 0 };
  bullets: Bullet[] = [];
  enemyBullets: Bullet[] = [];
  rocks: Rock[] = [];
  saucer: Saucer | null = null;
  audio = new AudioBus();

  reset(seed = 123456789) {
    this.rng = new Rng(seed);
    this.screen = "title";
    this.menuIndex = 0;
    this.score = 0;
    this.nextLifeAt = 10000;
    this.lives = 3;
    this.wave = 0;
    this.waveBanner = false;
    this.banner = 0;
    this.bannerWave = 1;
    this.simTime = 0;
    this.autoStep = false;
    this.keys.clear();
    this.fireCooldown = 0;
    this.saucerTimer = 18;
    this.extraLifeFlash = 0;
    this.ship = { x: 640, y: 560, vx: 0, vy: 0, angle: Math.PI * 1.5, thrusting: false, invuln: 0 };
    this.bullets = [];
    this.enemyBullets = [];
    this.rocks = [];
    this.saucer = null;
  }

  startGame() {
    this.screen = "playing";
    this.score = 0;
    this.nextLifeAt = 10000;
    this.lives = 3;
    this.wave = 0;
    this.simTime = 0;
    this.ship = { x: 640, y: 560, vx: 0, vy: 0, angle: Math.PI * 1.5, thrusting: false, invuln: 2.5 };
    this.bullets = [];
    this.enemyBullets = [];
    this.rocks = [];
    this.saucer = null;
    this.saucerTimer = 18;
    this.startBanner(1);
  }

  startBanner(n: number) {
    this.waveBanner = true;
    this.banner = 1.5;
    this.bannerWave = n;
  }

  spawnWave(n: number) {
    this.wave = n;
    const count = 3 + n;
    const scale = 1 + Math.min(0.4, 0.04 * (n - 1));
    for (let i = 0; i < count; i++) this.rocks.push(this.makeRock("large", undefined, scale));
  }

  makeRock(size: RockSize, state?: Partial<Body>, speedScale = 1): Rock {
    const info = rockInfo[size];
    let x = state?.x ?? 0;
    let y = state?.y ?? 0;
    if (state?.x === undefined || state?.y === undefined) {
      for (let i = 0; i < 1000; i++) {
        x = this.rng.range(0, W);
        y = this.rng.range(0, H);
        if (dist(x, y, this.ship.x, this.ship.y) > 300 && dist(x, y, CX, CY) > 200) break;
      }
    }
    let vx = state?.vx;
    let vy = state?.vy;
    if (vx === undefined || vy === undefined) {
      const a = this.rng.range(0, TAU);
      const sp = this.rng.range(info.min, info.max) * speedScale;
      vx = Math.cos(a) * sp;
      vy = Math.sin(a) * sp;
    }
    return {
      x: wrap(x, W),
      y: wrap(y, H),
      vx,
      vy,
      size,
      radius: info.r,
      spin: this.rng.range(-1.2, 1.2),
      rot: this.rng.range(0, TAU),
      shape: Array.from({ length: size === "large" ? 13 : size === "medium" ? 10 : 8 }, () => this.rng.range(0.72, 1.18)),
    };
  }

  recycleRock(rock: Rock) {
    const side = this.rng.pick(["l", "r", "t", "b"]);
    const margin = rock.radius + 6;
    let x = 0;
    let y = 0;
    if (side === "l") { x = -margin; y = this.rng.range(0, H); }
    if (side === "r") { x = W + margin; y = this.rng.range(0, H); }
    if (side === "t") { x = this.rng.range(0, W); y = -margin; }
    if (side === "b") { x = this.rng.range(0, W); y = H + margin; }
    const targetX = side === "l" ? W * 0.25 : side === "r" ? W * 0.75 : this.rng.range(160, W - 160);
    const targetY = side === "t" ? H * 0.25 : side === "b" ? H * 0.75 : this.rng.range(100, H - 100);
    const a = Math.atan2(targetY - y, targetX - x);
    const info = rockInfo[rock.size];
    const sp = this.rng.range(info.min, info.max);
    Object.assign(rock, this.makeRock(rock.size, { x: wrap(x, W), y: wrap(y, H), vx: Math.cos(a) * sp, vy: Math.sin(a) * sp }));
  }

  step(ticks: number) {
    if (!Number.isInteger(ticks) || ticks < 0) throw new Error("step(ticks) requires a non-negative integer");
    this.autoStep = false;
    for (let i = 0; i < ticks; i++) if (this.screen === "playing") this.tick();
  }

  tick() {
    this.simTime += DT;
    this.fireCooldown = Math.max(0, this.fireCooldown - 1);
    this.extraLifeFlash = Math.max(0, this.extraLifeFlash - DT);
    if (this.ship.invuln > 0) this.ship.invuln = Math.max(0, this.ship.invuln - DT);

    if (this.waveBanner) {
      this.banner -= DT;
      if (this.banner <= 0) {
        this.waveBanner = false;
        this.spawnWave(this.bannerWave);
      }
    }

    const left = this.keys.has("ArrowLeft") || this.keys.has("KeyA");
    const right = this.keys.has("ArrowRight") || this.keys.has("KeyD");
    const thrust = this.keys.has("ArrowUp") || this.keys.has("KeyW");
    if (left) this.ship.angle -= deg(300) * DT;
    if (right) this.ship.angle += deg(300) * DT;
    this.ship.angle = mod(this.ship.angle, TAU);
    this.ship.thrusting = thrust;
    this.audio.thrust(thrust);
    if (thrust) {
      this.ship.vx += Math.cos(this.ship.angle) * 480 * DT;
      this.ship.vy += Math.sin(this.ship.angle) * 480 * DT;
    }
    const drag = Math.pow(0.5, DT / 3);
    this.ship.vx *= drag;
    this.ship.vy *= drag;
    clampSpeed(this.ship, 680);
    moveWrap(this.ship);
    this.resolveShipStar();

    for (const b of [...this.bullets, ...this.enemyBullets]) {
      gravity(b);
      b.x += b.vx * DT;
      b.y += b.vy * DT;
      b.x = wrap(b.x, W);
      b.y = wrap(b.y, H);
      b.life -= DT;
      b.trail.push({ x: b.x, y: b.y });
      while (b.trail.length > 18) b.trail.shift();
    }
    this.bullets = this.bullets.filter((b) => b.life > 0 && dist(b.x, b.y, CX, CY) > CORE + 3);
    this.enemyBullets = this.enemyBullets.filter((b) => b.life > 0 && dist(b.x, b.y, CX, CY) > CORE + 3);

    for (const r of this.rocks) {
      gravity(r);
      r.x += r.vx * DT;
      r.y += r.vy * DT;
      r.x = wrap(r.x, W);
      r.y = wrap(r.y, H);
      r.rot += r.spin * DT;
      if (dist(r.x, r.y, CX, CY) <= CORE + r.radius) this.recycleRock(r);
    }

    this.updateSaucer();
    this.resolveHits();
    this.resolveShipHazards();
    if (!this.waveBanner && this.rocks.length === 0) this.startBanner(this.wave + 1);
  }

  updateSaucer() {
    if (!this.saucer) {
      this.saucerTimer -= DT;
      if (this.saucerTimer <= 0) this.spawnSaucer();
      return;
    }
    const s = this.saucer;
    s.age += DT;
    s.traveled += Math.abs(s.vx) * DT;
    s.weave -= DT;
    s.fire -= DT;
    if (s.weave <= 0) {
      s.dir = this.rng.pick([-1, 1]);
      s.weave = this.rng.range(0.7, 1.25);
    }
    s.vy += s.dir * 70 * DT;
    s.vy *= Math.pow(0.35, DT);
    const away = dist(s.x, s.y, CX, CY);
    if (away < 105) s.vy += (s.y < CY ? -1 : 1) * 240 * DT;
    moveWrap(s);
    if (s.fire <= 0) {
      this.fireSaucer();
      s.fire = 1.6;
    }
    if (s.age > 12 || s.traveled > W * 1.5) {
      this.saucer = null;
      this.saucerTimer = this.rng.range(25, 35);
    }
  }

  spawnSaucer() {
    if (this.saucer) return;
    const left = this.rng.next() < 0.5;
    this.saucer = {
      x: left ? 0 : W,
      y: this.rng.range(70, H - 70),
      vx: left ? 140 : -140,
      vy: this.rng.pick([-45, 45]),
      age: 0,
      traveled: 0,
      fire: 0.65,
      weave: 1,
      dir: this.rng.pick([-1, 1]),
    };
    this.audio.blip("saucer");
  }

  fireSaucer() {
    if (!this.saucer) return;
    const err = deg(this.rng.range(-10, 10));
    const a = Math.atan2(this.ship.y - this.saucer.y, this.ship.x - this.saucer.x) + err;
    this.enemyBullets.push({ x: this.saucer.x, y: this.saucer.y, vx: this.saucer.vx + Math.cos(a) * 300, vy: this.saucer.vy + Math.sin(a) * 300, life: 1.4, trail: [] });
  }

  fireShip() {
    if (this.screen !== "playing" || this.fireCooldown > 0 || this.bullets.length >= 4) return;
    const nx = Math.cos(this.ship.angle);
    const ny = Math.sin(this.ship.angle);
    const x = wrap(this.ship.x + nx * 20, W);
    const y = wrap(this.ship.y + ny * 20, H);
    this.bullets.push({ x, y, vx: this.ship.vx + nx * 520, vy: this.ship.vy + ny * 520, life: 1.5, trail: [{ x, y }] });
    this.fireCooldown = 22;
    this.audio.blip("fire");
  }

  resolveHits() {
    const removeBullets = new Set<Bullet>();
    const removeRocks = new Set<Rock>();
    for (const b of this.bullets) {
      for (const r of this.rocks) {
        if (!removeBullets.has(b) && sweptHit(b, r, r.radius + 3)) {
          removeBullets.add(b);
          removeRocks.add(r);
          this.scoreRock(r, b);
        }
      }
      if (this.saucer && sweptHit(b, this.saucer, 21)) {
        removeBullets.add(b);
        this.saucer = null;
        this.addScore(200);
        this.saucerTimer = this.rng.range(25, 35);
        this.audio.blip("rock");
      }
    }
    this.bullets = this.bullets.filter((b) => !removeBullets.has(b));
    this.rocks = this.rocks.filter((r) => !removeRocks.has(r));
  }

  scoreRock(r: Rock, b: Bullet) {
    this.addScore(rockInfo[r.size].score);
    this.audio.blip("rock");
    const child = r.size === "large" ? "medium" : r.size === "medium" ? "small" : null;
    if (!child) return;
    const a = Math.atan2(b.vy, b.vx) + Math.PI / 2;
    for (const sign of [-1, 1]) {
      this.rocks.push(this.makeRock(child, { x: r.x, y: r.y, vx: r.vx + Math.cos(a) * 90 * sign, vy: r.vy + Math.sin(a) * 90 * sign }));
    }
  }

  addScore(n: number) {
    this.score += n;
    while (this.score >= this.nextLifeAt) {
      this.lives += 1;
      this.nextLifeAt += 10000;
      this.extraLifeFlash = 1.4;
      this.audio.blip("life");
    }
  }

  resolveShipHazards() {
    if (this.ship.invuln > 0) return;
    for (const r of this.rocks) if (wrappedDist(this.ship.x, this.ship.y, r.x, r.y) <= r.radius + 14) return this.killShip();
    if (this.saucer && wrappedDist(this.ship.x, this.ship.y, this.saucer.x, this.saucer.y) <= 32) return this.killShip();
    for (const b of this.enemyBullets) if (wrappedDist(this.ship.x, this.ship.y, b.x, b.y) <= 17) return this.killShip();
  }

  killShip() {
    this.audio.thrust(false);
    this.audio.blip("death");
    this.lives -= 1;
    this.enemyBullets = [];
    if (this.lives <= 0) {
      this.lives = 0;
      this.screen = "gameover";
      this.menuIndex = 0;
      return;
    }
    this.ship = { x: 640, y: 560, vx: 0, vy: 0, angle: Math.PI * 1.5, thrusting: false, invuln: 2.5 };
  }

  resolveShipStar() {
    const dx = this.ship.x - CX;
    const dy = this.ship.y - CY;
    const d = Math.hypot(dx, dy);
    const min = CORE + 14;
    if (d < min) {
      const nx = d > 0 ? dx / d : 0;
      const ny = d > 0 ? dy / d : 1;
      this.ship.x = CX + nx * min;
      this.ship.y = CY + ny * min;
      const inward = this.ship.vx * -nx + this.ship.vy * -ny;
      if (inward > 0) {
        this.ship.vx += nx * inward;
        this.ship.vy += ny * inward;
      }
    }
  }

  keyDown(code: string) {
    this.audio.unlock();
    if (this.keys.has(code)) return;
    this.keys.add(code);
    if (code === "Backquote") this.debug = !this.debug;
    if (code === "KeyM") {
      this.muted = !this.muted;
      this.audio.setMuted(this.muted);
    }
    if (this.screen === "playing") {
      if (code === "Space") this.fireShip();
      if (code === "Escape" || code === "KeyP") { this.screen = "paused"; this.menuIndex = 0; this.audio.thrust(false); }
      return;
    }
    if (this.screen === "title") this.menuInput(code, ["PLAY", "HOW TO PLAY"], (i) => i === 0 ? this.startGame() : (this.screen = "howto"));
    else if (this.screen === "howto" && (code === "Escape" || code === "Enter" || code === "Space")) this.screen = "title";
    else if (this.screen === "paused") {
      if (code === "Escape") { this.screen = "playing"; return; }
      this.menuInput(code, ["RESUME", "RESTART", "QUIT TO MENU"], (i) => {
      if (i === 0) this.screen = "playing";
      if (i === 1) this.startGame();
      if (i === 2) this.screen = "title";
      });
    }
    else if (this.screen === "gameover") this.menuInput(code, ["PLAY AGAIN", "MENU"], (i) => i === 0 ? this.startGame() : (this.screen = "title"));
  }

  keyUp(code: string) {
    this.keys.delete(code);
    if (!(this.keys.has("ArrowUp") || this.keys.has("KeyW"))) this.audio.thrust(false);
  }

  menuInput(code: string, items: string[], confirm: (i: number) => void) {
    if (code === "ArrowUp" || code === "KeyW") this.menuIndex = mod(this.menuIndex - 1, items.length);
    if (code === "ArrowDown" || code === "KeyS") this.menuIndex = mod(this.menuIndex + 1, items.length);
    if (code === "Enter" || code === "Space") confirm(this.menuIndex);
    if (code === "Escape") this.screen = this.screen === "title" ? "title" : "title";
  }

  snapshot() {
    return {
      version: 1,
      screen: this.screen,
      menuIndex: this.menuIndex,
      score: this.score,
      lives: this.lives,
      wave: this.wave,
      waveBanner: this.waveBanner,
      muted: this.muted,
      invuln: this.ship.invuln,
      ship: { x: this.ship.x, y: this.ship.y, vx: this.ship.vx, vy: this.ship.vy, angle: this.ship.angle, speed: Math.hypot(this.ship.vx, this.ship.vy), thrusting: this.ship.thrusting },
      bullets: this.bullets.map(({ x, y, vx, vy, life }) => ({ x, y, vx, vy, life })),
      rocks: this.rocks.map(({ x, y, vx, vy, size, radius }) => ({ x, y, vx, vy, size, radius })),
      saucer: this.saucer ? { x: this.saucer.x, y: this.saucer.y, vx: this.saucer.vx, vy: this.saucer.vy } : null,
      enemyBullets: this.enemyBullets.map(({ x, y, vx, vy, life }) => ({ x, y, vx, vy, life })),
      simTime: this.simTime,
    };
  }
}

function gravity(b: Body) {
  const dx = CX - b.x;
  const dy = CY - b.y;
  const d = Math.hypot(dx, dy) || 1;
  const a = MU / Math.max(d, 90) ** 2;
  b.vx += (dx / d) * a * DT;
  b.vy += (dy / d) * a * DT;
}
function wrap(n: number, max: number) { return ((n % max) + max) % max; }
function mod(n: number, max: number) { return ((n % max) + max) % max; }
function deg(n: number) { return n * Math.PI / 180; }
function dist(ax: number, ay: number, bx: number, by: number) { return Math.hypot(ax - bx, ay - by); }
function wrappedDist(ax: number, ay: number, bx: number, by: number) {
  let dx = Math.abs(ax - bx);
  let dy = Math.abs(ay - by);
  dx = Math.min(dx, W - dx);
  dy = Math.min(dy, H - dy);
  return Math.hypot(dx, dy);
}
function moveWrap(b: Body) {
  b.x = wrap(b.x + b.vx * DT, W);
  b.y = wrap(b.y + b.vy * DT, H);
}
function clampSpeed(b: Body, max: number) {
  const s = Math.hypot(b.vx, b.vy);
  if (s > max) { b.vx = (b.vx / s) * max; b.vy = (b.vy / s) * max; }
}
function sweptHit(b: Bullet, target: Body, radius: number) {
  if (wrappedDist(b.x, b.y, target.x, target.y) <= radius) return true;
  const p = b.trail[b.trail.length - 2];
  if (!p || Math.abs(p.x - b.x) > W / 2 || Math.abs(p.y - b.y) > H / 2) return false;
  let tx = target.x;
  let ty = target.y;
  if (tx - p.x > W / 2) tx -= W;
  if (p.x - tx > W / 2) tx += W;
  if (ty - p.y > H / 2) ty -= H;
  if (p.y - ty > H / 2) ty += H;
  const vx = b.x - p.x;
  const vy = b.y - p.y;
  const len2 = vx * vx + vy * vy || 1;
  const t = Math.max(0, Math.min(1, ((tx - p.x) * vx + (ty - p.y) * vy) / len2));
  return Math.hypot(p.x + vx * t - tx, p.y + vy * t - ty) <= radius;
}

class Renderer {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  scale = 1;
  ox = 0;
  oy = 0;
  stars = Array.from({ length: 150 }, (_, i) => ({ x: (i * 997) % W, y: (i * 619) % H, a: 0.15 + (i % 7) * 0.06 }));
  attract: Rock[];

  constructor(private game: Game) {
    const canvas = document.getElementById("game") as HTMLCanvasElement;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas 2D unavailable");
    this.canvas = canvas;
    this.ctx = ctx;
    this.attract = [game.makeRock("large", { x: 190, y: 180, vx: 25, vy: 18 }), game.makeRock("medium", { x: 1040, y: 510, vx: -25, vy: -12 }), game.makeRock("small", { x: 880, y: 140, vx: -18, vy: 30 })];
    window.addEventListener("resize", () => this.resize());
    this.resize();
  }
  resize() {
    const dpr = window.devicePixelRatio || 1;
    const s = Math.min(window.innerWidth / W, window.innerHeight / H);
    this.scale = s;
    this.ox = (window.innerWidth - W * s) / 2;
    this.oy = (window.innerHeight - H * s) / 2;
    this.canvas.width = Math.max(1, Math.floor(window.innerWidth * dpr));
    this.canvas.height = Math.max(1, Math.floor(window.innerHeight * dpr));
    this.ctx.setTransform(dpr * s, 0, 0, dpr * s, dpr * this.ox, dpr * this.oy);
  }
  render() {
    const c = this.ctx;
    c.save();
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.fillStyle = "#060910";
    c.fillRect(0, 0, this.canvas.width, this.canvas.height);
    c.restore();
    c.clearRect(0, 0, W, H);
    this.bg();
    this.star();
    if (this.game.screen === "title" || this.game.screen === "howto") {
      for (const r of this.attract) this.rock(r, 0.28);
      this.ship({ ...this.game.ship, x: 640, y: 535, angle: Math.PI * 1.5, thrusting: false }, 0.35);
    } else {
      this.world(this.game.screen === "paused" ? 0.42 : 1);
    }
    if (this.game.screen === "title") this.title();
    if (this.game.screen === "howto") this.howto();
    if (this.game.screen === "paused") this.pause();
    if (this.game.screen === "gameover") this.gameover();
    if (this.game.debug) this.debug();
  }
  bg() {
    const c = this.ctx;
    for (const s of this.stars) {
      c.fillStyle = `rgba(138,148,166,${s.a})`;
      c.fillRect(s.x, s.y, 2, 2);
    }
    c.strokeStyle = "rgba(108,240,255,.05)";
    c.lineWidth = 1;
    for (let x = 0; x < W; x += 80) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, H); c.stroke(); }
    for (let y = 0; y < H; y += 80) { c.beginPath(); c.moveTo(0, y); c.lineTo(W, y); c.stroke(); }
  }
  star() {
    const c = this.ctx;
    const g = c.createRadialGradient(CX, CY, 10, CX, CY, 130);
    g.addColorStop(0, "rgba(255,210,122,.95)");
    g.addColorStop(0.23, "rgba(255,123,61,.45)");
    g.addColorStop(1, "rgba(255,123,61,0)");
    c.fillStyle = g;
    c.beginPath(); c.arc(CX, CY, 130, 0, TAU); c.fill();
    c.shadowColor = "#ffd27a"; c.shadowBlur = 22; c.fillStyle = "#ffd27a";
    c.beginPath(); c.arc(CX, CY, CORE, 0, TAU); c.fill();
    c.shadowBlur = 0; c.strokeStyle = "#ff7b3d"; c.lineWidth = 2;
    for (const r of [58, 86, 116]) { c.globalAlpha = 0.22; c.beginPath(); c.arc(CX, CY, r, 0, TAU); c.stroke(); }
    c.globalAlpha = 1;
  }
  world(alpha = 1) {
    const g = this.game;
    this.ctx.globalAlpha = alpha;
    for (const b of g.bullets) this.bullet(b, "#f2f5f7");
    for (const b of g.enemyBullets) this.bullet(b, "#ff5c8a");
    for (const r of g.rocks) this.rock(r, 1);
    if (g.saucer) this.saucer(g.saucer);
    if (g.lives > 0) this.ship(g.ship, g.ship.invuln > 0 && Math.floor(g.simTime * 12) % 2 === 0 ? 0.35 : 1);
    this.ctx.globalAlpha = 1;
    this.hud();
  }
  withWrap(x: number, y: number, draw: (x: number, y: number) => void) {
    for (const ox of [-W, 0, W]) for (const oy of [-H, 0, H]) if (x + ox > -80 && x + ox < W + 80 && y + oy > -80 && y + oy < H + 80) draw(x + ox, y + oy);
  }
  bullet(b: Bullet, color: string) {
    const c = this.ctx;
    c.lineCap = "round";
    for (let i = 1; i < b.trail.length; i++) {
      const a = b.trail[i - 1], p = b.trail[i];
      if (Math.abs(a.x - p.x) > W / 2 || Math.abs(a.y - p.y) > H / 2) continue;
      c.strokeStyle = color;
      c.globalAlpha = (i / b.trail.length) * 0.55;
      c.lineWidth = 1 + (i / b.trail.length) * 5;
      c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(p.x, p.y); c.stroke();
    }
    c.globalAlpha = 1;
    c.shadowColor = color; c.shadowBlur = 14; c.fillStyle = color;
    this.withWrap(b.x, b.y, (x, y) => { c.beginPath(); c.arc(x, y, 3, 0, TAU); c.fill(); });
    c.shadowBlur = 0;
  }
  rock(r: Rock, alpha: number) {
    const c = this.ctx;
    c.strokeStyle = "#9aa7bd"; c.lineWidth = 2; c.shadowColor = "#9aa7bd"; c.shadowBlur = 12; c.globalAlpha = alpha;
    this.withWrap(r.x, r.y, (x, y) => {
      c.beginPath();
      r.shape.forEach((m, i) => {
        const a = r.rot + i / r.shape.length * TAU;
        const px = x + Math.cos(a) * r.radius * m;
        const py = y + Math.sin(a) * r.radius * m;
        if (i === 0) c.moveTo(px, py); else c.lineTo(px, py);
      });
      c.closePath(); c.stroke();
    });
    c.globalAlpha = 1; c.shadowBlur = 0;
  }
  ship(s: { x: number; y: number; angle: number; thrusting: boolean }, alpha = 1) {
    const c = this.ctx;
    c.globalAlpha = alpha; c.strokeStyle = "#6cf0ff"; c.lineWidth = 2.5; c.shadowColor = "#6cf0ff"; c.shadowBlur = 14;
    this.withWrap(s.x, s.y, (x, y) => {
      const a = s.angle;
      const pts = [[20, 0], [-14, -13], [-7, 0], [-14, 13]].map(([px, py]) => [x + Math.cos(a) * px - Math.sin(a) * py, y + Math.sin(a) * px + Math.cos(a) * py]);
      c.beginPath(); c.moveTo(pts[0][0], pts[0][1]); for (const p of pts.slice(1)) c.lineTo(p[0], p[1]); c.closePath(); c.stroke();
      if (s.thrusting) {
        c.strokeStyle = "#ffd166"; c.shadowColor = "#ffd166";
        const flick = 17 + Math.sin(performance.now() * 0.05) * 5;
        const tx = x - Math.cos(a) * flick, ty = y - Math.sin(a) * flick;
        c.beginPath(); c.moveTo(pts[1][0], pts[1][1]); c.lineTo(tx, ty); c.lineTo(pts[3][0], pts[3][1]); c.stroke();
      }
    });
    c.globalAlpha = 1; c.shadowBlur = 0;
  }
  saucer(s: Saucer) {
    const c = this.ctx;
    c.strokeStyle = "#ff5c8a"; c.lineWidth = 2.5; c.shadowColor = "#ff5c8a"; c.shadowBlur = 16;
    this.withWrap(s.x, s.y, (x, y) => {
      c.beginPath(); c.ellipse(x, y, 26, 10, 0, 0, TAU); c.stroke();
      c.beginPath(); c.ellipse(x, y - 5, 13, 8, 0, Math.PI, TAU); c.stroke();
      c.beginPath(); c.moveTo(x - 34, y); c.lineTo(x + 34, y); c.stroke();
    });
    c.shadowBlur = 0;
  }
  text(txt: string, x: number, y: number, size: number, color = "#e6edf3", align: CanvasTextAlign = "left") {
    const c = this.ctx;
    c.font = `${size}px ${FONT}`;
    c.textAlign = align;
    c.textBaseline = "middle";
    c.fillStyle = color;
    c.shadowColor = color;
    c.shadowBlur = size > 40 ? 18 : 4;
    c.fillText(txt, x, y);
    c.shadowBlur = 0;
  }
  hud() {
    this.text(String(this.game.score).padStart(6, "0"), 40, 53, 44);
    for (let i = 0; i < Math.max(0, this.game.lives - 1); i++) this.ship({ x: 55 + i * 34, y: 104, angle: Math.PI * 1.5, thrusting: false }, 0.85);
    if (this.game.waveBanner) this.text(`WAVE ${this.game.bannerWave}`, W / 2, H / 2, 62, "#e6edf3", "center");
    if (this.game.extraLifeFlash > 0) this.text("EXTRA SHIP", W / 2, 118, 24, "#ffd166", "center");
    if (this.game.muted) this.text("MUTED", W - 40, 42, 18, "#8a94a6", "right");
  }
  menu(items: string[], y: number) {
    for (let i = 0; i < items.length; i++) {
      const sel = i === this.game.menuIndex;
      this.text(`${sel ? "> " : "  "}${items[i]}`, W / 2, y + i * 48, 28, sel ? "#6cf0ff" : "#8a94a6", "center");
    }
  }
  title() {
    this.text("SHATTER", W / 2, 178, 92, "#e6edf3", "center");
    this.text("GRAVITY WELL SHOOTER", W / 2, 247, 24, "#8a94a6", "center");
    this.menu(["PLAY", "HOW TO PLAY"], 365);
    this.text("SPACE/ENTER SELECT   M MUTE", W / 2, 638, 18, "#4a5567", "center");
  }
  howto() {
    this.text("HOW TO PLAY", W / 2, 118, 46, "#e6edf3", "center");
    const lines = [
      "ROTATE WITH LEFT/RIGHT OR A/D",
      "THRUST WITH UP OR W - MOMENTUM CARRIES YOU",
      "FIRE WITH SPACE - SHOTS BEND THROUGH THE GRAVITY WELL",
      "LARGE ROCKS SPLIT TO MEDIUM, MEDIUM TO SMALL",
      "CLEAR THE FIELD, SURVIVE THE SAUCER, CHASE THE NEXT WAVE",
      "ESC RETURNS",
    ];
    lines.forEach((l, i) => this.text(l, W / 2, 230 + i * 46, i === 5 ? 20 : 24, i === 5 ? "#4a5567" : "#8a94a6", "center"));
  }
  pause() {
    this.text("PAUSED", W / 2, 210, 58, "#e6edf3", "center");
    this.menu(["RESUME", "RESTART", "QUIT TO MENU"], 330);
  }
  gameover() {
    this.text("GAME OVER", W / 2, 194, 72, "#ff5c8a", "center");
    this.text(`FINAL SCORE ${this.game.score}`, W / 2, 284, 30, "#e6edf3", "center");
    this.text(`WAVE REACHED ${this.game.wave}`, W / 2, 326, 24, "#8a94a6", "center");
    this.menu(["PLAY AGAIN", "MENU"], 430);
  }
  debug() {
    const s = this.game.snapshot();
    const lines = [
      `screen ${s.screen} score ${s.score} lives ${s.lives} wave ${s.wave}`,
      `ship ${s.ship.x.toFixed(1)},${s.ship.y.toFixed(1)} v ${s.ship.vx.toFixed(1)},${s.ship.vy.toFixed(1)} speed ${s.ship.speed.toFixed(1)} angle ${s.ship.angle.toFixed(2)}`,
      `bullets ${s.bullets.length}/${s.enemyBullets.length} rocks ${s.rocks.length} saucer ${s.saucer ? `${s.saucer.x.toFixed(1)},${s.saucer.y.toFixed(1)}` : "none"}`,
      `invuln ${s.invuln.toFixed(2)} sim ${s.simTime.toFixed(2)} auto ${this.game.autoStep}`,
    ];
    const c = this.ctx;
    c.fillStyle = "rgba(6,9,16,.78)"; c.fillRect(18, 570, 610, 118);
    lines.forEach((l, i) => this.text(l, 32, 596 + i * 24, 16, "#e6edf3"));
  }
}

const game = new Game();
const renderer = new Renderer(game);

window.addEventListener("keydown", (e) => {
  if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(e.code)) e.preventDefault();
  game.keyDown(e.code);
});
window.addEventListener("keyup", (e) => game.keyUp(e.code));

let last = performance.now();
let acc = 0;
function frame(now: number) {
  if (game.autoStep && game.screen === "playing") {
    acc += Math.min(0.05, (now - last) / 1000);
    while (acc >= DT) { game.tick(); acc -= DT; }
  }
  last = now;
  renderer.render();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

declare global { interface Window { __shatter: unknown; webkitAudioContext?: typeof AudioContext } }
window.__shatter = {
  version: 1,
  reset: (options?: { seed?: number }) => game.reset(options?.seed),
  step: (ticks: number) => game.step(ticks),
  setAutoStep: (enabled: boolean) => { game.autoStep = !!enabled; },
  snapshot: () => game.snapshot(),
  startGame: () => game.startGame(),
  setScore: (n: number) => { game.score = n; },
  setLives: (n: number) => { game.lives = n; },
  setInvuln: (seconds: number) => { game.ship.invuln = Math.max(0, seconds); },
  setShip: (state: Partial<Body & { angle: number }>) => { Object.assign(game.ship, state); game.ship.x = wrap(game.ship.x, W); game.ship.y = wrap(game.ship.y, H); },
  clearRocks: () => { game.rocks = []; },
  addRock: (size: RockSize, state?: Partial<Body>) => game.rocks.push(game.makeRock(size, state)) - 1,
  addBullet: (state?: Partial<Body>) => {
    const x = state?.x ?? game.ship.x;
    const y = state?.y ?? game.ship.y;
    return game.bullets.push({ x, y, vx: state?.vx ?? 0, vy: state?.vy ?? 0, life: 1.5, trail: [{ x, y }] }) - 1;
  },
  spawnSaucer: () => game.spawnSaucer(),
  setSaucer: (state: Partial<Body>) => { if (game.saucer) Object.assign(game.saucer, state); },
  removeSaucer: () => { game.saucer = null; },
  keyDown: (code: string) => game.keyDown(code),
  keyUp: (code: string) => game.keyUp(code),
  press: (code: string) => { game.keyDown(code); game.keyUp(code); },
};
