/**
 * AssetSystem — загрузка и кэш ресурсов
 *
 * Поддерживает:
 *   Текстуры  — PNG, JPG, GIF, SVG, WebP
 *   Звуки     — MP3, OGG, WAV
 *   JSON-данные
 *   Blob URL  — из ZIP-мода
 *
 * Использование в моде:
 *
 *   // Загрузить из URL
 *   const img = await game.assets.loadTexture('player', '/assets/player.png');
 *
 *   // Загрузить из File (drag-and-drop)
 *   const img = await game.assets.loadTextureFromFile('hero', file);
 *
 *   // Получить из кэша
 *   const img = game.assets.get('player');
 *
 *   // Звук
 *   const snd = await game.assets.loadSound('boom', '/sounds/boom.mp3');
 *   game.assets.play('boom');
 *
 *   // Пакетная загрузка
 *   await game.assets.loadAll({
 *     textures: { player: '/img/player.png', tile: '/img/tile.png' },
 *     sounds:   { jump: '/snd/jump.mp3' }
 *   });
 */
export class AssetSystem {
  constructor() {
    this._cache    = new Map();  // name -> asset
    this._loading  = new Map();  // name -> Promise
    this._progress = { total: 0, loaded: 0, failed: 0 };
  }

  // ═══════════════════════════════════════════════════
  // ТЕКСТУРЫ
  // ═══════════════════════════════════════════════════

  /**
   * Загрузить текстуру по URL
   * @returns {Promise<HTMLImageElement>}
   */
  loadTexture(name, url) {
    if (this._cache.has(name)) return Promise.resolve(this._cache.get(name).data);
    if (this._loading.has(name)) return this._loading.get(name);

    this._progress.total++;
    const promise = new Promise((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        this._store(name, 'texture', img, url);
        this._progress.loaded++;
        resolve(img);
      };
      img.onerror = (e) => {
        this._progress.failed++;
        this._loading.delete(name);
        reject(new Error(`[Assets] Failed to load texture "${name}" from ${url}`));
      };
      img.src = url;
    });

    this._loading.set(name, promise);
    return promise;
  }

  /**
   * Загрузить текстуру из File объекта
   * @returns {Promise<HTMLImageElement>}
   */
  loadTextureFromFile(name, file) {
    const url = URL.createObjectURL(file);
    return this.loadTexture(name, url).then(img => {
      // Помечаем как blob для последующей очистки
      this._cache.get(name)._blobUrl = url;
      return img;
    });
  }

  /**
   * Загрузить текстуру из base64
   */
  loadTextureFromBase64(name, base64, mimeType = 'image/png') {
    const url = `data:${mimeType};base64,${base64}`;
    return this.loadTexture(name, url);
  }

  // ═══════════════════════════════════════════════════
  // ЗВУКИ
  // ═══════════════════════════════════════════════════

  /**
   * Загрузить звук по URL
   * @returns {Promise<HTMLAudioElement>}
   */
  loadSound(name, url) {
    if (this._cache.has(name)) return Promise.resolve(this._cache.get(name).data);
    if (this._loading.has(name)) return this._loading.get(name);

    this._progress.total++;
    const promise = new Promise((resolve, reject) => {
      const audio = new Audio();
      audio.preload = 'auto';
      audio.oncanplaythrough = () => {
        this._store(name, 'sound', audio, url);
        this._progress.loaded++;
        this._loading.delete(name);
        resolve(audio);
      };
      audio.onerror = () => {
        this._progress.failed++;
        this._loading.delete(name);
        reject(new Error(`[Assets] Failed to load sound "${name}"`));
      };
      audio.src = url;
    });

    this._loading.set(name, promise);
    return promise;
  }

  loadSoundFromFile(name, file) {
    const url = URL.createObjectURL(file);
    return this.loadSound(name, url).then(audio => {
      this._cache.get(name)._blobUrl = url;
      return audio;
    });
  }

  /**
   * Воспроизвести звук
   * @param {string} name
   * @param {object} opts — { volume=1, loop=false }
   */
  play(name, { volume = 1, loop = false } = {}) {
    const asset = this._cache.get(name);
    if (!asset || asset.type !== 'sound') {
      console.warn(`[Assets] Sound "${name}" not found`);
      return null;
    }
    // Клонируем для одновременного воспроизведения
    const clone = asset.data.cloneNode();
    clone.volume = Math.max(0, Math.min(1, volume));
    clone.loop   = loop;
    clone.play().catch(() => {}); // игнорируем autoplay policy
    return clone;
  }

  /**
   * Остановить все экземпляры звука
   */
  stop(name) {
    const asset = this._cache.get(name);
    if (asset?.type === 'sound') {
      asset.data.pause();
      asset.data.currentTime = 0;
    }
  }

  // ═══════════════════════════════════════════════════
  // JSON / RAW DATA
  // ═══════════════════════════════════════════════════

  async loadJSON(name, url) {
    if (this._cache.has(name)) return this._cache.get(name).data;
    this._progress.total++;
    try {
      const res  = await fetch(url);
      const data = await res.json();
      this._store(name, 'json', data, url);
      this._progress.loaded++;
      return data;
    } catch(e) {
      this._progress.failed++;
      throw new Error(`[Assets] Failed to load JSON "${name}": ${e.message}`);
    }
  }

  /**
   * Сохранить произвольные данные в кэш вручную
   */
  set(name, data, type = 'raw') {
    this._store(name, type, data, null);
    return this;
  }

  // ═══════════════════════════════════════════════════
  // ПАКЕТНАЯ ЗАГРУЗКА
  // ═══════════════════════════════════════════════════

  /**
   * Загрузить несколько ресурсов сразу
   * @param {object} manifest
   * @param {function} onProgress — fn(loaded, total)
   * @returns {Promise<object>} — { name: asset, ... }
   *
   * @example
   * await game.assets.loadAll({
   *   textures: { player: '/img/player.png' },
   *   sounds:   { jump: '/snd/jump.ogg' },
   *   json:     { level1: '/data/level1.json' }
   * }, (l, t) => console.log(`${l}/${t}`));
   */
  async loadAll(manifest, onProgress) {
    const tasks = [];

    for (const [name, url] of Object.entries(manifest.textures ?? {})) {
      tasks.push({ name, type: 'texture', url });
    }
    for (const [name, url] of Object.entries(manifest.sounds ?? {})) {
      tasks.push({ name, type: 'sound', url });
    }
    for (const [name, url] of Object.entries(manifest.json ?? {})) {
      tasks.push({ name, type: 'json', url });
    }

    let done = 0;
    const results = {};

    await Promise.allSettled(tasks.map(async task => {
      try {
        let asset;
        if      (task.type === 'texture') asset = await this.loadTexture(task.name, task.url);
        else if (task.type === 'sound')   asset = await this.loadSound(task.name, task.url);
        else if (task.type === 'json')    asset = await this.loadJSON(task.name, task.url);
        results[task.name] = asset;
      } catch(e) {
        console.error(e.message);
      } finally {
        done++;
        onProgress?.(done, tasks.length);
      }
    }));

    return results;
  }

  // ═══════════════════════════════════════════════════
  // ДОСТУП К КЭШУ
  // ═══════════════════════════════════════════════════

  /** Получить ресурс из кэша */
  get(name) {
    return this._cache.get(name)?.data ?? null;
  }

  /** Проверить наличие */
  has(name) {
    return this._cache.has(name);
  }

  /** Удалить ресурс и освободить blob URL если есть */
  unload(name) {
    const asset = this._cache.get(name);
    if (!asset) return;
    if (asset._blobUrl) URL.revokeObjectURL(asset._blobUrl);
    this._cache.delete(name);
  }

  /** Выгрузить все ресурсы добавленные модом */
  unloadByMod(modName) {
    for (const [name, asset] of this._cache) {
      if (asset.modName === modName) this.unload(name);
    }
  }

  /** Список всех загруженных ресурсов */
  getList() {
    return [...this._cache.values()].map(a => ({
      name:    a.name,
      type:    a.type,
      url:     a.url,
      modName: a.modName,
      size:    a.size
    }));
  }

  get progress() { return { ...this._progress }; }

  // ─── Внутренние ───────────────────────────────────
  _store(name, type, data, url, modName = '') {
    this._cache.set(name, { name, type, data, url, modName, _blobUrl: null });
    this._loading.delete(name);
  }

  /**
   * Нарисовать текстуру на canvas ctx
   * Хелпер для удобства в моде:
   *   game.assets.draw(ctx, 'player', x, y, w, h)
   */
  draw(ctx, name, x, y, w, h) {
    const img = this.get(name);
    if (!img || !(img instanceof HTMLImageElement)) return;
    if (w !== undefined && h !== undefined) {
      ctx.drawImage(img, x, y, w, h);
    } else {
      ctx.drawImage(img, x, y);
    }
  }
}
