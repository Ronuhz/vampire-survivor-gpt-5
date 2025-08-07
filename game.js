"use strict";

// ===== Canvas + Render Setup =====
const BASE_WIDTH = 320;
const BASE_HEIGHT = 180;

const screenCanvas = document.getElementById("game");
const screenCtx = screenCanvas.getContext("2d", { alpha: false });
screenCtx.imageSmoothingEnabled = false;

const renderCanvas = document.createElement("canvas");
renderCanvas.width = BASE_WIDTH;
renderCanvas.height = BASE_HEIGHT;
const renderCtx = renderCanvas.getContext("2d", { alpha: false });
renderCtx.imageSmoothingEnabled = false;

function resizeScreenCanvas() {
  const dpr = window.devicePixelRatio || 1;
  // Fill entire window with crisp pixels on high-DPI
  screenCanvas.style.width = window.innerWidth + "px";
  screenCanvas.style.height = window.innerHeight + "px";
  screenCanvas.width = Math.floor(window.innerWidth * dpr);
  screenCanvas.height = Math.floor(window.innerHeight * dpr);
}

window.addEventListener("resize", resizeScreenCanvas);
resizeScreenCanvas();

// ===== Utilities =====
function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

class SeededRandomNumberGenerator {
  constructor(seed) {
    this.state = seed >>> 0;
  }
  nextUInt() {
    // xorshift32
    let x = this.state;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.state = x >>> 0;
    return this.state;
  }
  nextFloat() {
    return this.nextUInt() / 0xffffffff;
  }
  rangeFloat(min, max) {
    return min + (max - min) * this.nextFloat();
  }
  rangeInt(min, max) {
    return Math.floor(this.rangeFloat(min, max + 1));
  }
}

// ===== Palette =====
const PALETTE = {
  backgroundDark: "#0a0f0a",
  backgroundLight: "#0f160f",
  grass1: "#183018",
  grass2: "#204020",
  path: "#1a231a",
  shadow: "#00000055",
  outline: "#040404",
  playerCloak: "#7b3f00",
  playerAccent: "#f0e0c0",
  playerBody: "#c6b089",
  enemyBody: "#4b1d1d",
  enemyWing: "#2a0c0c",
  enemyEye: "#f73535",
  bullet: "#d8d8d8",
  xp: "#3dd14a",
  xpBig: "#6cff69",
  hud: "#e8e6e3",
  blood: "#7a0f1a",
  gold: "#f7c948",
  shield: "#76c7ff",
  knife: "#cdd9e5",
};

// ===== Audio =====
let audioSystem = null;
class AudioSystem {
  constructor() {
    const AC = window.AudioContext || window.webkitAudioContext;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.2;
    this.master.connect(this.ctx.destination);
    this.sfx = this.ctx.createGain();
    this.sfx.gain.value = 0.9;
    this.sfx.connect(this.master);
    this.noiseBuffer = this._createNoiseBuffer();
    this.muted = false;
    this.musicGain = null;
    this.musicOscs = [];
    this.musicOn = true;
  }
  _createNoiseBuffer() {
    const buffer = this.ctx.createBuffer(1, this.ctx.sampleRate * 0.3, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    return buffer;
  }
  toggleMute() {
    this.muted = !this.muted;
    this.master.gain.value = this.muted ? 0 : 0.2;
  }
  playBeep({ freq = 440, type = "square", duration = 0.06, volume = 0.4, decay = 0.02 }) {
    if (!this.ctx || this.ctx.state !== "running") return;
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = freq;
    const gain = this.ctx.createGain();
    gain.gain.value = volume;
    osc.connect(gain).connect(this.sfx);
    const now = this.ctx.currentTime;
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration + decay);
    osc.start(now);
    osc.stop(now + duration + decay + 0.02);
  }
  playNoise({ duration = 0.05, volume = 0.25 }) {
    if (!this.ctx || this.ctx.state !== "running") return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const gain = this.ctx.createGain();
    gain.gain.value = volume;
    src.connect(gain).connect(this.sfx);
    const now = this.ctx.currentTime;
    src.start(now);
    src.stop(now + duration);
  }
  sfxShoot() { this.playBeep({ freq: 900, type: "square", duration: 0.04, volume: 0.25 }); }
  sfxHit() { this.playNoise({ duration: 0.03, volume: 0.18 }); }
  sfxDeath() { this.playBeep({ freq: 180, type: "square", duration: 0.12, volume: 0.3 }); }
  sfxPickup() { this.playBeep({ freq: 700, type: "triangle", duration: 0.05, volume: 0.22 }); }
  sfxHurt() { this.playNoise({ duration: 0.08, volume: 0.28 }); }
  sfxLevelUp() {
    const base = 420;
    this.playBeep({ freq: base, type: "square", duration: 0.05, volume: 0.25 });
    setTimeout(() => this.playBeep({ freq: base * 1.25, type: "square", duration: 0.05, volume: 0.25 }), 60);
    setTimeout(() => this.playBeep({ freq: base * 1.5, type: "square", duration: 0.06, volume: 0.28 }), 120);
  }
  startMusic() {
    if (!this.musicOn) return;
    if (this.musicGain) return;
    this.musicGain = this.ctx.createGain();
    this.musicGain.gain.value = 0.06;
    this.musicGain.connect(this.master);
    const baseFreqs = [110, 146.83, 196]; // A minor-ish
    for (let i = 0; i < baseFreqs.length; i++) {
      const osc = this.ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.value = baseFreqs[i];
      const lfo = this.ctx.createOscillator();
      lfo.type = "sine";
      lfo.frequency.value = 0.05 + i * 0.03;
      const lfoGain = this.ctx.createGain();
      lfoGain.gain.value = 2 + i; // vibrato depth
      lfo.connect(lfoGain).connect(osc.frequency);
      osc.connect(this.musicGain);
      osc.start();
      lfo.start();
      this.musicOscs.push({ osc, lfo });
    }
  }
  stopMusic() {
    if (!this.musicGain) return;
    for (const o of this.musicOscs) {
      try { o.osc.stop(); o.lfo.stop(); } catch (_) {}
    }
    this.musicOscs = [];
    try { this.musicGain.disconnect(); } catch (_) {}
    this.musicGain = null;
  }
  toggleMusic() {
    this.musicOn = !this.musicOn;
    if (this.musicOn) this.startMusic(); else this.stopMusic();
  }
}
function initAudio() {
  if (audioSystem) {
    if (audioSystem.ctx.state === "suspended") audioSystem.ctx.resume().catch(() => {});
    audioSystem.startMusic();
    return;
  }
  try {
    audioSystem = new AudioSystem();
    audioSystem.startMusic();
  } catch (_) {
    // No-op; audio optional
  }
}

// ===== Input =====
class InputController {
  constructor() {
    this.keysDown = new Set();
    this.justPressed = new Set();
    this.blockDefault = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space", " "]);
    window.addEventListener("keydown", (e) => {
      const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      if (!this.keysDown.has(key)) this.justPressed.add(key);
      this.keysDown.add(key);
      if (this.blockDefault.has(e.key)) e.preventDefault();
      // Ensure audio context is started on first input
      initAudio();
      // Quick reset shortcut
      if (key === "r") {
        resetGame();
      }
    });
    window.addEventListener("keyup", (e) => {
      const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      this.keysDown.delete(key);
      if (this.blockDefault.has(e.key)) e.preventDefault();
    });
  }
  beginFrame() {
    this.justPressed.clear();
  }
  isDown(key) {
    return this.keysDown.has(key);
  }
  wasPressed(key) {
    return this.justPressed.has(key);
  }
  getMovementVector() {
    let x = 0;
    let y = 0;
    if (this.isDown("a") || this.isDown("ArrowLeft")) x -= 1;
    if (this.isDown("d") || this.isDown("ArrowRight")) x += 1;
    if (this.isDown("w") || this.isDown("ArrowUp")) y -= 1;
    if (this.isDown("s") || this.isDown("ArrowDown")) y += 1;
    if (x !== 0 || y !== 0) {
      const len = Math.hypot(x, y) || 1;
      x /= len;
      y /= len;
    }
    return { x, y };
  }
}

// ===== Camera =====
class Camera {
  constructor() {
    this.x = 0;
    this.y = 0;
  }
  jumpTo(x, y) {
    this.x = x;
    this.y = y;
  }
  follow(targetX, targetY, dt) {
    this.x = lerp(this.x, targetX, clamp(dt * 8, 0, 1));
    this.y = lerp(this.y, targetY, clamp(dt * 8, 0, 1));
  }
  worldToScreen(x, y) {
    return {
      x: Math.round(x - this.x + BASE_WIDTH / 2),
      y: Math.round(y - this.y + BASE_HEIGHT / 2),
    };
  }
}

// ===== World / Background =====
const TILE_SIZE = 8;
const rng = new SeededRandomNumberGenerator(Date.now());

function hash2D(ix, iy) {
  let x = (ix * 374761393 + iy * 668265263) | 0;
  x = (x ^ (x >>> 13)) | 0;
  x = Math.imul(x, 1274126177);
  return ((x ^ (x >>> 16)) >>> 0) / 0xffffffff;
}

function drawBackground(ctx, camera) {
  const left = Math.floor((camera.x - BASE_WIDTH / 2) / TILE_SIZE) - 1;
  const right = Math.floor((camera.x + BASE_WIDTH / 2) / TILE_SIZE) + 1;
  const top = Math.floor((camera.y - BASE_HEIGHT / 2) / TILE_SIZE) - 1;
  const bottom = Math.floor((camera.y + BASE_HEIGHT / 2) / TILE_SIZE) + 1;

  for (let ty = top; ty <= bottom; ty++) {
    for (let tx = left; tx <= right; tx++) {
      const noise = hash2D(tx, ty);
      const color = noise < 0.5 ? PALETTE.grass1 : PALETTE.grass2;
      const screen = camera.worldToScreen(tx * TILE_SIZE, ty * TILE_SIZE);
      ctx.fillStyle = color;
      ctx.fillRect(screen.x, screen.y, TILE_SIZE, TILE_SIZE);

      // Occasional darker path speckles for variation
      if (noise > 0.82) {
        ctx.fillStyle = PALETTE.path;
        ctx.fillRect(screen.x + (noise * 7) | 0, screen.y + (noise * 5) | 0, 2, 2);
      }
    }
  }
}

// ===== Entity Base =====
class GameEntity {
  constructor(x, y, radius) {
    this.x = x;
    this.y = y;
    this.radius = radius;
    this.isRemoved = false;
  }
}

// ===== Player =====
class Player extends GameEntity {
  constructor(x, y) {
    super(x, y, 5);
    this.moveSpeed = 100;
    this.invulnerabilityTimer = 0;
    this.health = 8;
    this.maxHealth = 8;
    this.kills = 0;
    this.level = 1;
    this.experience = 0;
    this.experienceForNext = 6;
    this.fireCooldown = 0;
    this.lastAimX = 1;
    this.lastAimY = 0;
    // Upgradable stats
    this.projectileCount = 1;
    this.bulletDamage = 2;
    this.fireDelayBase = 0.52;
    this.fireDelayBonus = 0; // reduces delay
    this.fireDelayMin = 0.12;
    this.magnetRange = 80;
    this.auraRadius = 0; // garlic aura radius
    this.auraDamage = 0;
    this.auraTick = 0.2;
    this._auraTimer = 0;
    this.regenPerSec = 0.05;
    this._regenTimer = 0;
    this.coins = 0;
    // New abilities
    this.dashCooldown = 0;
    this.dashDuration = 0;
    this.dashSpeed = 300;
    this.dashInvuln = 0;
    this.orbitKnives = 0; // number of knives
    this.orbitAngle = 0;
    this.shield = 0; // temporary shield charges
  }
  update(dt) {
    const move = input.getMovementVector();
    // Dash handling
    if (this.dashCooldown > 0) this.dashCooldown -= dt;
    if (this.dashInvuln > 0) this.dashInvuln -= dt;
    if (this.dashDuration > 0) {
      const dashFactor = Math.min(1, this.dashDuration / 0.12);
      this.x += move.x * this.dashSpeed * dashFactor * dt;
      this.y += move.y * this.dashSpeed * dashFactor * dt;
      this.dashDuration -= dt;
    } else {
      this.x += move.x * this.moveSpeed * dt;
      this.y += move.y * this.moveSpeed * dt;
    }
    if (move.x !== 0 || move.y !== 0) {
      this.lastAimX = move.x;
      this.lastAimY = move.y;
    }

    if (this.invulnerabilityTimer > 0) this.invulnerabilityTimer -= dt;
    if (this.fireCooldown > 0) this.fireCooldown -= dt;
    // Trigger dash with Space
    if ((input.wasPressed(" ") || input.wasPressed("Space")) && this.dashCooldown <= 0) {
      this.dashDuration = 0.18;
      this.dashCooldown = 1.0;
      this.dashInvuln = 0.2;
      addScreenShake(2);
    }

    if (this.fireCooldown <= 0 && enemies.length > 0) {
      const target = findNearestEnemy(this.x, this.y);
      let dirX = this.lastAimX;
      let dirY = this.lastAimY;
      if (target) {
        const dx = target.x - this.x;
        const dy = target.y - this.y;
        const d = Math.hypot(dx, dy) || 1;
        dirX = dx / d;
        dirY = dy / d;
      }
      const baseAngle = Math.atan2(dirY, dirX);
      const total = this.projectileCount;
      const spread = Math.min(0.6, 0.14 * (total - 1));
      for (let i = 0; i < total; i++) {
        const t = total === 1 ? 0 : (i - (total - 1) / 2) / ((total - 1) / 2);
        const ang = baseAngle + t * spread;
        const dx = Math.cos(ang);
        const dy = Math.sin(ang);
        const b = new Bullet(this.x + dx * (this.radius + 2), this.y + dy * (this.radius + 2), dx, dy, this.bulletDamage);
        if (this._pierceBonus) b.pierce = this._pierceBonus;
        bullets.push(b);
      }
      if (audioSystem) audioSystem.sfxShoot();
      this.fireCooldown = this.getFireInterval();
    }

    // Extra weapons
    if (this._hasBoomerang && rng.nextFloat() < dt * 0.8) {
      const dx = Math.cos(this.orbitAngle);
      const dy = Math.sin(this.orbitAngle);
      boomerangs.push(new Boomerang(this.x, this.y, dx, dy, Math.max(1, this.bulletDamage - 1)));
    }
    if (this._hasRing && rng.nextFloat() < dt * 0.25) {
      rings.push(new RingPulse(this.x, this.y, 4, 1));
    }

    // Passive regen
    if (this.regenPerSec > 0 && this.health < this.maxHealth) {
      this._regenTimer += dt;
      const need = 1 / this.regenPerSec;
      if (this._regenTimer >= need) {
        this._regenTimer -= need;
        this.health = Math.min(this.maxHealth, this.health + 1);
      }
    }

    // Aura damage tick
    if (this.auraRadius > 0) {
      this._auraTimer += dt;
      if (this._auraTimer >= this.auraTick) {
        this._auraTimer = 0;
        let hitAny = false;
        for (const e of enemies) {
          const dx = e.x - this.x;
          const dy = e.y - this.y;
          if (dx * dx + dy * dy <= this.auraRadius * this.auraRadius) {
            e.health -= this.auraDamage;
            particles.push(new Particle(e.x, e.y, PALETTE.blood));
            hitAny = true;
            if (e.health <= 0) {
              e.isRemoved = true;
              this.kills += 1;
              gems.push(new Gem(e.x, e.y, 1));
              maybeDropPickup(e.x, e.y);
              if (audioSystem) audioSystem.sfxDeath();
            }
          }
        }
        if (hitAny && audioSystem) audioSystem.sfxHit();
      }
    }
    // Orbit knives rotation
    if (this.orbitKnives > 0) {
      this.orbitAngle += dt * 2.2;
    }
  }
  takeDamage(dmg) {
    if (this.invulnerabilityTimer > 0 || isGameOver) return;
    if (this.dashInvuln > 0) return;
    if (this.shield > 0) {
      this.shield -= 1;
      addScreenShake(2);
      return;
    }
    this.health -= dmg;
    this.invulnerabilityTimer = 0.7;
    addScreenShake(4);
    if (audioSystem) audioSystem.sfxHurt();
    if (this.health <= 0) {
      this.health = 0;
      isGameOver = true;
      gameOverFlashTimer = 1.0;
    }
  }
  grantExperience(amount) {
    this.experience += amount;
    while (this.experience >= this.experienceForNext) {
      this.experience -= this.experienceForNext;
      this.level += 1;
      this.experienceForNext = Math.floor(this.experienceForNext * 1.35 + 3);
      openLevelUp();
    }
  }
  getFireInterval() {
    const lvBonus = Math.max(0, (this.level - 1) * 0.01);
    return clamp(this.fireDelayBase - this.fireDelayBonus - lvBonus, this.fireDelayMin, 2);
  }
  draw(ctx, camera) {
    const p = camera.worldToScreen(this.x, this.y);
    // Shadow
    ctx.fillStyle = PALETTE.shadow;
    ctx.fillRect(p.x - 4, p.y + 3, 9, 3);

    // Body (cloak + body)
    // Outline
    ctx.fillStyle = PALETTE.outline;
    ctx.fillRect(p.x - 6, p.y - 9, 12, 14);
    // Cloak
    ctx.fillStyle = PALETTE.playerCloak;
    ctx.fillRect(p.x - 5, p.y - 8, 10, 12);
    // Inner body
    ctx.fillStyle = PALETTE.playerBody;
    ctx.fillRect(p.x - 3, p.y - 6, 6, 8);
    // Face highlight
    ctx.fillStyle = PALETTE.playerAccent;
    ctx.fillRect(p.x - 2, p.y - 7, 4, 2);

    // Facing accent (simple hand/weapon)
    ctx.fillStyle = PALETTE.bullet;
    const hx = Math.round(Math.sign(this.lastAimX) * 5);
    const hy = Math.round(Math.sign(this.lastAimY) * 3);
    ctx.fillRect(p.x + hx - 1, p.y + hy - 2, 2, 2);

    // Hurt flash
    if (this.invulnerabilityTimer > 0) {
      ctx.fillStyle = "#ffffff33";
      ctx.fillRect(p.x - 6, p.y - 9, 12, 14);
    }
    // Aura circle
    if (this.auraRadius > 0) {
      ctx.save();
      ctx.globalAlpha = 0.1;
      ctx.fillStyle = "#3dd14a";
      ctx.beginPath();
      ctx.arc(p.x, p.y, this.auraRadius, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    // Shield
    if (this.shield > 0) {
      ctx.save();
      ctx.globalAlpha = 0.35;
      ctx.strokeStyle = PALETTE.shield;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 8, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
    // Orbiting knives
    if (this.orbitKnives > 0) {
      for (let i = 0; i < this.orbitKnives; i++) {
        const ang = this.orbitAngle + (i * Math.PI * 2) / this.orbitKnives;
        const kx = p.x + Math.cos(ang) * 12;
        const ky = p.y + Math.sin(ang) * 12;
        ctx.fillStyle = PALETTE.knife;
        ctx.fillRect(kx - 2, ky - 1, 4, 2);
      }
    }
  }
}

// ===== Enemy =====
class Enemy extends GameEntity {
  constructor(x, y, speed, health, type = null) {
    super(x, y, 5);
    this.speed = speed;
    this.health = health;
    this.type = type || (rng.nextFloat() < 0.6 ? "bat" : "ghoul");
    if (this.type === "boss") this.radius = 8;
    this._dashTimer = 0;
  }
  update(dt) {
    const dx = player.x - this.x;
    const dy = player.y - this.y;
    const dist = Math.hypot(dx, dy) || 1;
    let speed = this.speed;
    if (this.type === "wolf") {
      this._dashTimer -= dt;
      if (this._dashTimer <= 0) {
        this._dashTimer = 1.6 + rng.rangeFloat(-0.3, 0.3);
        addScreenShake(1.5);
        speed *= 2.5;
      }
    }
    const vx = (dx / dist) * speed;
    const vy = (dy / dist) * speed;
    this.x += vx * dt;
    this.y += vy * dt;
  }
  draw(ctx, camera) {
    const p = camera.worldToScreen(this.x, this.y);
    // Shadow
    ctx.fillStyle = PALETTE.shadow;
    ctx.fillRect(p.x - 4, p.y + 4, 8, 2);

    if (this.type === "bat") {
      const flap = Math.sin(elapsedTime * 12 + (this.x + this.y) * 0.05);
      ctx.fillStyle = PALETTE.outline;
      ctx.fillRect(p.x - 8, p.y - 5 + Math.round(flap), 16, 5);
      ctx.fillStyle = PALETTE.enemyWing;
      ctx.fillRect(p.x - 7, p.y - 4 + Math.round(flap), 14, 3);
      ctx.fillStyle = PALETTE.enemyBody;
      ctx.fillRect(p.x - 3, p.y - 4, 6, 6);
      ctx.fillStyle = PALETTE.enemyEye;
      ctx.fillRect(p.x - 2, p.y - 1, 1, 1);
      ctx.fillRect(p.x + 1, p.y - 1, 1, 1);
    } else if (this.type === "ghoul") {
      ctx.fillStyle = PALETTE.outline;
      ctx.fillRect(p.x - 6, p.y - 8, 12, 12);
      ctx.fillStyle = PALETTE.enemyBody;
      ctx.fillRect(p.x - 5, p.y - 7, 10, 10);
      ctx.fillStyle = PALETTE.enemyEye;
      ctx.fillRect(p.x - 2, p.y - 4, 1, 1);
      ctx.fillRect(p.x + 1, p.y - 4, 1, 1);
    } else if (this.type === "ghost") {
      ctx.save();
      ctx.globalAlpha = 0.6 + 0.2 * Math.sin(elapsedTime * 6 + this.x * 0.03);
      ctx.fillStyle = "#8bb3ff";
      ctx.fillRect(p.x - 4, p.y - 6, 8, 9);
      ctx.restore();
    } else if (this.type === "wolf") {
      ctx.fillStyle = PALETTE.outline;
      ctx.fillRect(p.x - 7, p.y - 5, 14, 8);
      ctx.fillStyle = "#5b4b2a";
      ctx.fillRect(p.x - 6, p.y - 4, 12, 6);
      ctx.fillStyle = PALETTE.enemyEye;
      ctx.fillRect(p.x + 3, p.y - 2, 1, 1);
    } else if (this.type === "boss") {
      ctx.fillStyle = PALETTE.outline;
      ctx.fillRect(p.x - 10, p.y - 11, 20, 18);
      ctx.fillStyle = "#6d1230";
      ctx.fillRect(p.x - 9, p.y - 10, 18, 16);
      ctx.fillStyle = PALETTE.enemyEye;
      ctx.fillRect(p.x - 3, p.y - 4, 2, 2);
      ctx.fillRect(p.x + 1, p.y - 4, 2, 2);
    }
  }
}

// ===== Bullet =====
class Bullet extends GameEntity {
  constructor(x, y, dirX, dirY, damage = 1) {
    super(x, y, 2);
    this.dirX = dirX;
    this.dirY = dirY;
    this.speed = 240;
    this.life = 0.9; // seconds
    this.damage = damage;
    this.pierce = 0;
  }
  update(dt) {
    this.x += this.dirX * this.speed * dt;
    this.y += this.dirY * this.speed * dt;
    this.life -= dt;
    if (this.life <= 0) this.isRemoved = true;
  }
  draw(ctx, camera) {
    const p = camera.worldToScreen(this.x, this.y);
    ctx.fillStyle = PALETTE.bullet;
    ctx.fillRect(p.x - 1, p.y - 1, 2, 2);
  }
}

// ===== Boomerang (player weapon) =====
class Boomerang extends GameEntity {
  constructor(x, y, dirX, dirY, damage = 1) {
    super(x, y, 3);
    this.dirX = dirX;
    this.dirY = dirY;
    this.speed = 160;
    this.damage = damage;
    this.time = 0;
    this.maxTime = 0.9;
    this.returning = false;
  }
  update(dt) {
    this.time += dt;
    if (this.time > this.maxTime / 2) this.returning = true;
    const targetX = this.returning ? player.x : this.x + this.dirX * 40;
    const targetY = this.returning ? player.y : this.y + this.dirY * 40;
    const dx = targetX - this.x;
    const dy = targetY - this.y;
    const d = Math.hypot(dx, dy) || 1;
    this.x += (dx / d) * this.speed * dt;
    this.y += (dy / d) * this.speed * dt;
    if (this.returning && Math.hypot(player.x - this.x, player.y - this.y) < player.radius + 4) {
      this.isRemoved = true;
    }
  }
  draw(ctx, camera) {
    const p = camera.worldToScreen(this.x, this.y);
    ctx.fillStyle = PALETTE.knife;
    ctx.fillRect(p.x - 3, p.y - 1, 6, 2);
  }
}

// ===== Ring (AOE pulse) =====
class RingPulse extends GameEntity {
  constructor(x, y, radius, damage) {
    super(x, y, radius);
    this.startRadius = radius;
    this.current = 2;
    this.damage = damage;
    this.life = 0.4;
  }
  update(dt) {
    this.life -= dt;
    this.current += 140 * dt;
    if (this.life <= 0) this.isRemoved = true;
  }
  draw(ctx, camera) {
    const p = camera.worldToScreen(this.x, this.y);
    ctx.save();
    ctx.globalAlpha = 0.2;
    ctx.strokeStyle = PALETTE.shield;
    ctx.beginPath();
    ctx.arc(p.x, p.y, this.current, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
}

// ===== Gem (XP) =====
class Gem extends GameEntity {
  constructor(x, y, amount) {
    super(x, y, 2);
    this.amount = amount;
    this.vx = 0;
    this.vy = 0;
  }
  update(dt) {
    // Soft attraction to player when within range
    const dx = player.x - this.x;
    const dy = player.y - this.y;
    const d = Math.hypot(dx, dy);
    const attractRange = Math.max(player.magnetRange, globalMagnetTimer > 0 ? 999 : 0);
    if (d < attractRange) {
      const ax = (dx / (d || 1)) * 120;
      const ay = (dy / (d || 1)) * 120;
      this.vx += ax * dt;
      this.vy += ay * dt;
    }
    // Drag
    this.vx *= 0.92;
    this.vy *= 0.92;
    this.x += this.vx * dt;
    this.y += this.vy * dt;
  }
  draw(ctx, camera) {
    const p = camera.worldToScreen(this.x, this.y);
    // Outline
    ctx.fillStyle = PALETTE.outline;
    ctx.fillRect(p.x - 3, p.y - 3, 6, 6);
    // Gem body
    ctx.fillStyle = this.amount >= 3 ? PALETTE.xpBig : PALETTE.xp;
    ctx.fillRect(p.x - 2, p.y - 2, 4, 4);
    // Shine
    ctx.fillStyle = "#ffffff88";
    ctx.fillRect(p.x - 1, p.y - 2, 2, 1);
  }
}

// ===== Particles (blood) =====
class Particle extends GameEntity {
  constructor(x, y, color) {
    super(x, y, 1);
    const angle = rng.rangeFloat(0, Math.PI * 2);
    const speed = rng.rangeFloat(20, 80);
    this.vx = Math.cos(angle) * speed;
    this.vy = Math.sin(angle) * speed;
    this.color = color;
    this.life = rng.rangeFloat(0.2, 0.6);
  }
  update(dt) {
    this.life -= dt;
    if (this.life <= 0) this.isRemoved = true;
    this.vy += 40 * dt; // tiny gravity
    this.vx *= 0.98;
    this.vy *= 0.98;
    this.x += this.vx * dt;
    this.y += this.vy * dt;
  }
  draw(ctx, camera) {
    if (this.life <= 0) return;
    const p = camera.worldToScreen(this.x, this.y);
    ctx.fillStyle = this.color;
    ctx.fillRect(p.x, p.y, 1, 1);
  }
}

// Floating damage text
class FloatingText extends GameEntity {
  constructor(x, y, text, color = "#fff") {
    super(x, y, 0);
    this.text = text;
    this.color = color;
    this.life = 0.7;
    this.vy = -20;
  }
  update(dt) {
    this.life -= dt;
    if (this.life <= 0) this.isRemoved = true;
    this.y += this.vy * dt;
  }
  draw(ctx, camera) {
    if (this.life <= 0) return;
    const p = camera.worldToScreen(this.x, this.y);
    ctx.fillStyle = this.color;
    ctx.font = "6px monospace";
    ctx.textBaseline = "bottom";
    ctx.fillText(this.text, p.x, p.y);
  }
}

// Pickups
class Pickup extends GameEntity {
  constructor(x, y, kind) {
    super(x, y, 3);
    this.kind = kind; // 'heart' | 'magnet'
    this.bob = Math.random() * Math.PI * 2;
  }
  update(dt) {
    this.bob += dt * 4;
  }
  draw(ctx, camera) {
    const p = camera.worldToScreen(this.x, this.y + Math.sin(this.bob) * 1);
    if (this.kind === "heart") {
      ctx.fillStyle = "#e23d3d";
      ctx.fillRect(p.x - 2, p.y - 1, 4, 2);
      ctx.fillRect(p.x - 1, p.y - 2, 2, 4);
    } else if (this.kind === "magnet") {
      ctx.fillStyle = "#5ec3ff";
      ctx.fillRect(p.x - 2, p.y - 2, 4, 4);
    }
  }
}

// ===== Game State =====
const input = new InputController();
const camera = new Camera();
let player;
let enemies = [];
let bullets = [];
let gems = [];
let particles = [];
let floaters = [];
let pickups = [];
let enemyBullets = [];
let boomerangs = [];
let rings = [];
let elapsedTime = 0;
let spawnTimer = 0;
let isGameOver = false;
let gameOverFlashTimer = 0;
let levelUpOpen = false;
let levelUpChoices = [];
let globalMagnetTimer = 0;
let screenShake = 0;
let didRecordGameOver = false;
let isPaused = false;
const settings = { vignette: true, dayNight: true, shake: true };
let bestKills = Number(localStorage.getItem("bestKills") || 0);
let bestTime = Number(localStorage.getItem("bestTime") || 0);
let spawnDelayMultiplier = 2.0; // Higher = slower spawns

function addScreenShake(amount) {
  if (!settings.shake) return;
  screenShake = Math.min(8, screenShake + amount);
}

function findNearestEnemy(x, y) {
  let best = null;
  let bestD2 = Infinity;
  for (const e of enemies) {
    const dx = e.x - x;
    const dy = e.y - y;
    const d2 = dx * dx + dy * dy;
    if (d2 < bestD2) {
      bestD2 = d2;
      best = e;
    }
  }
  return best;
}

function spawnBullet(x, y, dirX, dirY, damage = 1) {
  bullets.push(new Bullet(x, y, dirX, dirY, damage));
}

function spawnEnemyAtEdge() {
  // Spawn just outside the screen edge
  const side = rng.rangeInt(0, 3); // 0=top,1=right,2=bottom,3=left
  const margin = 24;
  let ex = camera.x;
  let ey = camera.y;
  if (side === 0) {
    ex += rng.rangeFloat(-BASE_WIDTH / 2, BASE_WIDTH / 2);
    ey -= BASE_HEIGHT / 2 + margin;
  } else if (side === 1) {
    ex += BASE_WIDTH / 2 + margin;
    ey += rng.rangeFloat(-BASE_HEIGHT / 2, BASE_HEIGHT / 2);
  } else if (side === 2) {
    ex += rng.rangeFloat(-BASE_WIDTH / 2, BASE_WIDTH / 2);
    ey += BASE_HEIGHT / 2 + margin;
  } else {
    ex -= BASE_WIDTH / 2 + margin;
    ey += rng.rangeFloat(-BASE_HEIGHT / 2, BASE_HEIGHT / 2);
  }

  // Scale difficulty with time and vary types
  const t = elapsedTime;
  const type = chooseEnemyType(t);
  let speed = 28 + Math.min(45, t * 0.6) + rng.rangeFloat(-5, 5);
  let hp = 2 + Math.floor(t / 40);
  if (type === "wolf") { speed += 30; hp += 1; }
  if (type === "ghost") { speed -= 10; hp += 1; }
  if (type === "boss") { speed = 28; hp = 24 + Math.floor(t / 15); }
  enemies.push(new Enemy(ex, ey, speed, hp, type));
}

function chooseEnemyType(t) {
  if (t > 60 && rng.nextFloat() < 0.02) return "boss";
  const r = rng.nextFloat();
  if (t < 20) return r < 0.6 ? "bat" : "ghoul";
  if (t < 40) return r < 0.45 ? "bat" : r < 0.8 ? "ghoul" : "ghost";
  return r < 0.35 ? "bat" : r < 0.7 ? "ghoul" : r < 0.9 ? "wolf" : "ghost";
}

function maybeDropPickup(x, y) {
  const roll = rng.nextFloat();
  if (roll < 0.05) pickups.push(new Pickup(x, y, "heart"));
  else if (roll < 0.08) pickups.push(new Pickup(x, y, "magnet"));
}

function resetGame() {
  player = new Player(0, 0);
  camera.jumpTo(player.x, player.y);
  enemies = [];
  bullets = [];
  gems = [];
  particles = [];
  floaters = [];
  pickups = [];
  elapsedTime = 0;
  spawnTimer = 0;
  isGameOver = false;
  gameOverFlashTimer = 0;
  levelUpOpen = false;
  levelUpChoices = [];
  globalMagnetTimer = 0;
  screenShake = 0;
}

resetGame();

// ===== HUD =====
function drawHud(ctx) {
  // Health (hearts)
  const heartSize = 6;
  for (let i = 0; i < player.maxHealth; i++) {
    ctx.fillStyle = i < player.health ? "#e23d3d" : "#4a2323";
    ctx.fillRect(4 + i * (heartSize + 2), 4, heartSize, heartSize);
  }
  // Level + XP bar
  const barX = 4;
  const barY = BASE_HEIGHT - 10;
  const barWidth = BASE_WIDTH - 8;
  const barHeight = 6;
  ctx.fillStyle = "#111";
  ctx.fillRect(barX, barY, barWidth, barHeight);
  const xpRatio = clamp(player.experience / player.experienceForNext, 0, 1);
  ctx.fillStyle = PALETTE.xp;
  ctx.fillRect(barX + 1, barY + 1, Math.floor((barWidth - 2) * xpRatio), barHeight - 2);

  ctx.fillStyle = PALETTE.hud;
  ctx.font = "8px monospace";
  ctx.textBaseline = "top";
  ctx.fillText(`Lvl ${player.level}`, barX, barY - 8);
  ctx.fillText(`Kills ${player.kills}`, BASE_WIDTH - 60, 4);

  // Time
  const minutes = Math.floor(elapsedTime / 60);
  const seconds = Math.floor(elapsedTime % 60).toString().padStart(2, "0");
  ctx.fillText(`${minutes}:${seconds}`, BASE_WIDTH / 2 - 12, 4);
}

// ===== Level Up Menu =====
const UPGRADE_POOL = [
  { id: "fire_rate", label: "Fire Rate Up", apply: (p) => { p.fireDelayBonus += 0.05; } },
  { id: "projectile", label: "+1 Projectile", apply: (p) => { p.projectileCount += 1; } },
  { id: "damage", label: "+1 Damage", apply: (p) => { p.bulletDamage += 1; } },
  { id: "pierce", label: "+1 Pierce", apply: (p) => { p._pierceBonus = (p._pierceBonus||0)+1; } },
  { id: "dash", label: "Dash", apply: (p) => { p.dashCooldown = Math.max(0.8, p.dashCooldown || 0.9); p.dashSpeed = Math.min(380, (p.dashSpeed || 300) + 20); } },
  { id: "orbit", label: "+1 Orbit Knife", apply: (p) => { p.orbitKnives = Math.min(6, (p.orbitKnives || 0) + 1); } },
  { id: "shield", label: "+1 Shield", apply: (p) => { p.shield = Math.min(3, (p.shield || 0) + 1); } },
  { id: "boomerang", label: "+Boomerang", apply: (p) => { p._hasBoomerang = true; } },
  { id: "ring", label: "Ring Pulse", apply: (p) => { p._hasRing = true; } },
  { id: "speed", label: "+8% Move Speed", apply: (p) => { p.moveSpeed = Math.round(p.moveSpeed * 1.08); } },
  { id: "magnet", label: "+20% Magnet", apply: (p) => { p.magnetRange = Math.round(p.magnetRange * 1.2); } },
  { id: "max_hp", label: "+1 Max HP & Heal", apply: (p) => { p.maxHealth += 1; p.health = Math.min(p.maxHealth, p.health + 1); } },
  { id: "aura", label: "Garlic Aura", apply: (p) => {
      // First pick grants a big radius, further picks add size and damage
      p.auraRadius = p.auraRadius > 0 ? Math.min(72, p.auraRadius + 12) : 28;
      p.auraDamage = Math.max(1, (p.auraDamage || 0) + 1);
    } },
  { id: "regen", label: "+0.2/s Regen", apply: (p) => { p.regenPerSec = Math.round((p.regenPerSec + 0.2) * 10) / 10; } },
];

function openLevelUp() {
  levelUpOpen = true;
  levelUpChoices = rollUpgradeChoices(3);
  if (audioSystem) audioSystem.sfxLevelUp();
}

function rollUpgradeChoices(n) {
  const choices = [];
  const pool = [...UPGRADE_POOL];
  for (let i = 0; i < n && pool.length > 0; i++) {
    const idx = rng.rangeInt(0, pool.length - 1);
    choices.push(pool.splice(idx, 1)[0]);
  }
  return choices;
}

function applyUpgrade(upg) {
  upg.apply(player);
  levelUpOpen = false;
}

function drawLevelUpMenu(ctx) {
  ctx.fillStyle = "#000000cc";
  ctx.fillRect(0, 0, BASE_WIDTH, BASE_HEIGHT);
  ctx.fillStyle = PALETTE.hud;
  ctx.font = "10px monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  ctx.fillText("LEVEL UP!", BASE_WIDTH / 2, 18);
  ctx.font = "8px monospace";
  for (let i = 0; i < levelUpChoices.length; i++) {
    const x = BASE_WIDTH / 2;
    const y = 48 + i * 24;
    ctx.fillStyle = "#223";
    ctx.fillRect(40, y - 8, BASE_WIDTH - 80, 18);
    ctx.fillStyle = PALETTE.hud;
    ctx.fillText(`${i + 1}. ${levelUpChoices[i].label}`, x, y);
  }
  ctx.font = "6px monospace";
  ctx.fillText("Press 1-3 to choose", BASE_WIDTH / 2, BASE_HEIGHT - 24);
}
// ===== Game Loop =====
let lastTime = performance.now();
function gameLoop(now) {
  const dt = Math.min(0.033, (now - lastTime) / 1000);
  lastTime = now;

  update(dt);
  render();
  requestAnimationFrame(gameLoop);
}

function update(dt) {
  const doingGameplay = !isGameOver && !levelUpOpen && !isPaused;
  if (doingGameplay) elapsedTime += dt;

  // Camera follows
  camera.follow(player.x, player.y, dt);

  // Spawning logic (more frequent over time)
  if (doingGameplay) spawnTimer -= dt;
  const spawnInterval = clamp((1.8 - elapsedTime * 0.005) * spawnDelayMultiplier, 0.6, 4.0);
  if (spawnTimer <= 0 && doingGameplay) {
    const count = 1 + (elapsedTime > 120 ? 1 : 0) + (elapsedTime > 240 ? 1 : 0);
    for (let i = 0; i < count; i++) spawnEnemyAtEdge();
    spawnTimer = spawnInterval;
  }

  // Global magnet decay and shake decay
  if (globalMagnetTimer > 0) globalMagnetTimer = Math.max(0, globalMagnetTimer - dt);
  if (screenShake > 0) screenShake = Math.max(0, screenShake - dt * 6);

  // Update entities
  if (doingGameplay) player.update(dt);
  if (!levelUpOpen && !isPaused) {
    for (const e of enemies) e.update(dt);
    for (const b of bullets) b.update(dt);
    for (const br of boomerangs) br.update(dt);
    for (const g of gems) g.update(dt);
    for (const p of particles) p.update(dt);
    for (const f of floaters) f.update(dt);
    for (const pk of pickups) pk.update(dt);
    for (const r of rings) r.update(dt);
  }

  // Bullet -> Enemy collisions
  if (!levelUpOpen && !isPaused) for (const b of bullets) {
    if (b.isRemoved) continue;
    for (const e of enemies) {
      if (e.isRemoved) continue;
      const dx = e.x - b.x;
      const dy = e.y - b.y;
      const rr = e.radius + b.radius;
      if (dx * dx + dy * dy <= rr * rr) {
        e.health -= b.damage;
        particles.push(new Particle(e.x, e.y, PALETTE.blood));
        floaters.push(new FloatingText(e.x, e.y - 6, `${b.damage}`, "#ffd4a7"));
        if (audioSystem) audioSystem.sfxHit();
        if (e.health <= 0) {
          e.isRemoved = true;
          player.kills += 1;
          // drop gem
          gems.push(new Gem(e.x, e.y, 1));
          maybeDropPickup(e.x, e.y);
          if (audioSystem) audioSystem.sfxDeath();
        }
        if (b.pierce > 0) {
          b.pierce -= 1;
        } else {
          b.isRemoved = true;
          break;
        }
      }
    }
  }

  // Boomerang collisions
  if (!levelUpOpen && !isPaused) for (const br of boomerangs) {
    for (const e of enemies) {
      if (e.isRemoved) continue;
      const dx = e.x - br.x;
      const dy = e.y - br.y;
      const rr = e.radius + 3;
      if (dx * dx + dy * dy <= rr * rr) {
        e.health -= br.damage;
        particles.push(new Particle(e.x, e.y, PALETTE.blood));
        if (e.health <= 0) {
          e.isRemoved = true;
          player.kills += 1;
          gems.push(new Gem(e.x, e.y, 1));
          maybeDropPickup(e.x, e.y);
          if (audioSystem) audioSystem.sfxDeath();
        }
      }
    }
  }

  // Ring pulse collisions (AOE)
  if (!levelUpOpen && !isPaused) for (const r of rings) {
    for (const e of enemies) {
      if (e.isRemoved) continue;
      const dx = e.x - r.x;
      const dy = e.y - r.y;
      const rr = e.radius + r.current;
      if (dx * dx + dy * dy <= rr * rr) {
        e.health -= r.damage;
        if (e.health <= 0) {
          e.isRemoved = true;
          player.kills += 1;
          gems.push(new Gem(e.x, e.y, 1));
          maybeDropPickup(e.x, e.y);
        }
      }
    }
  }

  // Enemy -> Player collisions
  if (!isGameOver && !levelUpOpen && !isPaused) {
    for (const e of enemies) {
      if (e.isRemoved) continue;
      const dx = e.x - player.x;
      const dy = e.y - player.y;
      const rr = e.radius + player.radius;
      if (dx * dx + dy * dy <= rr * rr) {
        player.takeDamage(1);
        // small knockback
        const d = Math.hypot(dx, dy) || 1;
        e.x += (dx / d) * 6;
        e.y += (dy / d) * 6;
      }
    }
  }

  // Player collects gems
  if (!levelUpOpen && !isPaused) for (const g of gems) {
    const dx = g.x - player.x;
    const dy = g.y - player.y;
    const rr = g.radius + player.radius + 1;
    if (dx * dx + dy * dy <= rr * rr) {
      g.isRemoved = true;
      player.grantExperience(g.amount);
      if (audioSystem) audioSystem.sfxPickup();
    }
  }

  // Player collects pickups
  if (!levelUpOpen && !isPaused) for (const pk of pickups) {
    const dx = pk.x - player.x;
    const dy = pk.y - player.y;
    const rr = pk.radius + player.radius + 1;
    if (dx * dx + dy * dy <= rr * rr) {
      pk.isRemoved = true;
      if (pk.kind === "heart") {
        player.health = Math.min(player.maxHealth, player.health + 1);
      } else if (pk.kind === "magnet") {
        globalMagnetTimer = 3.5;
      }
      if (audioSystem) audioSystem.sfxPickup();
    }
  }

  // Cleanup
  if (!levelUpOpen && !isPaused) {
    enemies = enemies.filter((e) => !e.isRemoved);
    bullets = bullets.filter((b) => !b.isRemoved);
    boomerangs = boomerangs.filter((br) => !br.isRemoved);
    gems = gems.filter((g) => !g.isRemoved);
    particles = particles.filter((p) => !p.isRemoved);
    floaters = floaters.filter((f) => !f.isRemoved);
    pickups = pickups.filter((p) => !p.isRemoved);
    rings = rings.filter((r) => !r.isRemoved);
  }

  // Game over flash timer
  if (gameOverFlashTimer > 0) gameOverFlashTimer -= dt;

  // Level-up input
  if (levelUpOpen) {
    if (input.wasPressed("1") && levelUpChoices[0]) applyUpgrade(levelUpChoices[0]);
    if (input.wasPressed("2") && levelUpChoices[1]) applyUpgrade(levelUpChoices[1]);
    if (input.wasPressed("3") && levelUpChoices[2]) applyUpgrade(levelUpChoices[2]);
  }

  // Toggle mute
  if (input.wasPressed("m")) {
    initAudio();
    if (audioSystem) audioSystem.toggleMute();
  }

  // Toggle pause (P)
  if (input.wasPressed("p")) {
    isPaused = !isPaused;
  }

  // Toggle visual options
  if (input.wasPressed("v")) settings.vignette = !settings.vignette;
  if (input.wasPressed("n")) settings.dayNight = !settings.dayNight;
  if (input.wasPressed("k")) settings.shake = !settings.shake;

  // End of frame: clear edge presses
  input.beginFrame();
}

function render() {
  // Background
  drawBackground(renderCtx, camera);

  // Entities
  for (const g of gems) g.draw(renderCtx, camera);
  for (const p of particles) p.draw(renderCtx, camera);
  for (const e of enemies) e.draw(renderCtx, camera);
  for (const b of bullets) b.draw(renderCtx, camera);
  for (const br of boomerangs) br.draw(renderCtx, camera);
  player.draw(renderCtx, camera);
  for (const f of floaters) f.draw(renderCtx, camera);
  for (const pk of pickups) pk.draw(renderCtx, camera);
  for (const r of rings) r.draw(renderCtx, camera);

  // HUD
  drawHud(renderCtx);

  // Day-night tint
  if (settings.dayNight) {
    const dayPhase = (elapsedTime % 120) / 120;
    const night = Math.sin(dayPhase * Math.PI * 2) * 0.5 + 0.5;
    renderCtx.fillStyle = `rgba(20,40,80,${(night * 0.12).toFixed(3)})`;
    renderCtx.fillRect(0, 0, BASE_WIDTH, BASE_HEIGHT);
  }

  // Vignette
  if (settings.vignette) {
    const grad = renderCtx.createRadialGradient(
      BASE_WIDTH / 2,
      BASE_HEIGHT / 2,
      40,
      BASE_WIDTH / 2,
      BASE_HEIGHT / 2,
      140
    );
    grad.addColorStop(0, "rgba(0,0,0,0)");
    grad.addColorStop(1, "rgba(0,0,0,0.25)");
    renderCtx.fillStyle = grad;
    renderCtx.fillRect(0, 0, BASE_WIDTH, BASE_HEIGHT);
  }

  // Game Over overlay
  if (isGameOver) {
    renderCtx.fillStyle = "#00000088";
    renderCtx.fillRect(0, 0, BASE_WIDTH, BASE_HEIGHT);
    renderCtx.fillStyle = PALETTE.hud;
    renderCtx.font = "12px monospace";
    renderCtx.textAlign = "center";
    renderCtx.textBaseline = "middle";
    renderCtx.fillText("GAME OVER", BASE_WIDTH / 2, BASE_HEIGHT / 2 - 12);
    renderCtx.font = "8px monospace";
    renderCtx.fillText("Press R to restart", BASE_WIDTH / 2, BASE_HEIGHT / 2 + 4);
  }

  // Controls hint (fade away)
  const hintAlpha = clamp(1.2 - elapsedTime * 0.2, 0, 1);
  if (hintAlpha > 0 && !isGameOver) {
    renderCtx.fillStyle = `rgba(255,255,255,${(hintAlpha * 0.8).toFixed(3)})`;
    renderCtx.font = "6px monospace";
    renderCtx.textAlign = "left";
    renderCtx.textBaseline = "top";
    renderCtx.fillText("WASD / Arrows to move", 6, BASE_HEIGHT - 32);
    renderCtx.fillText("Auto-attack the horde", 6, BASE_HEIGHT - 24);
    renderCtx.fillText("Collect gems to level up", 6, BASE_HEIGHT - 16);
    renderCtx.fillText("M to mute", 6, BASE_HEIGHT - 8);
  }

  // Level-up overlay
  if (levelUpOpen) {
    drawLevelUpMenu(renderCtx);
  }

  // Screen blit (no smoothing)
  screenCtx.imageSmoothingEnabled = false;
  screenCtx.clearRect(0, 0, screenCanvas.width, screenCanvas.height);
  const shakeX = screenShake > 0 ? Math.round(rng.rangeFloat(-screenShake, screenShake)) : 0;
  const shakeY = screenShake > 0 ? Math.round(rng.rangeFloat(-screenShake, screenShake)) : 0;
  screenCtx.drawImage(
    renderCanvas,
    0,
    0,
    BASE_WIDTH,
    BASE_HEIGHT,
    shakeX,
    shakeY,
    screenCanvas.width,
    screenCanvas.height
  );
}

requestAnimationFrame(gameLoop);


