// @ts-check
// UI: rendering, inline editing, grid switching, print preview. All data stays in localStorage.

(function () {
  'use strict';

  /** @type {typeof import('./grid.js')} */
  var H = /** @type {any} */ (window).Harada;

  // ---- storage (falls back to memory if the browser blocks localStorage) ----
  /** @type {{ getItem(k: string): string | null, setItem(k: string, v: string): void }} */
  var store;
  try {
    store = window.localStorage;
    store.getItem(H.STORAGE_KEY);
  } catch (e) {
    var mem = /** @type {Record<string, string>} */ ({});
    store = {
      getItem: function (k) { return k in mem ? mem[k] : null; },
      setItem: function (k, v) { mem[k] = v; throw new Error('storage unavailable'); }
    };
  }

  var state = H.load(store);
  var creating = false; // showing the "new goal" prompt while grids already exist
  var previewAuto = false; // preview opened by Ctrl+P rather than the Print button

  // Font ranges for fitting text: [max, min, step].
  var FIT_SCREEN = { main: [20, 11, 1], goal: [15, 10, 1], action: [13, 9, 0.5] };
  var FIT_PRINT = { main: [12, 6, 0.25], goal: [9, 6, 0.25], action: [7.5, 5, 0.25] };

  /** @param {string} id */
  function $(id) { return /** @type {HTMLElement} */ (document.getElementById(id)); }

  var bar = $('bar');
  var titleEl = /** @type {HTMLInputElement} */ ($('title'));
  var picker = /** @type {HTMLSelectElement} */ ($('picker'));
  var notice = $('notice');
  var count = $('count');
  var start = $('start');
  var startForm = /** @type {HTMLFormElement} */ ($('start-form'));
  var startInput = /** @type {HTMLInputElement} */ ($('start-input'));
  var scroller = $('scroller');
  var gridEl = $('grid');
  var preview = $('preview');
  var stage = $('preview-stage');
  var frame = $('sheet-frame');
  var sheet = $('sheet');
  var paperEl = /** @type {HTMLSelectElement} */ ($('paper'));

  /** @param {string} tag @param {string} [cls] @param {string} [text] */
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function persist() {
    var ok = H.save(store, state);
    notice.textContent = ok ? '' : 'Not saved: browser storage unavailable';
  }

  function grid() {
    return H.activeGrid(state);
  }

  // ---- grid skeleton + painting ----

  /** Create the 9 blocks × 9 cells once; painting later only updates their contents. */
  function buildSkeleton(container, interactive) {
    container.textContent = '';
    for (var b = 0; b < 9; b++) {
      var block = el('div', 'block');
      block.dataset.b = String(b);
      for (var c = 0; c < 9; c++) {
        var cell = el('div', 'cell');
        cell.dataset.b = String(b);
        cell.dataset.c = String(c);
        if (interactive) {
          cell.tabIndex = 0;
          cell.setAttribute('role', 'gridcell');
        }
        block.appendChild(cell);
      }
      container.appendChild(block);
    }
  }

  /** @param {HTMLElement} cell */
  function refOf(cell) {
    return H.cellAt(Number(cell.dataset.b), Number(cell.dataset.c));
  }

  /**
   * @param {HTMLElement} container
   * @param {import('./grid.js').Grid} g
   * @param {boolean} forPrint
   */
  function paint(container, g, forPrint) {
    var blocks = container.children;
    for (var b = 0; b < 9; b++) {
      var block = /** @type {HTMLElement} */ (blocks[b]);
      block.className = 'block' + (b === 4 ? ' centre' : ' a' + H.slotOf(b));
      var cells = block.children;
      for (var c = 0; c < 9; c++) paintCell(/** @type {HTMLElement} */ (cells[c]), g, forPrint);
    }
  }

  /** @param {HTMLElement} cell @param {import('./grid.js').Grid} g @param {boolean} forPrint */
  function paintCell(cell, g, forPrint) {
    var ref = H.cellAt(Number(cell.dataset.b), Number(cell.dataset.c));
    var text = H.getText(g, ref);
    var p = ref.kind === 'goal' ? H.areaProgress(g, ref.area) : null;
    var done = ref.kind === 'action' && g.areas[ref.area].actions[ref.index].done;
    // Leave unchanged cells untouched so a click that blurs an editor still lands.
    var sig = JSON.stringify([text, done, p]);
    if (cell.dataset.sig === sig) return;
    cell.dataset.sig = sig;

    var cls = 'cell ' + ref.kind;
    cell.textContent = '';

    if (ref.kind !== 'main') cls += ' a' + ref.area;
    if (!text) cls += ' empty';

    var t = el('div', 't', text);
    if (!text && !forPrint) {
      if (ref.kind === 'main') t.appendChild(el('span', 'ph', 'Main goal'));
      if (ref.kind === 'goal') t.appendChild(el('span', 'ph', 'Area ' + (ref.area + 1)));
    }
    cell.appendChild(t);

    if (ref.kind === 'action' && text) {
      if (done) cls += ' done';
      var tick = el(forPrint ? 'span' : 'button', 'tick');
      if (!forPrint) {
        tick.setAttribute('type', 'button');
        tick.setAttribute('aria-pressed', String(done));
        tick.setAttribute('aria-label', done ? 'Mark not done' : 'Mark done');
      }
      cell.appendChild(tick);
    }

    // Area progress, on the goal cell of each outer block.
    if (p && Number(cell.dataset.b) !== 4) {
      if (p.filled) cell.appendChild(el('span', 'meta', p.done + '/' + p.filled));
    }

    cell.className = cls;
    if (!forPrint) {
      cell.title = text;
      cell.setAttribute('aria-label', (ref.kind === 'main' ? 'Main goal' : ref.kind === 'goal' ? 'Area ' + (ref.area + 1) : 'Action') + (text ? ': ' + text : ', empty'));
    }
  }

  /**
   * Shrink each cell's text until it fits (or reaches the minimum size).
   * @param {HTMLElement} container
   * @param {Record<string, number[]>} ranges
   * @param {string} unit
   */
  function fit(container, ranges, unit) {
    var nodes = container.querySelectorAll('.cell .t');
    for (var i = 0; i < nodes.length; i++) {
      var t = /** @type {HTMLElement} */ (nodes[i]);
      var cell = /** @type {HTMLElement} */ (t.parentElement);
      var r = ranges[refOf(cell).kind];
      fitOne(t, r[0], r[1], r[2], unit);
    }
  }

  /** @param {HTMLElement} t @param {number} max @param {number} min @param {number} step @param {string} unit */
  function fitOne(t, max, min, step, unit) {
    var s = max;
    // Shrink before breaking words: measure with normal wrapping so long words register as overflow.
    t.style.overflowWrap = 'normal';
    t.style.fontSize = s + unit;
    while (s > min && (t.scrollHeight > t.clientHeight + 1 || t.scrollWidth > t.clientWidth + 1)) {
      s = Math.max(min, s - step);
      t.style.fontSize = s + unit;
    }
    if (t.scrollWidth > t.clientWidth + 1) t.style.overflowWrap = 'anywhere';
    t.classList.toggle('clamped', t.scrollHeight > t.clientHeight + 1);
  }

  // ---- top-level render ----

  function render() {
    var g = grid();
    var showStart = !g || creating;
    start.hidden = !showStart;
    bar.hidden = showStart;
    scroller.hidden = showStart;
    $('start-cancel-hint').hidden = !g;

    if (showStart) {
      startInput.focus();
      return;
    }
    if (!g) return;

    if (document.activeElement !== titleEl) titleEl.value = g.title;
    document.title = g.title + ' · Harada';

    picker.hidden = state.grids.length < 2;
    picker.textContent = '';
    state.grids.forEach(function (x) {
      var o = /** @type {HTMLOptionElement} */ (el('option', '', x.title));
      o.value = x.id;
      o.selected = x.id === g.id;
      picker.appendChild(o);
    });

    var p = H.progress(g);
    count.textContent = p.done + '/' + p.total;
    renderNextHint(g, p);

    if (!gridEl.children.length) buildSkeleton(gridEl, true);
    paint(gridEl, g, false);
    fit(gridEl, FIT_SCREEN, 'px');
  }

  /**
   * One-line guidance for a fresh grid; disappears once the grid is under way.
   * @param {import('./grid.js').Grid} g @param {{ filled: number }} p
   */
  function renderNextHint(g, p) {
    var hint = $('next-hint');
    var goals = g.areas.filter(function (a) { return a.goal; }).length;
    var text = '';
    if (!g.main) text = 'Start in the black centre cell: click it and write your main goal.';
    else if (!goals) text = 'Next: click the 8 coloured cells around your goal and name the areas that would make it happen.';
    else if (!p.filled) text = 'Next: click the empty cells around each coloured area and add 8 small, concrete actions.';
    hint.textContent = text;
    hint.hidden = !text;
  }

  // ---- help ----

  var help = /** @type {HTMLDialogElement} */ ($('help'));
  var helpButtons = document.querySelectorAll('.help-open');
  for (var hb = 0; hb < helpButtons.length; hb++) {
    helpButtons[hb].addEventListener('click', function () {
      if (editing) commit(true);
      help.showModal();
    });
  }
  // Clicking the dimmed backdrop (outside the box) closes it too.
  help.addEventListener('click', function (e) {
    if (e.target !== help) return;
    var r = help.getBoundingClientRect();
    var inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
    if (!inside) help.close();
  });

  // ---- inline editing ----

  /** @type {{ cell: HTMLElement, ta: HTMLTextAreaElement, closed: boolean } | null} */
  var editing = null;

  /** @param {HTMLElement} cell */
  function startEdit(cell) {
    var g = grid();
    if (!g) return;
    if (editing) commit(true);
    var ref = refOf(cell);
    var ta = /** @type {HTMLTextAreaElement} */ (el('textarea', 'editor'));
    ta.value = H.getText(g, ref);
    ta.maxLength = H.limitFor(ref);
    ta.spellcheck = true;
    ta.setAttribute('aria-label', cell.getAttribute('aria-label') || 'Edit cell');
    var counter = el('span', 'counter');
    cell.classList.add('editing');
    cell.appendChild(ta);
    cell.appendChild(counter);
    var ed = { cell: cell, ta: ta, closed: false };
    editing = ed;

    function grow() {
      ta.style.height = 'auto';
      ta.style.height = Math.max(cell.clientHeight, ta.scrollHeight + 2) + 'px';
      var n = ta.value.length;
      counter.textContent = n > ta.maxLength * 0.7 ? n + '/' + ta.maxLength : '';
    }
    ta.addEventListener('input', grow);
    ta.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        commit(true);
        cell.focus();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        cancel();
        cell.focus();
      } else if (e.key === 'Tab') {
        e.preventDefault();
        var next = neighbour(cell, e.shiftKey ? -1 : 1);
        commit(true);
        startEdit(next);
      }
    });
    ta.addEventListener('blur', function () {
      if (editing === ed) commit(true);
    });
    ta.focus();
    ta.setSelectionRange(ta.value.length, ta.value.length);
    grow();
  }

  /** @param {boolean} rerender */
  function commit(rerender) {
    var ed = editing;
    var g = grid();
    if (!ed || ed.closed || !g) return;
    ed.closed = true;
    editing = null;
    delete ed.cell.dataset.sig; // force repaint to remove the editor
    var ref = refOf(ed.cell);
    var wasTitleFromMain = ref.kind === 'main' && (g.title === 'Untitled' || g.title === g.main.split('\n')[0]);
    if (ed.ta.value.trim() !== H.getText(g, ref)) {
      H.setText(g, ref, ed.ta.value);
      if (wasTitleFromMain && g.main) H.renameGrid(state, g.id, g.main.split('\n')[0]);
      persist();
    }
    if (rerender) render();
  }

  function cancel() {
    if (!editing) return;
    editing.closed = true;
    delete editing.cell.dataset.sig;
    editing = null;
    render();
  }

  /** Next/previous cell in block-by-block order. @param {HTMLElement} cell @param {number} dir */
  function neighbour(cell, dir) {
    var i = Number(cell.dataset.b) * 9 + Number(cell.dataset.c);
    i = (i + dir + 81) % 81;
    return /** @type {HTMLElement} */ (gridEl.children[Math.floor(i / 9)].children[i % 9]);
  }

  /** @param {EventTarget | null} target */
  function cellFrom(target) {
    var n = /** @type {HTMLElement | null} */ (target);
    return n && n.closest ? /** @type {HTMLElement | null} */ (n.closest('.cell')) : null;
  }

  /** @param {HTMLElement} cell */
  function toggle(cell) {
    var g = grid();
    var ref = refOf(cell);
    if (!g || ref.kind !== 'action') return;
    H.toggleDone(g, ref.area, ref.index);
    persist();
    render();
  }

  gridEl.addEventListener('click', function (e) {
    var target = /** @type {HTMLElement} */ (e.target);
    var cell = cellFrom(target);
    if (!cell) return;
    if (target.classList.contains('tick')) {
      toggle(cell);
      return;
    }
    if (target.classList.contains('editor')) return;
    startEdit(cell);
  });

  gridEl.addEventListener('keydown', function (e) {
    var target = /** @type {HTMLElement} */ (e.target);
    if (!target.classList.contains('cell')) return;
    if (e.key === 'Enter' || e.key === 'F2') {
      e.preventDefault();
      startEdit(target);
    } else if (e.key === ' ' && refOf(target).kind === 'action' && !target.classList.contains('empty')) {
      e.preventDefault();
      toggle(target);
      target.focus();
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      var g = grid();
      if (!g) return;
      e.preventDefault();
      H.setText(g, refOf(target), '');
      persist();
      render();
    }
  });

  // ---- header ----

  titleEl.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' || e.key === 'Escape') {
      if (e.key === 'Escape') titleEl.value = (grid() || { title: '' }).title;
      titleEl.blur();
    }
  });
  titleEl.addEventListener('blur', function () {
    var g = grid();
    if (!g) return;
    if (titleEl.value.trim() !== g.title) {
      H.renameGrid(state, g.id, titleEl.value);
      persist();
    }
    render();
  });

  picker.addEventListener('change', function () {
    state.activeId = picker.value;
    persist();
    render();
  });

  $('new').addEventListener('click', function () {
    creating = true;
    startInput.value = '';
    render();
  });

  $('delete').addEventListener('click', function () {
    var g = grid();
    if (!g) return;
    if (!window.confirm('Delete “' + g.title + '”? This cannot be undone.')) return;
    H.removeGrid(state, g.id);
    persist();
    render();
  });

  startForm.addEventListener('submit', function (e) {
    e.preventDefault();
    var v = startInput.value.trim();
    if (!v) return;
    H.addGrid(state, H.createGrid(v));
    creating = false;
    startInput.value = '';
    persist();
    render();
  });
  startInput.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && grid()) {
      creating = false;
      render();
    }
  });

  // ---- print preview ----

  // @page size cannot be toggled by a class, so it lives in its own <style> element.
  var pageStyle = document.createElement('style');
  document.head.appendChild(pageStyle);

  // Paper in mm (portrait), its @page keyword, label, and print scale.
  // A3 is exactly √2 × A4, so it reuses the A4-sized layout scaled up: same design, bigger type.
  var PAPERS = {
    a4: { w: 210, h: 297, css: 'A4', label: 'A4', k: 1 },
    letter: { w: 215.9, h: 279.4, css: 'letter', label: 'US Letter', k: 1 },
    a3: { w: 297, h: 420, css: 'A3', label: 'A3', k: Math.SQRT2 }
  };
  var MARGIN = 8; // mm, every side
  var currentPage = { w: 297, h: 210, k: 1 }; // mm, set by applyPage()

  function applyPage() {
    var o = state.orientation;
    var p = PAPERS[state.paper];
    var pageW = o === 'portrait' ? p.w : p.h;
    var pageH = o === 'portrait' ? p.h : p.w;
    currentPage = { w: pageW, h: pageH, k: p.k };
    pageStyle.textContent = '@page { size: ' + p.css + ' ' + o + '; margin: ' + MARGIN + 'mm; }';
    sheet.className = 'sheet ' + o;
    // Layout size = printable area ÷ print scale; 1mm spare height guards against rounding onto a 2nd page.
    sheet.style.width = ((pageW - 2 * MARGIN) / p.k).toFixed(2) + 'mm';
    sheet.style.height = ((pageH - 2 * MARGIN - 1) / p.k).toFixed(2) + 'mm';
    sheet.style.setProperty('--k', String(p.k));
    var btns = document.querySelectorAll('[data-orientation]');
    for (var i = 0; i < btns.length; i++) {
      btns[i].setAttribute('aria-pressed', String(btns[i].getAttribute('data-orientation') === o));
    }
    paperEl.value = state.paper;
    $('preview-label').textContent = 'Print preview · ' + p.label + ' ' + o;
  }

  function buildSheet() {
    var g = grid();
    if (!g) return false;
    var p = H.progress(g);
    applyPage();
    sheet.textContent = '';

    var head = el('header', 'sheet-head');
    var goal = el('div', 'sheet-goal');
    goal.appendChild(el('div', 'label', 'Main goal'));
    var gt = el('div', 'goal-text', g.main || ' ');
    goal.appendChild(gt);
    var meta = el('div', 'sheet-meta');
    meta.appendChild(el('div', 'sheet-title', g.title));
    meta.appendChild(el('div', '', new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })));
    meta.appendChild(el('div', '', 'Done ' + p.done + ' / ' + p.total));
    head.appendChild(goal);
    head.appendChild(meta);

    var sg = el('div', 'grid sheet-grid');
    buildSkeleton(sg, false);
    paint(sg, g, true);

    var key = el('footer', 'sheet-key');
    for (var i = 0; i < H.AREAS; i++) {
      var k = el('span', 'key a' + i);
      k.appendChild(el('i', 'sw'));
      k.appendChild(el('span', g.areas[i].goal ? '' : 'muted', (i + 1) + ' ' + (g.areas[i].goal.split('\n')[0] || 'Area ' + (i + 1))));
      key.appendChild(k);
    }
    key.appendChild(el('span', 'brand', 'Harada · Open Window 64'));

    sheet.appendChild(head);
    sheet.appendChild(sg);
    sheet.appendChild(key);

    // Lay out at true size (transform does not affect measurement), then fit text.
    sheet.style.transform = 'none';
    fitOne(gt, 20, 11, 0.5, 'pt');
    fit(sg, FIT_PRINT, 'pt');
    return true;
  }

  function scalePreview() {
    if (preview.hidden) return;
    var w = sheet.offsetWidth, h = sheet.offsetHeight;
    var s = Math.min((stage.clientWidth - 32) / w, (stage.clientHeight - 32) / h, 1.6);
    s = Math.max(s, 0.2);
    sheet.style.transform = 'scale(' + s + ')';
    frame.style.width = w * s + 'px';
    frame.style.height = h * s + 'px';
  }

  function openPreview() {
    if (editing) commit(true);
    preview.hidden = false;
    document.body.classList.add('previewing');
    if (!buildSheet()) {
      closePreview();
      return false;
    }
    scalePreview();
    return true;
  }

  function closePreview() {
    preview.hidden = true;
    document.body.classList.remove('previewing');
    previewAuto = false;
  }

  $('orientation').addEventListener('click', function (e) {
    var b = /** @type {HTMLElement} */ (e.target).closest('[data-orientation]');
    var o = b && b.getAttribute('data-orientation');
    if (o !== 'landscape' && o !== 'portrait') return;
    if (o === state.orientation) return;
    state.orientation = o;
    persist();
    buildSheet();
    scalePreview();
  });

  paperEl.addEventListener('change', function () {
    var v = paperEl.value;
    if (v !== 'a4' && v !== 'letter' && v !== 'a3') return;
    state.paper = v;
    persist();
    buildSheet();
    scalePreview();
  });

  // ---- download as PNG (drawn locally from the laid-out sheet) ----

  var downloadBtn = /** @type {HTMLButtonElement} */ ($('preview-download'));

  /** @param {string} s */
  function slug(s) {
    return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'grid';
  }

  downloadBtn.addEventListener('click', function () {
    var g = grid();
    if (!g || downloadBtn.disabled) return;
    var PX = 96 / 25.4; // CSS px per mm
    var k = currentPage.k;
    // The sheet is laid out at 1/k of the paper (A3); draw the page at that size.
    var pageW = currentPage.w / k * PX, pageH = currentPage.h / k * PX;
    // ~3400px on the long side (≈ 300 dpi on A4), and under mobile canvas size limits.
    var ratio = Math.min(3400 / Math.max(pageW, pageH), Math.sqrt(12e6 / (pageW * pageH)));
    var canvas = /** @type {any} */ (window).HaradaExport.sheetToCanvas(sheet, {
      pageW: pageW, pageH: pageH, margin: MARGIN / k * PX, pixelRatio: ratio
    });
    var name = 'harada-' + slug(g.title) + '-' + state.paper + '-' + state.orientation + '.png';
    downloadBtn.disabled = true;
    canvas.toBlob(function (/** @type {Blob | null} */ blob) {
      downloadBtn.disabled = false;
      if (!blob) {
        window.alert('Could not create the image.');
        return;
      }
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 10000);
    }, 'image/png');
  });

  $('print').addEventListener('click', openPreview);
  $('preview-back').addEventListener('click', closePreview);
  $('preview-print').addEventListener('click', function () { window.print(); });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && !preview.hidden) closePreview();
  });

  // Ctrl+P / browser menu printing also gets the worksheet.
  window.addEventListener('beforeprint', function () {
    if (preview.hidden && openPreview()) previewAuto = true;
  });
  window.addEventListener('afterprint', function () {
    if (previewAuto) closePreview();
  });

  // ---- global ----

  var resizeTimer = 0;
  window.addEventListener('resize', function () {
    clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(function () {
      if (!preview.hidden) scalePreview();
      else if (!editing && grid() && !creating) fit(gridEl, FIT_SCREEN, 'px');
    }, 120);
  });

  // Keep several open tabs in step.
  window.addEventListener('storage', function (e) {
    if (e.key !== H.STORAGE_KEY || editing) return;
    state = H.load(store);
    render();
  });

  render();
})();
