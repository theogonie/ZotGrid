/* SPDX-License-Identifier: AGPL-3.0-or-later */
/* Book covers from Open Library, for items that have an ISBN and no preview of
   their own. Off unless the setting is on. The only thing sent is the ISBN, in
   the address of the image asked for; nothing else of the library leaves.
   grid.js creates one for each grid and hands coverOf() to the preview engine
   (thumbnails.js), which asks it about an item that has no file to draw. A
   cover found is kept as a file named by its ISBN, in a folder of the plugin's
   cache; index.json, beside the covers, says which ISBNs have a cover and
   which were asked for in vain. The grids of every library tab and of every
   window share that index and the pace of the requests: see store(). */
var LibraryCovers = class {
  // enabled() says whether the setting is on, and is asked again before every
  // request. onCover(itemID) is called when the answer about an item has come.
  // fetch, directory, interval and now can be replaced, which the tests do.
  constructor({ Zotero, window, enabled = () => false, onCover = () => {}, fetch = null, directory = null,
    interval = 3500, now = () => Date.now() }) {
    this.Zotero = Zotero;
    this.window = window;
    this.enabled = enabled;
    this.onCover = onCover;
    // Open Library allows 100 covers by ISBN every five minutes: one every 3.5 s stays under it.
    this.interval = interval;
    this.now = now;
    // Paths are put together by PathUtils.join, with the separator of the
    // system: on Windows, Gecko refuses a path that holds a "/".
    this.directory = directory
      || (Zotero.Profile?.dir ? PathUtils.join(Zotero.Profile.dir, "cache", "zoteroThumbLibrary", "covers") : null);
    this.fetch = fetch || (address => this._fetch(address));
    // What is shared with the other grids: the index, and when the service was
    // last asked and until when it is left alone.
    this.store = LibraryCovers.store(this.directory);
    // queue: the ISBNs still to ask for. waiting: for each of them, the items
    // to tell. requests counts what was sent, for the tests.
    this.queue = [];
    this.waiting = new Map();
    this.requests = 0;
  }

  // What the grids share for one folder of covers. There is one folder and one
  // Open Library for all of them: an index of its own in each grid would be
  // written over by the next grid to save, and a pace of its own in each would
  // add up to more requests than the service allows.
  // index: ISBN to {file, mime, at} for a cover kept, or {miss} for one known
  // to be absent; null until read from the disk. lastRequest and pausedUntil
  // are times in milliseconds.
  static store(directory) {
    let stores = LibraryCovers.stores ||= new Map();
    if (!stores.has(directory)) stores.set(directory, { index: null, ready: null, saving: null, lastRequest: -Infinity, pausedUntil: 0 });
    return stores.get(directory);
  }

  get index() { return this.store.index; }
  get lastRequest() { return this.store.lastRequest; }
  set lastRequest(time) { this.store.lastRequest = time; }
  get pausedUntil() { return this.store.pausedUntil; }
  set pausedUntil(time) { this.store.pausedUntil = time; }

  // The address asked for: the large size, and default=false so that an absent
  // cover is answered by a 404 and not by a blank image.
  address(isbn) {
    return `https://covers.openlibrary.org/b/isbn/${isbn}-L.jpg?default=false`;
  }

  // No cookies, no referrer, nothing kept by the network cache.
  // Resolves to {status, bytes}; bytes is null unless the request succeeded.
  // Open Library answers by a redirection to the Internet Archive, which is
  // followed. No time limit is set here: Gecko's own applies.
  async _fetch(address) {
    let response = await this.window.fetch(address, { credentials: "omit", cache: "no-store",
      referrerPolicy: "no-referrer", redirect: "follow" });
    return { status: response.status, bytes: response.ok ? new Uint8Array(await response.arrayBuffer()) : null };
  }

  // The ISBN of a regular item as 13 digits, or "": no ISBN, an invalid one, or
  // something that is not a regular item.
  isbnOf(item) {
    try { return item?.isRegularItem?.() ? LibraryGridModel.isbn(item.getField("ISBN")) : ""; }
    catch (_) { return ""; }
  }

  // Read the index from the disk, once for all the grids. Resolves when
  // this.index can be used; a file that is absent or cannot be read is an empty
  // index.
  ready() {
    let store = this.store;
    return store.ready ||= (async () => {
      let index = new Map();
      try {
        let stored = await IOUtils.readJSON(PathUtils.join(this.directory, "index.json"));
        for (let [isbn, entry] of Object.entries(stored || {})) {
          if (/^\d{13}$/.test(isbn) && entry && typeof entry === "object") index.set(isbn, entry);
        }
      }
      catch (_) { /* Nothing kept yet. */ }
      store.index = index;
    })();
  }

  // An absent cover is asked for again after a month.
  missed(entry) {
    return !!entry?.miss && this.now() - entry.miss < 30 * 24 * 3600000;
  }

  // What is known without waiting: "have" a cover, "pending" while one may
  // still be found, "none" when there is nothing to hope for.
  state(item) {
    if (!this.directory || !this.enabled()) return "none";
    let isbn = this.isbnOf(item);
    if (!isbn) return "none";
    if (!this.index) { this.ready(); return "pending"; }
    let entry = this.index.get(isbn);
    if (entry?.file) return "have";
    if (this.missed(entry) || this.now() < this.pausedUntil) return "none";
    return "pending";
  }

  // The cover file of an item, or null; one that is not known yet is asked for
  // in the background and announced through onCover(itemID).
  // Resolves to {path, mime}, or to null when there is no cover to show now.
  async coverOf(item) {
    if (!this.directory || !this.enabled()) return null;
    let isbn = this.isbnOf(item);
    if (!isbn) return null;
    await this.ready();
    let entry = this.index.get(isbn);
    if (entry?.file) {
      let path = PathUtils.join(this.directory, entry.file);
      // The file may have been removed since it was indexed, by hand or by a
      // cleaning tool. A cover that is not there is forgotten, and asked for
      // again below: the index alone used to leave the item without a cover.
      let gone = false;
      try { gone = !(await IOUtils.stat(path)).size; }
      catch (error) { gone = error?.name === "NotFoundError"; }
      if (!gone) return { path, mime: entry.mime };
      this.index.delete(isbn);
      this.save();
      entry = null;
    }
    if (this.missed(entry) || this.now() < this.pausedUntil || this.destroyed) return null;
    let waiting = this.waiting.get(isbn) || new Set();
    waiting.add(item.id);
    this.waiting.set(isbn, waiting);
    if (!this.queue.includes(isbn)) this.queue.push(isbn);
    // What scrolled past long ago is dropped; it is asked for again when shown.
    while (this.queue.length > 100) this.waiting.delete(this.queue.shift());
    this.pump();
    return null;
  }

  // Send the next request when its time has come: one at a time, and no sooner
  // than `interval` after the one before.
  pump() {
    if (this.timer || this.busy || this.destroyed || !this.queue.length) return;
    let wait = Math.max(0, this.lastRequest + this.interval - this.now());
    this.timer = this.window.setTimeout(async () => {
      this.timer = null;
      // Another grid asked meanwhile: the pace is that of all of them together.
      if (this.now() < this.lastRequest + this.interval) return this.pump();
      // Or it found that nothing must be asked for a while.
      if (this.now() < this.pausedUntil) return this.pause(this.pausedUntil);
      // The most recent request first: it is the one on screen.
      let isbn = this.queue.pop();
      this.busy = true;
      try { await this.fetchOne(isbn); }
      finally { this.busy = false; }
      this.pump();
    }, wait);
  }

  // What the first bytes say the answer is ({extension, mime}), or null for
  // anything but a JPEG, PNG, GIF or WebP of some size: an address that ends in
  // .jpg does not make an image.
  kind(bytes) {
    if (!bytes || bytes.length < 200) return null;
    if (bytes[0] === 0xff && bytes[1] === 0xd8) return { extension: "jpg", mime: "image/jpeg" };
    if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return { extension: "png", mime: "image/png" };
    if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) return { extension: "gif", mime: "image/gif" };
    if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[8] === 0x57 && bytes[9] === 0x45) return { extension: "webp", mime: "image/webp" };
    return null;
  }

  // Ask for one cover and record what came: an image, kept under its ISBN; an
  // absence, remembered; or a failure, after which the service is left alone.
  // The cards that were waiting for this ISBN are then told to ask again.
  async fetchOne(isbn) {
    if (this.destroyed || !this.enabled()) { this.waiting.delete(isbn); return; }
    // Another grid has had the answer since this one queued the question.
    let known = this.index.get(isbn);
    if (known?.file || this.missed(known)) return this.announce(isbn);
    this.lastRequest = this.now();
    this.requests++;
    let answer = null;
    try { answer = await this.fetch(this.address(isbn)); }
    catch (_) {}
    if (this.destroyed) return;
    let kind = answer?.status === 200 ? this.kind(answer.bytes) : null;
    if (kind && answer.bytes.length <= 5 * 1024 * 1024) {
      let file = `${isbn}.${kind.extension}`;
      try {
        await IOUtils.makeDirectory(this.directory, { ignoreExisting: true, createAncestors: true, permissions: 0o700 });
        let path = PathUtils.join(this.directory, file);
        await IOUtils.write(path, answer.bytes, { tmpPath: path + ".tmp", permissions: 0o600 });
        this.index.set(isbn, { file, mime: kind.mime, at: this.now() });
      }
      catch (error) {
        this.Zotero.debug?.("ZotGrid covers: " + error.message);
        // The folder cannot be written: a full disk, a profile that is read-only.
        // Nothing records this answer, so the card that is told of it asks again,
        // and the next cover would fail the same way: nothing more is asked for
        // ten minutes, instead of the same cover every few seconds without end.
        this.pause();
      }
    }
    else if (answer && (answer.status === 404 || answer.status === 200)) this.index.set(isbn, { miss: this.now() });
    // The service is unreachable or asks to slow down: leave it alone for ten minutes.
    else this.pause();
    this.save();
    this.announce(isbn);
  }

  // Ask nothing until a time, ten minutes from now unless given, in any grid;
  // what this grid had queued is dropped, and asked for again when shown.
  pause(until = this.now() + 600000) {
    this.pausedUntil = until;
    for (let waiting of this.queue) this.waiting.delete(waiting);
    this.queue.length = 0;
  }

  // Tell the items of this grid that were waiting for an ISBN to ask again.
  announce(isbn) {
    let waiting = this.waiting.get(isbn);
    this.waiting.delete(isbn);
    for (let id of waiting || []) {
      try { this.onCover(id); } catch (_) {}
    }
  }

  // Write the index, its 20,000 most recent entries at most. A failure is only
  // logged: the index in memory stays usable. The grids write one after the
  // other, each the index as it is when its turn comes: two writes at once
  // would share one temporary file.
  save() {
    if (!this.index || !this.directory) return;
    let store = this.store;
    return store.saving = (store.saving || Promise.resolve()).then(() => {
      let entries = [...store.index].slice(-20000);
      let path = PathUtils.join(this.directory, "index.json");
      return IOUtils.makeDirectory(this.directory, { ignoreExisting: true, createAncestors: true, permissions: 0o700 })
        .then(() => IOUtils.writeJSON(path, Object.fromEntries(entries), { tmpPath: path + ".tmp" }));
    }).catch(error => this.Zotero.debug?.("ZotGrid covers: " + error.message));
  }

  /** What the covers take on disk: {covers, bytes}. */
  async usage() {
    let covers = 0, bytes = 0;
    if (!this.directory) return { covers, bytes };
    let children = [];
    try { children = await IOUtils.getChildren(this.directory); } catch (_) {}
    for (let path of children) {
      if (!/[\\/]\d{13}\.(?:jpg|png|gif|webp)$/.test(path)) continue;
      try { bytes += (await IOUtils.stat(path)).size; covers++; } catch (_) {}
    }
    return { covers, bytes };
  }

  /** Forget every cover and every absence, in every grid. */
  async empty() {
    this.queue.length = 0;
    this.waiting.clear();
    await this.ready();
    this.index.clear();
    if (!this.directory) return;
    try { await IOUtils.remove(this.directory, { recursive: true, ignoreAbsent: true }); } catch (_) {}
  }

  // The window closes or the plugin stops: nothing more is asked or announced.
  // A request already sent is not cancelled, but its answer is dropped.
  destroy() {
    this.destroyed = true;
    this.window.clearTimeout(this.timer);
    this.timer = null;
    this.queue.length = 0;
    this.waiting.clear();
  }
};
// For the tests, which load this file in Node.
if (typeof module !== "undefined") module.exports = LibraryCovers;
