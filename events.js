/**
 * EventEmitter — система событий игры
 */
export class EventEmitter {
  constructor() {
    this._listeners = {};
  }

  on(event, fn, priority = 0) {
    if (!this._listeners[event]) {
      this._listeners[event] = [];
    }
    this._listeners[event].push({ fn, priority });
    this._listeners[event].sort((a, b) => b.priority - a.priority);
    return this;
  }

  off(event, fn) {
    if (!this._listeners[event]) return this;
    this._listeners[event] = this._listeners[event].filter(l => l.fn !== fn);
    return this;
  }

  once(event, fn) {
    const wrapper = (...args) => {
      fn(...args);
      this.off(event, wrapper);
    };
    return this.on(event, wrapper);
  }

  emit(event, ...args) {
    if (!this._listeners[event]) return;
    for (const listener of [...this._listeners[event]]) {
      try {
        listener.fn(...args);
      } catch (e) {
        console.error(`[Events] Error in handler for "${event}":`, e);
      }
    }
  }

  getListeners(event) {
    return this._listeners[event] || [];
  }
}
