'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('../grid.js');

function memStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    raw: m
  };
}

test('9×9 mapping: 1 main, each goal twice, each of 64 actions once', () => {
  const counts = new Map();
  let main = 0;
  for (let b = 0; b < 9; b++) {
    for (let c = 0; c < 9; c++) {
      const r = H.cellAt(b, c);
      if (r.kind === 'main') main++;
      const key = JSON.stringify(r);
      counts.set(key, (counts.get(key) || 0) + 1);
    }
  }
  assert.equal(main, 1);
  for (let a = 0; a < 8; a++) {
    assert.equal(counts.get(JSON.stringify({ kind: 'goal', area: a })), 2, `goal ${a}`);
    for (let i = 0; i < 8; i++) {
      assert.equal(counts.get(JSON.stringify({ kind: 'action', area: a, index: i })), 1);
    }
  }
  assert.equal(counts.size, 1 + 8 + 64);
});

test('outer block centre is its goal; centre block ring matches outer block position', () => {
  for (let b = 0; b < 9; b++) {
    if (b === 4) continue;
    const outer = H.cellAt(b, 4);
    const inner = H.cellAt(4, b); // same position inside the centre block
    assert.deepEqual(outer, inner);
    assert.equal(outer.kind, 'goal');
    for (let c = 0; c < 9; c++) {
      if (c === 4) continue;
      const r = H.cellAt(b, c);
      assert.equal(r.kind, 'action');
      assert.equal(r.area, H.slotOf(b));
    }
  }
  assert.deepEqual(H.cellAt(4, 4), { kind: 'main' });
  for (let s = 0; s < 8; s++) assert.equal(H.slotOf(H.posOf(s)), s);
});

test('supporting goal edited via either copy shows in both', () => {
  const g = H.createGrid('Win');
  H.setText(g, H.cellAt(4, 0), 'Health');
  assert.equal(H.getText(g, H.cellAt(0, 4)), 'Health');
  H.setText(g, H.cellAt(8, 4), 'Money');
  assert.equal(H.getText(g, H.cellAt(4, 8)), 'Money');
});

test('createGrid: structure, title from main goal, trimming', () => {
  const g = H.createGrid('  Run a marathon  ');
  assert.equal(g.main, 'Run a marathon');
  assert.equal(g.title, 'Run a marathon');
  assert.equal(g.areas.length, 8);
  g.areas.forEach((a) => {
    assert.equal(a.goal, '');
    assert.equal(a.actions.length, 8);
    a.actions.forEach((x) => assert.deepEqual(x, { text: '', done: false }));
  });
  assert.equal(H.createGrid('').title, 'Untitled');
  assert.equal(H.createGrid('x', 'Custom').title, 'Custom');
});

test('setText enforces limits and clearing an action un-ticks it', () => {
  const g = H.createGrid('m');
  const ref = H.cellAt(0, 0);
  H.setText(g, ref, 'a'.repeat(500));
  assert.equal(H.getText(g, ref).length, H.LIMITS.action);
  H.setText(g, H.cellAt(4, 4), 'b'.repeat(500));
  assert.equal(g.main.length, H.LIMITS.main);
  H.setText(g, ref, 'Stretch daily');
  assert.equal(H.toggleDone(g, 0, 0), true);
  H.setText(g, ref, '   ');
  assert.deepEqual(g.areas[0].actions[0], { text: '', done: false });
});

test('toggleDone: empty actions cannot be completed; progress counts', () => {
  const g = H.createGrid('m');
  assert.equal(H.toggleDone(g, 2, 3), false);
  H.setText(g, { kind: 'action', area: 2, index: 3 }, 'x');
  H.setText(g, { kind: 'action', area: 2, index: 4 }, 'y');
  H.setText(g, { kind: 'action', area: 5, index: 0 }, 'z');
  H.toggleDone(g, 2, 3);
  H.toggleDone(g, 5, 0);
  assert.deepEqual(H.areaProgress(g, 2), { done: 1, filled: 2 });
  assert.deepEqual(H.progress(g), { done: 2, filled: 3, total: 64 });
  H.toggleDone(g, 2, 3);
  assert.equal(H.progress(g).done, 1);
});

test('grids: add, rename, delete, active selection', () => {
  const s = H.createState();
  const a = H.addGrid(s, H.createGrid('A'));
  const b = H.addGrid(s, H.createGrid('B'));
  const c = H.addGrid(s, H.createGrid('C'));
  assert.equal(H.activeGrid(s), c);
  H.renameGrid(s, a.id, '  New name\nline  ');
  assert.equal(a.title, 'New name line');
  H.renameGrid(s, a.id, '');
  assert.equal(a.title, 'Untitled');
  s.activeId = b.id;
  H.removeGrid(s, b.id);
  assert.equal(s.activeId, c.id);
  H.removeGrid(s, c.id);
  assert.equal(s.activeId, a.id);
  H.removeGrid(s, a.id);
  assert.equal(s.activeId, null);
  assert.equal(H.activeGrid(s), null);
});

test('save/load round-trip', () => {
  const st = memStorage();
  const s = H.createState();
  const g = H.addGrid(s, H.createGrid('Goal'));
  H.setText(g, H.cellAt(4, 1), 'Area');
  H.setText(g, H.cellAt(1, 0), 'Step');
  H.toggleDone(g, 1, 0);
  assert.equal(H.save(st, s), true);
  assert.deepEqual(H.load(st), s);
});

test('load repairs corrupt or partial data', () => {
  const st = memStorage();
  assert.deepEqual(H.load(st), H.createState());
  st.setItem(H.STORAGE_KEY, '{not json');
  assert.deepEqual(H.load(st), H.createState());
  st.setItem(H.STORAGE_KEY, JSON.stringify({
    activeId: 'missing',
    grids: [null, { id: 'g1', main: 42, areas: [{ goal: 'G', actions: [{ text: '', done: true }, { text: 'ok', done: 'yes' }] }] },
      { id: 'g1', title: 'Dup' }]
  }));
  const s = H.load(st);
  assert.equal(s.grids.length, 2);
  assert.equal(s.activeId, 'g1');
  const g = s.grids[0];
  assert.equal(g.main, '');
  assert.equal(g.title, 'Untitled');
  assert.equal(g.areas.length, 8);
  assert.equal(g.areas[0].goal, 'G');
  assert.deepEqual(g.areas[0].actions[0], { text: '', done: false });
  assert.deepEqual(g.areas[0].actions[1], { text: 'ok', done: false });
  assert.equal(g.areas[7].actions.length, 8);
  assert.notEqual(s.grids[1].id, 'g1');
});

test('print orientation: defaults to landscape, persists portrait, rejects junk', () => {
  const st = memStorage();
  const s = H.createState();
  assert.equal(s.orientation, 'landscape');
  s.orientation = 'portrait';
  H.save(st, s);
  assert.equal(H.load(st).orientation, 'portrait');
  assert.equal(H.normalize({ grids: [], orientation: 'sideways' }).orientation, 'landscape');
  assert.equal(H.normalize({ grids: [] }).orientation, 'landscape'); // data saved before this setting existed
});

test('paper size: defaults to A4, persists Letter/A3, rejects junk', () => {
  const st = memStorage();
  const s = H.createState();
  assert.equal(s.paper, 'a4');
  for (const p of ['letter', 'a3', 'a4']) {
    s.paper = p;
    H.save(st, s);
    assert.equal(H.load(st).paper, p);
  }
  assert.equal(H.normalize({ grids: [], paper: 'A5' }).paper, 'a4');
  assert.equal(H.normalize({ grids: [] }).paper, 'a4'); // data saved before this setting existed
});

test('save reports failure when storage throws', () => {
  const bad = { setItem() { throw new Error('QuotaExceeded'); } };
  assert.equal(H.save(bad, H.createState()), false);
});
