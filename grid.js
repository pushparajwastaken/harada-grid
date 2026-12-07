// @ts-check
// Harada grid model: pure data + storage helpers. No DOM access.
// Loaded as a classic <script> in the browser (exposes `Harada`) and via require() in tests.

/**
 * @typedef {{ text: string, done: boolean }} Action
 * @typedef {{ goal: string, actions: Action[] }} Area
 * @typedef {{ id: string, title: string, createdAt: number, updatedAt: number, main: string, areas: Area[] }} Grid
 * @typedef {'landscape' | 'portrait'} Orientation
 * @typedef {'a4' | 'letter' | 'a3'} Paper
 * @typedef {{ version: number, activeId: string | null, grids: Grid[], orientation: Orientation, paper: Paper }} State
 * @typedef {{ kind: 'main' } | { kind: 'goal', area: number } | { kind: 'action', area: number, index: number }} CellRef
 */

(function (root) {
  'use strict';

  var STORAGE_KEY = 'harada.v1';
  var AREAS = 8;
  var ACTIONS = 8;
  var LIMITS = { main: 80, goal: 80, action: 140, title: 60 };

  /** Position 0..8 within a 3×3 (4 = centre) → slot 0..7. */
  function slotOf(pos) {
    return pos < 4 ? pos : pos - 1;
  }

  /** Slot 0..7 → position 0..8 within a 3×3. */
  function posOf(slot) {
    return slot < 4 ? slot : slot + 1;
  }

  /**
   * What a cell of the 9×9 holds. `block` and `cell` are 0..8 in reading order.
   * @param {number} block
   * @param {number} cell
   * @returns {CellRef}
   */
  function cellAt(block, cell) {
    if (block === 4 && cell === 4) return { kind: 'main' };
    if (block === 4) return { kind: 'goal', area: slotOf(cell) };
    if (cell === 4) return { kind: 'goal', area: slotOf(block) };
    return { kind: 'action', area: slotOf(block), index: slotOf(cell) };
  }

  function uid() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  /** @param {unknown} v @param {number} max */
  function cleanText(v, max) {
    if (typeof v !== 'string') return '';
    return v.replace(/\r\n?/g, '\n').trim().slice(0, max);
  }

  /** @returns {Area} */
  function emptyArea() {
    var actions = [];
    for (var i = 0; i < ACTIONS; i++) actions.push({ text: '', done: false });
    return { goal: '', actions: actions };
  }

  /**
   * @param {string} [main]
   * @param {string} [title]
   * @returns {Grid}
   */
  function createGrid(main, title) {
    var areas = [];
    for (var i = 0; i < AREAS; i++) areas.push(emptyArea());
    var m = cleanText(main, LIMITS.main);
    var now = Date.now();
    return {
      id: uid(),
      title: cleanText(title, LIMITS.title) || m.split('\n')[0].slice(0, LIMITS.title) || 'Untitled',
      createdAt: now,
      updatedAt: now,
      main: m,
      areas: areas
    };
  }

  /** @returns {State} */
  function createState() {
    return { version: 1, activeId: null, grids: [], orientation: 'landscape', paper: 'a4' };
  }

  /** @param {CellRef} ref */
  function limitFor(ref) {
    return LIMITS[ref.kind];
  }

  /** @param {Grid} grid @param {CellRef} ref */
  function getText(grid, ref) {
    if (ref.kind === 'main') return grid.main;
    if (ref.kind === 'goal') return grid.areas[ref.area].goal;
    return grid.areas[ref.area].actions[ref.index].text;
  }

  /**
   * Set a cell's text. Empty text clears the cell (and un-ticks an action).
   * @param {Grid} grid @param {CellRef} ref @param {string} text
   */
  function setText(grid, ref, text) {
    var t = cleanText(text, limitFor(ref));
    if (ref.kind === 'main') grid.main = t;
    else if (ref.kind === 'goal') grid.areas[ref.area].goal = t;
    else {
      var a = grid.areas[ref.area].actions[ref.index];
      a.text = t;
      if (!t) a.done = false;
    }
    grid.updatedAt = Date.now();
  }

  /**
   * Toggle an action's completion. Empty actions cannot be completed.
   * @param {Grid} grid @param {number} area @param {number} index
   * @returns {boolean} new done value
   */
  function toggleDone(grid, area, index) {
    var a = grid.areas[area].actions[index];
    if (!a.text) return (a.done = false);
    a.done = !a.done;
    grid.updatedAt = Date.now();
    return a.done;
  }

  /** @param {Grid} grid @param {number} area */
  function areaProgress(grid, area) {
    var acts = grid.areas[area].actions;
    var done = 0, filled = 0;
    for (var i = 0; i < acts.length; i++) {
      if (acts[i].text) filled++;
      if (acts[i].done) done++;
    }
    return { done: done, filled: filled };
  }

  /** @param {Grid} grid */
  function progress(grid) {
    var done = 0, filled = 0;
    for (var i = 0; i < AREAS; i++) {
      var p = areaProgress(grid, i);
      done += p.done;
      filled += p.filled;
    }
    return { done: done, filled: filled, total: AREAS * ACTIONS };
  }

  /** @param {State} state */
  function activeGrid(state) {
    for (var i = 0; i < state.grids.length; i++) {
      if (state.grids[i].id === state.activeId) return state.grids[i];
    }
    return state.grids[0] || null;
  }

  /** @param {State} state @param {Grid} grid */
  function addGrid(state, grid) {
    state.grids.push(grid);
    state.activeId = grid.id;
    return grid;
  }

  /** @param {State} state @param {string} id @param {string} title */
  function renameGrid(state, id, title) {
    var g = state.grids.find(function (x) { return x.id === id; });
    if (!g) return;
    g.title = cleanText(title, LIMITS.title).replace(/\n/g, ' ') || 'Untitled';
    g.updatedAt = Date.now();
  }

  /** @param {State} state @param {string} id */
  function removeGrid(state, id) {
    var idx = state.grids.findIndex(function (x) { return x.id === id; });
    if (idx === -1) return;
    state.grids.splice(idx, 1);
    if (state.activeId === id) {
      var next = state.grids[Math.min(idx, state.grids.length - 1)];
      state.activeId = next ? next.id : null;
    }
  }

  /**
   * Coerce anything (old/corrupt storage) into a valid State.
   * @param {any} raw
   * @returns {State}
   */
  function normalize(raw) {
    var state = createState();
    if (!raw || typeof raw !== 'object' || !Array.isArray(raw.grids)) return state;
    var seen = {};
    raw.grids.forEach(function (/** @type {any} */ g) {
      if (!g || typeof g !== 'object') return;
      var grid = createGrid(g.main, g.title);
      if (typeof g.id === 'string' && g.id && !seen[g.id]) grid.id = g.id;
      seen[grid.id] = true;
      if (typeof g.createdAt === 'number') grid.createdAt = g.createdAt;
      if (typeof g.updatedAt === 'number') grid.updatedAt = g.updatedAt;
      var areas = Array.isArray(g.areas) ? g.areas : [];
      for (var i = 0; i < AREAS; i++) {
        var src = areas[i] && typeof areas[i] === 'object' ? areas[i] : {};
        grid.areas[i].goal = cleanText(src.goal, LIMITS.goal);
        var acts = Array.isArray(src.actions) ? src.actions : [];
        for (var j = 0; j < ACTIONS; j++) {
          var a = acts[j] && typeof acts[j] === 'object' ? acts[j] : {};
          var text = cleanText(a.text, LIMITS.action);
          grid.areas[i].actions[j] = { text: text, done: !!text && a.done === true };
        }
      }
      state.grids.push(grid);
    });
    var active = state.grids.find(function (x) { return x.id === raw.activeId; });
    state.activeId = active ? active.id : (state.grids[0] ? state.grids[0].id : null);
    state.orientation = raw.orientation === 'portrait' ? 'portrait' : 'landscape';
    state.paper = raw.paper === 'letter' || raw.paper === 'a3' ? raw.paper : 'a4';
    return state;
  }

  /**
   * @param {{ getItem(k: string): string | null }} storage
   * @returns {State}
   */
  function load(storage) {
    try {
      var s = storage.getItem(STORAGE_KEY);
      return normalize(s ? JSON.parse(s) : null);
    } catch (e) {
      return createState();
    }
  }

  /**
   * @param {{ setItem(k: string, v: string): void }} storage
   * @param {State} state
   * @returns {boolean} false if the browser refused to store
   */
  function save(storage, state) {
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify(state));
      return true;
    } catch (e) {
      return false;
    }
  }

  var api = {
    STORAGE_KEY: STORAGE_KEY, AREAS: AREAS, ACTIONS: ACTIONS, LIMITS: LIMITS,
    slotOf: slotOf, posOf: posOf, cellAt: cellAt,
    createGrid: createGrid, createState: createState, limitFor: limitFor,
    getText: getText, setText: setText, toggleDone: toggleDone,
    areaProgress: areaProgress, progress: progress,
    activeGrid: activeGrid, addGrid: addGrid, renameGrid: renameGrid, removeGrid: removeGrid,
    normalize: normalize, load: load, save: save
  };

  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Harada = api;
})(this);
