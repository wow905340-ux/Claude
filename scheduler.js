/**
 * Scheduler — фазовый планировщик систем
 *
 * Фазы выполнения (в порядке):
 *   preUpdate   — ввод, физика до основного update
 *   update      — основная логика
 *   postUpdate  — коллизии, очистка после update
 *   preRender   — подготовка к рендеру
 *   render      — рендер
 *   postRender  — UI, debug overlay
 *
 * Использование в моде:
 *   game.scheduler.add('myPhysics', 'preUpdate', (dt, game) => { ... }, { priority: 10 });
 *   game.scheduler.add('myRender',  'render',    (dt, game) => { ... });
 *   game.scheduler.disable('myPhysics');
 *   game.scheduler.enable('myPhysics');
 *   game.scheduler.remove('myPhysics');
 */
export class Scheduler {
  static PHASES = ['preUpdate', 'update', 'postUpdate', 'preRender', 'render', 'postRender'];

  constructor() {
    // phase -> [ { name, fn, priority, enabled, modName } ]
    this._phases = {};
    for (const p of Scheduler.PHASES) this._phases[p] = [];

    this._dirty = new Set(); // фазы которые надо ресортировать
  }

  /**
   * Добавить задачу в фазу
   * @param {string}   name     — уникальное имя задачи
   * @param {string}   phase    — 'preUpdate'|'update'|'postUpdate'|'preRender'|'render'|'postRender'
   * @param {function} fn       — fn(dt, game)
   * @param {object}   opts     — { priority=0, modName='' }
   */
  add(name, phase, fn, { priority = 0, modName = '' } = {}) {
    if (!this._phases[phase]) {
      console.warn(`[Scheduler] Unknown phase: "${phase}". Valid: ${Scheduler.PHASES.join(', ')}`);
      return this;
    }
    // Убираем дубликат если есть
    this.remove(name);

    this._phases[phase].push({ name, fn, priority, enabled: true, modName, phase });
    this._dirty.add(phase);
    console.log(`[Scheduler] + "${name}" → ${phase} (priority=${priority})`);
    return this;
  }

  remove(name) {
    for (const phase of Scheduler.PHASES) {
      const before = this._phases[phase].length;
      this._phases[phase] = this._phases[phase].filter(t => t.name !== name);
      if (this._phases[phase].length !== before) {
        console.log(`[Scheduler] - "${name}" from ${phase}`);
      }
    }
    return this;
  }

  /** Убрать все задачи добавленные определённым модом */
  removeByMod(modName) {
    for (const phase of Scheduler.PHASES) {
      this._phases[phase] = this._phases[phase].filter(t => t.modName !== modName);
    }
  }

  enable(name)  { this._setEnabled(name, true);  }
  disable(name) { this._setEnabled(name, false); }

  _setEnabled(name, val) {
    for (const phase of Scheduler.PHASES) {
      const task = this._phases[phase].find(t => t.name === name);
      if (task) { task.enabled = val; return; }
    }
  }

  // ─── Вызывается из Engine ─────────────────────────
  runPhase(phase, dt, game) {
    // Сортируем если были изменения
    if (this._dirty.has(phase)) {
      this._phases[phase].sort((a, b) => b.priority - a.priority);
      this._dirty.delete(phase);
    }

    for (const task of this._phases[phase]) {
      if (!task.enabled) continue;
      try {
        task.fn(dt, game);
      } catch(e) {
        console.error(`[Scheduler] Error in "${task.name}" (${phase}):`, e);
      }
    }
  }

  // ─── Инспектор ────────────────────────────────────
  getSnapshot() {
    const result = {};
    for (const phase of Scheduler.PHASES) {
      result[phase] = this._phases[phase].map(t => ({
        name:     t.name,
        priority: t.priority,
        enabled:  t.enabled,
        modName:  t.modName
      }));
    }
    return result;
  }

  get taskCount() {
    return Scheduler.PHASES.reduce((n, p) => n + this._phases[p].length, 0);
  }
}
