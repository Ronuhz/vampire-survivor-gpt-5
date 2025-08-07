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
  const scale = Math.max(
    1,
    Math.floor(
      Math.min(window.innerWidth / BASE_WIDTH, window.innerHeight / BASE_HEIGHT)
    )
  );
  const width = BASE_WIDTH * scale;
  const height = BASE_HEIGHT * scale;

  screenCanvas.width = width;
  screenCanvas.height = height;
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
  playerCloak: "#7b3f00",
  playerAccent: "#f0e0c0",
  playerBody: "#c6b089",
  enemyBody: "#4b1d1d",
  enemyWing: "#2a0c0c",
  enemyEye: "#f73535",
  bullet: "#d8d8d8",
  xp: "#3dd14a",
  hud: "#e8e6e3",
  blood: "#7a0f1a",
  gold: "#f7c948",
};

// ===== Input =====
class InputController {
  constructor() {
    this.keysDown = new Set();
    this.blockDefault = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"]);
    window.addEventListener("keydown", (e) => {
      const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      this.keysDown.add(key);
      if (this.blockDefault.has(e.key)) e.preventDefault();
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
  isDown(key) {
    return this.keysDown.has(key);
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
    this.moveSpeed = 85;
    this.invulnerabilityTimer = 0;
    this.health = 6;
    this.maxHealth = 6;
    this.kills = 0;
    this.level = 1;
    this.experience = 0;
    this.experienceForNext = 6;
    this.fireCooldown = 0;
    this.lastAimX = 1;
    this.lastAimY = 0;
  }
  update(dt) {
    const move = input.getMovementVector();
    this.x += move.x * this.moveSpeed * dt;
    this.y += move.y * this.moveSpeed * dt;
    if (move.x !== 0 || move.y !== 0) {
      this.lastAimX = move.x;
      this.lastAimY = move.y;
    }

    if (this.invulnerabilityTimer > 0) this.invulnerabilityTimer -= dt;
    if (this.fireCooldown > 0) this.fireCooldown -= dt;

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
      spawnBullet(this.x + dirX * (this.radius + 2), this.y + dirY * (this.radius + 2), dirX, dirY);
      const baseDelay = 0.52;
      const haste = Math.max(0.18, baseDelay - (this.level - 1) * 0.02);
      this.fireCooldown = haste;
    }
  }
  takeDamage(dmg) {
    if (this.invulnerabilityTimer > 0 || isGameOver) return;
    this.health -= dmg;
    this.invulnerabilityTimer = 0.7;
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
      // Simple level-up benefits
      this.moveSpeed += 2.5;
    }
  }
  draw(ctx, camera) {
    const p = camera.worldToScreen(this.x, this.y);
    // Shadow
    ctx.fillStyle = PALETTE.shadow;
    ctx.fillRect(p.x - 4, p.y + 3, 9, 3);

    // Body (cloak + body)
    ctx.fillStyle = PALETTE.playerCloak; // cloak
    ctx.fillRect(p.x - 5, p.y - 8, 10, 12);
    ctx.fillStyle = PALETTE.playerBody; // inner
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
  }
}

// ===== Enemy =====
class Enemy extends GameEntity {
  constructor(x, y, speed, health) {
    super(x, y, 5);
    this.speed = speed;
    this.health = health;
    this.type = rng.nextFloat() < 0.6 ? "bat" : "ghoul";
  }
  update(dt) {
    const dx = player.x - this.x;
    const dy = player.y - this.y;
    const dist = Math.hypot(dx, dy) || 1;
    const vx = (dx / dist) * this.speed;
    const vy = (dy / dist) * this.speed;
    this.x += vx * dt;
    this.y += vy * dt;
  }
  draw(ctx, camera) {
    const p = camera.worldToScreen(this.x, this.y);
    // Shadow
    ctx.fillStyle = PALETTE.shadow;
    ctx.fillRect(p.x - 4, p.y + 4, 8, 2);

    if (this.type === "bat") {
      ctx.fillStyle = PALETTE.enemyWing;
      ctx.fillRect(p.x - 7, p.y - 3, 14, 3); // wings
      ctx.fillStyle = PALETTE.enemyBody;
      ctx.fillRect(p.x - 3, p.y - 4, 6, 6); // body
      ctx.fillStyle = PALETTE.enemyEye;
      ctx.fillRect(p.x - 2, p.y - 1, 1, 1);
      ctx.fillRect(p.x + 1, p.y - 1, 1, 1);
    } else {
      // ghoul
      ctx.fillStyle = PALETTE.enemyBody;
      ctx.fillRect(p.x - 5, p.y - 7, 10, 10); // torso
      ctx.fillStyle = PALETTE.enemyEye;
      ctx.fillRect(p.x - 2, p.y - 4, 1, 1);
      ctx.fillRect(p.x + 1, p.y - 4, 1, 1);
    }
  }
}

// ===== Bullet =====
class Bullet extends GameEntity {
  constructor(x, y, dirX, dirY) {
    super(x, y, 2);
    this.dirX = dirX;
    this.dirY = dirY;
    this.speed = 240;
    this.life = 0.9; // seconds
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
    if (d < 60) {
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
    ctx.fillStyle = PALETTE.gold;
    ctx.fillRect(p.x - 2, p.y - 1, 4, 2);
    ctx.fillStyle = PALETTE.xp;
    ctx.fillRect(p.x - 1, p.y - 2, 2, 4);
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

// ===== Game State =====
const input = new InputController();
const camera = new Camera();
let player;
let enemies = [];
let bullets = [];
let gems = [];
let particles = [];
let elapsedTime = 0;
let spawnTimer = 0;
let isGameOver = false;
let gameOverFlashTimer = 0;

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

function spawnBullet(x, y, dirX, dirY) {
  bullets.push(new Bullet(x, y, dirX, dirY));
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

  // Scale difficulty with time
  const t = elapsedTime;
  const speed = 35 + Math.min(55, t * 0.8) + rng.rangeFloat(-5, 5);
  const hp = 2 + Math.floor(t / 30);
  enemies.push(new Enemy(ex, ey, speed, hp));
}

function resetGame() {
  player = new Player(0, 0);
  camera.jumpTo(player.x, player.y);
  enemies = [];
  bullets = [];
  gems = [];
  particles = [];
  elapsedTime = 0;
  spawnTimer = 0;
  isGameOver = false;
  gameOverFlashTimer = 0;
}

resetGame();

// ===== HUD =====
function drawHud(ctx) {
  // Health (hearts)
  const heartSize = 4;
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
  ctx.font = "6px monospace";
  ctx.textBaseline = "top";
  ctx.fillText(`Lvl ${player.level}`, barX, barY - 8);
  ctx.fillText(`Kills ${player.kills}`, BASE_WIDTH - 60, 4);

  // Time
  const minutes = Math.floor(elapsedTime / 60);
  const seconds = Math.floor(elapsedTime % 60).toString().padStart(2, "0");
  ctx.fillText(`${minutes}:${seconds}`, BASE_WIDTH / 2 - 12, 4);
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
  if (!isGameOver) elapsedTime += dt;

  // Camera follows
  camera.follow(player.x, player.y, dt);

  // Spawning logic (more frequent over time)
  spawnTimer -= dt;
  const spawnInterval = clamp(1.2 - elapsedTime * 0.01, 0.18, 1.2);
  if (spawnTimer <= 0 && !isGameOver) {
    spawnEnemyAtEdge();
    spawnTimer = spawnInterval;
  }

  // Update entities
  if (!isGameOver) player.update(dt);
  for (const e of enemies) e.update(dt);
  for (const b of bullets) b.update(dt);
  for (const g of gems) g.update(dt);
  for (const p of particles) p.update(dt);

  // Bullet -> Enemy collisions
  for (const b of bullets) {
    if (b.isRemoved) continue;
    for (const e of enemies) {
      if (e.isRemoved) continue;
      const dx = e.x - b.x;
      const dy = e.y - b.y;
      const rr = e.radius + b.radius;
      if (dx * dx + dy * dy <= rr * rr) {
        b.isRemoved = true;
        e.health -= 1;
        particles.push(new Particle(e.x, e.y, PALETTE.blood));
        if (e.health <= 0) {
          e.isRemoved = true;
          player.kills += 1;
          // drop gem
          gems.push(new Gem(e.x, e.y, 1));
        }
        break;
      }
    }
  }

  // Enemy -> Player collisions
  if (!isGameOver) {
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
  for (const g of gems) {
    const dx = g.x - player.x;
    const dy = g.y - player.y;
    const rr = g.radius + player.radius + 1;
    if (dx * dx + dy * dy <= rr * rr) {
      g.isRemoved = true;
      player.grantExperience(g.amount);
    }
  }

  // Cleanup
  enemies = enemies.filter((e) => !e.isRemoved);
  bullets = bullets.filter((b) => !b.isRemoved);
  gems = gems.filter((g) => !g.isRemoved);
  particles = particles.filter((p) => !p.isRemoved);

  // Game over flash timer
  if (gameOverFlashTimer > 0) gameOverFlashTimer -= dt;
}

function render() {
  // Background
  drawBackground(renderCtx, camera);

  // Entities
  for (const g of gems) g.draw(renderCtx, camera);
  for (const p of particles) p.draw(renderCtx, camera);
  for (const e of enemies) e.draw(renderCtx, camera);
  for (const b of bullets) b.draw(renderCtx, camera);
  player.draw(renderCtx, camera);

  // HUD
  drawHud(renderCtx);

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
  }

  // Screen blit (no smoothing)
  screenCtx.imageSmoothingEnabled = false;
  screenCtx.clearRect(0, 0, screenCanvas.width, screenCanvas.height);
  screenCtx.drawImage(
    renderCanvas,
    0,
    0,
    BASE_WIDTH,
    BASE_HEIGHT,
    0,
    0,
    screenCanvas.width,
    screenCanvas.height
  );
}

requestAnimationFrame(gameLoop);


