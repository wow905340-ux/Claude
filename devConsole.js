/**
 * DevConsole — консоль разработчика прямо в игре
 *
 * Открыть: клавиша ` (backtick) или кнопка в UI
 *
 * Встроенные команды:
 *   help                      — список команд
 *   mods                      — список модов
 *   reload <name>             — hot reload мода
 *   unload <name>             — выгрузить мод
 *   ecs                       — статистика ECS
 *   ecs.entities              — список всех entity
 *   ecs.entity <id>           — компоненты entity
 *   ecs.systems               — список систем
 *   ecs.tags                  — все теги
 *   spawn <type> [json]       — заспавнить entity (legacy)
 *   state                     — game.state
 *   state.set <key> <value>   — установить значение
 *   assets                    — список загруженных ресурсов
 *   scheduler                 — список задач планировщика
 *   fps                       — текущий FPS
 *   clear                     — очистить консоль
 *   eval <js>                 — выполнить JS (game доступен)
 *
 * Моды могут добавлять свои команды:
 *   game.console.register('myCmd', 'описание', (args, game) => { return 'result'; });
 */
export class DevConsole {
  constructor(gameAPI) {
    this.game     = gameAPI;
    this._history = [];      // история команд
    this._histIdx = -1;
    this._open    = false;
    this._commands = new Map();
    this._lines   = [];      // { type: 'input'|'output'|'error', text }
    this._maxLines = 200;

    this._el      = null;    // корневой DOM элемент
    this._input   = null;

    this._buildDOM();
    this._registerBuiltins();
    this._setupHotkey();
  }

  // ═══════════════════════════════════════════════════
  // DOM
  // ═══════════════════════════════════════════════════

  _buildDOM() {
    const el = document.createElement('div');
    el.id = 'dev-console';
    el.style.cssText = `
      position: fixed;
      bottom: 0; left: 0; right: 0;
      height: 320px;
      background: rgba(6, 6, 14, 0.97);
      border-top: 1px solid rgba(124,92,252,0.4);
      font: 13px/1.5 'Courier New', monospace;
      color: #c8c8e8;
      display: none;
      flex-direction: column;
      z-index: 9999;
      backdrop-filter: blur(8px);
    `;

    // Заголовок
    const header = document.createElement('div');
    header.style.cssText = `
      padding: 6px 14px;
      border-bottom: 1px solid rgba(255,255,255,0.06);
      display: flex;
      align-items: center;
      gap: 10px;
      flex-shrink: 0;
    `;
    header.innerHTML = `
      <span style="color:#7c5cfc;font-weight:bold">DEV CONSOLE</span>
      <span style="color:rgba(255,255,255,0.2);font-size:11px">Press \` to toggle · type 'help'</span>
      <button id="dc-close" style="margin-left:auto;background:none;border:none;color:rgba(255,255,255,0.3);cursor:pointer;font-size:16px;padding:0 4px">✕</button>
    `;

    // Вывод
    const output = document.createElement('div');
    output.id = 'dc-output';
    output.style.cssText = `
      flex: 1;
      overflow-y: auto;
      padding: 8px 14px;
      display: flex;
      flex-direction: column;
      gap: 2px;
    `;

    // Ввод
    const inputRow = document.createElement('div');
    inputRow.style.cssText = `
      padding: 6px 14px;
      border-top: 1px solid rgba(255,255,255,0.06);
      display: flex;
      align-items: center;
      gap: 8px;
      flex-shrink: 0;
    `;
    inputRow.innerHTML = `
      <span style="color:#7c5cfc">▶</span>
      <input id="dc-input" type="text" autocomplete="off" spellcheck="false"
        style="flex:1;background:none;border:none;outline:none;color:#e0e0f0;font:13px 'Courier New',monospace;caret-color:#7c5cfc" 
        placeholder="введи команду…">
    `;

    el.appendChild(header);
    el.appendChild(output);
    el.appendChild(inputRow);
    document.body.appendChild(el);

    this._el     = el;
    this._output = output;
    this._input  = el.querySelector('#dc-input');

    // Закрыть
    el.querySelector('#dc-close').onclick = () => this.close();

    // Enter — выполнить
    this._input.addEventListener('keydown', e => {
      if (e.key === 'Enter') {
        const cmd = this._input.value.trim();
        if (cmd) {
          this._history.unshift(cmd);
          if (this._history.length > 100) this._history.pop();
          this._histIdx = -1;
          this._input.value = '';
          this._exec(cmd);
        }
      }
      // История: стрелки вверх/вниз
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        this._histIdx = Math.min(this._histIdx + 1, this._history.length - 1);
        this._input.value = this._history[this._histIdx] ?? '';
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        this._histIdx = Math.max(this._histIdx - 1, -1);
        this._input.value = this._histIdx >= 0 ? (this._history[this._histIdx] ?? '') : '';
      }
      // Tab — автодополнение
      if (e.key === 'Tab') {
        e.preventDefault();
        this._autocomplete(this._input.value);
      }
      e.stopPropagation();
    });
  }

  _setupHotkey() {
    window.addEventListener('keydown', e => {
      if (e.key === '`' || e.key === '~') {
        e.preventDefault();
        this.toggle();
      }
      if (e.key === 'Escape' && this._open) this.close();
    });
  }

  // ═══════════════════════════════════════════════════
  // OPEN / CLOSE
  // ═══════════════════════════════════════════════════

  open() {
    this._open = true;
    this._el.style.display = 'flex';
    setTimeout(() => this._input.focus(), 50);
  }

  close() {
    this._open = false;
    this._el.style.display = 'none';
    this._input.blur();
  }

  toggle() {
    this._open ? this.close() : this.open();
  }

  // ═══════════════════════════════════════════════════
  // ВЫВОД
  // ═══════════════════════════════════════════════════

  print(text, type = 'output') {
    const colors = {
      output: '#c8c8e8',
      input:  '#7c5cfc',
      error:  '#fc5c5c',
      warn:   '#fcbc4c',
      ok:     '#4cfc7c',
      info:   '#5ccffc',
    };

    const line = document.createElement('div');
    line.style.cssText = `color:${colors[type] ?? colors.output};white-space:pre-wrap;word-break:break-all`;

    if (type === 'input') line.textContent = '▶ ' + text;
    else line.innerHTML = this._highlight(String(text));

    this._output.appendChild(line);
    this._lines.push({ type, text });

    // Обрезаем если слишком много
    if (this._lines.length > this._maxLines) {
      this._lines.shift();
      this._output.firstChild?.remove();
    }

    this._output.scrollTop = this._output.scrollHeight;
  }

  _highlight(text) {
    // Минимальная подсветка JSON-like структур
    return text
      .replace(/("[\w]+")/g, '<span style="color:#fc5c9c">$1</span>')
      .replace(/\b(true|false|null)\b/g, '<span style="color:#fcbc4c">$1</span>')
      .replace(/\b(\d+\.?\d*)\b/g, '<span style="color:#4cfc7c">$1</span>');
  }

  clear() {
    this._output.innerHTML = '';
    this._lines = [];
  }

  // ═══════════════════════════════════════════════════
  // РЕГИСТРАЦИЯ КОМАНД
  // ═══════════════════════════════════════════════════

  /**
   * Зарегистрировать команду
   * @param {string}   name    — имя команды
   * @param {string}   desc    — описание для help
   * @param {function} fn      — fn(args: string[], game) → string|void
   * @param {string}   modName — имя мода (для удаления при выгрузке)
   */
  register(name, desc, fn, modName = '') {
    this._commands.set(name.toLowerCase(), { name, desc, fn, modName });
  }

  unregisterByMod(modName) {
    for (const [key, cmd] of this._commands) {
      if (cmd.modName === modName) this._commands.delete(key);
    }
  }

  // ═══════════════════════════════════════════════════
  // ВЫПОЛНЕНИЕ
  // ═══════════════════════════════════════════════════

  _exec(raw) {
    this.print(raw, 'input');

    const [cmd, ...args] = raw.trim().split(/\s+/);
    const key = cmd.toLowerCase();

    const handler = this._commands.get(key);
    if (!handler) {
      // Fallback: пробуем как JS eval
      if (raw.startsWith('> ') || raw.startsWith('eval ')) {
        this._evalJS(raw.replace(/^(eval\s*|>\s*)/, ''));
      } else {
        this.print(`Unknown command: "${cmd}". Type 'help'.`, 'error');
      }
      return;
    }

    try {
      const result = handler.fn(args, this.game);
      if (result !== undefined && result !== null) {
        this.print(typeof result === 'object' ? JSON.stringify(result, null, 2) : String(result));
      }
    } catch(e) {
      this.print(`Error: ${e.message}`, 'error');
    }
  }

  _evalJS(code) {
    try {
      const game = this.game; // доступен в eval
      // eslint-disable-next-line no-eval
      const result = eval(code);
      if (result !== undefined) {
        this.print(typeof result === 'object' ? JSON.stringify(result, null, 2) : String(result), 'ok');
      }
    } catch(e) {
      this.print(`JS Error: ${e.message}`, 'error');
    }
  }

  _autocomplete(input) {
    if (!input) return;
    const matches = [...this._commands.keys()].filter(k => k.startsWith(input.toLowerCase()));
    if (matches.length === 1) {
      this._input.value = matches[0] + ' ';
    } else if (matches.length > 1) {
      this.print('  ' + matches.join('  '), 'info');
    }
  }

  // ═══════════════════════════════════════════════════
  // ВСТРОЕННЫЕ КОМАНДЫ
  // ═══════════════════════════════════════════════════

  _registerBuiltins() {
    const g = this.game;

    this.register('help', 'Список всех команд', () => {
      const lines = [...this._commands.values()]
        .map(c => `  ${c.name.padEnd(22)} ${c.desc}`)
        .join('\n');
      return '─── Команды ───────────────────────\n' + lines;
    });

    this.register('clear', 'Очистить консоль', () => { this.clear(); });

    // ─── Моды ───────────────────────────────────────
    this.register('mods', 'Список загруженных модов', () => {
      const list = g.modLoader?.getList() ?? [];
      if (!list.length) return 'Нет загруженных модов';
      return list.map(m =>
        `  [${m.status.padEnd(8)}] ${m.name} v${m.version}${m.author ? ' by '+m.author : ''}`
      ).join('\n');
    });

    this.register('reload', 'reload <name> — hot reload мода', async ([name]) => {
      if (!name) return 'Usage: reload <mod name>';
      try {
        await g.modLoader?.reload(name);
        this.print(`✓ Reloaded: "${name}"`, 'ok');
      } catch(e) { this.print(`✗ ${e.message}`, 'error'); }
    });

    this.register('unload', 'unload <name> — выгрузить мод', async ([name]) => {
      if (!name) return 'Usage: unload <mod name>';
      await g.modLoader?.unload(name);
      this.print(`✓ Unloaded: "${name}"`, 'ok');
    });

    // ─── ECS ────────────────────────────────────────
    this.register('ecs', 'Статистика ECS', () => {
      const ecs = g.ecs;
      return [
        `Entities:   ${ecs.entityCount}`,
        `Systems:    ${ecs.systemCount}`,
        `Components: ${ecs.componentTypes.join(', ') || '—'}`,
      ].join('\n');
    });

    this.register('ecs.entities', 'Список всех ECS entities', () => {
      const ids = g.ecs.getAllEntities();
      if (!ids.length) return 'No entities';
      return ids.map(id => {
        const types = g.ecs.componentTypes.filter(t => g.ecs.hasComponent(id, t));
        return `  #${String(id).padEnd(5)} [${types.join(', ')}]`;
      }).join('\n');
    });

    this.register('ecs.entity', 'ecs.entity <id> — компоненты entity', ([idStr]) => {
      const id = parseInt(idStr);
      if (isNaN(id)) return 'Usage: ecs.entity <id>';
      if (!g.ecs.isAlive(id)) return `Entity #${id} not found`;
      const result = { id };
      for (const type of g.ecs.componentTypes) {
        const comp = g.ecs.getComponent(id, type);
        if (comp) result[type] = comp;
      }
      return JSON.stringify(result, null, 2);
    });

    this.register('ecs.systems', 'Список ECS систем', () => {
      const snap = g.ecs._systems;
      if (!snap.size) return 'No ECS systems';
      return [...snap.entries()].map(([name, s]) =>
        `  ${name.padEnd(20)} query=[${s.query.join(',')}] priority=${s.priority} ${s.enabled ? '✓' : '✗'}`
      ).join('\n');
    });

    this.register('ecs.tags', 'Все теги и их entities', () => {
      const tags = g.ecs._tags;
      if (!tags.size) return 'No tags';
      return [...tags.entries()].map(([tag, ids]) =>
        `  ${tag.padEnd(16)} [${[...ids].join(', ')}]`
      ).join('\n');
    });

    this.register('ecs.kill', 'ecs.kill <id> — уничтожить entity', ([idStr]) => {
      const id = parseInt(idStr);
      if (isNaN(id)) return 'Usage: ecs.kill <id>';
      g.ecs.destroyEntity(id);
      return `✓ Entity #${id} destroyed`;
    });

    // ─── Assets ─────────────────────────────────────
    this.register('assets', 'Список загруженных ресурсов', () => {
      const list = g.assets?.getList() ?? [];
      if (!list.length) return 'No assets loaded';
      return list.map(a => `  [${a.type.padEnd(8)}] ${a.name}  ${a.url ?? ''}`).join('\n');
    });

    // ─── Scheduler ──────────────────────────────────
    this.register('scheduler', 'Список задач планировщика', () => {
      const snap = g.scheduler?.getSnapshot() ?? {};
      const lines = [];
      for (const [phase, tasks] of Object.entries(snap)) {
        if (tasks.length) {
          lines.push(`  ${phase}:`);
          tasks.forEach(t => lines.push(
            `    ${t.name.padEnd(20)} priority=${t.priority} ${t.enabled ? '✓' : '✗'}${t.modName ? ' ['+t.modName+']' : ''}`
          ));
        }
      }
      return lines.length ? lines.join('\n') : 'No scheduled tasks';
    });

    // ─── State ──────────────────────────────────────
    this.register('state', 'Глобальный game.state', () => {
      return JSON.stringify(g.state, null, 2) || '{}';
    });

    this.register('state.set', 'state.set <key> <value>', ([key, ...rest]) => {
      if (!key) return 'Usage: state.set <key> <value>';
      const raw = rest.join(' ');
      try { g.state[key] = JSON.parse(raw); }
      catch { g.state[key] = raw; }
      return `✓ state.${key} = ${JSON.stringify(g.state[key])}`;
    });

    // ─── Misc ────────────────────────────────────────
    this.register('fps', 'Текущий FPS', () => {
      return `FPS: ${g.perf?.fps ?? '?'}  update: ${g.perf?.updateMs?.toFixed(2)}ms  render: ${g.perf?.renderMs?.toFixed(2)}ms`;
    });

    this.register('spawn', 'spawn <type> [json] — legacy spawn', ([type, ...rest]) => {
      if (!type) return 'Usage: spawn <type> [json data]';
      const data = rest.length ? JSON.parse(rest.join(' ')) : {};
      const e = g.spawn(type, data);
      return e ? `✓ Spawned #${e._id} (${type})` : `✗ Unknown type: "${type}"`;
    });

    this.register('eval', 'eval <js> — выполнить JS', (args) => {
      this._evalJS(args.join(' '));
    });

    this.register('time', 'Время работы движка', () => {
      return `Time: ${g.time?.toFixed(2)}s  Frame: ${g.frame}`;
    });
  }
}
