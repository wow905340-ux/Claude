/**
 * Renderer v1 — Абстрактный рендер-бэкенд
 *
 * Архитектура:
 *   - RendererBackend — базовый интерфейс (Canvas2D, WebGL, Three.js...)
 *   - RenderQueue     — батчинг draw-calls с сортировкой по слоям и depth
 *   - Camera2D        — матрица view/projection, zoom, shake, follow
 *   - Camera3D        — PerspectiveCamera для 3D-бэкендов
 *   - RenderPipeline  — управляет бэкендом, очередью и камерой
 *   - PostFX          — набор пост-эффектов (bloom, shake, flash, scanlines)
 *
 * Замена бэкенда в моде:
 *   import { ThreeJsBackend } from './backends/three.js';
 *   game.renderer.setBackend(new ThreeJsBackend(canvas));
 *
 * Draw API (не зависит от бэкенда):
 *   game.renderer.draw.rect(x, y, w, h, { fill, stroke, layer })
 *   game.renderer.draw.sprite(name, x, y, { w, h, angle, alpha, layer })
 *   game.renderer.draw.text(text, x, y, { font, fill, align, layer })
 *   game.renderer.draw.circle(x, y, r, { fill, stroke })
 *   game.renderer.draw.mesh3d(geometry, material, matrix)  // 3D only
 */

// ─── RenderCommand types ──────────────────────────────────────────────────────
export const CMD = {
  RECT:      0,
  CIRCLE:    1,
  LINE:      2,
  SPRITE:    3,
  TEXT:      4,
  CUSTOM:    5,
  MESH3D:    6,
  PARTICLES: 7,
};

// ─── RenderQueue — батчинг + сортировка ──────────────────────────────────────
export class RenderQueue {
  constructor() {
    this._commands = [];
    this._sorted   = false;
  }

  push(cmd) {
    cmd.layer = cmd.layer ?? 0;
    cmd.depth = cmd.depth ?? 0;
    this._commands.push(cmd);
    this._sorted = false;
    return this;
  }

  sort() {
    if (this._sorted) return;
    // Сортируем по layer, потом по depth (back-to-front)
    this._commands.sort((a, b) => a.layer !== b.layer ? a.layer - b.layer : a.depth - b.depth);
    this._sorted = true;
  }

  flush(backend, camera) {
    this.sort();
    for (const cmd of this._commands) {
      backend.executeCommand(cmd, camera);
    }
    this._commands.length = 0;
    this._sorted = true;
  }

  get size() { return this._commands.length; }
}

// ─── Camera2D ─────────────────────────────────────────────────────────────────
export class Camera2D {
  constructor(viewW, viewH) {
    this.x        = 0;
    this.y        = 0;
    this.zoom     = 1;
    this.rotation = 0;
    this.viewW    = viewW;
    this.viewH    = viewH;

    // Screen shake
    this._shakeAmt    = 0;
    this._shakeDecay  = 4;
    this._shakeOX     = 0;
    this._shakeOY     = 0;

    // Follow target
    this._target      = null;
    this._followSpeed = 5;
    this._followOffX  = 0;
    this._followOffY  = 0;

    // Bounds clamp
    this.bounds       = null; // { x, y, w, h }
  }

  shake(amount, decay = 4) {
    this._shakeAmt   = Math.max(this._shakeAmt, amount);
    this._shakeDecay = decay;
  }

  follow(target, speed = 5, offsetX = 0, offsetY = 0) {
    this._target      = target;
    this._followSpeed = speed;
    this._followOffX  = offsetX;
    this._followOffY  = offsetY;
  }

  unfollow() { this._target = null; }

  update(dt) {
    // Follow
    if (this._target) {
      const tx   = (this._target.x ?? 0) + this._followOffX - this.viewW / 2;
      const ty   = (this._target.y ?? 0) + this._followOffY - this.viewH / 2;
      const spd  = Math.min(1, this._followSpeed * dt);
      this.x     = this.x + (tx - this.x) * spd;
      this.y     = this.y + (ty - this.y) * spd;
    }

    // Bounds clamp
    if (this.bounds) {
      const b  = this.bounds;
      this.x   = Math.max(b.x, Math.min(b.x + b.w - this.viewW / this.zoom, this.x));
      this.y   = Math.max(b.y, Math.min(b.y + b.h - this.viewH / this.zoom, this.y));
    }

    // Shake decay
    if (this._shakeAmt > 0) {
      this._shakeAmt  = Math.max(0, this._shakeAmt - this._shakeDecay * dt);
      this._shakeOX   = (Math.random() - 0.5) * this._shakeAmt * 2;
      this._shakeOY   = (Math.random() - 0.5) * this._shakeAmt;
    } else {
      this._shakeOX = 0;
      this._shakeOY = 0;
    }
  }

  // Мировые координаты -> экранные
  worldToScreen(wx, wy) {
    return {
      x: (wx - this.x) * this.zoom + this._shakeOX,
      y: (wy - this.y) * this.zoom + this._shakeOY,
    };
  }

  // Экранные -> мировые
  screenToWorld(sx, sy) {
    return {
      x: (sx - this._shakeOX) / this.zoom + this.x,
      y: (sy - this._shakeOY) / this.zoom + this.y,
    };
  }

  // Применить трансформацию к Canvas2D ctx
  applyToCtx(ctx) {
    ctx.translate(-this.x * this.zoom + this._shakeOX, -this.y * this.zoom + this._shakeOY);
    ctx.scale(this.zoom, this.zoom);
    if (this.rotation !== 0) {
      ctx.translate(this.viewW / 2, this.viewH / 2);
      ctx.rotate(this.rotation);
      ctx.translate(-this.viewW / 2, -this.viewH / 2);
    }
  }

  get shakeX()   { return this._shakeOX; }
  get shakeY()   { return this._shakeOY; }
  get isShaking(){ return this._shakeAmt > 0; }
}

// ─── Camera3D ─────────────────────────────────────────────────────────────────
export class Camera3D {
  constructor() {
    this.position = { x: 0, y: 0, z: 10 };
    this.target   = { x: 0, y: 0, z: 0 };
    this.up       = { x: 0, y: 1, z: 0 };
    this.fov      = 60;
    this.near     = 0.1;
    this.far      = 10000;

    // Shake
    this._shakeAmt  = 0;
    this._shakeDecay = 3;
  }

  shake(amount) { this._shakeAmt = Math.max(this._shakeAmt, amount); }

  update(dt) {
    if (this._shakeAmt > 0) this._shakeAmt = Math.max(0, this._shakeAmt - this._shakeDecay * dt);
  }

  get shakeOffset() {
    if (this._shakeAmt <= 0) return { x: 0, y: 0, z: 0 };
    return {
      x: (Math.random() - 0.5) * this._shakeAmt,
      y: (Math.random() - 0.5) * this._shakeAmt * 0.5,
      z: 0,
    };
  }
}

// ─── RendererBackend (base class / interface) ─────────────────────────────────
export class RendererBackend {
  constructor(canvas) {
    this.canvas = canvas;
    this.type   = '2d'; // '2d' | '3d'
  }

  get width()  { return this.canvas.width; }
  get height() { return this.canvas.height; }

  // Вызывается перед flush очереди
  beginFrame(camera)   {}
  // Вызывается после flush
  endFrame()           {}
  // Выполнить одну команду
  executeCommand(cmd, camera) {}
  // Изменился размер канваса
  resize(w, h)         {}
  // Очистить ресурсы
  dispose()            {}
}

// ─── Canvas2DBackend ──────────────────────────────────────────────────────────
export class Canvas2DBackend extends RendererBackend {
  constructor(canvas) {
    super(canvas);
    this.ctx  = canvas.getContext('2d');
    this.type = '2d';
    this._postFX = null;
  }

  beginFrame(camera) {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.save();
    if (camera instanceof Camera2D) camera.applyToCtx(ctx);
  }

  endFrame() {
    this.ctx.restore();
  }

  executeCommand(cmd, camera) {
    const ctx = this.ctx;
    ctx.save();

    switch (cmd.type) {
      case CMD.RECT:
        this._applyStyle(ctx, cmd);
        if (cmd.fill)   { ctx.fillStyle = cmd.fill;     ctx.fillRect(cmd.x, cmd.y, cmd.w, cmd.h); }
        if (cmd.stroke) { ctx.strokeStyle = cmd.stroke; ctx.strokeRect(cmd.x, cmd.y, cmd.w, cmd.h); }
        break;

      case CMD.CIRCLE:
        ctx.beginPath();
        ctx.arc(cmd.x, cmd.y, cmd.r, 0, Math.PI * 2);
        this._applyStyle(ctx, cmd);
        if (cmd.fill)   { ctx.fillStyle = cmd.fill; ctx.fill(); }
        if (cmd.stroke) { ctx.strokeStyle = cmd.stroke; ctx.stroke(); }
        break;

      case CMD.LINE:
        ctx.beginPath();
        ctx.moveTo(cmd.x,  cmd.y);
        ctx.lineTo(cmd.x2, cmd.y2);
        ctx.strokeStyle = cmd.stroke ?? '#ffffff';
        ctx.lineWidth   = cmd.lineWidth ?? 1;
        ctx.stroke();
        break;

      case CMD.SPRITE: {
        const img = cmd._img;
        if (!img) break;
        ctx.globalAlpha = cmd.alpha ?? 1;
        if (cmd.angle) {
          ctx.translate(cmd.x + (cmd.w ?? img.width) / 2, cmd.y + (cmd.h ?? img.height) / 2);
          ctx.rotate(cmd.angle);
          ctx.drawImage(img, -(cmd.w ?? img.width) / 2, -(cmd.h ?? img.height) / 2, cmd.w ?? img.width, cmd.h ?? img.height);
        } else {
          ctx.drawImage(img, cmd.x, cmd.y, cmd.w ?? img.width, cmd.h ?? img.height);
        }
        break;
      }

      case CMD.TEXT:
        ctx.font      = cmd.font  ?? '14px monospace';
        ctx.fillStyle = cmd.fill  ?? '#ffffff';
        ctx.textAlign = cmd.align ?? 'left';
        ctx.globalAlpha = cmd.alpha ?? 1;
        if (cmd.shadow) {
          ctx.shadowColor = cmd.shadow;
          ctx.shadowBlur  = cmd.shadowBlur ?? 8;
        }
        ctx.fillText(cmd.text, cmd.x, cmd.y);
        break;

      case CMD.CUSTOM:
        if (typeof cmd.fn === 'function') cmd.fn(ctx, camera);
        break;
    }

    ctx.restore();
  }

  _applyStyle(ctx, cmd) {
    if (cmd.alpha     !== undefined) ctx.globalAlpha = cmd.alpha;
    if (cmd.shadow)                  { ctx.shadowColor = cmd.shadow; ctx.shadowBlur = cmd.shadowBlur ?? 10; }
    if (cmd.lineWidth !== undefined) ctx.lineWidth = cmd.lineWidth;
  }

  resize(w, h) {
    this.canvas.width  = w;
    this.canvas.height = h;
  }
}

// ─── PostFX pipeline ──────────────────────────────────────────────────────────
export class PostFX {
  constructor() {
    this._effects = new Map();
  }

  set(name, params) { this._effects.set(name, { ...params, enabled: true }); return this; }
  get(name)         { return this._effects.get(name); }
  enable(name)      { if (this._effects.has(name)) this._effects.get(name).enabled = true; }
  disable(name)     { if (this._effects.has(name)) this._effects.get(name).enabled = false; }
  remove(name)      { this._effects.delete(name); }

  // Применить к Canvas2D после рендера сцены
  applyToCanvas2D(ctx, canvas) {
    for (const [name, fx] of this._effects) {
      if (!fx.enabled) continue;
      switch (name) {
        case 'flash':
          if ((fx.alpha ?? 0) > 0) {
            ctx.fillStyle = `rgba(${fx.r ?? 255},${fx.g ?? 255},${fx.b ?? 255},${fx.alpha})`;
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            fx.alpha = Math.max(0, fx.alpha - (fx.decay ?? 3) * (1/60));
          }
          break;
        case 'vignette': {
          const vg = ctx.createRadialGradient(
            canvas.width/2, canvas.height/2, canvas.height * 0.3,
            canvas.width/2, canvas.height/2, canvas.height * 0.8
          );
          vg.addColorStop(0, 'rgba(0,0,0,0)');
          vg.addColorStop(1, `rgba(0,0,0,${fx.intensity ?? 0.4})`);
          ctx.fillStyle = vg;
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          break;
        }
        case 'scanlines':
          ctx.fillStyle = `rgba(0,0,0,${fx.alpha ?? 0.08})`;
          for (let y = 0; y < canvas.height; y += 4) {
            ctx.fillRect(0, y, canvas.width, 2);
          }
          break;
        case 'chromatic': {
          // Chromatic aberration — сдвиг каналов (через copyPixels не работает в Canvas2D напрямую)
          // Симулируем через тонкий border-glow
          const amt = fx.amount ?? 2;
          ctx.save();
          ctx.globalAlpha    = 0.08;
          ctx.globalCompositeOperation = 'screen';
          ctx.fillStyle      = `rgba(255,0,0,0.5)`;
          ctx.fillRect(-amt, 0, canvas.width, canvas.height);
          ctx.fillStyle      = `rgba(0,0,255,0.5)`;
          ctx.fillRect(amt, 0, canvas.width, canvas.height);
          ctx.restore();
          break;
        }
      }
    }
  }
}

// ─── Draw API — fluent builder для RenderQueue ────────────────────────────────
export class DrawAPI {
  constructor(queue, assets) {
    this._queue  = queue;
    this._assets = assets;
  }

  rect(x, y, w, h, opts = {}) {
    this._queue.push({ type: CMD.RECT, x, y, w, h, ...opts });
    return this;
  }

  circle(x, y, r, opts = {}) {
    this._queue.push({ type: CMD.CIRCLE, x, y, r, ...opts });
    return this;
  }

  line(x, y, x2, y2, opts = {}) {
    this._queue.push({ type: CMD.LINE, x, y, x2, y2, ...opts });
    return this;
  }

  sprite(name, x, y, opts = {}) {
    const img = this._assets?.get(name);
    this._queue.push({ type: CMD.SPRITE, x, y, _img: img, ...opts });
    return this;
  }

  text(text, x, y, opts = {}) {
    this._queue.push({ type: CMD.TEXT, text, x, y, ...opts });
    return this;
  }

  // Произвольная функция рисования (legacy + сложные эффекты)
  custom(fn, opts = {}) {
    this._queue.push({ type: CMD.CUSTOM, fn, ...opts });
    return this;
  }

  // 3D mesh — только для 3D-бэкендов (Three.js etc.)
  mesh3d(geometry, material, matrix, opts = {}) {
    this._queue.push({ type: CMD.MESH3D, geometry, material, matrix, ...opts });
    return this;
  }
}

// ─── RenderPipeline — главный класс ──────────────────────────────────────────
export class RenderPipeline {
  constructor(canvas, assets) {
    this._canvas  = canvas;
    this._assets  = assets;
    this._backend = new Canvas2DBackend(canvas);
    this._queue   = new RenderQueue();
    this._postFX  = new PostFX();

    this.camera2d = new Camera2D(canvas.width, canvas.height);
    this.camera3d = new Camera3D();

    this.draw     = new DrawAPI(this._queue, assets);

    this._activeCamera = this.camera2d;
    this._layers       = new Map(); // name -> layerIndex
    this._defineDefaultLayers();
  }

  _defineDefaultLayers() {
    this.defineLayer('background', -100);
    this.defineLayer('world',       0);
    this.defineLayer('entities',    10);
    this.defineLayer('effects',     20);
    this.defineLayer('ui',          100);
    this.defineLayer('hud',         200);
  }

  defineLayer(name, index) {
    this._layers.set(name, index);
    return this;
  }

  layer(name) { return this._layers.get(name) ?? 0; }

  // Сменить бэкенд (Canvas2D → Three.js → WebGPU)
  setBackend(backend) {
    this._backend.dispose?.();
    this._backend = backend;
    // Обновляем Draw API если бэкенд предоставляет свой
    if (backend.createDrawAPI) {
      this.draw = backend.createDrawAPI(this._queue, this._assets);
    }
    console.log(`[Renderer] Backend: ${backend.constructor.name}`);
    return this;
  }

  get backend()  { return this._backend; }
  get postFX()   { return this._postFX; }
  get is3D()     { return this._backend.type === '3d'; }

  useCamera(cam) { this._activeCamera = cam; return this; }
  use2DCamera()  { this._activeCamera = this.camera2d; return this; }
  use3DCamera()  { this._activeCamera = this.camera3d; return this; }

  // Вызывается из Engine каждый кадр
  update(dt) {
    this._activeCamera.update?.(dt);
  }

  beginFrame() {
    this._backend.beginFrame(this._activeCamera);
  }

  flush() {
    this._queue.flush(this._backend, this._activeCamera);
  }

  endFrame() {
    this._backend.endFrame();
    // PostFX поверх (только для 2D)
    if (this._backend instanceof Canvas2DBackend) {
      this._postFX.applyToCanvas2D(this._backend.ctx, this._canvas);
    }
  }

  resize(w, h) {
    this._backend.resize(w, h);
    this.camera2d.viewW = w;
    this.camera2d.viewH = h;
  }

  // Compat: прямой доступ к ctx для legacy кода
  get ctx() { return this._backend.ctx ?? null; }
  get width()  { return this._canvas.width; }
  get height() { return this._canvas.height; }
}
