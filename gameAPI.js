/**
 * GameAPI v5 — публичный API для модов
 *
 * Новое в v5:
 *   game.renderer          — RenderPipeline (сменные бэкенды)
 *   game.renderer.draw.*   — батчинг draw-calls
 *   game.renderer.camera2d — Camera2D с follow/shake
 *   game.renderer.camera3d — Camera3D для 3D-бэкендов
 *   game.renderer.postFX   — bloom, vignette, flash, scanlines
 *   game.ecs.query()       — теперь возвращает zero-alloc итератор
 *   game.ecs.observe()     — observer pattern на компоненты
 *   game.ecs.querySpatial()— QuadTree spatial index
 *   game.cmd               — CommandBuffer shortcut
 */
export class GameAPI {
  constructor(engine) {
    this._engine = engine;

    // Resource proxy
    this.resources = {
      set:    (name, val)  => engine.ecs.setResource(name, val),
      get:    (name)       => engine.ecs.getResource(name),
      has:    (name)       => engine.ecs.hasResource(name),
      remove: (name)       => engine.ecs.removeResource(name),
      all:    ()           => engine.ecs.getAllResources(),
    };

    // World save/load
    this.world = {
      save: async (slot = 'autosave') => {
        const snap = engine.ecs.saveWorld();
        snap.slot    = slot;
        snap.savedAt = new Date().toISOString();
        try {
          await engine.db.state.put({ key: `world:${slot}`, value: JSON.stringify(snap) });
          engine.events.emit('world:saved', slot, snap);
          console.log(`[World] Saved to slot "${slot}" (${snap.entities.length} entities)`);
          return snap;
        } catch(e) { console.error('[World] Save failed:', e); throw e; }
      },
      load: async (slot = 'autosave') => {
        const row = await engine.db.state.get(`world:${slot}`);
        if (!row) throw new Error(`Slot "${slot}" not found`);
        const snap = JSON.parse(row.value);
        engine.ecs.loadWorld(snap);
        engine.events.emit('world:loaded', slot, snap);
        return snap;
      },
      slots: async () => {
        try {
          const rows = await engine.db.state.where('key').startsWith('world:').toArray();
          return rows.map(r => ({
            slot:    r.key.replace('world:', ''),
            savedAt: (() => { try { return JSON.parse(r.value).savedAt; } catch { return null; } })()
          }));
        } catch { return []; }
      },
      delete:   async (slot) => { await engine.db.state.delete(`world:${slot}`); },
      snapshot: ()     => engine.ecs.saveWorld(),
      restore:  (snap) => engine.ecs.loadWorld(snap),
    };
  }

  // ─── Events ───────────────────────────────────────────────────────────────
  on(event, fn, priority = 0)  { this._engine.events.on(event, fn, priority); return this; }
  off(event, fn)                { this._engine.events.off(event, fn); return this; }
  once(event, fn)               { this._engine.events.once(event, fn); return this; }
  emit(event, ...args)          { this._engine.events.emit(event, ...args); return this; }

  // ─── ECS ──────────────────────────────────────────────────────────────────
  get ecs() { return this._engine.ecs; }

  defineComponent(name, defaults = {}) {
    this._engine.ecs.defineComponent(name, defaults);
    return this;
  }

  defineSystem(descriptor) {
    this._engine.ecs.defineSystem(descriptor);
    return this;
  }

  // ─── Renderer Pipeline ───────────────────────────────────────────────────
  /** @returns {import('./renderer.js').RenderPipeline} */
  get renderer()   { return this._engine.renderer; }

  /** Быстрый доступ к draw API */
  get draw()       { return this._engine.renderer.draw; }

  /** Camera2D */
  get camera()     { return this._engine.renderer.camera2d; }
  get camera2d()   { return this._engine.renderer.camera2d; }

  /** Camera3D */
  get camera3d()   { return this._engine.renderer.camera3d; }

  /** PostFX */
  get postFX()     { return this._engine.renderer.postFX; }

  /**
   * Сменить рендер-бэкенд
   * @example
   * import { ThreeJsBackend } from './backends/three.js';
   * await game.setRenderer(new ThreeJsBackend(game.canvas));
   * game.renderer.use3DCamera();
   */
  async setRenderer(backend) {
    this._engine.renderer.setBackend(backend);
    if (backend.whenReady) await backend.whenReady;
    this._engine.ctx = this._engine.renderer.ctx;
    return this;
  }

  // ─── Assets ───────────────────────────────────────────────────────────────
  get assets()     { return this._engine.assets; }

  // ─── Dev Console ──────────────────────────────────────────────────────────
  get console()    { return this._engine.devConsole; }

  // ─── Scheduler ────────────────────────────────────────────────────────────
  get scheduler()  { return this._engine.scheduler; }

  // ─── Command Buffer ───────────────────────────────────────────────────────
  /**
   * Создать CommandBuffer для безопасной batch-модификации ECS во время итерации.
   * @example
   * const cmd = game.cmd();
   * for (const { _id, hp } of game.ecs.query(['health'])) {
   *   if (hp.current <= 0) cmd.destroyEntity(_id);
   * }
   * cmd.flush();
   */
  cmd() { return this._engine.ecs.createCommandBuffer(); }

  // ─── Legacy Entities ──────────────────────────────────────────────────────
  registerEntity(name, EntityClass) {
    this._engine.entityRegistry.set(name, EntityClass);
  }

  spawn(type, data = {}) {
    const Cls = this._engine.entityRegistry.get(type);
    if (!Cls) { console.warn(`[API] Unknown entity: "${type}"`); return null; }
    const entity  = new Cls(data, this);
    entity._type  = type;
    entity._id    = this._engine.nextId++;
    this._engine.entities.set(entity._id, entity);
    this._engine.events.emit('entity:spawn', entity);
    return entity;
  }

  despawn(entity) {
    if (!entity?._id) return;
    this._engine.entities.delete(entity._id);
    this._engine.events.emit('entity:despawn', entity);
  }

  getEntities(type = null) {
    const all = [...this._engine.entities.values()];
    return type ? all.filter(e => e._type === type) : all;
  }

  // ─── Legacy systems ───────────────────────────────────────────────────────
  registerSystem(name, fn) { this._engine.systems.set(name, fn); }
  removeSystem(name)        { this._engine.systems.delete(name); }

  // ─── UI ───────────────────────────────────────────────────────────────────
  addUI(element, slot = 'overlay') {
    const container = document.getElementById(`ui-slot-${slot}`) || document.getElementById('ui-overlay');
    (container ?? document.body).appendChild(element);
    return element;
  }
  removeUI(element) { element?.parentNode?.removeChild(element); }

  // ─── AI ───────────────────────────────────────────────────────────────────
  addAI(fn)    { this._engine.aiHandlers.push(fn); }
  removeAI(fn) {
    const i = this._engine.aiHandlers.indexOf(fn);
    if (i >= 0) this._engine.aiHandlers.splice(i, 1);
  }

  // ─── Mod Loader ───────────────────────────────────────────────────────────
  get modLoader()   { return this._engine._modLoader ?? null; }
  isModLoaded(name) { return this._engine._modLoader?.isLoaded(name) ?? false; }

  // ─── Canvas / Legacy ctx ─────────────────────────────────────────────────
  get canvas() { return this._engine.canvas; }
  get ctx()    { return this._engine.ctx; }
  get width()  { return this._engine.canvas.width; }
  get height() { return this._engine.canvas.height; }

  // ─── State / Time ─────────────────────────────────────────────────────────
  get state()  { return this._engine.state; }
  get time()   { return this._engine.time; }
  get frame()  { return this._engine.frame; }
  get perf()   { return this._engine.perf; }
  get input()  { return this._engine.input; }
  get db()     { return this._engine.db; }
}
