/**
 * ModLoader v2
 *
 * Новое в v2:
 *  - Полный lifecycle: init → start → stop → destroy
 *  - Mod dependencies: depends: ['physics', 'ui']
 *  - Hot reload через File System Access API (polling 800ms)
 *  - Стандартный mod.json с author, depends, main
 *  - Топологическая сортировка при loadMultiple()
 *  - Граф зависимостей + порядок загрузки
 */
export class ModLoader {
  constructor(gameAPI, uiCallback) {
    this.game     = gameAPI;
    this.mods     = new Map();       // name -> ModEntry
    this.onUpdate = uiCallback;
    this._watchHandles = new Map();  // name -> { fileHandle, interval }
  }

  // ═══════════════════════════════════════════════════
  // PUBLIC: загрузка одного файла
  // ═══════════════════════════════════════════════════

  async loadFromFile(file) {
    const ext = file.name.split('.').pop().toLowerCase();
    let entry;

    if      (ext === 'js')   entry = await this._parseJS(file);
    else if (ext === 'json') entry = await this._parseJSON(file);
    else if (ext === 'zip')  entry = await this._parseZIP(file);
    else throw new Error(`Unsupported format: .${ext}`);

    this._checkDependencies(entry);
    return this._mount(entry);
  }

  /**
   * Загружает несколько модов в правильном порядке по depends-графу
   */
  async loadMultiple(files) {
    const parsed = [];
    for (const file of files) {
      try {
        const ext = file.name.split('.').pop().toLowerCase();
        let entry;
        if      (ext === 'js')   entry = await this._parseJS(file);
        else if (ext === 'json') entry = await this._parseJSON(file);
        else if (ext === 'zip')  entry = await this._parseZIP(file);
        if (entry) parsed.push(entry);
      } catch(e) {
        console.error(`[ModLoader] Parse error "${file.name}":`, e);
      }
    }

    const sorted  = this._topoSort(parsed);
    const results = [];

    for (const entry of sorted) {
      try {
        this._checkDependencies(entry);
        results.push(this._mount(entry));
      } catch(e) {
        entry.status = 'error';
        entry.error  = e.message;
        this.mods.set(entry.name, entry);
        this.onUpdate?.(this.getList());
        results.push(entry);
      }
    }
    return results;
  }

  // ═══════════════════════════════════════════════════
  // LIFECYCLE: start / stop / reload / unload
  // ═══════════════════════════════════════════════════

  /** lifecycle: start — вызвать после init */
  start(name) {
    const entry = this.mods.get(name);
    if (!entry || entry.status !== 'active') return;
    if (typeof entry.mod.start === 'function') {
      try {
        entry.mod.start(this.game);
        entry.started = true;
        console.log(`[ModLoader] start() → "${name}"`);
      } catch(e) {
        entry.status = 'error';
        entry.error  = e.message;
        console.error(`[ModLoader] start() error "${name}":`, e);
      }
    }
    this.onUpdate?.(this.getList());
  }

  /** lifecycle: stop — без выгрузки из памяти */
  stop(name) {
    const entry = this.mods.get(name);
    if (!entry) return;
    if (typeof entry.mod.stop === 'function') {
      try { entry.mod.stop(this.game); } catch(e) {}
    }
    entry.started = false;
    entry.status  = 'stopped';
    this.onUpdate?.(this.getList());
    console.log(`[ModLoader] stop() → "${name}"`);
  }

  /** Hot reload: stop → destroy → re-init */
  async reload(name) {
    const entry = this.mods.get(name);
    if (!entry) throw new Error(`Mod "${name}" not found`);
    if (!entry._file) throw new Error(`No file stored for "${name}"`);
    console.log(`[ModLoader] 🔄 Hot reloading "${name}"…`);
    this._unmountSync(name);
    await new Promise(r => setTimeout(r, 50));
    const result = await this.loadFromFile(entry._file);
    this.game.emit('mod:hotreload', name);
    return result;
  }

  /** Полная выгрузка: stop → destroy → удаление */
  async unload(name) {
    this._unmountSync(name);
    this.onUpdate?.(this.getList());
  }

  // ═══════════════════════════════════════════════════
  // ПАРСЕРЫ
  // ═══════════════════════════════════════════════════

  async _parseJS(file) {
    const url = URL.createObjectURL(file);
    try {
      const module = await import(`${url}#t=${Date.now()}`);
      const mod    = module.mod ?? module.default;
      if (!mod?.init) throw new Error('Must export { mod } with init(game)');
      return this._buildEntry(mod, file);
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  async _parseJSON(file) {
    const config = JSON.parse(await file.text());
    const mod = {
      name:        config.name        ?? file.name,
      version:     config.version     ?? '1.0',
      author:      config.author      ?? '',
      description: config.description ?? '',
      depends:     config.depends     ?? [],
      config,
      init(game) { game.emit('mod:config', config); }
    };
    return this._buildEntry(mod, file);
  }

  async _parseZIP(file) {
    if (typeof JSZip === 'undefined') throw new Error('JSZip not loaded');
    const zip = await JSZip.loadAsync(file);

    const metaFile = zip.file('mod.json');
    if (!metaFile) throw new Error('ZIP must contain mod.json');
    const meta = JSON.parse(await metaFile.async('text'));

    const mainEntry = meta.main ?? 'main.js';
    const mainFile  = zip.file(mainEntry);
    if (!mainFile) throw new Error(`ZIP must contain ${mainEntry}`);
    const mainCode  = await mainFile.async('text');

    const assets = {};
    for (const path of Object.keys(zip.files)) {
      if (!path.startsWith('assets/') || zip.files[path].dir) continue;
      const blob = await zip.files[path].async('blob');
      assets[path.replace('assets/', '')] = URL.createObjectURL(blob);
    }

    const blobUrl = URL.createObjectURL(new Blob([mainCode], { type: 'application/javascript' }));
    try {
      const module = await import(`${blobUrl}#t=${Date.now()}`);
      const mod    = module.mod ?? module.default;
      if (!mod?.init) throw new Error('main.js must export { mod }');
      Object.assign(mod, {
        name:    meta.name    ?? mod.name,
        version: meta.version ?? mod.version,
        author:  meta.author  ?? '',
        depends: meta.depends ?? [],
        _assets: assets
      });
      return this._buildEntry(mod, file);
    } finally {
      URL.revokeObjectURL(blobUrl);
    }
  }

  // ═══════════════════════════════════════════════════
  // MOUNT / UNMOUNT
  // ═══════════════════════════════════════════════════

  _buildEntry(mod, file) {
    return {
      name:        mod.name        ?? file.name,
      version:     mod.version     ?? '1.0',
      author:      mod.author      ?? '',
      description: mod.description ?? '',
      depends:     mod.depends     ?? [],
      filename:    file.name,
      loadedAt:    new Date(),
      status:      'pending',
      started:     false,
      error:       null,
      mod,
      _file:      file,
      _blobUrls:  []
    };
  }

  _mount(entry) {
    const name = entry.name;
    if (this.mods.has(name)) this._unmountSync(name);

    this.mods.set(name, entry);
    entry.status = 'loading';

    try {
      // lifecycle: init
      entry.mod.init(this.game);
      entry.status = 'active';

      // lifecycle: start — если движок уже запущен
      if (this.game._engine?.running && typeof entry.mod.start === 'function') {
        entry.mod.start(this.game);
        entry.started = true;
      }

      const by = entry.author ? ` by ${entry.author}` : '';
      console.log(`[ModLoader] ✓ "${name}" v${entry.version}${by}`);
    } catch(e) {
      entry.status = 'error';
      entry.error  = e.message;
      console.error(`[ModLoader] ✗ "${name}":`, e);
    }

    this.onUpdate?.(this.getList());
    return entry;
  }

  _unmountSync(name) {
    const entry = this.mods.get(name);
    if (!entry) return;

    // lifecycle: stop
    if (entry.started && typeof entry.mod.stop === 'function') {
      try { entry.mod.stop(this.game); } catch(e) {}
    }
    // lifecycle: destroy
    if (typeof entry.mod.destroy === 'function') {
      try { entry.mod.destroy(this.game); } catch(e) {}
    }

    for (const url of entry._blobUrls) URL.revokeObjectURL(url);
    this._stopWatching(name);
    this.mods.delete(name);
    console.log(`[ModLoader] Unmounted "${name}"`);
  }

  // ═══════════════════════════════════════════════════
  // ЗАВИСИМОСТИ
  // ═══════════════════════════════════════════════════

  _checkDependencies(entry) {
    const missing = (entry.depends ?? []).filter(dep => !this.isLoaded(dep));
    if (missing.length) {
      throw new Error(`Missing dependencies: [${missing.join(', ')}]`);
    }
  }

  _topoSort(entries) {
    const byName  = new Map(entries.map(e => [e.name, e]));
    const visited = new Set();
    const result  = [];

    const visit = (entry) => {
      if (visited.has(entry.name)) return;
      visited.add(entry.name);
      for (const dep of (entry.depends ?? [])) {
        if (byName.has(dep)) visit(byName.get(dep));
      }
      result.push(entry);
    };

    for (const entry of entries) visit(entry);
    return result;
  }

  // ═══════════════════════════════════════════════════
  // HOT RELOAD — File System Access API (polling)
  // ═══════════════════════════════════════════════════

  /**
   * Начать следить за файлом через File System Access API handle
   * Вызови: const handle = await window.showOpenFilePicker(); watchFile(name, handle[0])
   */
  async watchFile(name, fileHandle) {
    if (typeof fileHandle?.getFile !== 'function') return false;

    const POLL_MS = 800;
    let lastMod   = (await fileHandle.getFile()).lastModified;

    const interval = setInterval(async () => {
      try {
        const file = await fileHandle.getFile();
        if (file.lastModified !== lastMod) {
          lastMod = file.lastModified;
          console.log(`[HotReload] 🔄 "${name}" changed`);
          await this.loadFromFile(file);
          this.game.emit('mod:hotreload', name);
        }
      } catch(e) {
        console.warn(`[HotReload] error watching "${name}":`, e);
      }
    }, POLL_MS);

    this._watchHandles.set(name, { fileHandle, interval });
    console.log(`[HotReload] 👁 Watching "${name}" (${POLL_MS}ms poll)`);
    return true;
  }

  _stopWatching(name) {
    const h = this._watchHandles.get(name);
    if (h) { clearInterval(h.interval); this._watchHandles.delete(name); }
  }

  stopAllWatching() {
    for (const name of [...this._watchHandles.keys()]) this._stopWatching(name);
  }

  isWatching(name) { return this._watchHandles.has(name); }

  // ═══════════════════════════════════════════════════
  // GETTERS
  // ═══════════════════════════════════════════════════

  getList()       { return [...this.mods.values()]; }
  getMod(name)    { return this.mods.get(name) ?? null; }
  isLoaded(name)  { return this.mods.get(name)?.status === 'active'; }
}
