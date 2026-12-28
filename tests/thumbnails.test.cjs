// The preview engine (thumbnails.js): its render lanes and queues, the memory and disk
// caches and their limits, the two sizes of a preview, the file and the page an item
// previews, covers, saved pages, the closer look, and previews made ahead. At the end,
// the renderer of saved pages itself (snapshot.js): what it switches off before it opens
// a page, and what it leaves behind.
const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");

const source = fs.readFileSync(path.join(__dirname, "../thumbnails.js"), "utf8");

// This harness exercises queue/cache/lifecycle logic. PDF pixel rendering is
// separately verified inside Zotero, which supplies Gecko and its PDF.js build.
function fixture(t, options = {}) {
  const state = { renders: 0, reads: 0, modified: 1, size: 200, hold: false, release: null,
    renderOptions: null, browsers: [], active: 0, maxActive: 0, releases: new Map(), watchdogs: [], readPaths: [] };
  const context = {
    IOUtils: {
      stat: async () => ({ size: state.size, lastModified: state.modified }),
      read: async path => { state.reads++; state.readPaths.push(path); return new Uint8Array([1, 2]); }
    },
    Components: { utils: { cloneInto: value => value } }
  };
  if (options.epubExtract) {
    context.LibraryEPUBCover = class {
      extract(file, settings) { return options.epubExtract(file, settings); }
    };
  }
  // A leftover native class must never be instantiated or called.
  context.LibraryNativeThumbnails = class { constructor() { throw new Error("No native processes"); } };
  vm.createContext(context);
  vm.runInContext(source, context);
  const window = {
    setTimeout(callback, delay) {
      const timer = setTimeout(callback, delay);
      if (delay === 30000) state.watchdogs.push({ callback, timer });
      return timer;
    }, clearTimeout,
    document: {
      createXULElement() {
        const listeners = new Map();
        let release;
        const element = {
          style: {}, setAttribute() {}, removed: false, renders: 0, cancels: 0,
          remove() { this.removed = true; },
          addEventListener(type, callback) { listeners.set(type, callback); },
          removeEventListener(type) { listeners.delete(type); },
          loaded() { listeners.get("load")?.(); },
          contentWindow: { wrappedJSObject: { LibraryThumbnailRenderer: {
            supportsLocalPDFRange: options.localPDFRange === true,
            async render(renderOptions) {
              state.renderOptions = renderOptions;
              const index = ++state.renders;
              element.renders++;
              state.active++;
              state.maxActive = Math.max(state.active, state.maxActive);
              try {
                if (state.hold) await new Promise(resolve => {
                  release = () => { state.releases.delete(index); resolve(); };
                  state.releases.set(index, release);
                  state.release = release;
                });
                return { src: "data:image/png;base64,abc", width: 12, height: 20 };
              }
              finally { state.active--; }
            },
            cancel() {
              element.cancels++;
              state.hold = false;
              release?.();
              release = null;
            }
          } } }
        };
        state.browsers.push(element);
        return element;
      },
      documentElement: { appendChild(element) {
        if (!options.holdRendererLoad) queueMicrotask(() => element.loaded());
      } }
    }
  };
  const engine = new context.LibraryThumbnails({ Zotero: { debug() {} }, window, ...options });
  t.after(() => engine.destroy());
  const attachment = (id = 1) => ({
    id, attachmentContentType: "application/pdf", isAttachment: () => true,
    getFilePathAsync: async () => `/tmp/thumbnail-test-${id}.pdf`
  });
  return { engine, state, attachment };
}

test("PDF previews use the in-process renderer on every platform", async t => {
  const { engine, state, attachment } = fixture(t);
  const result = await engine.get(attachment());
  assert.equal(result.attachmentID, 1);
  assert.equal(state.reads, 1);
  assert.equal(state.renders, 1);
  assert.equal(state.renderOptions.mime, "application/pdf");
});

test("range-capable PDF renderers receive source metadata without a full-file read or clone", async t => {
  const { engine, state, attachment } = fixture(t, { localPDFRange: true });
  assert.ok((await engine.get(attachment(42)))?.src);
  assert.equal(state.reads, 0);
  assert.equal(state.renderOptions.path, "/tmp/thumbnail-test-42.pdf");
  assert.equal(state.renderOptions.size, 200);
  assert.equal(state.renderOptions.bytes, undefined);
  await engine.get({ ...attachment(43), attachmentContentType: "image/png" });
  assert.equal(state.reads, 1, "image attachments still supply their bytes");
  assert.ok(state.renderOptions.bytes instanceof Uint8Array);
  assert.equal(state.renderOptions.path, undefined);
});

test("three independent renderer lanes run concurrently, remain bounded, and reuse their documents", async t => {
  const { engine, state, attachment } = fixture(t);
  state.hold = true;
  const requests = Array.from({ length: 9 }, (_, index) => engine.get(attachment(index + 1)));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(engine.maxConcurrentRenders, 3);
  assert.equal(state.renders, 3);
  assert.equal(state.active, 3);
  assert.equal(state.browsers.length, 3);
  assert.equal(engine._queue.length, 6);
  for (const release of [...state.releases.values()]) release();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(state.renders, 6);
  assert.equal(state.active, 3);
  assert.equal(state.browsers.length, 3, "each lane keeps its document and worker warm");
  state.hold = false;
  for (const release of [...state.releases.values()]) release();
  assert.ok((await Promise.all(requests)).every(result => result?.src));
  assert.equal(state.maxActive, 3, "a fourth document cannot render concurrently");
  assert.equal(state.browsers.length, 3);
  assert.ok(state.browsers.every(browser => browser.renders === 3));
  assert.equal(engine._pending.size, 0);
});

test("renderer concurrency can be restricted to one lane", async t => {
  const { engine, state, attachment } = fixture(t, { maxConcurrentRenders: 1 });
  state.hold = true;
  const requests = [engine.get(attachment(1)), engine.get(attachment(2))];
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(state.active, 1);
  assert.equal(engine._queue.length, 1);
  state.hold = false;
  state.release();
  assert.ok((await Promise.all(requests)).every(result => result?.src));
  assert.equal(state.maxActive, 1);
  assert.equal(state.browsers.length, 1);
});

test("parallel lanes deduplicate parents and unrestricted consumers throughout an active render", async t => {
  const { engine, state, attachment } = fixture(t);
  const parent = id => ({ id, isAttachment: () => false, isRegularItem: () => true,
    getBestAttachment: async () => attachment(1) });
  state.hold = true;
  engine.setVisibleItems([101, 102]);
  const first = engine.get(parent(101), { visibleOnly: true });
  await new Promise(resolve => setImmediate(resolve));
  const second = engine.get(parent(102), { visibleOnly: true });
  const unrestricted = engine.get(attachment(1));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(state.renders, 1);
  assert.equal(state.reads, 1);
  assert.equal(engine._pending.size, 1);
  engine.setVisibleItems([]);
  state.hold = false;
  state.release();
  assert.equal(await first, null);
  assert.equal(await second, null);
  assert.ok((await unrestricted)?.src);
  assert.equal(engine.peek(parent(101)).attachmentID, 1);
  assert.equal(engine.peek(parent(102)).attachmentID, 1);
  assert.equal(state.renders, 1);
});

test("queued shared previews survive one parent's cancellation and then an unrestricted join", async t => {
  const { engine, state, attachment } = fixture(t, { maxConcurrentRenders: 1 });
  const parent = id => ({ id, isAttachment: () => false, isRegularItem: () => true,
    getBestAttachment: async () => attachment(1) });
  state.hold = true;
  const active = engine.get(attachment(999));
  await new Promise(resolve => setImmediate(resolve));
  engine.setVisibleItems([101, 102]);
  const first = engine.get(parent(101), { visibleOnly: true });
  const second = engine.get(parent(102), { visibleOnly: true });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(engine._queue.length, 1);
  engine.setVisibleItems([102]);
  assert.equal(await first, null);
  assert.equal(engine._queue.length, 1);
  const unrestricted = engine.get(attachment(1));
  await new Promise(resolve => setImmediate(resolve));
  engine.setVisibleItems([]);
  assert.equal(await second, null);
  assert.equal(engine._queue.length, 1);
  state.hold = false;
  state.release();
  assert.ok((await active)?.src);
  assert.ok((await unrestricted)?.src);
  assert.equal(state.renders, 2);
});

test("scrolling promotes current viewport previews ahead of queued overscan", async t => {
  const { engine, state, attachment } = fixture(t, { maxConcurrentRenders: 1 });
  state.hold = true;
  const active = engine.get(attachment(999));
  await new Promise(resolve => setImmediate(resolve));
  engine.setVisibleItems([1, 2, 3], { priorityItems: [3] });
  const requests = [1, 2, 3].map(id => engine.get(attachment(id), { visibleOnly: true }));
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(Array.from(engine._queue, job => job.attachmentID), [3, 1, 2]);
  engine.setVisibleItems([1, 2, 3], { priorityItems: [2] });
  state.hold = false;
  state.release();
  assert.ok((await Promise.all([active, ...requests])).every(result => result?.src));
  assert.deepEqual(state.readPaths.map(path => Number(path.match(/(\d+)\.pdf$/)[1])), [999, 2, 3, 1]);
});

test("clearing a collection cancels all active lanes and queued consumers before replacement work", async t => {
  const { engine, state, attachment } = fixture(t);
  state.hold = true;
  const requests = Array.from({ length: 6 }, (_, index) => engine.get(attachment(index + 1)));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(state.active, 3);
  const oldBrowsers = [...state.browsers];
  engine.clearQueue();
  const replacement = engine.get(attachment(1));
  assert.ok((await Promise.all(requests)).every(result => result === null));
  assert.ok((await replacement)?.src);
  assert.ok(oldBrowsers.every(browser => browser.removed && browser.cancels === 1));
  assert.equal(state.renders, 4);
  assert.equal(engine._pending.size, 0);
  assert.equal(engine._queue.length, 0);
});

test("a timed-out lane resets its own document while other lanes complete normally", async t => {
  const { engine, state, attachment } = fixture(t);
  state.hold = true;
  const requests = Array.from({ length: 4 }, (_, index) => engine.get(attachment(index + 1)));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(state.active, 3);
  const originalBrowsers = [...state.browsers];
  state.watchdogs[0].callback();
  assert.equal(await requests[0], null);
  assert.ok((await requests[3])?.src, "the reset lane services the next queued request");
  assert.equal(state.browsers.length, 4);
  assert.equal(originalBrowsers[0].cancels, 1);
  assert.ok(originalBrowsers[0].removed);
  assert.ok(originalBrowsers.slice(1).every(browser => !browser.removed && browser.cancels === 0));
  assert.equal(state.active, 2, "other active documents remain untouched");
  for (const release of [...state.releases.values()]) release();
  assert.ok((await Promise.all(requests.slice(1, 3))).every(result => result?.src));
  assert.equal(engine._pending.size, 0);
  assert.equal(state.maxActive, 3);
});

test("destroy cancels every lane and detaches renderer documents still waiting to load", async t => {
  const { engine, state, attachment } = fixture(t, { holdRendererLoad: true });
  const requests = [1, 2, 3].map(id => engine.get(attachment(id)));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(state.browsers.length, 3);
  engine.destroy();
  assert.ok((await Promise.all(requests)).every(result => result === null));
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(state.browsers.every(browser => browser.removed && browser.cancels === 1));
  assert.ok(engine._renderers.every(lane => !lane.browser && !lane.promise && !lane.cancelLoad && !lane.job));
  for (const browser of state.browsers) browser.loaded();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(state.renders, 0, "late load events cannot resurrect destroyed renderers");
  assert.equal(engine._pending.size, 0);
});

test("EPUB cover bytes use the image renderer and normal attachment caching", async t => {
  let extracted = 0;
  const coverBytes = new Uint8Array([5, 6, 7]);
  const { engine, state, attachment } = fixture(t, { epubExtract: async (file, { eligible }) => {
    extracted++;
    assert.equal(file, "/tmp/thumbnail-test-1.pdf");
    assert.ok(eligible());
    return { bytes: coverBytes, mime: "image/png" };
  } });
  const epub = { ...attachment(), attachmentContentType: "application/epub+zip" };
  const result = await engine.get(epub);
  assert.equal(result.attachmentID, 1);
  assert.equal(state.reads, 0, "the whole EPUB must not be read into memory");
  assert.equal(state.renderOptions.mime, "image/png");
  assert.equal(state.renderOptions.bytes, coverBytes);
  assert.equal((await engine.get(epub)).src, result.src);
  assert.equal(extracted, 1);
  state.modified++;
  await engine.get(epub);
  assert.equal(extracted, 2, "changed EPUB files invalidate the preview");
});

test("EPUBs with no cover stay placeholders without opening a renderer", async t => {
  const { engine, state, attachment } = fixture(t, { epubExtract: async () => null });
  assert.equal(await engine.get({ ...attachment(), attachmentContentType: "application/epub+zip" }), null);
  assert.equal(state.reads, 0);
  assert.equal(state.renders, 0);
  assert.ok(engine._renderers.every(lane => lane.browser === null));
});

test("cancelled EPUB extraction cannot start a stale image render", async t => {
  let release, stillEligible;
  const { engine, state, attachment } = fixture(t, { epubExtract: (file, { eligible }) => {
    stillEligible = eligible;
    return new Promise(resolve => { release = resolve; });
  } });
  const pending = engine.get({ ...attachment(), attachmentContentType: "application/epub+zip" });
  while (!release) await new Promise(resolve => setImmediate(resolve));
  engine.clearQueue();
  assert.equal(await pending, null);
  assert.equal(stillEligible(), false);
  release({ bytes: new Uint8Array([5]), mime: "image/png" });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(state.renders, 0);
  assert.ok(engine._renderers.every(lane => lane.browser === null));
});

test("deduplicates concurrent requests and refreshes when the file changes", async t => {
  const { engine, state, attachment } = fixture(t);
  const [first, duplicate] = await Promise.all([engine.get(attachment()), engine.get(attachment())]);
  assert.equal(state.renders, 1);
  assert.equal(first.src, duplicate.src);
  assert.equal(first.attachmentID, 1);
  await engine.get(attachment());
  assert.equal(state.reads, 1);
  state.modified++;
  await engine.get(attachment());
  assert.equal(state.renders, 2);
});

test("changing collections cancels active work and allows an immediate replacement request", async t => {
  const { engine, state, attachment } = fixture(t);
  state.hold = true;
  const cancelled = engine.get(attachment());
  while (!state.release) await new Promise(resolve => setImmediate(resolve));
  engine.clearQueue();
  const replacement = engine.get(attachment());
  assert.equal(await cancelled, null);
  assert.ok((await replacement)?.src);
  assert.equal(state.renders, 2);
  assert.equal(engine._pending.size, 0);
});

test("evicts least recently used previews and supports attachment invalidation", async t => {
  const { engine, state, attachment } = fixture(t, { maxEntries: 2 });
  await engine.get(attachment(1));
  await engine.get(attachment(2));
  await engine.get(attachment(1));
  await engine.get(attachment(3));
  await engine.get(attachment(1));
  assert.equal(state.renders, 3);
  await engine.get(attachment(2));
  assert.equal(state.renders, 4);
  engine.invalidate(2);
  await engine.get(attachment(2));
  assert.equal(state.renders, 5);
});

test("returns placeholders for unsupported, missing, oversized, or destroyed requests", async t => {
  const { engine, state, attachment } = fixture(t);
  assert.equal(await engine.get({ isAttachment: () => false, isRegularItem: () => false }), null);
  // Another file than the PDF below: that an EPUB has no cover is remembered for its file.
  assert.equal(await engine.get({ ...attachment(2), attachmentContentType: "application/epub+zip" }), null);
  assert.equal(await engine.get({ ...attachment(), getFilePathAsync: async () => false }), null);
  state.size = 256 * 1024 * 1024 + 1;
  assert.equal(await engine.get(attachment()), null);
  assert.equal(state.reads, 0);
  state.size = 200;
  const parent = { isAttachment: () => false, isRegularItem: () => true, getBestAttachment: async () => attachment() };
  assert.equal((await engine.get(parent)).attachmentID, 1);
  engine.destroy();
  assert.equal(await engine.get(attachment()), null);
});

test("rapid scrolling prunes old cards while preserving unrestricted requests", async t => {
  const { engine, state, attachment } = fixture(t, { maxConcurrentRenders: 1 });
  state.hold = true;
  const active = engine.get(attachment(999));
  while (!state.release) await new Promise(resolve => setImmediate(resolve));
  const unrestricted = engine.get(attachment(1000));
  const oldRequests = [];
  // Exceed the queue's 160-job capacity across successive viewports. Only the
  // current card should remain queued, even though its attachment has another ID.
  for (let id = 1; id <= 200; id++) {
    engine.setVisibleItems([id]);
    const parent = {
      id, isAttachment: () => false, isRegularItem: () => true,
      getBestAttachment: async () => attachment(id + 2000)
    };
    oldRequests.push(engine.get(parent, { visibleOnly: true }));
    await new Promise(resolve => setImmediate(resolve));
    assert.ok(engine._queue.length <= 2, "offscreen jobs must not accumulate");
  }
  assert.ok((await Promise.all(oldRequests.slice(0, -1))).every(result => result === null));
  state.hold = false;
  state.release();
  assert.ok((await active)?.src);
  assert.equal((await unrestricted).attachmentID, 1000);
  assert.equal((await oldRequests.at(-1)).attachmentID, 2200);
  assert.equal(state.renders, 3);
  assert.equal(engine._pending.size, 0);
});

test("a card scrolled away during attachment lookup never enters the render queue", async t => {
  const { engine, state, attachment } = fixture(t);
  let release;
  engine.setVisibleItems([1]);
  const request = engine.get({
    id: 1, isAttachment: () => false, isRegularItem: () => true,
    getBestAttachment: () => new Promise(resolve => { release = resolve; })
  }, { visibleOnly: true });
  engine.setVisibleItems([2]);
  release(attachment(101));
  assert.equal(await request, null);
  assert.equal(state.reads, 0);
  assert.equal(engine._queue.length, 0);
});

test("finishing an offscreen active render preserves the preview for scroll-back", async t => {
  const { engine, state, attachment } = fixture(t);
  state.hold = true;
  engine.setVisibleItems([1]);
  const request = engine.get(attachment(1), { visibleOnly: true });
  while (!state.release) await new Promise(resolve => setImmediate(resolve));
  engine.setVisibleItems([]);
  state.hold = false;
  state.release();
  assert.equal(await request, null);
  engine.setVisibleItems([1]);
  assert.ok((await engine.get(attachment(1), { visibleOnly: true }))?.src);
  assert.equal(state.renders, 1, "completed work must survive scrolling away");
});

// A real checksummed PNG keeps the persistent-cache tests independent of Gecko
// while exercising the same binary validation used for cache files on macOS.
function testPNG(width = 12, height = 20) {
  const zlib = require('node:zlib');
  function chunk(type, payload) {
    const data = Buffer.concat([Buffer.from(type), payload]);
    let crc = 0xffffffff;
    for (const byte of data) {
      crc ^= byte;
      for (let i = 0; i < 8; i++) crc = (crc & 1) ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
    }
    const head = Buffer.alloc(4), tail = Buffer.alloc(4);
    head.writeUInt32BE(payload.length); tail.writeUInt32BE((crc ^ 0xffffffff) >>> 0);
    return Buffer.concat([head, data, tail]);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',ihdr),
    chunk('IDAT',zlib.deflateSync(Buffer.alloc((width*4+1)*height))),chunk('IEND',Buffer.alloc(0))]);
}

function diskFixture(t, options = {}) {
  const state = { files: new Map(), renders: 0, diskReads: 0, writes: 0, modified: 1, failDisk: false,
    holdWrites: false, pendingWrites: [], writeOptions: [] };
  const png = testPNG();
  const missing = () => Object.assign(new Error('missing'), { name: 'NotFoundError' });
  // With `windows`, paths are as on Windows: their parts are joined by a backslash, and
  // the file system refuses a path of the cache that holds a slash, as Gecko does there.
  const windows = options.windows === true;
  const legal = path => {
    if (windows && path.includes('/') && !path.startsWith('/source/')) throw new Error('unrecognized path ' + path);
    return path;
  };
  const context = { Components: { utils: { cloneInto: value => value } },
    PathUtils: { join: (...parts) => parts.join(windows ? '\\' : '/') },
    IOUtils: {
    async makeDirectory(path) { legal(path); if (state.failDisk) throw new Error('disk unavailable'); },
    async stat(path) {
      if (path.startsWith('/source/')) return { size: 200, lastModified: state.modified };
      const file = state.files.get(legal(path)); if (!file) throw missing();
      return { size: file.bytes.length, lastModified: file.modified };
    },
    async read(path) { const file=state.files.get(legal(path));if(!file)throw missing();state.diskReads++;return new Uint8Array(file.bytes); },
    async write(path,bytes,settings) {
      legal(path);
      if(state.failDisk)throw new Error('disk unavailable');
      state.writes++;state.writeOptions.push(settings);
      if(state.holdWrites)await new Promise(resolve=>state.pendingWrites.push(resolve));
      state.files.set(path,{bytes:new Uint8Array(bytes),modified:Date.now()});
    },
    async remove(path, options) { legal(path); if (options?.recursive) (state.removedFolders ||= []).push(path); else state.files.delete(path); },
    async getChildren(path) { legal(path); return [...state.files.keys()]; },
    async setModificationTime(path) { const f=state.files.get(legal(path));if(f)f.modified=Date.now(); }
  } };
  vm.createContext(context);vm.runInContext(source,context);
  const Zotero={ debug() {}, File: {pathToFileURI: path => 'file://' + path}, Profile:{dir: windows ? 'C:\\profile' : '/profile'}, Utilities:{Internal:{md5:value=>require('node:crypto').createHash('md5').update(value).digest('hex')}} };
  const window={setTimeout,clearTimeout,atob:value=>Buffer.from(value,'base64').toString('binary'),btoa:value=>Buffer.from(value,'binary').toString('base64')};
  const create=()=>{
    const engine=new context.LibraryThumbnails({Zotero,window,...options});
    engine._render=async job=>{state.renders++;return{src:'data:image/png;base64,'+png.toString('base64'),width:12,height:20,attachmentID:job.attachmentID};};
    t.after(()=>engine.destroy());return engine;
  };
  const attachment=(id=1)=>({id,attachmentContentType:'application/pdf',isAttachment:()=>true,getFilePathAsync:async()=>`/source/test${id}.pdf`});
  return {state,png,create,attachment};
}

test('previews are requested and cached at up to 800 px, and the size is part of the cache key', async t => {
  const { engine, state, attachment } = fixture(t);
  await engine.get(attachment());
  assert.equal(state.renderOptions.maxWidth, 800);
  assert.equal(state.renderOptions.maxHeight, 800);
  assert.ok(engine._pngDimensions(testPNG(800, 600)));
  assert.ok(engine._pngDimensions(testPNG(566, 800)));
  assert.equal(engine._pngDimensions(testPNG(801, 600)), null);
  assert.equal(engine._pngDimensions(testPNG(600, 801)), null);
  const disk = diskFixture(t);
  const large = disk.create(), small = disk.create();
  small.previewSize = 480;
  assert.notEqual(large._diskPath('key'), small._diskPath('key'), 'earlier, smaller previews are never reused');
});

test('a dense grid can queue several hundred visible previews at once', async t => {
  const { engine, state, attachment } = fixture(t, { maxConcurrentRenders: 1 });
  state.hold = true;
  const ids = Array.from({ length: 600 }, (_, index) => index + 1);
  engine.setVisibleItems(ids);
  const requests = ids.map(id => engine.get(attachment(id), { visibleOnly: true }));
  while (!state.release) await new Promise(resolve => setImmediate(resolve));
  state.hold = false;
  state.release();
  const results = await Promise.all(requests);
  assert.ok(results.every(result => result?.src), 'no visible card is refused for lack of queue space');
});

test('persistent PNG cache survives engine recreation without invoking PDF rendering', async t => {
  const {state,create,attachment}=diskFixture(t);
  const first=create();const rendered=await first.get(attachment());
  assert.equal(state.renders,1);assert.equal(state.files.size,1);first.destroy();
  const second=create();const cached=await second.get(attachment());
  assert.equal(state.renders,1);assert.equal(state.diskReads,1);assert.equal(cached.src,rendered.src);
  assert.equal(cached.width,12);assert.equal(cached.height,20);assert.ok(second._renderers.every(lane=>lane.browser===null));
  await second.get(attachment());assert.equal(state.diskReads,1,'memory cache avoids another disk read');
});

test('changed source fingerprint misses disk cache and corrupted PNG regenerates', async t => {
  const {state,create,attachment}=diskFixture(t);
  let engine=create();await engine.get(attachment());engine.destroy();state.modified++;
  engine=create();await engine.get(attachment());assert.equal(state.renders,2);assert.equal(state.files.size,2);engine.destroy();
  const latest=[...state.files.values()].at(-1);latest.bytes[1]^=1;
  engine=create();const image=await engine.get(attachment());
  assert.ok(image?.src);assert.equal(state.renders,3,'a file that is not an image falls back to rendering');
  assert.ok(engine._pngDimensions([...state.files.values()].at(-1).bytes));
});

test('a cache file is recognised by its first bytes, and one that fails to decode is discarded on request', async t => {
  const {state,create,attachment}=diskFixture(t);
  let engine=create();await engine.get(attachment());engine.destroy();
  // Damage past the header is only seen when the image is decoded: the grid then reports it.
  const file=[...state.files.values()][0];file.bytes[40]^=1;
  engine=create();const shown=await engine.get(attachment());
  assert.ok(shown?.src.startsWith('file:'));assert.equal(state.renders,1);
  await engine.discard(1);
  assert.equal(state.files.size,0,'the damaged file is removed');assert.equal(engine.peek(attachment()),undefined);
  assert.ok((await engine.get(attachment()))?.src);assert.equal(state.renders,2,'and the preview is drawn again');
});

test('a WebP cache file announces its size in its header, whatever its kind', async t => {
  const {create}=diskFixture(t,{diskFormat:'webp'});const engine=create();
  const riff=(kind,body)=>Buffer.concat([Buffer.from('RIFF'),Buffer.from([0,0,0,0]),Buffer.from('WEBP'),Buffer.from(kind),Buffer.from([0,0,0,0]),Buffer.from(body),Buffer.alloc(12)]);
  // Lossy, as Zotero's engine writes it: frame tag, start code, 14-bit width and height.
  assert.deepEqual({...engine._dimensions(riff('VP8 ',[0x50,0x0f,0x01,0x9d,0x01,0x2a,0x80,0x02,0xa4,0x01]))},{width:640,height:420});
  // Lossless: signature, then width-1 and height-1 on 14 bits each.
  const bits=(566-1)|((800-1)<<14);
  assert.deepEqual({...engine._dimensions(riff('VP8L',[0x2f,bits&255,(bits>>8)&255,(bits>>16)&255,(bits>>24)&255,0,0,0,0,0]))},{width:566,height:800});
  // Extended: flags, then width-1 and height-1 on 24 bits each.
  assert.deepEqual({...engine._dimensions(riff('VP8X',[0,0,0,0,799&255,799>>8,0,599&255,599>>8,0]))},{width:800,height:600});
  assert.equal(engine._dimensions(riff('VP8 ',[0x50,0x0f,0x01,0x9d,0x01,0x2b,0x80,0x02,0xa4,0x01])),null,'wrong start code');
  assert.equal(engine._dimensions(riff('VP8X',[0,0,0,0,800&255,800>>8,0,10,0,0])),null,'larger than a preview');
  assert.equal(engine._dimensions(Buffer.from('not an image at all, only some text here')),null);
  assert.match(engine._diskPath('key'),/\/v2\/[0-9a-f]{32}\.webp$/);
});

test('optional disk-cache failure leaves normal rendering and memory caching available', async t => {
  const {state,create,attachment}=diskFixture(t);state.failDisk=true;
  const engine=create();assert.ok((await engine.get(attachment()))?.src);
  assert.ok((await engine.get(attachment()))?.src);assert.equal(state.renders,1);assert.equal(state.files.size,0);
});

test('explicit disk limits bound count and bytes without age-based eviction', async t => {
  const {state,create,attachment,png}=diskFixture(t,{maxDiskEntries:2,maxDiskBytes:2*testPNG().length});
  const engine=create();await engine.get(attachment(1));await engine.get(attachment(2));await engine.get(attachment(3));
  const paths=[...state.files.keys()];const now=Date.now();
  state.files.get(paths[0]).modified=now-3*3600000;state.files.get(paths[1]).modified=now-2*3600000;state.files.get(paths[2]).modified=now-3600000;
  engine.clear();await engine.get(attachment(1));await engine._pruneDisk();
  assert.equal(state.files.size,2);assert.ok(state.files.has(paths[0]));assert.ok(state.files.has(paths[2]));
  assert.ok([...state.files.values()].reduce((sum,f)=>sum+f.bytes.length,0)<=2*png.length);
  state.files.get(paths[2]).modified=now-31*24*3600000;await engine._pruneDisk();assert.equal(state.files.size,2);
});

test('visible and unrestricted queued requests reuse the completed cached render', async t => {
  const {state,create,attachment}=diskFixture(t);const engine=create();engine.setVisibleItems([1]);
  const [visible,unrestricted]=await Promise.all([engine.get(attachment(),{visibleOnly:true}),engine.get(attachment())]);
  assert.ok(visible?.src&&unrestricted?.src);assert.equal(state.renders,1);
});

test('replacement work cannot reuse an atomic temporary file from a cancelled pending write', async t => {
  const { state, create, attachment } = diskFixture(t);
  const engine = create();
  state.holdWrites = true;
  const oldRequest = engine.get(attachment(1));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(state.pendingWrites.length, 1);
  engine.clearQueue();
  assert.equal(await oldRequest, null);
  const replacement = engine.get(attachment(1));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(state.pendingWrites.length, 2);
  assert.notEqual(state.writeOptions[0].tmpPath, state.writeOptions[1].tmpPath);
  assert.ok(state.writeOptions.every(options => /\/[0-9a-f]{32}\.png\.[a-z0-9]+\.tmp$/.test(options.tmpPath)));
  state.holdWrites = false;
  for (const release of state.pendingWrites) release();
  assert.ok((await replacement)?.src);
  assert.equal(engine._pending.size, 0);
  assert.equal(state.files.size, 1);
  assert.ok(engine.peek(attachment(1))?.src);
});

test('pruning removes only aged owned atomic-write leftovers', async t => {
  const {state,create,attachment}=diskFixture(t);const engine=create();await engine.get(attachment());
  const path=[...state.files.keys()][0];const bytes=testPNG();
  state.files.set(path+'.oldwriter.tmp',{bytes,modified:Date.now()-2*24*3600000});
  state.files.set(path+'.livewriter.tmp',{bytes,modified:Date.now()});
  state.files.set('/profile/cache/zoteroThumbLibrary/v2/unrelated.tmp',{bytes,modified:0});
  await engine._pruneDisk();
  assert.ok(!state.files.has(path+'.oldwriter.tmp'));assert.ok(state.files.has(path+'.livewriter.tmp'));
  assert.ok(state.files.has('/profile/cache/zoteroThumbLibrary/v2/unrelated.tmp'));
});

test('far-scroll cache references survive memory eviction and the former 1000-file disk limit', async t => {
  const { state, create, attachment } = diskFixture(t, { maxEntries: 2 });
  const engine = create();
  const first = await engine.get(attachment(1));
  for (let id = 2; id <= 1005; id++) await engine.get(attachment(id));
  const firstPath = [...state.files.keys()][0];
  state.files.get(firstPath).modified = Date.now() - 90 * 24 * 3600000;
  await engine._pruneDisk();
  assert.equal(state.files.size, 1005, 'previews below the default 2000-file limit are retained regardless of age');
  assert.ok(engine._cache.size <= 2, 'large libraries still have a bounded image cache');
  assert.equal(engine.peek(attachment(1)).src, first.src, 'ready file reference is available synchronously');
  await engine.get(attachment(1));
  assert.equal(state.renders, 1005, 'returning to the first attachment must not render it again');
  const reads = state.diskReads;
  await engine.get(attachment(1));
  assert.equal(state.diskReads, reads, 'validated references skip PNG reads and encoding');
  engine.destroy();
  const restarted = create();
  assert.ok((await restarted.get(attachment(1)))?.src);
  assert.equal(state.renders, 1005, 'first preview remains cached after a restart');
});

test('default disk cache retains 2000 previews and evicts the oldest unused preview at 2001', async t => {
  const { state, create, attachment } = diskFixture(t, { maxEntries: 2 });
  const engine = create();
  for (let id = 1; id <= 2000; id++) await engine.get(attachment(id));
  const paths = [...state.files.keys()];
  const old = Date.now() - 2 * 3600000;
  paths.forEach((path, index) => { state.files.get(path).modified = old + index; });
  await engine._pruneDisk();
  assert.equal(state.files.size, 2000, 'all previews fit at the default limit');

  await engine.get(attachment(1));
  assert.equal(state.renders, 2000, 'revisiting the oldest preview uses its cached PNG');
  assert.ok(state.files.get(paths[0]).modified > old + 2000, 'reuse updates its disk recency');
  await engine.get(attachment(2001));
  const latestPath = [...state.files.keys()].at(-1);
  await engine._pruneDisk();
  assert.equal(state.files.size, 2000, 'one preview is removed above the default limit');
  assert.ok(state.files.has(paths[0]), 'the recently reused preview survives');
  assert.ok(!state.files.has(paths[1]), 'the oldest unused preview is evicted');
  assert.ok(state.files.has(latestPath), 'the newly generated preview survives');
});

test('disk hits bypass an active slow PDF render and queued misses', async t => {
  const { state, create, attachment } = diskFixture(t, { maxConcurrentRenders: 1 });
  const seed = create();
  await seed.get(attachment(1));
  seed.destroy();
  const engine = create();
  const render = engine._render.bind(engine);
  let release;
  engine._render = async job => {
    if (job.attachmentID === 2) await new Promise(resolve => { release = resolve; });
    return render(job);
  };
  const slow = engine.get(attachment(2));
  while (!release) await new Promise(resolve => setImmediate(resolve));
  const queued = engine.get(attachment(3));
  let cached;
  const hit = engine.get(attachment(1)).then(result => { cached = result; });
  try {
    for (let i = 0; i < 10 && !cached; i++) await new Promise(resolve => setImmediate(resolve));
    assert.ok(cached?.src, 'cached preview resolves before the held PDF render completes');
    assert.equal(state.renders, 1);
  }
  finally { release(); await Promise.all([slow, queued, hit]); }
});

test('disk lookup concurrency is bounded and collection changes cancel queued lookups', async t => {
  const { engine, state, attachment } = fixture(t);
  const releases = [];
  engine._readDisk = () => new Promise(resolve => { releases.push(resolve); });
  const pending = Array.from({ length: 20 }, (_, i) => engine.get(attachment(i + 1)));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(releases.length, 4);
  assert.equal(engine._diskRunning, 4);
  engine.clearQueue();
  for (const release of releases) release(null);
  assert.ok((await Promise.all(pending)).every(result => result === null));
  assert.equal(state.renders, 0);
  assert.equal(engine._pending.size, 0);
  assert.equal(engine._diskQueue.length, 0);
});

test('removed or changed PNGs recover within the same session and invalidate ready references', async t => {
  const { state, create, attachment } = diskFixture(t);
  const engine = create();
  const first = await engine.get(attachment(1));
  const cachePath = [...state.files.keys()][0];
  state.files.delete(cachePath);
  assert.ok((await engine.get(attachment(1)))?.src);
  assert.equal(state.renders, 2, 'an externally removed PNG is regenerated');
  const file = state.files.get(cachePath);
  file.bytes[1] ^= 1;
  file.modified++;
  assert.ok((await engine.get(attachment(1)))?.src);
  assert.equal(state.renders, 3, 'a changed cache file that is no longer an image is repaired');
  assert.ok(engine._pngDimensions(state.files.get(cachePath).bytes));
  state.modified++;
  const changed = await engine.get(attachment(1));
  assert.notEqual(changed.src.split('?')[0], first.src.split('?')[0]);
  assert.equal(engine.peek(attachment(1)), changed);
  engine.invalidate(1);
  assert.equal(engine.peek(attachment(1)), undefined);
});

test('ready parent references follow attachment invalidation and memory-only fallback stays bounded', async t => {
  const { engine, attachment } = fixture(t, { maxEntries: 1 });
  const parent = { id: 100, isAttachment: () => false, isRegularItem: () => true,
    getBestAttachment: async () => attachment(1) };
  await engine.get(parent);
  assert.equal(engine.peek(parent).attachmentID, 1);
  await engine.get(attachment(2));
  assert.equal(engine.peek(parent), undefined, 'evicted data strings cannot survive in ready index');
  await engine.get(parent);
  engine.invalidate(1);
  assert.equal(engine.peek(parent), undefined);
});

// Replace the fake renderer's answer for the renderer documents created from now on.
function rendererAnswers(engine, answer) {
  const create = engine.window.document.createXULElement;
  engine.window.document.createXULElement = (...args) => {
    const element = create(...args);
    element.contentWindow.wrappedJSObject.LibraryThumbnailRenderer.render = async options => answer(options);
    return element;
  };
}

test("status() says which file a card used and why it has no preview", async t => {
  const { engine, state, attachment } = fixture(t);
  const file = (id, extra = {}) => ({ ...attachment(id), attachmentFilename: `file${id}.pdf`, ...extra });
  assert.equal(engine.status(1), undefined, "nothing is known before the first request");
  await engine.get({ id: 50, isAttachment: () => false, isRegularItem: () => false });
  assert.deepEqual({ ...engine.status(50) }, { reason: "notFile" });
  await engine.get({ id: 51, isAttachment: () => false, isRegularItem: () => true, getBestAttachment: async () => false });
  assert.deepEqual({ ...engine.status(51) }, { reason: "noAttachment" });
  await engine.get(file(52, { isFileAttachment: () => false, attachmentContentType: "text/html" }));
  assert.equal(engine.status(52).reason, "link");
  await engine.get(file(53, { attachmentContentType: "text/html", attachmentFilename: "page.html", isSnapshotAttachment: () => true }));
  assert.deepEqual({ ...engine.status(53) },
    { reason: "unsupported", attachmentID: 53, mime: "text/html", filename: "page.html", snapshot: true });
  await engine.get(file(54, { getFilePathAsync: async () => false }));
  assert.equal(engine.status(54).reason, "missing");
  state.size = 0;
  await engine.get(file(55));
  assert.equal(engine.status(55).reason, "empty");
  state.size = 256 * 1024 * 1024 + 1;
  await engine.get(file(56));
  assert.equal(engine.status(56).reason, "tooLarge");
  assert.equal(state.reads, 0, "none of these files was read");
  state.size = 200;
  const parent = { id: 60, isAttachment: () => false, isRegularItem: () => true, getBestAttachment: async () => file(57) };
  assert.ok((await engine.get(parent)).src);
  assert.deepEqual({ ...engine.status(60) }, { attachmentID: 57, mime: "application/pdf", filename: "file57.pdf",
    snapshot: false, page: 1, reason: null, pages: undefined }, "a parent card reports the attachment it previews");
  engine.invalidate(57);
  assert.equal(engine.status(60), undefined, "invalidating the attachment forgets what its cards used");
  engine.destroy();
  assert.equal(engine.status(53), undefined);
});

test("a protected or damaged file is reported once, remembered, and not rendered again", async t => {
  const { engine, attachment } = fixture(t);
  let calls = 0;
  rendererAnswers(engine, options => { calls++; return { failure: options.mime === "application/pdf" ? "encrypted" : "damaged" }; });
  assert.equal(await engine.get(attachment(1)), null);
  assert.equal(engine.status(1).reason, "encrypted");
  assert.equal(engine.status(1).attachmentID, 1);
  assert.equal(await engine.get(attachment(1)), null);
  assert.equal(calls, 1, "the answer is kept for the unchanged file");
  assert.equal(engine.status(1).reason, "encrypted");
  assert.equal(await engine.get({ ...attachment(2), attachmentContentType: "image/png" }), null);
  assert.equal(engine.status(2).reason, "damaged");
  assert.ok(engine._renderers.some(lane => lane.browser), "the renderer document stays usable after such an answer");
});

test("an EPUB without a cover and a render without a result are labelled", async t => {
  const epub = fixture(t, { epubExtract: async () => null });
  assert.equal(await epub.engine.get({ ...epub.attachment(), attachmentContentType: "application/epub+zip" }), null);
  assert.equal(epub.engine.status(1).reason, "noCover");
  const other = fixture(t);
  rendererAnswers(other.engine, () => null);
  assert.equal(await other.engine.get({ ...other.attachment(3), attachmentContentType: "image/png" }), null);
  assert.equal(other.engine.status(3).reason, "failed");
  const broken = fixture(t);
  rendererAnswers(broken.engine, () => { throw new Error("renderer crashed"); });
  assert.equal(await broken.engine.get(broken.attachment(4)), null);
  assert.equal(broken.engine.status(4).reason, "failed");
});

test("a chosen PDF page is rendered, is part of the cache key, and leaves the first page's key unchanged", async t => {
  const pages = new Map();
  const { engine, state, attachment } = fixture(t, { pageOf: item => pages.get(item.id) });
  const first = await engine.get(attachment(1));
  assert.equal(state.renderOptions.page, undefined, "the first page is requested as before");
  const firstKey = engine._ready.get(1).key;
  assert.equal(firstKey, "1|/tmp/thumbnail-test-1.pdf|200|1", "previews made before this option stay valid");
  assert.equal(engine.status(1).page, 1);
  pages.set(1, 3);
  await engine.get(attachment(1));
  assert.equal(state.renders, 2, "another page is another preview, never the cached first page");
  assert.equal(state.renderOptions.page, 3);
  assert.equal(engine._ready.get(1).key, firstKey + "|p3");
  assert.equal(engine.status(1).page, 3);
  await engine.get(attachment(1));
  assert.equal(state.renders, 2, "the chosen page is cached like any preview");
  pages.delete(1);
  assert.equal((await engine.get(attachment(1))).src, first.src);
  assert.equal(state.renders, 2, "going back to the first page reuses its preview");
  for (const value of [0, -4, "x", NaN, 1.5, null]) {
    pages.set(1, value);
    await engine.get(attachment(1));
    assert.equal(engine._ready.get(1).key, firstKey, `page ${value} is the first page`);
  }
  pages.set(2, 2);
  await engine.get({ ...attachment(2), attachmentContentType: "image/png" });
  assert.equal(engine._ready.get(2).key, "2|/tmp/thumbnail-test-2.pdf|200|1", "only PDFs have pages");
  const throwing = fixture(t, { pageOf: () => { throw new Error("no pages"); } });
  assert.ok((await throwing.engine.get(throwing.attachment(5))).src, "a failing page lookup falls back to the first page");
});

test("the renderer's page count is kept, and a page past the end is reported as the last page", async t => {
  const { engine, attachment } = fixture(t, { pageOf: () => 50 });
  let asked;
  rendererAnswers(engine, options => { asked = options.page; return { src: "data:image/png;base64,abc", width: 12, height: 20, page: 12, pages: 12 }; });
  assert.ok((await engine.get(attachment(1))).src);
  assert.equal(asked, 50);
  assert.equal(engine.status(1).page, 12);
  assert.equal(engine.status(1).pages, 12);
  await engine.get(attachment(1));
  assert.equal(engine.status(1).page, 12, "a cached answer still reports the page that was drawn");
});

test('separate pages have separate disk-cache files and survive a restart', async t => {
  let page = 1;
  const { state, create, attachment } = diskFixture(t, { pageOf: () => page });
  const first = create();
  const one = await first.get(attachment());
  page = 2;
  const two = await first.get(attachment());
  assert.equal(state.renders, 2);
  assert.equal(state.files.size, 2);
  assert.notEqual(one.src.split('?')[0], two.src.split('?')[0]);
  first.destroy();
  const second = create();
  assert.equal((await second.get(attachment())).src.split('?')[0], two.src.split('?')[0]);
  page = 1;
  assert.equal((await second.get(attachment())).src.split('?')[0], one.src.split('?')[0]);
  assert.equal(state.renders, 2, 'both pages come back from disk');
});

test('lowering the disk limit while running prunes the cache, and raising it does not', async t => {
  const { state, create, attachment } = diskFixture(t);
  const engine = create();
  for (let id = 1; id <= 4; id++) { await engine.get(attachment(id)); state.files.forEach(file => { file.modified -= 10; }); }
  await new Promise(resolve => setTimeout(resolve, 1100));
  assert.equal(state.files.size, 4);
  engine.setDiskLimit(5000);
  assert.equal(engine.maxDiskEntries, 5000);
  engine.setDiskLimit(2);
  await new Promise(resolve => setTimeout(resolve, 1100));
  await engine._prunePromise;
  assert.equal(state.files.size, 2, 'only the two most recently used previews remain');
  assert.ok(state.files.has(engine._diskPath(engine._ready.get(4).key)));
  assert.ok(state.files.has(engine._diskPath(engine._ready.get(3).key)));
});

// ---- Two sizes, WebP, chosen files, covers, saved pages, a closer look, preparation ----

// One render gives the full image and its reduced copy, as the renderer does with smallSize.
function twoSizes(engine, state, { small = true } = {}) {
  const full = testPNG(600, 800), reduced = testPNG(240, 320);
  engine._render = async job => {
    state.renders++;
    return { src: "data:image/png;base64," + full.toString("base64"), width: 600, height: 800, attachmentID: job.attachmentID,
      ...(small ? { small: { src: "data:image/png;base64," + reduced.toString("base64"), width: 240, height: 320 } } : {}) };
  };
  return { full, reduced };
}

test("a preview is kept in two sizes: one render, two files, and each size is served from its own", async t => {
  const { state, create, attachment } = diskFixture(t, { smallSize: 320 });
  const engine = create();
  const { full, reduced } = twoSizes(engine, state);
  const large = await engine.get(attachment(1));
  assert.equal(state.renders, 1);
  assert.deepEqual([...state.files.keys()].map(path => path.replace(/^.*\/[0-9a-f]{32}/, "")).sort(), [".png", ".s.png"]);
  assert.match(large.src, /\/v2\/[0-9a-f]{32}\.png\?v=/);
  assert.deepEqual([large.width, large.height], [600, 800]);
  engine.setTier("small");
  const small = await engine.get(attachment(1));
  assert.equal(state.renders, 1, "the reduced copy was written by the first render");
  assert.match(small.src, /\/v2\/[0-9a-f]{32}\.s\.png\?v=/);
  assert.deepEqual([small.width, small.height], [240, 320]);
  assert.equal(small.src.split(".s.png")[0], large.src.split(".png")[0], "both sizes share their name");
  assert.equal(state.files.get(engine._diskPath(engine._ready.get(1).key)).bytes.length, reduced.length);
  engine.setTier("large");
  assert.equal((await engine.get(attachment(1))).src, large.src);
  assert.equal(state.renders, 1);
  // A request in the small size, with nothing on disk, also writes both.
  engine.setTier("small");
  const other = await engine.get(attachment(2));
  assert.equal(state.renders, 2);
  assert.equal(state.files.size, 4);
  assert.deepEqual([other.width, other.height], [240, 320]);
  assert.equal(full.length > reduced.length, true);
});

test("an image smaller than the reduced size is its own reduced copy, and no size is offered without smallSize", async t => {
  const { state, create, attachment } = diskFixture(t, { smallSize: 320 });
  const engine = create();
  twoSizes(engine, state, { small: false });
  engine.setTier("small");
  const small = await engine.get(attachment(1));
  assert.deepEqual([small.width, small.height], [600, 800]);
  assert.equal(state.files.size, 2);
  const plain = diskFixture(t);
  const single = plain.create();
  single.setTier("small");
  assert.equal(single.tier, "large", "one size only unless a reduced size is configured");
  await single.get(plain.attachment(1));
  assert.equal(plain.state.files.size, 1);
});

test("pruning counts a preview once, whatever its number of files, and removes its files together", async t => {
  const { state, create, attachment } = diskFixture(t, { smallSize: 320, maxDiskEntries: 2 });
  const engine = create();
  twoSizes(engine, state);
  for (const id of [1, 2, 3]) await engine.get(attachment(id));
  assert.equal(state.files.size, 6);
  const now = Date.now();
  const paths = id => [...state.files.keys()].filter(path => path.startsWith(engine._diskPath(engine._ready.get(id).key).replace(/\.png$/, "")));
  for (const [id, age] of [[1, 3], [2, 2], [3, 1]]) for (const path of paths(id)) state.files.get(path).modified = now - age * 3600000;
  // Only the reduced copy of the oldest preview was used since: the whole preview stays.
  state.files.get(paths(1).find(path => path.endsWith(".s.png"))).modified = now;
  const kept = [...paths(1), ...paths(3)].sort();
  await engine._pruneDisk();
  assert.deepEqual([...state.files.keys()].sort(), kept);
  assert.deepEqual({ ...(await engine.diskUsage()) }, { previews: 2, bytes: [...state.files.values()].reduce((sum, file) => sum + file.bytes.length, 0) });
  await engine.emptyDisk();
  assert.equal(state.files.size, 0);
  assert.deepEqual({ ...(await engine.diskUsage()) }, { previews: 0, bytes: 0 });
});

test("the cache is written in WebP when asked, and only that format is accepted from a render", async t => {
  const { state, create, attachment } = diskFixture(t, { diskFormat: "webp" });
  const engine = create();
  const webp = Buffer.concat([Buffer.from("RIFF"), Buffer.from([0, 0, 0, 0]), Buffer.from("WEBPVP8 "), Buffer.from([0, 0, 0, 0]),
    Buffer.from([0x50, 0x0f, 0x01, 0x9d, 0x01, 0x2a, 0x36, 0x02, 0x20, 0x03]), Buffer.alloc(40)]);
  engine._render = async job => { state.renders++; return { src: "data:image/webp;base64," + webp.toString("base64"), width: 566, height: 800, attachmentID: job.attachmentID }; };
  const shown = await engine.get(attachment(1));
  assert.match(shown.src, /\/v2\/[0-9a-f]{32}\.webp\?v=/);
  assert.deepEqual([shown.width, shown.height], [566, 800]);
  engine.clear();
  const again = await engine.get(attachment(1));
  assert.equal(state.renders, 1);
  assert.deepEqual([again.width, again.height], [566, 800], "the size is read from the file's header");
  // An encoder that fell back to PNG gives a preview, kept in memory only.
  engine._render = async job => { state.renders++; return { src: "data:image/png;base64," + testPNG().toString("base64"), width: 12, height: 20, attachmentID: job.attachmentID }; };
  const fallback = await engine.get(attachment(2));
  assert.ok(fallback.src.startsWith("data:image/png"));
  assert.equal(state.files.size, 1);
});

test("the PNG cache folder of earlier versions is removed once the new one is ready", async t => {
  const { state, create, attachment } = diskFixture(t);
  const engine = create();
  assert.equal(engine._legacyDirectory, "/profile/cache/zoteroThumbLibrary/v1");
  assert.equal(engine._diskDirectory, "/profile/cache/zoteroThumbLibrary/v2");
  await engine.get(attachment(1));
  assert.deepEqual(state.removedFolders, ["/profile/cache/zoteroThumbLibrary/v1"]);
  assert.equal(state.files.size, 1, "the new cache is untouched");
});

test("fileOf() chooses the attachment a parent item previews, in place of the best one", async t => {
  const chosen = new Map();
  const { engine, state, attachment } = fixture(t, { fileOf: item => chosen.get(item.id) });
  let best = 0;
  const parent = { id: 9, isAttachment: () => false, isRegularItem: () => true,
    getBestAttachment: async () => { best++; return attachment(101); } };
  assert.equal((await engine.get(parent)).attachmentID, 101);
  assert.equal(best, 1);
  chosen.set(9, attachment(202));
  const picked = await engine.get(parent);
  assert.equal(picked.attachmentID, 202);
  assert.equal(best, 1, "the best attachment is not asked for when one is chosen");
  assert.equal(engine.status(9).attachmentID, 202);
  assert.equal(state.renders, 2);
});

test("coverOf() gives a book without a preview of its own a cover, and is not asked otherwise", async t => {
  const asked = [];
  const { engine, state, attachment } = fixture(t, { coverOf: async (item, reason) => {
    asked.push([item.id, reason]);
    return item.id === 5 ? { path: "/covers/9780000000002.jpg", mime: "image/jpeg" } : null;
  } });
  const book = (id, best) => ({ id, isAttachment: () => false, isRegularItem: () => true, getBestAttachment: async () => best });
  const cover = await engine.get(book(5, null));
  assert.ok(cover?.src);
  assert.equal(cover.attachmentID, null);
  assert.equal(state.renderOptions.mime, "image/jpeg");
  assert.deepEqual(state.readPaths, ["/covers/9780000000002.jpg"]);
  assert.deepEqual({ ...engine.status(5) }, { online: true, mime: "image/jpeg", page: 1, reason: null, pages: undefined });
  assert.equal(await engine.get(book(6, null)), null);
  assert.equal(engine.status(6).reason, "noAttachment");
  // A link, an unsupported file: the cover is asked for with the reason.
  assert.equal(await engine.get(book(7, { ...attachment(70), isFileAttachment: () => false })), null);
  assert.deepEqual(asked, [[5, "noAttachment"], [6, "noAttachment"], [7, "link"]]);
  await engine.get(book(8, attachment(80)));
  assert.equal(asked.length, 3, "an item with its own preview never asks");
  await engine.get(attachment(90));
  await engine.get({ id: 11, isAttachment: () => false, isRegularItem: () => false });
  assert.equal(asked.length, 3, "nor does a file on its own, or a note");
});

test("a saved web page is drawn by the snapshot renderer, and is unsupported without one", async t => {
  const calls = [];
  const snapshots = { async render(options) { calls.push(options); return { src: "data:image/png;base64,abc", width: 600, height: 800 }; }, destroy() { calls.push("destroyed"); } };
  const page = id => ({ id, attachmentContentType: "text/html", isAttachment: () => true, isSnapshotAttachment: () => true,
    getFilePathAsync: async () => `/storage/page-${id}.html` });
  const plain = fixture(t);
  assert.equal(await plain.engine.get(page(1)), null);
  assert.equal(plain.engine.status(1).reason, "unsupported");
  const { engine, state } = fixture(t, { snapshots });
  const drawn = await engine.get(page(2));
  assert.equal(drawn.src, "data:image/png;base64,abc");
  assert.equal(calls[0].path, "/storage/page-2.html");
  assert.equal(calls[0].size, 800);
  assert.equal(typeof calls[0].eligible, "function");
  assert.equal(state.renders, 0, "the PDF renderer is not involved");
  assert.equal(state.browsers.length, 0);
  assert.deepEqual({ ...engine.status(2) }, { attachmentID: 2, mime: "text/html", filename: "", snapshot: true, page: 1, reason: null, pages: undefined });
  snapshots.render = async () => null;
  assert.equal(await engine.get(page(3)), null);
  assert.equal(engine.status(3).reason, "failed");
  engine.destroy();
  assert.equal(calls.at(-1), "destroyed");
});

test("large() draws one page at its own size without the cache, and the newest call replaces the others", async t => {
  const { engine, state, attachment } = fixture(t);
  let seen = [];
  rendererAnswers(engine, options => { seen.push(options); return { src: "data:image/png;base64,big", width: 1131, height: 1600, page: options.page || 1, pages: 12 }; });
  const first = await engine.large(attachment(1), { page: 3, size: 1600 });
  assert.deepEqual({ ...first }, { src: "data:image/png;base64,big", width: 1131, height: 1600, mime: "application/pdf", attachmentID: 1, page: 3, pages: 12 });
  assert.equal(seen[0].maxWidth, 1600);
  assert.equal(seen[0].page, 3);
  assert.equal(seen[0].smallSize, undefined, "no reduced copy for a closer look");
  assert.equal(engine._cache.size, 0);
  assert.equal(engine.peek(attachment(1)), undefined);
  // The grid's lanes are untouched: a closer look has its own renderer.
  assert.ok(engine._renderers.every(lane => lane.browser === null));
  // The page chosen for the card is the default.
  engine.pageOf = () => 7;
  assert.equal((await engine.large(attachment(1))).page, 7);
  seen = [];
  const [older, newer] = await Promise.all([engine.large(attachment(1), { page: 1 }), engine.large(attachment(1), { page: 2 })]);
  assert.equal(older, null);
  assert.equal(newer.page, 2);
  // A collection change cancels the grid's work, not a closer look in progress.
  const pending = engine.large(attachment(1), { page: 5 });
  engine.clearQueue();
  assert.equal((await pending).page, 5);
  assert.deepEqual({ ...(await engine.large({ ...attachment(2), attachmentContentType: "text/plain" })) },
    { failure: "unsupported", attachmentID: 2, mime: "text/plain", filename: "", snapshot: false });
  assert.equal(await engine.large(null), null);
  assert.equal(state.renders, 0);
});

test("previews are prepared one at a time while the person is away, and never ahead of what the grid wants", async t => {
  let idle = 0;
  const { state, create, attachment } = diskFixture(t, { idleTime: () => idle, prepareIdle: 2000 });
  const engine = create();
  const progress = [];
  const items = [1, 2, 3, 4].map(attachment);
  await engine.get(items[0]);
  assert.equal(state.renders, 1);
  // From here on, the engine's timers are run by hand, one at a time.
  const timers = [];
  engine.window = { ...engine.window, setTimeout: (callback, delay) => { timers.push({ callback, delay }); return timers.length; }, clearTimeout() {} };
  const step = async () => {
    const index = timers.findIndex(timer => timer.delay !== 1000 || engine._prepare);
    const [next] = index < 0 ? [] : timers.splice(index, 1);
    await next?.callback();
    await new Promise(resolve => setImmediate(resolve));
  };
  engine.prepare(items, value => progress.push([value.done, value.total]));
  assert.equal(timers[0].delay, 500);
  await step();
  assert.equal(state.renders, 1, "nothing while the person is at the keyboard");
  assert.equal(timers[0].delay, 1000);
  idle = 5000;
  await step();
  assert.equal(state.renders, 1, "what is already known is skipped");
  assert.deepEqual(progress, [[1, 4]]);
  await step();
  assert.equal(state.renders, 2);
  assert.ok(engine._ready.has(2));
  // A card asked for by the grid stops the preparation until it is served.
  engine._queue.push({ consumers: [] });
  await step();
  assert.equal(state.renders, 2);
  engine._queue.length = 0;
  await step();
  await step();
  assert.equal(state.renders, 4);
  assert.deepEqual(progress.at(-1), [4, 4]);
  await step();
  assert.equal(engine._prepare, null, "the list is finished");
  // A change of collection stops it.
  engine.prepare([attachment(5), attachment(6)]);
  engine.clearQueue();
  assert.equal(engine._prepare, null);
  // Background work waits behind visible work in the queues.
  const order = [];
  const queued = [{ consumers: [{ requestedItemID: 1, background: true }] }, { consumers: [{ requestedItemID: 2 }] }, { consumers: [{ requestedItemID: 3 }] }];
  engine._queue = queued.slice();
  engine._priorityItems = new Set([3]);
  engine._prioritizeQueues();
  for (const job of engine._queue) order.push(job.consumers[0].requestedItemID);
  assert.deepEqual(order, [3, 2, 1]);
  engine._queue.length = 0;
});

// ---- Which file an item previews, read from memory ----

test("the file an item previews is the one Zotero would open, read from memory and never from its database", async t => {
  const { engine, attachment } = fixture(t);
  const held = new Map();
  engine.Zotero.Items = { get: id => held.get(id) || false };
  engine.Zotero.Attachments = { LINK_MODE_LINKED_URL: 3 };
  const file = (id, { type = "application/pdf", url = "", added = "2026-01-01 00:00:00", deleted = false, mode = 0 } = {}) => {
    const one = { ...attachment(id), attachmentContentType: type, attachmentLinkMode: mode, deleted, dateAdded: added,
      getField: name => name === "url" ? url : "" };
    held.set(id, one);
    return one;
  };
  let asked = 0;
  const parent = (ids, url = "") => ({ id: 900, isAttachment: () => false, isRegularItem: () => true, getAttachments: () => ids,
    getField: name => name === "url" ? url : "", getBestAttachment: async () => { asked++; return null; } });
  const best = async (ids, url) => (await engine._bestAttachment(parent(ids, url)))?.id ?? null;

  file(1, { type: "image/png", added: "2026-01-01 00:00:00" });
  file(2, { added: "2026-03-01 00:00:00" });
  file(3, { added: "2026-02-01 00:00:00" });
  assert.equal(await best([1, 2, 3]), 3, "a PDF before another kind of file, and the oldest PDF first");
  assert.equal(await best([3, 2, 1]), 3, "whatever the order they are listed in");
  file(4, { type: "text/html", url: "https://example.org/a", added: "2026-05-01 00:00:00" });
  file(5, { type: "image/png", url: "https://example.org/b", added: "2026-04-01 00:00:00" });
  file(6, { type: "image/png", added: "2025-01-01 00:00:00" });
  assert.equal(await best([4, 5, 6], "https://example.org/a"), 4, "among others, the file that has the item's own address");
  assert.equal(await best([5, 6], "https://example.org/a"), 5, "then a file that has an address, as Zotero's own order has it");
  assert.equal(await best([6, 1]), 6, "then the oldest");
  file(7, { deleted: true, added: "2020-01-01 00:00:00" });
  file(8, { mode: 3, added: "2020-01-01 00:00:00" });
  assert.equal(await best([7, 8, 1]), 1, "not a file in the trash, nor a link to a web address");
  assert.equal(await best([7, 8]), null);
  assert.equal(await best([]), null);
  // A file being saved: listed by its parent, not yet held, or held without its data.
  assert.equal(await best([77, 1]), 1, "a file Zotero does not hold yet is passed over");
  held.set(78, { id: 78, get attachmentContentType() { throw new Error("Item data not loaded"); } });
  assert.equal(await best([78, 1]), 1, "and so is one whose data is not loaded");
  assert.equal(await best([78]), null);
  assert.equal(asked, 0, "Zotero's database is not asked");
  // Through the engine: the preview is the one of that file.
  assert.equal((await engine.get(parent([1, 2, 3]))).attachmentID, 3);
  assert.equal(asked, 0);
});

test("while Zotero reads the files of an item again, the save in progress is waited for and its database is never asked", async t => {
  const { engine, attachment } = fixture(t);
  const held = new Map([[5, { ...attachment(5), attachmentLinkMode: 0, dateAdded: "2026-01-01 00:00:00", getField: () => "" }]]);
  engine.Zotero.Items = { get: id => held.get(id) || false };
  let saving = true, waited = 0, asked = 0;
  engine.Zotero.DB = { waitForTransaction: async () => { waited++; saving = false; } };
  const item = id => ({ id, isAttachment: () => false, isRegularItem: () => true, getField: () => "",
    getAttachments: () => { if (saving) throw new Error("childItems not loaded"); return [5]; },
    getBestAttachment: async () => { asked++; return attachment(5); } });
  assert.equal((await engine.get(item(901))).attachmentID, 5);
  assert.deepEqual([waited, asked], [1, 0]);
  // Still out of reach after the save: no file for now, and still no question to the database.
  engine.Zotero.DB = { waitForTransaction: async () => { waited++; } };
  saving = true;
  assert.equal(await engine.get(item(902)), null);
  assert.equal(engine.status(902).reason, "noAttachment");
  assert.deepEqual([waited, asked], [2, 0]);
  // A thing that is not one of Zotero's items is asked as before.
  const double = { id: 903, isAttachment: () => false, isRegularItem: () => true, getBestAttachment: async () => { asked++; return attachment(6); } };
  assert.equal((await engine.get(double)).attachmentID, 6);
  assert.equal(asked, 1);
});

test("previews made ahead go on when the list is handed again while one of them is being drawn", async t => {
  const { state, create, attachment } = diskFixture(t, { idleTime: () => 5000, prepareIdle: 2000 });
  const engine = create();
  const items = [1, 2, 3].map(attachment);
  // The first preview takes its time: longer than the half second after which a new list starts.
  const draw = engine._render;
  let release;
  engine._render = async job => {
    if (job.attachmentID === 1) await new Promise(resolve => { release = resolve; });
    return draw(job);
  };
  const timers = [];
  engine.window = { ...engine.window, setTimeout: (callback, delay) => { timers.push({ callback, delay }); return timers.length; }, clearTimeout() {} };
  // Run the first timer set for this delay; the cache's own housekeeping runs after a second.
  const fire = async delay => {
    const index = timers.findIndex(timer => timer.delay === delay);
    const [timer] = index < 0 ? [] : timers.splice(index, 1);
    await timer?.callback();
    await settle();
    return !!timer;
  };
  engine.prepare(items);
  fire(500);
  await settle();
  assert.equal(typeof release, "function", "the first preview is being drawn");
  // Any change Zotero announces makes the grid hand the same list again.
  engine.prepare(items);
  assert.equal(await fire(500), true, "the new list starts while the preview is still being drawn");
  assert.equal(engine._preparing, true);
  release();
  await settle();
  // From here on every step follows the one before without waiting, or after 40 ms.
  for (let step = 0; step < 12 && engine._prepare; step++) await fire(0) || await fire(40);
  assert.equal(state.renders, 3, "every preview of the list is made");
  assert.equal(engine._prepare, null, "the list is finished");
});

test("a saved page that fails, an EPUB without a cover and an image the renderer gives up on are not drawn again", async t => {
  let pages = 0;
  const snapshots = { async render() { pages++; return { failure: "failed" }; } };
  const page = { id: 1, attachmentContentType: "text/html", isAttachment: () => true, isSnapshotAttachment: () => true,
    getFilePathAsync: async () => "/storage/page.html" };
  const saved = fixture(t, { snapshots });
  assert.equal(await saved.engine.get(page), null);
  assert.equal(await saved.engine.get(page), null);
  assert.deepEqual([pages, saved.engine.status(1).reason], [1, "failed"]);
  let looked = 0;
  const epub = fixture(t, { epubExtract: async () => { looked++; return null; } });
  const book = { ...epub.attachment(2), attachmentContentType: "application/epub+zip" };
  assert.equal(await epub.engine.get(book), null);
  assert.equal(await epub.engine.get(book), null);
  assert.deepEqual([looked, epub.engine.status(2).reason], [1, "noCover"]);
  // An image of more than 32 megapixels: the renderer reads it, and answers with nothing.
  let read = 0;
  const huge = fixture(t);
  rendererAnswers(huge.engine, () => { read++; return null; });
  const image = { ...huge.attachment(3), attachmentContentType: "image/png" };
  assert.equal(await huge.engine.get(image), null);
  assert.equal(await huge.engine.get(image), null);
  assert.deepEqual([read, huge.engine.status(3).reason], [1, "failed"]);
  // The file changes: it is looked at again.
  huge.state.modified = 2;
  assert.equal(await huge.engine.get(image), null);
  assert.equal(read, 2);
});

test("the cache on disk is tried again a minute after it failed, and its folder is made again", async t => {
  const { state, create, attachment } = diskFixture(t);
  const engine = create();
  // The disk is full, or the folder was removed while Zotero runs.
  state.failDisk = true;
  assert.ok((await engine.get(attachment(1)))?.src.startsWith("data:"), "the preview is served from memory");
  state.failDisk = false;
  assert.ok((await engine.get(attachment(2)))?.src.startsWith("data:"), "the disk is left alone for a while");
  assert.equal(state.files.size, 0);
  assert.deepEqual({ ...(await engine.diskUsage()) }, { previews: 0, bytes: 0 });
  // A minute has passed.
  engine._diskPausedUntil = 0;
  assert.ok((await engine.get(attachment(3)))?.src.startsWith("file:"), "previews are kept on disk again");
  assert.equal(state.files.size, 1);
  // A write that fails later pauses the cache in the same way.
  state.failDisk = true;
  assert.ok((await engine.get(attachment(4)))?.src.startsWith("data:"));
  state.failDisk = false;
  assert.ok((await engine.get(attachment(5)))?.src.startsWith("data:"));
  engine._diskPausedUntil = 0;
  assert.ok((await engine.get(attachment(6)))?.src.startsWith("file:"));
  assert.equal(state.renders, 6);
});

test("on Windows the cache is written, counted, pruned and emptied: paths joined by PathUtils, names matched after either separator", async t => {
  const { state, create, attachment } = diskFixture(t, { windows: true, maxDiskEntries: 2, smallSize: 8 });
  const engine = create();
  for (const id of [1, 2, 3]) assert.ok((await engine.get(attachment(id)))?.src.startsWith("file:"), "kept on disk");
  const names = [...state.files.keys()];
  assert.equal(names.length, 6, "three previews, each in two sizes");
  assert.ok(names.every(name => /^C:\\profile\\cache\\zoteroThumbLibrary\\v2\\[0-9a-f]{32}(\.s)?\.png$/.test(name)), names[0]);
  assert.deepEqual(state.removedFolders, ["C:\\profile\\cache\\zoteroThumbLibrary\\v1"]);
  assert.equal((await engine.diskUsage()).previews, 3);
  // A temporary file abandoned two days ago by a Zotero that crashed.
  const stale = names[0] + ".abc123.tmp";
  state.files.set(stale, { bytes: new Uint8Array(4), modified: Date.now() - 2 * 24 * 3600000 });
  await engine._pruneDisk();
  assert.equal(state.files.size, 4, "the limit of two previews is applied, and the abandoned file is gone");
  assert.ok(!state.files.has(stale));
  await engine.emptyDisk();
  assert.equal(state.files.size, 0);
});

// ---- Saved pages: the renderer itself (snapshot.js) ----

const settle = () => new Promise(resolve => setImmediate(resolve));
const pageSource = fs.readFileSync(path.join(__dirname, "../snapshot.js"), "utf8");
const ABORTED = 0x804b0002;

// Stand-ins for what snapshot.js uses of Gecko: a remote browser, its browsing context,
// the observers of HTTP requests, and a window whose timers are run by hand (advance).
// missing: a switch of the browsing context that Gecko does not have (any more).
// stuck: a switch that keeps its value whatever is written to it.
// hang: the page never finishes loading.
function pages(options = {}) {
  const state = { observers: [], loads: [], browsers: [], timers: [], now: 0 };
  const makeContext = () => {
    // What Gecko really holds, whatever a plain property of the object says.
    const switches = { sandboxFlags: 0, allowJavascript: true, forceOffline: false };
    const context = { switches, currentWindowGlobal: { drawSnapshot: async () => ({ width: 800, height: 1000, close() {} }) } };
    for (const name of Object.keys(switches)) {
      if (name === options.missing) continue;
      Object.defineProperty(context, name, { configurable: true, get: () => switches[name],
        set: value => { if (name !== options.stuck) switches[name] = value; } });
    }
    return context;
  };
  const window = {
    DOMRect: class {},
    setTimeout(callback, delay) { state.timers.push({ callback, at: state.now + delay }); return state.timers.length; },
    document: {
      createXULElement() {
        const browser = { attributes: {}, style: {}, removed: false, browsingContext: null, listener: null,
          browserId: "browserId" in options ? options.browserId : 7,
          setAttribute(name, value) { this.attributes[name] = value; },
          remove() { this.removed = true; },
          webProgress: { addProgressListener(listener) { browser.listener = listener; },
            removeProgressListener() { browser.listener = null; } },
          loadURI(uri) {
            state.loads.push({ spec: uri.spec, switches: { ...browser.browsingContext.switches }, observers: state.observers.length });
            browser.currentURI = uri;
            if (!options.hang) queueMicrotask(() => browser.listener?.onStateChange({ isTopLevel: true }, null, 0x10 | 0x80000));
          } };
        state.browsers.push(browser);
        return browser;
      },
      documentElement: { appendChild(browser) { browser.browsingContext = makeContext(); } },
      createElementNS: () => ({ getContext: () => ({ drawImage() {} }), toDataURL: type => `data:${type};base64,AAAA` })
    }
  };
  const context = vm.createContext({
    Components: { interfaces: { nsIHttpChannel: "nsIHttpChannel", nsIWebProgress: { NOTIFY_STATE_WINDOW: 8 },
      nsIWebProgressListener: { STATE_STOP: 0x10, STATE_IS_WINDOW: 0x80000 } }, results: { NS_BINDING_ABORTED: ABORTED } },
    ChromeUtils: { generateQI: () => () => {},
      importESModule: () => ({ E10SUtils: { DEFAULT_REMOTE_TYPE: "web", getRemoteTypeForURI: () => "file" } }) },
    Services: {
      obs: {
        addObserver(observer, topic) { state.observers.push({ observer, topic }); },
        // As Gecko does, this refuses to remove what is not there.
        removeObserver(observer, topic) {
          const index = state.observers.findIndex(entry => entry.observer === observer && entry.topic === topic);
          if (index < 0) throw new Error("not registered");
          state.observers.splice(index, 1);
        }
      },
      io: { newURI: spec => ({ spec }) }, scriptSecurityManager: { getSystemPrincipal: () => "system" }
    }
  });
  vm.runInContext(pageSource, context);
  const snapshots = new context.LibrarySnapshots({ window,
    Zotero: { File: { pathToFileURI: file => "file://" + file }, debug() {} } });
  // Run the timers due within the next `time` milliseconds, in order.
  const advance = async time => {
    const end = state.now + time;
    for (;;) {
      await settle();
      const due = state.timers.filter(timer => timer.at <= end).sort((a, b) => a.at - b.at)[0];
      if (!due) break;
      state.timers.splice(state.timers.indexOf(due), 1);
      state.now = due.at;
      due.callback();
    }
    state.now = end;
    await settle();
  };
  // Gecko announces an HTTP request of the browser with this id; without an id, a request
  // whose browser cannot be told.
  const request = id => {
    const channel = { cancelled: null, QueryInterface() { return this; }, cancel(code) { this.cancelled = code; } };
    if (id !== undefined) channel.browserId = id;
    for (const { observer, topic } of [...state.observers]) {
      if (topic === "http-on-opening-request") observer.observe(channel, topic);
    }
    return channel;
  };
  return { snapshots, state, advance, request };
}

test("a saved page is opened with its scripts and the network off, and only its own requests are refused", async () => {
  const { snapshots, state, advance, request } = pages();
  const run = snapshots.render({ path: "/storage/page.html" });
  await settle();
  assert.deepEqual(state.loads, [{ spec: "file:///storage/page.html",
    switches: { sandboxFlags: 0x90, allowJavascript: false, forceOffline: true }, observers: 2 }],
    "every switch is off and the requests are watched before the page is opened");
  assert.deepEqual([request(7).cancelled, request(99).cancelled], [ABORTED, null],
    "the page's own request is cancelled, one of another part of Zotero is left alone");
  await advance(300);
  const drawn = await run;
  assert.deepEqual([drawn.src, drawn.width, drawn.height], ["data:image/png;base64,AAAA", 800, 1000]);
  assert.deepEqual([state.observers.length, state.browsers[0].removed, snapshots.blocked], [0, true, 1]);
});

test("a saved page is not opened at all when one of its switches is missing, does not hold, or its browser has no number", async () => {
  const cases = [
    ...["sandboxFlags", "allowJavascript", "forceOffline"].flatMap(name => [{ missing: name }, { stuck: name }]),
    ...[undefined, null, 0, -3, NaN, "7"].map(browserId => ({ browserId }))
  ];
  for (const options of cases) {
    const label = JSON.stringify(options) + String(options.browserId);
    const { snapshots, state, advance } = pages(options);
    const run = snapshots.render({ path: "/storage/page.html" });
    await advance(400);
    assert.deepEqual({ ...(await run) }, { failure: "failed" }, label);
    assert.equal(state.loads.length, 0, label + ": nothing is opened");
    assert.deepEqual([state.observers.length, state.browsers[0].removed], [0, true], label);
  }
});

test("a request whose browser cannot be told is left alone, and the page is then not drawn", async () => {
  const { snapshots, state, advance, request } = pages();
  const run = snapshots.render({ path: "/storage/page.html" });
  await settle();
  assert.equal(request(undefined).cancelled, null, "it may be Zotero's own: it is not cancelled");
  await advance(300);
  assert.deepEqual({ ...(await run) }, { failure: "failed" }, "the watch on the page's requests could not be kept");
  assert.deepEqual([state.observers.length, state.browsers[0].removed, snapshots.blocked], [0, true, 0]);
});

test("closing the window or stopping the plugin while a page is drawn leaves no observer and no page behind", async () => {
  // The window closes: its timers never fire again, so the render never reaches its end.
  const closing = pages({ hang: true });
  closing.snapshots.render({ path: "/storage/page.html" });
  await settle();
  assert.equal(closing.state.observers.length, 2);
  closing.snapshots.destroy();
  assert.deepEqual([closing.state.observers.length, closing.state.browsers[0].removed], [0, true]);
  // The plugin stops and the window lives on: the render ends at its next step, quietly.
  const stopping = pages();
  const run = stopping.snapshots.render({ path: "/storage/page.html" });
  await settle();
  stopping.snapshots.destroy();
  assert.deepEqual([stopping.state.observers.length, stopping.state.browsers[0].removed], [0, true]);
  await stopping.advance(300);
  assert.equal(await run, null);
  assert.equal(await stopping.snapshots.render({ path: "/storage/other.html" }), null);
  assert.equal(stopping.state.browsers.length, 1, "nothing is opened after the stop");
});

test("saved pages are drawn one at a time, and each is told when its turn comes", async () => {
  // None of these pages ever finishes loading: each gives up after its twelve seconds.
  const { snapshots, state, advance } = pages({ hang: true });
  const turns = [];
  const runs = [1, 2, 3].map(id => snapshots.render({ path: `/storage/${id}.html`, onStart: () => turns.push([id, state.now]) }));
  await settle();
  assert.deepEqual(turns, [[1, 0]]);
  await advance(12000);
  assert.deepEqual({ ...(await runs[0]) }, { failure: "failed" });
  assert.deepEqual(turns, [[1, 0], [2, 12000]]);
  await advance(12000);
  assert.deepEqual(turns, [[1, 0], [2, 12000], [3, 24000]]);
  await advance(12000);
  assert.deepEqual((await Promise.all(runs)).map(result => result.failure), ["failed", "failed", "failed"]);
  assert.equal(state.observers.length, 0);
});

test("the thirty seconds of a saved page start when its turn comes, not while it waits behind another", async t => {
  const calls = [];
  const snapshots = { render: options => new Promise(resolve => calls.push({ options, resolve })) };
  const page = id => ({ id, attachmentContentType: "text/html", isAttachment: () => true, isSnapshotAttachment: () => true,
    getFilePathAsync: async () => `/storage/page-${id}.html` });
  const { engine, state } = fixture(t, { snapshots });
  const requests = [1, 2, 3].map(id => engine.get(page(id)));
  await settle();
  assert.equal(calls.length, 3, "each lane hands its page to the page renderer, which draws one at a time");
  assert.equal(state.watchdogs.length, 0, "no page is timed while it waits");
  calls[0].options.onStart();
  calls[0].options.onStart();
  assert.equal(state.watchdogs.length, 1, "the first page is timed from its turn, once");
  calls[0].resolve({ src: "data:image/png;base64,abc", width: 600, height: 800 });
  assert.ok((await requests[0])?.src);
  // The second page then takes more than its thirty seconds; the third was not timed meanwhile.
  calls[1].options.onStart();
  assert.equal(state.watchdogs.length, 2);
  state.watchdogs[1].callback();
  assert.equal(await requests[1], null);
  assert.equal(engine.status(2).reason, "failed");
  calls[2].options.onStart();
  calls[2].resolve({ src: "data:image/png;base64,abc", width: 600, height: 800 });
  assert.ok((await requests[2])?.src, "the page that waited behind the slow one is drawn");
});
