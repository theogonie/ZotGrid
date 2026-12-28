// SPDX-License-Identifier: AGPL-3.0-or-later
// Book covers from Open Library: what is asked, how often, and what is kept.
const { test } = require('node:test');
const assert = require('node:assert/strict');
global.LibraryGridModel = require('../model.js');
// Paths are joined as on macOS and Linux, unless a test says otherwise.
global.PathUtils = { join: (...parts) => parts.join('/') };
const LibraryCovers = require('../covers.js');

const jpeg = (size = 400) => { const bytes = new Uint8Array(size); bytes[0] = 0xff; bytes[1] = 0xd8; return bytes; };
const book = (id, isbn, regular = true) => ({ id, isRegularItem: () => regular, getField: name => name === 'ISBN' ? isbn : '' });

// A file system in memory and timers run by hand.
function setup({ answers = {}, enabled = true, stored = null } = {}) {
  const files = new Map(), calls = [], announced = [], timers = [];
  // As Gecko reports a file that is not there.
  const absent = () => Object.assign(new Error('absent'), { name: 'NotFoundError' });
  if (stored) files.set('/cache/covers/index.json', JSON.stringify(stored));
  let clock = 1_000_000;
  global.IOUtils = {
    async readJSON(path) { if (!files.has(path)) throw new Error('absent'); return JSON.parse(files.get(path)); },
    async writeJSON(path, value) { files.set(path, JSON.stringify(value)); },
    async write(path, bytes) { if (state.readOnly) throw new Error('read-only'); files.set(path, bytes); },
    async makeDirectory() {},
    async getChildren(folder) { return [...files.keys()].filter(path => path.startsWith(folder + '/')); },
    async stat(path) { if (!files.has(path)) throw absent(); return { size: files.get(path).length }; },
    async remove(folder) { for (const path of [...files.keys()]) if (path.startsWith(folder)) files.delete(path); }
  };
  const state = { enabled };
  const window = {
    setTimeout(run, wait) { timers.push({ run, wait }); return timers.length; },
    clearTimeout() {}
  };
  // What the grids of one Zotero share is forgotten between two tests.
  LibraryCovers.stores?.clear();
  // One for each grid: `make()` gives another, on the same folder, as a second library tab has.
  const make = () => new LibraryCovers({
    Zotero: { debug() {} }, window, enabled: () => state.enabled, directory: '/cache/covers', now: () => clock,
    onCover: id => announced.push(id),
    fetch: async address => {
      calls.push(address);
      const isbn = address.match(/\d{13}/)[0];
      const answer = answers[isbn];
      if (answer instanceof Error) throw answer;
      return answer || { status: 404, bytes: null };
    }
  });
  const covers = make();
  // Run the timer that is due, as the window would after its wait.
  const tick = async () => {
    const timer = timers.shift();
    if (!timer) return null;
    clock += timer.wait;
    await timer.run();
    await new Promise(resolve => setImmediate(resolve));
    return timer.wait;
  };
  return { covers, make, files, calls, announced, timers, tick, state, advance: ms => { clock += ms; } };
}

test('switched off, nothing is asked and nothing is known', async () => {
  const { covers, calls, timers } = setup({ enabled: false });
  assert.equal(covers.state(book(1, '9780140328721')), 'none');
  assert.equal(await covers.coverOf(book(1, '9780140328721')), null);
  assert.deepEqual([calls, timers.length, covers.requests], [[], 0, 0]);
});

test('the address asked for holds the ISBN and nothing else', async () => {
  const { covers, calls, tick } = setup({ answers: { '9780140328721': { status: 200, bytes: jpeg() } } });
  assert.equal(covers.address('9780140328721'), 'https://covers.openlibrary.org/b/isbn/9780140328721-L.jpg?default=false');
  await covers.coverOf(book(7, '0-14-032872-6'));
  await tick();
  assert.deepEqual(calls, ['https://covers.openlibrary.org/b/isbn/9780140328721-L.jpg?default=false']);
});

test('a cover found is kept under its ISBN, announced, and served from the disk afterwards', async () => {
  const { covers, files, calls, announced, tick } = setup({ answers: { '9780140328721': { status: 200, bytes: jpeg(1234) } } });
  const item = book(7, '0140328726'), twin = book(8, '978-0-14-032872-1');
  assert.equal(await covers.coverOf(item), null, 'not known yet: asked for in the background');
  assert.equal(await covers.coverOf(twin), null);
  assert.equal(covers.state(item), 'pending');
  await tick();
  assert.deepEqual(calls.length, 1, 'two items with the same ISBN make one request');
  assert.deepEqual(announced.sort(), [7, 8]);
  assert.equal(covers.state(item), 'have');
  assert.deepEqual(await covers.coverOf(item), { path: '/cache/covers/9780140328721.jpg', mime: 'image/jpeg' });
  assert.equal(files.get('/cache/covers/9780140328721.jpg').length, 1234);
  const index = JSON.parse(files.get('/cache/covers/index.json'));
  assert.deepEqual(Object.keys(index), ['9780140328721']);
  assert.deepEqual([index['9780140328721'].file, index['9780140328721'].mime], ['9780140328721.jpg', 'image/jpeg']);
  assert.deepEqual(await covers.usage(), { covers: 1, bytes: 1234 });
  await covers.coverOf(item);
  assert.equal(calls.length, 1, 'never asked twice');
});

test('an absent cover is remembered for a month, then asked for again', async () => {
  const { covers, calls, announced, tick, advance } = setup();
  const item = book(3, '9780306406157');
  await covers.coverOf(item);
  await tick();
  assert.deepEqual([calls.length, announced, covers.state(item)], [1, [3], 'none']);
  assert.equal(await covers.coverOf(item), null);
  assert.equal(calls.length, 1);
  advance(29 * 24 * 3600000);
  await covers.coverOf(item);
  assert.equal(covers.timers, undefined);
  assert.equal(calls.length, 1, 'still remembered after 29 days');
  advance(2 * 24 * 3600000);
  assert.equal(covers.state(item), 'pending');
  await covers.coverOf(item);
  await tick();
  assert.equal(calls.length, 2, 'asked again after a month');
});

test('requests are spaced: one every 3.5 seconds, the most recent first', async () => {
  const { covers, calls, tick } = setup();
  const isbns = ['9780140328721', '9780306406157', '9782070368228'];
  for (const [index, isbn] of isbns.entries()) await covers.coverOf(book(index + 1, isbn));
  const waits = [await tick(), await tick(), await tick()];
  assert.deepEqual(waits, [0, 3500, 3500]);
  assert.deepEqual(calls.map(address => address.match(/\d{13}/)[0]), [isbns[2], isbns[1], isbns[0]]);
  assert.equal(await tick(), null, 'nothing left to ask');
});

test('an unreachable service is left alone for ten minutes, and the failure is not taken for an absence', async () => {
  const { covers, calls, files, tick, advance } = setup({ answers: { '9780140328721': new Error('offline'), '9780306406157': { status: 503, bytes: null } } });
  const first = book(1, '9780140328721'), second = book(2, '9782070368228');
  await covers.coverOf(second);
  await covers.coverOf(first);
  await tick();
  assert.equal(calls.length, 1);
  assert.equal(await tick(), null, 'the queue is dropped');
  assert.equal(covers.state(first), 'none');
  assert.equal(await covers.coverOf(second), null);
  assert.equal(calls.length, 1, 'nothing is asked during the pause');
  assert.ok(!files.has('/cache/covers/index.json') || !('9780140328721' in JSON.parse(files.get('/cache/covers/index.json'))));
  advance(601000);
  assert.equal(covers.state(first), 'pending');
  await covers.coverOf(book(3, '9780306406157'));
  await tick();
  assert.equal(calls.length, 2);
  assert.ok(covers.pausedUntil > 0, 'a refusal by the service pauses it too');
});

test('what is not an image is not kept', async () => {
  const text = new Uint8Array(500).fill(60);
  const { covers, files, tick } = setup({ answers: { '9780140328721': { status: 200, bytes: text }, '9780306406157': { status: 200, bytes: jpeg(50) } } });
  await covers.coverOf(book(1, '9780140328721'));
  await tick();
  await covers.coverOf(book(2, '9780306406157'));
  await tick();
  assert.deepEqual([...files.keys()].filter(path => !path.endsWith('index.json')), []);
  assert.equal(covers.state(book(1, '9780140328721')), 'none');
  assert.deepEqual(['jpg', 'png', 'gif', 'webp'].map(kind => {
    const bytes = new Uint8Array(300);
    bytes.set({ jpg: [0xff, 0xd8], png: [0x89, 0x50, 0x4e, 0x47], gif: [0x47, 0x49, 0x46], webp: [0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45] }[kind]);
    return covers.kind(bytes)?.extension;
  }), ['jpg', 'png', 'gif', 'webp']);
});

test('items without a usable ISBN, and things that are not items of the library, are never asked about', async () => {
  const { covers, calls, timers } = setup();
  for (const item of [book(1, ''), book(2, '1234567890'), book(3, '9780140328721', false), null, { id: 9 }]) {
    assert.equal(covers.state(item), 'none');
    assert.equal(await covers.coverOf(item), null);
  }
  assert.deepEqual([calls, timers.length], [[], 0]);
});

test('what was learnt before is read back, and bad entries are ignored', async () => {
  const { covers, calls, files } = setup({ stored: { '9780140328721': { file: '9780140328721.jpg', mime: 'image/jpeg' }, 'not an isbn': { file: 'x' }, '9780306406157': 'text' } });
  files.set('/cache/covers/9780140328721.jpg', jpeg());
  assert.equal(covers.state(book(1, '9780140328721')), 'pending', 'until the index is read');
  assert.deepEqual(await covers.coverOf(book(1, '9780140328721')), { path: '/cache/covers/9780140328721.jpg', mime: 'image/jpeg' });
  assert.deepEqual([...covers.index.keys()], ['9780140328721']);
  assert.equal(calls.length, 0);
});

test('emptying forgets every cover; stopping asks nothing more', async () => {
  const { covers, files, calls, tick, timers } = setup({ answers: { '9780140328721': { status: 200, bytes: jpeg() } } });
  await covers.coverOf(book(1, '9780140328721'));
  await tick();
  await covers.empty();
  assert.deepEqual([[...files.keys()], covers.index.size, await covers.usage()], [[], 0, { covers: 0, bytes: 0 }]);
  await covers.coverOf(book(2, '9780306406157'));
  covers.destroy();
  await tick();
  assert.equal(calls.length, 1, 'a request due after the stop is not made');
  assert.equal(await covers.coverOf(book(3, '9782070368228')), null);
  assert.equal(timers.length, 0);
});

test('switched off between the asking and the request, nothing leaves', async () => {
  const { covers, calls, tick, state } = setup();
  await covers.coverOf(book(1, '9780140328721'));
  state.enabled = false;
  await tick();
  assert.deepEqual([calls, covers.requests], [[], 0]);
});

test('the grids share one index and one pace: nothing is asked twice, and none writes over what another learnt', async () => {
  const { covers, make, files, calls, announced, tick } = setup({ answers: {
    '9780140328721': { status: 200, bytes: jpeg() }, '9780306406157': { status: 200, bytes: jpeg() } } });
  const other = make();
  // Each grid asks for a book of its own, and both for a third that has no cover.
  await covers.coverOf(book(1, '9780140328721'));
  await other.coverOf(book(2, '9780306406157'));
  await covers.coverOf(book(3, '9782070368228'));
  await other.coverOf(book(4, '9782070368228'));
  const waits = [];
  for (let wait; (wait = await tick()) !== null;) waits.push(wait);
  assert.deepEqual(calls.map(address => address.match(/\d{13}/)[0]).sort(), ['9780140328721', '9780306406157', '9782070368228'],
    'the book both grids show is asked for once');
  assert.ok(waits.filter(wait => wait === 3500).length >= 2, 'one request every 3.5 seconds for all the grids together');
  assert.deepEqual(announced.sort(), [1, 2, 3, 4]);
  assert.deepEqual(Object.keys(JSON.parse(files.get('/cache/covers/index.json'))).sort(),
    ['9780140328721', '9780306406157', '9782070368228'], 'the index on disk holds what each grid learnt');
  // What one grid found, the other knows without asking.
  assert.equal(other.state(book(5, '9780140328721')), 'have');
  assert.deepEqual(await other.coverOf(book(5, '9780140328721')), { path: '/cache/covers/9780140328721.jpg', mime: 'image/jpeg' });
  assert.equal(covers.state(book(6, '9780306406157')), 'have');
  assert.equal(calls.length, 3);
  // Emptied from one grid, forgotten by all.
  await covers.empty();
  assert.equal(other.state(book(5, '9780140328721')), 'pending');
});

test('a cover that cannot be written is not asked for again and again', async () => {
  const { covers, files, calls, announced, timers, tick, state, advance } = setup({ answers: { '9780140328721': { status: 200, bytes: jpeg() } } });
  const item = book(1, '9780140328721');
  // The folder of covers cannot be written: a full disk, a profile that is read-only.
  state.readOnly = true;
  await covers.coverOf(item);
  await tick();
  assert.deepEqual([calls.length, announced], [1, [1]]);
  // The card, told that the answer has come, asks again: nothing leaves.
  assert.equal(covers.state(item), 'none');
  assert.equal(await covers.coverOf(item), null);
  assert.equal(await covers.coverOf(book(2, '9780306406157')), null);
  assert.deepEqual([timers.length, calls.length], [0, 1], 'no request is queued while the folder is left alone');
  assert.ok(!files.has('/cache/covers/index.json') || !('9780140328721' in JSON.parse(files.get('/cache/covers/index.json'))),
    'a cover that could not be kept is not taken for an absent one');
  // Ten minutes later the folder can be written again: the cover is asked for and kept.
  advance(601000);
  state.readOnly = false;
  assert.equal(covers.state(item), 'pending');
  await covers.coverOf(item);
  await tick();
  assert.equal(calls.length, 2);
  assert.deepEqual(await covers.coverOf(item), { path: '/cache/covers/9780140328721.jpg', mime: 'image/jpeg' });
});

test('a cover whose file is gone is forgotten and fetched again', async () => {
  const { covers, files, calls, tick } = setup({ answers: { '9780140328721': { status: 200, bytes: jpeg(900) } },
    stored: { '9780140328721': { file: '9780140328721.jpg', mime: 'image/jpeg' } } });
  const item = book(1, '9780140328721');
  // The index says there is a cover; its file was removed, by hand or by a cleaning tool.
  assert.equal(await covers.coverOf(item), null, 'a file that is not there is not offered');
  assert.equal(covers.state(item), 'pending');
  await tick();
  assert.equal(calls.length, 1);
  assert.equal(files.get('/cache/covers/9780140328721.jpg').length, 900);
  assert.deepEqual(await covers.coverOf(item), { path: '/cache/covers/9780140328721.jpg', mime: 'image/jpeg' });
  assert.equal(calls.length, 1);
});

test('on Windows the folder of covers and its files are named with the separator of the system', async t => {
  const { files, tick } = setup();
  global.PathUtils = { join: (...parts) => parts.join('\\') };
  t.after(() => { global.PathUtils = { join: (...parts) => parts.join('/') }; });
  const answers = { '9780140328721': { status: 200, bytes: jpeg(700) } };
  // No folder given: it is worked out from Zotero's profile, as in the plugin.
  const covers = new LibraryCovers({ Zotero: { debug() {}, Profile: { dir: 'C:\\profile' } },
    window: { setTimeout(run) { run(); return 1; }, clearTimeout() {} }, enabled: () => true,
    fetch: async address => answers[address.match(/\d{13}/)[0]] });
  assert.equal(covers.directory, 'C:\\profile\\cache\\zoteroThumbLibrary\\covers');
  await covers.coverOf(book(1, '9780140328721'));
  await tick();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual([...files.keys()].sort(), ['C:\\profile\\cache\\zoteroThumbLibrary\\covers\\9780140328721.jpg',
    'C:\\profile\\cache\\zoteroThumbLibrary\\covers\\index.json']);
  assert.deepEqual(await covers.coverOf(book(1, '9780140328721')),
    { path: 'C:\\profile\\cache\\zoteroThumbLibrary\\covers\\9780140328721.jpg', mime: 'image/jpeg' });
});
