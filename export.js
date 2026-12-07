// @ts-check
// Draw the laid-out print sheet onto a canvas, so it can be saved as a PNG.
// It reads positions and styles from the live DOM (fonts already fitted), then paints:
// backgrounds, solid borders, inset accent bars, tick marks and text, character by
// character (exact for monospace, letter-spacing and wrapping). No libraries, no network.

(function (root) {
  'use strict';

  /** CSS colour string → something every canvas accepts (handles `color(srgb r g b / a)`). */
  function canvasColor(c) {
    var m = /^color\(srgb\s+([\d.e-]+)\s+([\d.e-]+)\s+([\d.e-]+)(?:\s*\/\s*([\d.]+%?))?\)$/.exec(c);
    if (!m) return c;
    var a = m[4] === undefined ? 1 : m[4].slice(-1) === '%' ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
    return 'rgba(' + [m[1], m[2], m[3]].map(function (v) { return Math.round(parseFloat(v) * 255); }).join(',') + ',' + a + ')';
  }

  function visibleColor(c) {
    return c && c !== 'transparent' && !/rgba\([^)]*,\s*0\)$/.test(c) && !/\/\s*0\)$/.test(c);
  }

  /**
   * @param {HTMLElement} sheet  the laid-out sheet (may be CSS-scaled for preview)
   * @param {{ pageW: number, pageH: number, margin: number, pixelRatio: number }} o
   *   page size and margin in the sheet's own CSS px; pixelRatio = output px per CSS px
   * @returns {HTMLCanvasElement}
   */
  function sheetToCanvas(sheet, o) {
    var canvas = document.createElement('canvas');
    canvas.width = Math.round(o.pageW * o.pixelRatio);
    canvas.height = Math.round(o.pageH * o.pixelRatio);
    var ctx = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'));
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.scale(o.pixelRatio, o.pixelRatio);
    ctx.translate(o.margin, o.margin);

    var base = sheet.getBoundingClientRect();
    var s = base.width / sheet.offsetWidth || 1; // undo the preview's transform: scale()

    /** @param {DOMRect} r */
    function local(r) {
      return { x: (r.left - base.left) / s, y: (r.top - base.top) / s, w: r.width / s, h: r.height / s };
    }

    // 1. boxes: backgrounds, borders, inset bars, tick checks (document order = paint order)
    var els = sheet.querySelectorAll('*');
    for (var i = -1; i < els.length; i++) {
      var el = /** @type {HTMLElement} */ (i < 0 ? sheet : els[i]);
      var cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      var r = local(el.getBoundingClientRect());
      if (!r.w || !r.h) continue;

      if (visibleColor(cs.backgroundColor)) {
        ctx.fillStyle = canvasColor(cs.backgroundColor);
        ctx.fillRect(r.x, r.y, r.w, r.h);
      }
      var bar = /^(.*\))\s+([\d.]+)px\s+0px\s+0px(?:\s+0px)?\s+inset$/.exec(cs.boxShadow);
      if (bar) {
        ctx.fillStyle = canvasColor(bar[1]);
        ctx.fillRect(r.x, r.y, parseFloat(bar[2]), r.h); // computed px are unscaled already
      }
      drawBorders(ctx, cs, r);
      if (el.classList.contains('tick') && el.parentElement && el.parentElement.classList.contains('done')) {
        drawCheck(ctx, r);
      }
    }

    // 2. text, one character at a time at its laid-out position
    var walker = document.createTreeWalker(sheet, NodeFilter.SHOW_TEXT);
    var range = document.createRange();
    var node;
    while ((node = walker.nextNode())) {
      var parent = /** @type {HTMLElement} */ (node.parentElement);
      var pcs = getComputedStyle(parent);
      if (pcs.visibility === 'hidden') continue;
      var text = node.nodeValue || '';
      var upper = pcs.textTransform === 'uppercase';
      var strike = pcs.textDecorationLine.indexOf('line-through') !== -1;
      ctx.font = pcs.fontStyle + ' ' + pcs.fontWeight + ' ' + pcs.fontSize + ' ' + pcs.fontFamily;
      ctx.fillStyle = canvasColor(pcs.color);
      ctx.strokeStyle = ctx.fillStyle;
      var fm = ctx.measureText('Hg');
      var asc = fm.fontBoundingBoxAscent, desc = fm.fontBoundingBoxDescent;

      // Clip to the nearest box that hides overflow (key labels truncate), adding an ellipsis.
      var clip = /** @type {HTMLElement} */ (parent.closest('.t, .key > span, .sheet-title, .goal-text') || parent);
      var cr = local(clip.getBoundingClientRect());
      var ellipsis = getComputedStyle(clip).textOverflow === 'ellipsis';
      var truncated = false;

      ctx.save();
      ctx.beginPath();
      ctx.rect(cr.x - 0.5, cr.y - 0.5, cr.w + 1, cr.h + 1);
      ctx.clip();
      for (var c = 0; c < text.length; c++) {
        var ch = text[c];
        if (ch === '\n') continue;
        range.setStart(node, c);
        range.setEnd(node, c + 1);
        var rects = range.getClientRects();
        if (!rects.length) continue;
        var g = local(rects[0]);
        if (g.x + g.w > cr.x + cr.w + 0.5) { truncated = true; continue; }
        var baseline = g.y + (asc / (asc + desc)) * g.h;
        if (ch !== ' ') ctx.fillText(upper ? ch.toUpperCase() : ch, g.x, baseline);
        if (strike) {
          ctx.fillRect(g.x, g.y + g.h * 0.55, g.w, Math.max(0.5, parseFloat(pcs.fontSize) / 14));
        }
      }
      ctx.restore();
      if (truncated && ellipsis) {
        var ew = ctx.measureText('…').width;
        ctx.fillStyle = '#fff';
        ctx.fillRect(cr.x + cr.w - ew, cr.y, ew, cr.h);
        ctx.fillStyle = canvasColor(pcs.color);
        ctx.fillText('…', cr.x + cr.w - ew, cr.y + (asc / (asc + desc)) * cr.h);
      }
    }
    return canvas;
  }

  /** @param {CanvasRenderingContext2D} ctx @param {CSSStyleDeclaration} cs @param {{x:number,y:number,w:number,h:number}} r */
  function drawBorders(ctx, cs, r) {
    var t = cs.borderTopStyle === 'solid' ? parseFloat(cs.borderTopWidth) : 0;
    var rt = cs.borderRightStyle === 'solid' ? parseFloat(cs.borderRightWidth) : 0;
    var b = cs.borderBottomStyle === 'solid' ? parseFloat(cs.borderBottomWidth) : 0;
    var l = cs.borderLeftStyle === 'solid' ? parseFloat(cs.borderLeftWidth) : 0;
    if (t) { ctx.fillStyle = canvasColor(cs.borderTopColor); ctx.fillRect(r.x, r.y, r.w, t); }
    if (b) { ctx.fillStyle = canvasColor(cs.borderBottomColor); ctx.fillRect(r.x, r.y + r.h - b, r.w, b); }
    if (l) { ctx.fillStyle = canvasColor(cs.borderLeftColor); ctx.fillRect(r.x, r.y, l, r.h); }
    if (rt) { ctx.fillStyle = canvasColor(cs.borderRightColor); ctx.fillRect(r.x + r.w - rt, r.y, rt, r.h); }
  }

  /** White check mark inside a filled tick box. @param {CanvasRenderingContext2D} ctx */
  function drawCheck(ctx, r) {
    ctx.save();
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = r.w * 0.14;
    ctx.lineCap = 'square';
    ctx.beginPath();
    ctx.moveTo(r.x + r.w * 0.24, r.y + r.h * 0.52);
    ctx.lineTo(r.x + r.w * 0.43, r.y + r.h * 0.7);
    ctx.lineTo(r.x + r.w * 0.76, r.y + r.h * 0.3);
    ctx.stroke();
    ctx.restore();
  }

  root.HaradaExport = { sheetToCanvas: sheetToCanvas, canvasColor: canvasColor };
})(this);
