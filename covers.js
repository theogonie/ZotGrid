/* SPDX-License-Identifier: AGPL-3.0-or-later */
/* Book covers from Open Library, for items that have an ISBN and no preview of
   their own. Off unless the setting is on. The only thing sent is the ISBN, in
   the address of the image asked for; nothing else of the library leaves. */
var LibraryCovers = class {
  constructor({ Zotero, window, enabled = () => false, onCover = () => {}, fetch = null, directory = null,
    interval = 3500, now = () => Date.now() }) {
    this.Zotero = Zotero;
    this.window = window;
    this.enabled = enabled;
    this.onCover = onCover;
    // Open Library allows 100 covers by ISBN every five minutes: one every 3.5 s stays under it.
    this.interval = interval;
    this.now = now;
    this.directory = directory || (Zotero.Profile?.dir ? Zotero.Profile.dir + "/cache/zoteroThumbLibrary/covers" : null);
    this.fetch = fetch || (address => this._fetch(address));
    this.index = null;
    this.queue = [];
    this.waiting = new Map();
    this.lastRequest = -Infinity;
    this.pausedUntil = 0;
    this.requests = 0;
  }

  address(isbn) {
    return `https://covers.openlibrary.org/b/isbn/${isbn}-L.jpg?default=false`;
  }

  // No cookies, no referrer, nothing kept by the network cache.
  async _fetch(address) {
    let response = await this.window.fetch(address, { credentials: "omit", cache: "no-store",
      referrerPolicy: "no-referrer", redirect: "follow" });
    return { status: response.status, bytes: response.ok ? new Uint8Array(await response.arrayBuffer()) : null };
  }

  isbnOf(item) {
    try { return item?.isRegularItem?.() ? LibraryGridModel.isbn(item.getField("ISBN")) : ""; }
    catch (_) { return ""; }
  }

  ready() {
    if (!this._ready) {
      this._ready = (async () => {
        let index = new Map();
        try {
          let stored = await IOUtils.readJSON(this.directory + "/index.json");
          for (let [isbn, entry] of Object.entries(stored || {})) {
            if (/^\d{13}$/.test(isbn) && entry && typeof entry === "object") index.set(isbn, entry);
          }
        }
        catch (_) { /* Nothing kept yet. */ }
        this.index = index;
      })();
    }
    return this._ready;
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
  async coverOf(item) {
    if (!this.directory || !this.enabled()) return null;
    let isbn = this.isbnOf(item);
    if (!isbn) return null;
    await this.ready();
    let entry = this.index.get(isbn);
    if (entry?.file) return { path: this.directory + "/" + entry.file, mime: entry.mime };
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

  pump() {
    if (this.timer || this.busy || this.destroyed || !this.queue.length) return;
    let wait = Math.max(0, this.lastRequest + this.interval - this.now());
    this.timer = this.window.setTimeout(async () => {
      this.timer = null;
      // The most recent request first: it is the one on screen.
      let isbn = this.queue.pop();
      this.busy = true;
      try { await this.fetchOne(isbn); }
      finally { this.busy = false; }
      this.pump();
    }, wait);
  }

  kind(bytes) {
    if (!bytes || bytes.length < 200) return null;
    if (bytes[0] === 0xff && bytes[1] === 0xd8) return { extension: "jpg", mime: "image/jpeg" };
    if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return { extension: "png", mime: "image/png" };
    if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) return { extension: "gif", mime: "image/gif" };
    if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[8] === 0x57 && bytes[9] === 0x45) return { extension: "webp", mime: "image/webp" };
    return null;
  }

  async fetchOne(isbn) {
    if (this.destroyed || !this.enabled()) { this.waiting.delete(isbn); return; }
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
        await IOUtils.write(this.directory + "/" + file, answer.bytes, { tmpPath: this.directory + "/" + file + ".tmp", permissions: 0o600 });
        this.index.set(isbn, { file, mime: kind.mime, at: this.now() });
      }
      catch (error) { this.Zotero.debug?.("ZotGrid covers: " + error.message); }
    }
    else if (answer && (answer.status === 404 || answer.status === 200)) this.index.set(isbn, { miss: this.now() });
    else {
      // The service is unreachable or asks to slow down: leave it alone for ten minutes.
      this.pausedUntil = this.now() + 600000;
      for (let waiting of this.queue) this.waiting.delete(waiting);
      this.queue.length = 0;
    }
    this.save();
    let waiting = this.waiting.get(isbn);
    this.waiting.delete(isbn);
    for (let id of waiting || []) {
      try { this.onCover(id); } catch (_) {}
    }
  }

  save() {
    if (!this.index || !this.directory) return;
    let entries = [...this.index].slice(-20000);
    return IOUtils.makeDirectory(this.directory, { ignoreExisting: true, createAncestors: true, permissions: 0o700 })
      .then(() => IOUtils.writeJSON(this.directory + "/index.json", Object.fromEntries(entries),
        { tmpPath: this.directory + "/index.json.tmp" }))
      .catch(error => this.Zotero.debug?.("ZotGrid covers: " + error.message));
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

  /** Forget every cover and every absence. */
  async empty() {
    this.queue.length = 0;
    this.waiting.clear();
    await this.ready();
    this.index.clear();
    if (!this.directory) return;
    try { await IOUtils.remove(this.directory, { recursive: true, ignoreAbsent: true }); } catch (_) {}
  }

  destroy() {
    this.destroyed = true;
    this.window.clearTimeout(this.timer);
    this.timer = null;
    this.queue.length = 0;
    this.waiting.clear();
  }
};
if (typeof module !== "undefined") module.exports = LibraryCovers;
