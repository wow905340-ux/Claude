/**
 * Engine v4
 *
 * Новое в v4:
 *   - Интеграция ECS v3 (Archetype Storage, zero-alloc queries)
 *   - Интеграция RenderPipeline (сменные бэкенды: Canvas2D / Three.js / WebGPU)
 *   - game.renderer — публичный доступ к пайплайну
 *   - game.renderer.camera2d / camera3d
 *   - game.renderer.draw.* — батчинг draw-calls
 *   - game.renderer.postFX — пост-эффекты
 *   - Worker-ready: основной тик может запускаться в OffscreenCanvas
 *   - Perf: отдельные таймеры для каждой фазы scheduler
 */

import { EventEmitter }  from './events.js';
import { GameAPI }       from './gameAPI.js';
import { ECS }           from './ecs.js';
import { Scheduler }     from './scheduler.js';
import { AssetSystem }   from './assets.js';
import { DevConsole }    from './devConsole.js';
import { RenderPipeline, Canvas2DBackend } from './renderer.js';

export class Engine {
  constructor(canvas, db) {
    this.canvas = canvas;
    this.db     = db;

    // Состояние
    this.running   = false;
    this.time      = 0;
    this.frame     = 0;
    this.lastTime  = 0;
    this.nextId    = 1;

    // Legacy (совместимость v1-v3)
    this.entityRegistry = new Map();
    this.entities       = new Map();
    this.systems        = new Map();
    this.aiHandlers     = [];
    this.state          = {};

    // Подсистемы
    this.ecs       = new ECS();
    this.scheduler = new Scheduler();
    this.assets    = new AssetSystem();
    this.events    = new EventEmitter();
    this.input     = this._setupInput();

    // ── Renderer Pipeline ──────────────────────────
    this.renderer  = new RenderPipeline(canvas, this.assets);
    // ctx для legacy-кода
    this.ctx       = this.renderer.ctx;

    // API для модов
    this.api = new GameAPI(this);

    // Dev Console
    this.devConsole = new DevConsole(this.api);

    // Метрики
    this.perf = {
      fps: 0, updateMs: 0, renderMs: 0,
      phases: {},
      _frames: 0, _last: 0
    };

    this._setupResize();
    this._registerCoreSchedulerTasks();
  }

  // ─── Core scheduler tasks ──────────────────────────────────────────────────
  _registerCoreSchedulerTasks() {
    const api = this.api;

    // preUpdate
    this.scheduler.add('core:preUpdate', 'preUpdate', (dt) => {
      this.events.emit('preUpdate', dt, api);
    }, { priority: 1000, modName: '__core' });

    // update: события + ECS + legacy
    this.scheduler.add('core:events', 'update', (dt) => {
      this.events.emit('update', dt, api);
    }, { priority: 1000, modName: '__core' });

    this.scheduler.add('core:ecs', 'update', (dt) => {
      this.ecs.update(dt);
    }, { priority: 900, modName: '__core' });

    this.scheduler.add('core:legacy-systems', 'update', (dt) => {
      const entities = [...this.entities.values()];
      for (const [name, fn] of this.systems) {
        try { fn(entities, dt, api); }
        catch(e) { console.error(`[System "${name}"]`, e); }
      }
      for (const ai of this.aiHandlers) {
        try { ai(entities, dt, api); }
        catch(e) { console.error('[AI]', e); }
      }
      for (const entity of entities) {
        if (typeof entity.update === 'function') {
          try { entity.update(dt, api); }
          catch(e) { console.error(`[Entity ${entity._id}]`, e); }
        }
      }
    }, { priority: 800, modName: '__core' });

    // postUpdate
    this.scheduler.add('core:postUpdate', 'postUpdate', (dt) => {
      this.events.emit('postUpdate', dt, api);
    }, { priority: 1000, modName: '__core' });

    // ── Render phase (через RenderPipeline) ──────────────────────────────
    this.scheduler.add('core:preRender', 'preRender', (dt) => {
      this.events.emit('render:before', this.ctx, api);
      // Обновляем камеру
      this.renderer.update(dt);
      // Начинаем кадр
      this.renderer.beginFrame();
    }, { priority: 1000, modName: '__core' });

    this.scheduler.add('core:render-entities', 'render', (dt) => {
      for (const entity of this.entities.values()) {
        if (typeof entity.render === 'function') {
          // Legacy: прямой рендер в ctx
          if (this.ctx) {
            this.ctx.save();
            try { entity.render(this.ctx, api); }
            catch(e) { console.error('[Entity render]', e); }
            this.ctx.restore();
          }
        }
      }
    }, { priority: 900, modName: '__core' });

    this.scheduler.add('core:render-event', 'render', (dt) => {
      this.events.emit('render', this.ctx, dt, api);
    }, { priority: 800, modName: '__core' });

    this.scheduler.add('core:postRender', 'postRender', (dt) => {
      // Флашим RenderQueue
      this.renderer.flush();
      this.renderer.endFrame();
      this.events.emit('render:after', this.ctx, api);
    }, { priority: 1000, modName: '__core' });
  }

  // ─── Input ────────────────────────────────────────────────────────────────
  _setupInput() {
    const input = {
      keys:    new Set(),
      mouse:   { x: 0, y: 0, buttons: new Set() },
      isKey:   (k) => input.keys.has(k.toLowerCase()),
      isMouse: (b) => input.mouse.buttons.has(b),
    };
    const xy = (e) => {
      const r = this.canvas.getBoundingClientRect();
      return [e.clientX - r.left, e.clientY - r.top];
    };
    window.addEventListener('keydown', e => {
      input.keys.add(e.key.toLowerCase());
      this.events.emit('input:keydown', e.key, e);
    });
    window.addEventListener('keyup', e => {
      input.keys.delete(e.key.toLowerCase());
      this.events.emit('input:keyup', e.key, e);
    });
    this.canvas.addEventListener('mousemove', e => {
      [input.mouse.x, input.mouse.y] = xy(e);
      this.events.emit('input:mousemove', input.mouse.x, input.mouse.y, e);
    });
    this.canvas.addEventListener('mousedown', e => {
      input.mouse.buttons.add(e.button);
      [input.mouse.x, input.mouse.y] = xy(e);
      this.events.emit('input:mousedown', e.button, input.mouse.x, input.mouse.y, e);
    });
    this.canvas.addEventListener('mouseup', e => {
      input.mouse.buttons.delete(e.button);
      this.events.emit('input:mouseup', e.button, input.mouse.x, input.mouse.y, e);
    });
    this.canvas.addEventListener('wheel', e => {
      this.events.emit('input:wheel', e.deltaY, e);
    }, { passive: true });
    this.canvas.addEventListener('touchstart', e => {
      const t = e.touches[0];
      const r = this.canvas.getBoundingClientRect();
      input.mouse.x = t.clientX - r.left;
      input.mouse.y = t.clientY - r.top;
      this.events.emit('input:touchstart', input.mouse.x, input.mouse.y, e);
    }, { passive: true });
    return input;
  }

  // ─── Resize ───────────────────────────────────────────────────────────────
  _setupResize() {
    const onResize = () => {
      const area = this.canvas.parentElement?.getBoundingClientRect();
      if (!area) return;
      const w = Math.floor(area.width);
      const h = Math.floor(area.height);
      this.canvas.width  = w;
      this.canvas.height = h;
      this.renderer.resize(w, h);
      this.ctx = this.renderer.ctx; // обновляем ссылку
      this.events.emit('resize', w, h);
    };
    window.addEventListener('resize', onResize);
    onResize();
  }

  // ─── Game loop ────────────────────────────────────────────────────────────
  start() {
    if (this.running) return;
    this.running  = true;
    this.lastTime = performance.now();
    const loop = (now) => {
      if (!this.running) return;
      requestAnimationFrame(loop);

      let dt = (now - this.lastTime) / 1000;
      this.lastTime = now;
      dt = Math.min(dt, 0.05); // cap 20 FPS minimum

      this.time  += dt;
      this.frame++;

      // ─ FPS counter ─
      this.perf._frames++;
      if (now - this.perf._last >= 1000) {
        this.perf.fps    = this.perf._frames;
        this.perf._frames = 0;
        this.perf._last  = now;
      }

      // ─ Update phases ─
      const t0 = performance.now();
      this.scheduler.runPhase('preUpdate',  dt, this.api);
      this.scheduler.runPhase('update',     dt, this.api);
      this.scheduler.runPhase('postUpdate', dt, this.api);
      this.perf.updateMs = performance.now() - t0;

      // ─ Render phases ─
      const t1 = performance.now();
      this.scheduler.runPhase('preRender',  dt, this.api);
      this.scheduler.runPhase('render',     dt, this.api);
      this.scheduler.runPhase('postRender', dt, this.api);
      this.perf.renderMs = performance.now() - t1;
    };
    requestAnimationFrame(loop);
  }

  stop() {
    this.running = false;
  }

  // ─── Shortcut helpers ─────────────────────────────────────────────────────
  get width()  { return this.canvas.width; }
  get height() { return this.canvas.height; }
}
