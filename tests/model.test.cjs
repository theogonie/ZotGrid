// The pure helpers of model.js: the layout of the grid and of the wall of images, the keys,
// selection, what is written under a card, typing a title, the choices kept in
// preferences, and ISBNs.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const model = require('../model.js');

test('large libraries keep the rendered range bounded and within the collection', () => {
  for (const width of [180, 440, 1400]) {
    for (const scroll of [0, 1500, 300000]) {
      const l = model.layout(100000, width, 172, scroll, 800);
      assert.ok(l.columns >= 1);
      assert.ok(l.start >= 0 && l.end <= 100000);
      assert.ok(l.end - l.start < 80);
    }
  }
  const empty = model.layout(0, 440, 172, 0, 800);
  assert.equal(empty.start, 0);
  assert.equal(empty.end, 0);
});

test('expanded child rows do not duplicate parent cards; standalone attachments stay visible', () => {
  const parent = { id: 1 };
  const attachment = { id: 2, parentItemID: 1 };
  const standalone = { id: 3 };
  const annotation = { id: 4, isAnnotation: () => true };
  assert.deepEqual(model.topLevel([parent, attachment, standalone, annotation]), [parent, standalone]);
  assert.deepEqual(model.topLevel([attachment]), [attachment]);
});

test('multi-selection supports command toggle and forward/reverse shift ranges', () => {
  const ids = [10, 20, 30, 40];
  assert.deepEqual(model.selection(ids, [10], 20, 10, true, false), [10, 20]);
  assert.deepEqual(model.selection(ids, [10, 20], 20, 10, true, false), [10]);
  assert.deepEqual(model.selection(ids, [], 40, 20, false, true), [20, 30, 40]);
  assert.deepEqual(model.selection(ids, [], 10, 30, false, true), [10, 20, 30]);
  assert.deepEqual(model.selection(ids, [10], 20, 99, false, true), [20]);
});

test('hiding captions gives square cells in a tighter grid that stays bounded', () => {
  const titled = model.layout(1000, 900, 172, 0, 600);
  const bare = model.layout(1000, 900, 172, 0, 600, false);
  assert.equal(titled.rowHeight, 272);
  assert.equal(bare.rowHeight - bare.gap, bare.cellWidth, 'a card is exactly its square cell');
  assert.ok(bare.gap < titled.gap && bare.padding < titled.padding);
  assert.ok(bare.height < titled.height);
  // A small cell on a very large pane mounts hundreds of cards, never the library.
  const dense = model.layout(100000, 3000, model.minSize, 100000, 1600, false);
  assert.ok(dense.end - dense.start > 160 && dense.end - dense.start < 1000);
});

test('sizes are clamped to the supported range and bad preferences fall back to the default', () => {
  assert.equal(model.clampSize(undefined), model.defaultSize);
  assert.equal(model.clampSize('nonsense'), model.defaultSize);
  assert.equal(model.clampSize(0), model.defaultSize);
  assert.equal(model.clampSize(1), model.minSize);
  assert.equal(model.clampSize(5000), model.maxSize);
  assert.equal(model.clampSize('260'), 260);
});

test('zoom steps are multiplicative, reversible, and scaled to the gesture', () => {
  // Gecko's pinch: ctrl+wheel in pixels, -100 per unit of magnification.
  assert.ok(Math.abs(model.zoomFactor(-10, 0, true) - Math.exp(0.1)) < 1e-12);
  assert.ok(Math.abs(model.zoomFactor(-10, 0, true) * model.zoomFactor(10, 0, true) - 1) < 1e-12);
  assert.ok(model.zoomFactor(-10, 0, false) < model.zoomFactor(-10, 0, true),
    'modifier scrolling travels farther per event than a pinch, so each pixel counts for less');
  assert.ok(model.zoomFactor(-1, 1, true) > 1.03 && model.zoomFactor(-1, 1, true) < 1.1,
    'one wheel line is a small step, also with Ctrl held');
  assert.ok(model.zoomFactor(1, 1, false) < 1);
  assert.ok(model.zoomFactor(-100000, 0, false) <= Math.exp(0.3), 'one event cannot jump across the range');
  assert.ok(model.zoomFactor(100000, 2, false) >= Math.exp(-0.3));
});

test('a pointer anchor keeps the same point of the same row under the pointer', () => {
  const count = 500, viewport = 600;
  for (const captions of [true, false]) {
    const old = model.layout(count, 900, 172, 3059, viewport, captions);
    const anchor = model.captureAnchorAt(old, 3059, count, 450, 300);
    const row = Math.floor(anchor.index / old.columns);
    assert.ok(anchor.fraction >= 0 && anchor.fraction <= 1);
    assert.ok(Math.abs(old.padding + (row + anchor.fraction) * old.rowHeight - 3059 - 300) < 1e-9,
      'inside the rows the anchored point is the pointer itself');
    for (const size of [80, 120, 242, 400]) {
      for (const nextCaptions of [true, false]) {
        const next = model.layout(count, 900, size, 0, viewport, nextCaptions);
        const scroll = model.restoreAnchor(anchor, next, viewport);
        const nextRow = Math.floor(anchor.index / next.columns);
        const y = next.padding + (nextRow + anchor.fraction) * next.rowHeight - scroll;
        const clamped = scroll === 0 || scroll === Math.max(0, next.height - viewport);
        assert.ok(clamped || Math.abs(y - anchor.offset) < 1e-9, `size ${size}`);
      }
    }
  }
});

test('a pointer outside the rows anchors the nearest card and row edge', () => {
  const layout = model.layout(10, 900, 172, 0, 600);
  const above = model.captureAnchorAt(layout, 0, 10, -50, 5);
  assert.deepEqual([above.index, above.fraction, above.offset], [0, 0, layout.padding]);
  const below = model.captureAnchorAt(layout, 0, 10, 5000, 5000);
  assert.equal(below.index, 9, 'a short last row anchors its last card');
  assert.equal(below.fraction, 1);
  assert.equal(model.captureAnchorAt(layout, 0, 0, 10, 10), null);
  assert.equal(model.captureAnchorAt(null, 0, 10, 10, 10), null);
});

test('the cache limit keeps a usable value within its bounds and replaces an unusable one by the default', () => {
  assert.equal(model.clampCacheLimit(2000), 2000);
  assert.equal(model.clampCacheLimit(5000.9), 5000);
  assert.equal(model.clampCacheLimit('750'), 750);
  assert.equal(model.clampCacheLimit(3), model.minCacheLimit);
  assert.equal(model.clampCacheLimit(999999), model.maxCacheLimit);
  for (const value of [0, -50, NaN, undefined, null, 'many', Infinity]) {
    assert.equal(model.clampCacheLimit(value), model.defaultCacheLimit, String(value));
  }
  assert.deepEqual([model.minCacheLimit, model.defaultCacheLimit, model.maxCacheLimit], [100, 2000, 20000]);
});

test('preview pages are whole numbers from one, capped by a known page count, and only later pages are stored', () => {
  assert.equal(model.clampPage(3), 3);
  assert.equal(model.clampPage(3.9), 3);
  assert.equal(model.clampPage('7'), 7);
  for (const value of [0, -2, NaN, undefined, 'x']) assert.equal(model.clampPage(value), 1, String(value));
  assert.equal(model.clampPage(99, 12), 12);
  assert.equal(model.clampPage(99, undefined), 99, 'an unknown page count does not cap the page');
  assert.equal(model.clampPage(99, null), 99);
  assert.deepEqual(model.parsePages('{"1/ABCD2345":3,"2/WXYZ6789":1,"1/QRST2345":"4","1/BAD":"x"}'),
    { '1/ABCD2345': 3, '1/QRST2345': 4 });
  for (const text of [undefined, '', 'not json', '[1,2]', '3', 'null']) assert.deepEqual(model.parsePages(text), {}, String(text));
  const pages = { '1/ABCD2345': 3 };
  assert.deepEqual(model.withPage(pages, '1/EFGH2345', 2), { '1/ABCD2345': 3, '1/EFGH2345': 2 });
  assert.deepEqual(model.withPage(pages, '1/ABCD2345', 1), {}, 'the first page is the default and is not stored');
  assert.deepEqual(pages, { '1/ABCD2345': 3 }, 'the stored pages are not modified in place');
});

test('sort choices are the visible columns, then common fields of hidden columns and the field in use', () => {
  const columns = [
    { dataKey: 'title' }, { dataKey: 'firstCreator' }, { dataKey: 'hasAttachment' },
    { dataKey: 'date', hidden: true }, { dataKey: 'dateAdded', hidden: true }, { dataKey: 'dateModified', hidden: true },
    { dataKey: 'itemType', hidden: true }, { dataKey: 'publisher', hidden: true }, { dataKey: 'rights', hidden: true },
    { dataKey: 'feedOnly', hidden: true, disabled: true }
  ];
  assert.deepEqual(model.sortFields(columns, 'title'),
    ['title', 'firstCreator', 'hasAttachment', 'date', 'dateAdded', 'dateModified', 'itemType']);
  assert.deepEqual(model.sortFields(columns, 'publisher').at(-1), 'publisher', 'a hidden field in use is still offered');
  assert.ok(!model.sortFields(columns, 'feedOnly').includes('feedOnly'), 'a column disabled in this view is not');
  const reordered = [{ dataKey: 'dateAdded' }, { dataKey: 'title' }, { dataKey: 'firstCreator', hidden: true }];
  assert.deepEqual(model.sortFields(reordered, 'dateAdded'), ['dateAdded', 'title', 'firstCreator']);
  assert.deepEqual(model.sortFields(undefined, 'title'), []);
});

test('a note card shows the plain text of the note, one line per block, cut when long', () => {
  const html = '<div data-schema-version="9"><h1>Reading&nbsp;notes</h1><p>Rivers <b>that</b> do not exist<br>still need names.</p>'
    + '<ul><li>Quiet Meander &amp; tributaries</li><li>&ldquo;Glass&rdquo; &#233;t&#xe9; &lt;b&gt;</li></ul>'
    + '<style>p { color: red }</style><script>alert(1)</script></div>';
  assert.equal(model.noteText(html),
    'Reading notes\nRivers that do not exist\nstill need names.\nQuiet Meander & tributaries\n&ldquo;Glass&rdquo; été <b>');
  assert.equal(model.noteText(''), '');
  assert.equal(model.noteText(undefined), '');
  assert.equal(model.noteText('<p>   </p><p></p>'), '');
  const long = model.noteText('<p>' + 'word '.repeat(400) + '</p>');
  assert.equal(Array.from(long).length, 600);
  assert.ok(long.endsWith('…'));
  assert.equal(model.noteText('<p>😀😀😀😀</p>', 2), '😀😀…', 'a cut never splits a character');
});

test('a file without a preview is named by what it is, and the reason by why it has none', () => {
  const kind = status => model.fileKind(status);
  assert.deepEqual(kind({ mime: 'application/pdf', filename: 'a.pdf' }), { key: 'kindPDF' });
  assert.deepEqual(kind({ mime: 'application/epub+zip' }), { key: 'kindEPUB' });
  assert.deepEqual(kind({ mime: 'image/jpeg', filename: 'a.jpg' }), { key: 'kindImage' });
  assert.deepEqual(kind({ mime: 'text/html', filename: 'page.html', snapshot: true }), { key: 'kindSnapshot' });
  assert.deepEqual(kind({ mime: 'text/html', filename: 'page.html' }), { key: 'kindFileType', value: 'HTML' });
  assert.deepEqual(kind({ mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }), { key: 'kindOffice' });
  assert.deepEqual(kind({ mime: 'application/msword' }), { key: 'kindOffice' });
  assert.deepEqual(kind({ mime: 'application/vnd.oasis.opendocument.text' }), { key: 'kindOffice' });
  assert.deepEqual(kind({ mime: 'application/octet-stream', filename: 'slides.pptx' }), { key: 'kindOffice' });
  assert.deepEqual(kind({ mime: 'text/csv', filename: 'data.csv' }), { key: 'kindFileType', value: 'CSV' });
  assert.deepEqual(kind({ mime: 'application/octet-stream', filename: 'README' }), { key: 'kindFile' });
  assert.deepEqual(kind(), { key: 'kindFile' });
  const reasons = { noAttachment: 'reasonNoAttachment', link: 'reasonLink', unsupported: 'reasonUnsupported',
    missing: 'reasonMissing', empty: 'reasonEmpty', tooLarge: 'reasonTooLarge', encrypted: 'reasonEncrypted',
    damaged: 'reasonDamaged', noCover: 'reasonNoCover', failed: 'reasonFailed' };
  for (const [reason, key] of Object.entries(reasons)) assert.equal(model.reasonKey({ reason, mime: 'text/csv' }), key);
  assert.equal(model.reasonKey({ reason: 'unsupported', mime: 'text/html', snapshot: true }), 'reasonSnapshot');
  assert.equal(model.reasonKey({ reason: 'unsupported', mime: 'application/xhtml+xml' }), 'reasonSnapshot');
  assert.equal(model.reasonKey({ reason: 'missing', mime: 'text/html', snapshot: true }), 'reasonMissing');
  for (const status of [{}, undefined, { reason: null }, { reason: 'notFile' }]) assert.equal(model.reasonKey(status), 'noPreview');
  const strings = require('../strings.js');
  for (const key of [...Object.values(reasons), 'reasonSnapshot', 'noPreview', 'kindPDF', 'kindEPUB', 'kindImage',
    'kindSnapshot', 'kindOffice', 'kindFileType', 'kindFile']) assert.ok(key in strings.en, key);
});

// ---- The wall of images ----

const ratiosOf = count => Array.from({ length: count }, (_, index) => [0.75, 1.5, 0.66, 1, 0.71, 1.33, 2.2, 0.5][index % 8]);

test('a wall fills each row to both edges, at a height close to the size asked for', () => {
  for (const [width, size] of [[1200, 172], [640, 110], [1800, 260], [300, 172]]) {
    const shape = model.wallRows(ratiosOf(57), width, size);
    assert.equal(shape.rows[0].start, 0);
    assert.equal(shape.rows.at(-1).end, 57);
    shape.rows.forEach((row, number) => {
      if (number) assert.equal(row.start, shape.rows[number - 1].end, 'rows follow one another without a hole');
      assert.ok(row.end > row.start);
      assert.ok(row.height <= size * 1.6 + 0.001 && row.height >= 24, `row ${number} of ${width}: ${row.height}`);
      const boxes = model.rowBoxes(shape, row);
      assert.equal(boxes[0].x, shape.padding);
      boxes.forEach((box, offset) => {
        assert.ok(Number.isInteger(box.x) && Number.isInteger(box.width) && box.width >= 1, 'whole pixels');
        if (offset) assert.equal(box.x, boxes[offset - 1].x + boxes[offset - 1].width + shape.gap, 'the same gap between neighbours');
      });
      const right = boxes.at(-1).x + boxes.at(-1).width;
      // A row is full when it was not capped: it then ends exactly at the right edge.
      const natural = row.height * shape.ratios.slice(row.start, row.end).reduce((sum, ratio) => sum + ratio, 0) + shape.gap * (row.end - row.start - 1);
      if (natural >= shape.available - 1) assert.equal(right, shape.padding + shape.available);
      else assert.ok(right < shape.padding + shape.available);
    });
    const last = shape.rows.at(-1);
    assert.equal(shape.height, last.top + last.height + shape.padding);
  }
});

test('the last row of a wall keeps the size asked for and stays to the left', () => {
  const shape = model.wallRows([1, 1, 1, 1, 1, 1, 1], 1008, 200);
  // Five squares of 200 and four gaps fill 1000 pixels: the two left over are not blown up.
  assert.deepEqual(shape.rows.map(row => [row.start, row.end, Math.round(row.height)]), [[0, 5, 197], [5, 7, 200]]);
  const boxes = model.rowBoxes(shape, shape.rows[1]);
  assert.deepEqual(boxes, [{ x: 4, width: 200 }, { x: 208, width: 200 }]);
});

test('a wall copes with an image wider than the grid, a single image, and none', () => {
  const wide = model.wallRows([0.75, 12, 0.75], 500, 172);
  assert.ok(wide.rows.some(row => row.end - row.start === 1 && row.start === 1 || row.start <= 1 && row.end >= 2));
  assert.ok(wide.rows.every(row => row.height >= 24 && row.height <= 172 * 1.6));
  const one = model.wallRows([0.75], 800, 172);
  assert.deepEqual([one.rows.length, one.rows[0].height, model.rowBoxes(one, one.rows[0])], [1, 172, [{ x: 4, width: 129 }]]);
  const none = model.wallRows([], 800, 172);
  assert.deepEqual([none.rows, none.height], [[], 8]);
  const empty = model.wall(none, 0, 600);
  assert.deepEqual([empty.start, empty.end], [0, 0]);
  assert.deepEqual(model.within(empty, { left: 0, top: 0, right: 500, bottom: 500 }, 0), []);
  assert.equal(model.move(empty, -1, 'ArrowDown', 0), -1);
});

test('a wall drawn for another list answers with nothing rather than with a card it does not hold', () => {
  // The place was empty when the wall was laid out; three items have arrived since.
  const empty = model.wall(model.wallRows([], 800, 172), 0, 600);
  assert.equal(model.captureAnchor(empty, 0, 3), null);
  assert.equal(model.captureAnchorAt(empty, 0, 3, 100, 100), null);
  assert.equal(model.at(empty, 100, 100, 3), -1);
  assert.deepEqual(model.within(empty, { left: 0, top: 0, right: 500, bottom: 500 }, 3), []);
  assert.equal(model.move(empty, 1, 'ArrowDown', 3), 1, 'no row to go to: the card stays');
  assert.equal(model.move(empty, 1, 'PageUp', 3, 600), 1);
  // The wall held thirty cards; the list now has ten: a rectangle selects none past the tenth.
  const wall = model.wall(model.wallRows(ratiosOf(30), 1000, 172), 0, 800);
  assert.ok(model.within(wall, { left: -9999, top: -9999, right: 9999, bottom: 99999 }, 10).every(index => index < 10));
});

test('a wall of a large library draws only the rows around the view', () => {
  const shape = model.wallRows(ratiosOf(100000), 1400, 172);
  for (const scroll of [0, 5000, shape.height / 2, shape.height - 800, shape.height + 5000]) {
    const layout = model.wall(shape, scroll, 800);
    assert.ok(layout.wall && layout.start >= 0 && layout.end <= 100000 && layout.end > layout.start);
    assert.ok(layout.end - layout.start < 120, `${layout.end - layout.start} cards at ${scroll}`);
    // Within the wall, what is drawn covers the whole view.
    if (scroll + 800 <= shape.height) {
      const first = model.rect(layout, layout.start), last = model.rect(layout, layout.end - 1);
      assert.ok(first.y <= Math.max(scroll, shape.padding) && last.y + last.height >= scroll + 800 - shape.padding - 1, `view at ${scroll}`);
    }
  }
  // Every card belongs to the row that holds it.
  const layout = model.wall(shape, 0, 800);
  for (const index of [0, 1, 17, 4096, 99999]) {
    const row = shape.rows[model.rowOf(layout, index)];
    assert.ok(row.start <= index && index < row.end);
  }
  assert.equal(model.rowAt(layout, -50), 0);
  assert.equal(model.rowAt(layout, shape.height + 999), shape.rows.length - 1);
});

test('where a card is drawn: the same answer for the grid and the wall', () => {
  const grid = model.layout(40, 1000, 172, 0, 800, true, 2);
  assert.equal(grid.rowHeight, 172 + 85 + 30);
  const cell = model.rect(grid, grid.columns + 1);
  assert.deepEqual([cell.x, cell.y, cell.width, cell.height, cell.span],
    [grid.left + grid.cellWidth + grid.gap, grid.padding + grid.rowHeight, grid.cellWidth, grid.rowHeight - grid.gap, grid.rowHeight]);
  assert.equal(model.at(grid, cell.x + 5, cell.y + 5, 40), grid.columns + 1);
  assert.equal(model.at(grid, -500, -500, 40), 0);
  assert.equal(model.at(grid, 99999, 99999, 40), 39);
  assert.equal(model.at(grid, 0, 0, 0), -1);
  const wall = model.wall(model.wallRows(ratiosOf(40), 1000, 172), 0, 800);
  for (const index of [0, 7, 23, 39]) {
    const box = model.rect(wall, index);
    assert.equal(model.at(wall, box.x + box.width / 2, box.y + box.height / 2, 40), index);
  }
  assert.equal(model.at(wall, -500, -500, 40), 0);
  assert.equal(model.at(wall, 99999, 99999, 40), 39);
});

// ---- Keys ----

test('arrow, page, Home and End keys in the grid keep the column and stop at the ends', () => {
  const l = model.layout(23, 1000, 172, 0, 800);
  const c = l.columns, page = Math.max(1, Math.floor(800 / l.rowHeight));
  assert.ok(c >= 3 && c <= 5, String(c));
  assert.equal(model.move(l, 1, 'ArrowRight', 23), 2);
  assert.equal(model.move(l, 22, 'ArrowRight', 23), 22);
  assert.equal(model.move(l, 0, 'ArrowLeft', 23), 0);
  assert.equal(model.move(l, 1, 'ArrowDown', 23), 1 + c);
  assert.equal(model.move(l, 1 + c, 'ArrowUp', 23), 1);
  assert.equal(model.move(l, 1, 'ArrowUp', 23), 0, 'up from the first row goes to the first card');
  assert.equal(model.move(l, 22, 'ArrowDown', 23), 22);
  assert.equal(model.move(l, 7, 'Home', 23), 0);
  assert.equal(model.move(l, 7, 'End', 23), 22);
  assert.equal(model.move(l, 1, 'PageDown', 23, 800), Math.min(22, 1 + page * c));
  assert.equal(model.move(l, 1 + page * c, 'PageUp', 23, 800), 1);
  // Past the end, a page key stops in the last row, in the same column when there is a card there.
  const lastRow = Math.floor(22 / c) * c;
  assert.equal(model.move(l, lastRow - c, 'PageDown', 23, 5000), Math.min(22, lastRow));
  assert.equal(model.move(l, c + 2, 'PageUp', 23, 5000), 2);
  // Nothing selected yet: the first card, or the last for End.
  assert.equal(model.move(l, -1, 'ArrowDown', 23), 0);
  assert.equal(model.move(l, -1, 'End', 23), 22);
  assert.equal(model.move(l, 0, 'PageDown', 23, 0), c, 'a window shorter than a row still moves by one');
});

test('in the wall, up and down go to the card above or below the middle of this one', () => {
  const shape = model.wallRows(ratiosOf(60), 1000, 172), l = model.wall(shape, 0, 800);
  assert.ok(shape.rows.length >= 5);
  for (const index of [0, 3, shape.rows[1].start + 1, shape.rows[2].end - 1]) {
    const here = model.rect(l, index), row = model.rowOf(l, index);
    const down = model.move(l, index, 'ArrowDown', 60);
    assert.equal(model.rowOf(l, down), row + 1);
    const below = model.rect(l, down), middle = here.x + here.width / 2;
    assert.ok(below.x - shape.gap <= middle && middle <= below.x + below.width + shape.gap, `${index} → ${down}`);
    if (row) assert.equal(model.rowOf(l, model.move(l, index, 'ArrowUp', 60)), row - 1);
  }
  assert.equal(model.move(l, 2, 'ArrowUp', 60), 0);
  assert.equal(model.move(l, 58, 'ArrowDown', 60), 59);
  assert.equal(model.move(l, 5, 'ArrowRight', 60), 6);
  assert.equal(model.move(l, 5, 'Home', 60), 0);
  assert.equal(model.move(l, 5, 'End', 60), 59);
  const paged = model.move(l, 0, 'PageDown', 60, 800);
  assert.ok(model.rowOf(l, paged) >= 2 && model.rect(l, paged).y < 800 + 172, String(paged));
  assert.equal(model.rowOf(l, model.move(l, paged, 'PageUp', 60, 800)), 0);
  assert.equal(model.rowOf(l, model.move(l, 59, 'PageDown', 60, 800)), shape.rows.length - 1);
  assert.equal(model.rowOf(l, model.move(l, 1, 'PageUp', 60, 800)), 0);
  // A window shorter than a row still moves by one row.
  assert.equal(model.rowOf(l, model.move(l, 0, 'PageDown', 60, 10)), 1);
});

// ---- A rectangle drawn with the mouse ----

test('a rectangle selects the cards it touches, in the grid and in the wall', () => {
  const l = model.layout(20, 1000, 172, 0, 800), c = l.columns;
  const first = model.rect(l, 0), second = model.rect(l, 1), under = model.rect(l, c + 1);
  assert.deepEqual(model.within(l, { left: first.x + 10, top: first.y + 10, right: first.x + 20, bottom: first.y + 20 }, 20), [0]);
  assert.deepEqual(model.within(l, { left: first.x + 10, top: first.y + 10, right: second.x + 5, bottom: first.y + 20 }, 20), [0, 1]);
  // Drawn from the bottom right to the top left: the same cards.
  assert.deepEqual(model.within(l, { left: under.x + 5, top: under.y + 5, right: first.x + 10, bottom: first.y + 10 }, 20), [0, 1, c, c + 1]);
  // Between two columns, or below the last row: nothing.
  assert.deepEqual(model.within(l, { left: first.x + first.width + 1, top: 0, right: second.x - 1, bottom: 5000 }, 20), []);
  assert.deepEqual(model.within(l, { left: 0, top: 90000, right: 1000, bottom: 99000 }, 20), []);
  assert.deepEqual(model.within(l, { left: -9999, top: -9999, right: 9999, bottom: 99999 }, 20), Array.from({ length: 20 }, (_, index) => index));
  // A last row that is not full does not select cards that do not exist.
  assert.ok(model.within(l, { left: 0, top: 0, right: 9999, bottom: 99999 }, 18).every(index => index < 18));
  const shape = model.wallRows(ratiosOf(30), 1000, 172), wall = model.wall(shape, 0, 800);
  const a = model.rect(wall, 1), b = model.rect(wall, shape.rows[1].start);
  assert.deepEqual(model.within(wall, { left: a.x + 2, top: a.y + 2, right: a.x + 4, bottom: a.y + 4 }, 30), [1]);
  const across = model.within(wall, { left: b.x + 2, top: a.y + 2, right: a.x + 4, bottom: b.y + 4 }, 30);
  assert.ok(across.includes(1) && across.includes(shape.rows[1].start) && across.every(index => index < shape.rows[1].end), String(across));
  assert.deepEqual(model.within(wall, { left: -9999, top: -9999, right: 9999, bottom: 99999 }, 30), Array.from({ length: 30 }, (_, index) => index));
});

// ---- What is written under a card ----

test('the information under a card: known fields in a fixed order, one line per kind', () => {
  assert.deepEqual(model.parseFields(undefined), ['creator', 'year']);
  assert.deepEqual(model.parseFields('tags, year,nonsense,creator'), ['creator', 'year', 'tags']);
  assert.deepEqual(model.parseFields(''), []);
  assert.deepEqual(model.withField(['creator', 'year'], 'publication', true), ['creator', 'year', 'publication']);
  assert.deepEqual(model.withField(['creator', 'year'], 'creator', false), ['year']);
  assert.deepEqual([[], ['creator'], ['year'], ['creator', 'year'], ['publication'], ['creator', 'tags'], ['creator', 'year', 'publication', 'tags']]
    .map(fields => model.captionLineCount(fields)), [0, 1, 1, 1, 1, 2, 3]);
  const item = { creator: 'Woolf', year: '1925', publication: 'Hogarth Press', tags: ['roman', '', 'à lire'] };
  assert.deepEqual(model.captionLines(['creator', 'year'], item), ['Woolf · 1925']);
  assert.deepEqual(model.captionLines(['year'], item), ['1925']);
  assert.deepEqual(model.captionLines(['creator', 'year'], { year: '1925' }), ['1925']);
  assert.deepEqual(model.captionLines(['creator', 'year', 'publication', 'tags'], item), ['Woolf · 1925', 'Hogarth Press', 'roman · à lire']);
  assert.deepEqual(model.captionLines(['publication', 'tags'], {}), ['', ''], 'an empty line keeps its place, so rows stay aligned');
  assert.deepEqual(model.captionLines([], item), []);
  // Each line adds its height to the rows; without titles the lines do not count.
  assert.deepEqual([0, 1, 2, 3].map(lines => model.layout(10, 800, 172, 0, 600, true, lines).rowHeight), [257, 272, 287, 302]);
  assert.equal(model.layout(10, 800, 172, 0, 600, false, 3).rowHeight, model.layout(10, 800, 172, 0, 600, false, 0).rowHeight);
});

// ---- Typing a title ----

test('typing the start of a title finds it, whatever its case, accents or opening punctuation', () => {
  const titles = ['Atlas des Pyrénées', 'Écrits', '« Être » et le temps', 'Œuvres complètes', 'Quetzal', 'eau vive', '1984', 'Élégies'];
  assert.equal(model.typeAhead(titles, 'at'), 0);
  assert.equal(model.typeAhead(titles, 'E'), 1);
  assert.equal(model.typeAhead(titles, 'et'), 2, 'the guillemet and the accent are passed over');
  assert.equal(model.typeAhead(titles, 'oeu'), 3);
  assert.equal(model.typeAhead(titles, 'œ'), 3);
  assert.equal(model.typeAhead(titles, 'ÉL'), 7);
  assert.equal(model.typeAhead(titles, '19'), 6);
  assert.equal(model.typeAhead(titles, 'zz'), -1);
  assert.equal(model.typeAhead(titles, ''), -1);
  assert.equal(model.typeAhead(titles, '   '), -1);
  assert.equal(model.typeAhead([], 'a'), -1);
  // The same letter again and again goes through the titles that start with it.
  assert.equal(model.typeAhead(titles, 'ee', 1), 2);
  assert.equal(model.typeAhead(titles, 'eee', 2), 5);
  assert.equal(model.typeAhead(titles, 'eeee', 5), 7);
  assert.equal(model.typeAhead(titles, 'eeeee', 7), 1, 'and comes back to the first');
  assert.equal(model.typeAhead(['eel', 'east'], 'ee', 1), 0, 'a title that really starts with the letters typed wins');
  assert.equal(model.typeKey('  — « L’Été »'), 'l’ete »');
});

// ---- Choices kept in a preference ----

test('stored choices survive bad text, keep only valid values, and stay small', () => {
  assert.deepEqual(model.parseModes('{"C12":true,"L1":false,"C9":"yes","":true,"C3":1}'), { C12: true, L1: false });
  for (const bad of ['', 'nonsense', '[]', 'null', '42', '"text"']) assert.deepEqual(model.parseModes(bad), {});
  assert.deepEqual(model.parseChoices('{"1/ABCD2345":"WXYZ6789","1/AAAA1111":"short","1/BBBB2222":7}'), { '1/ABCD2345': 'WXYZ6789' });
  assert.deepEqual(model.withEntry({ a: 1, b: 2 }, 'a', 3), { b: 2, a: 3 });
  assert.deepEqual(Object.keys(model.withEntry({ a: 1, b: 2 }, 'a', 3)), ['b', 'a'], 'the entry just set is the most recent');
  assert.deepEqual(model.withEntry({ a: 1, b: 2 }, 'a', null), { b: 2 });
  assert.deepEqual(model.withEntry({ a: 1 }, '', 5), { a: 1 });
  const before = { a: 1 };
  model.withEntry(before, 'b', 2);
  assert.deepEqual(before, { a: 1 }, 'the map given is left as it was');
  let map = {};
  for (let index = 0; index < 2000; index++) map = model.withEntry(map, 'C' + (10000 + index), index % 2 === 0);
  const text = JSON.stringify(map);
  assert.ok(text.length <= model.maxMapBytes && text.length > model.maxMapBytes - 40, String(text.length));
  assert.ok('C11999' in map && !('C10000' in map), 'the oldest go first');
  assert.deepEqual(model.parseModes(text), map);
  // One entry too long for the limit is still kept: it is the one being set.
  assert.deepEqual(Object.keys(model.withEntry({ a: 1 }, 'k'.repeat(5000), true)), ['k'.repeat(5000)]);
  // Preview pages share the limit.
  let pages = {};
  for (let index = 0; index < 2000; index++) pages = model.withPage(pages, '1/KEY' + (10000 + index), 2 + index % 7);
  assert.ok(JSON.stringify(pages).length <= model.maxMapBytes);
  assert.deepEqual(model.withPage({ a: 3 }, 'a', 1), {});
});

// ---- ISBN ----

test('an ISBN is read from a field as 13 digits, only when its check digit is right', () => {
  assert.equal(model.isbn('0-14-032872-6'), '9780140328721');
  assert.equal(model.isbn('0140328726'), '9780140328721');
  assert.equal(model.isbn('978-0-306-40615-7'), '9780306406157');
  assert.equal(model.isbn('ISBN 978 2 07 036822 8 (broché)'), '9782070368228');
  assert.equal(model.isbn('080442957x'), '9780804429573', 'a final X counts for ten');
  assert.equal(model.isbn('0140328727'), '', 'a wrong check digit');
  assert.equal(model.isbn('9780306406158'), '');
  assert.equal(model.isbn('1234567890 978-0-306-40615-7'), '9780306406157', 'the first valid one of several');
  assert.equal(model.isbn('9790306406156'), model.isbn('9790306406156'));
  for (const none of ['', null, undefined, 'no number here', '12345', 'X234567890', '0140328726123456']) {
    assert.ok(model.isbn(none) === '' || /^\d{13}$/.test(model.isbn(none)), String(none));
  }
  assert.equal(model.isbn(''), '');
  assert.equal(model.isbn('X234567890'), '');
});
