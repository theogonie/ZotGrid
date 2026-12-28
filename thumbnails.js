/* SPDX-License-Identifier: AGPL-3.0-or-later */
/* Loaded into the bootstrap scope with Services.scriptloader.loadSubScript().
   The preview engine. Given an item, it finds the file to preview and answers
   with an image of it: from memory, from the cache on disk, or drawn anew.
   grid.js creates one for each grid and asks it for the cards it shows;
   viewer.js asks it for a larger image. The drawing itself is done elsewhere:
   pages of PDFs and images in hidden documents (thumbnail-renderer.js), the
   covers of EPUBs found by epub-cover.js, saved web pages by snapshot.js, and
   the covers of books without a file fetched by covers.js.
   A request goes through two queues: a look at the cache on disk first, four
   at a time, then, if nothing is there, one of the render lanes. Requests for
   the same file share one job. */

var LibraryThumbnails = class LibraryThumbnails {
  /**
   * The bootstrap registers chrome://library-icon-view/content/ at the add-on root.
   * get(item) accepts an attachment or regular item and resolves to
   * {src, width, height, attachmentID}, or null for an unavailable preview;
   * status(item.id) then says which file was tried and why it has no preview.
   * pageOf(attachment) may name the PDF page to show instead of the first one.
   * fileOf(item) may name the attachment to preview instead of the best one.
   * coverOf(item) may resolve to {path, mime} of a cover image for an item that
   * has no preview of its own; snapshots.render() draws a saved web page.
   * diskFormat is the image type of the cache files, "webp" or "png"; with
   * smallSize, each preview is also kept in a reduced copy that `tier = "small"`
   * selects for dense grids.
   * No attachment, annotation, database, or file is modified by this renderer.
   */
  constructor({ Zotero, window, rendererURL, maxEntries = 160, maxCacheBytes = 12 * 1024 * 1024,
    diskCache = true, maxDiskEntries = 2000, maxDiskBytes = Infinity, maxConcurrentRenders = 3,
    previewSize = 800, maxQueuedJobs = 4096, pageOf = null, fileOf = null, coverOf = null,
    snapshots = null, diskFormat = "png", quality = 0.82, smallSize = 0, idleTime = null,
    prepareIdle = 2000, onReady = null }) {
    this.onReady = typeof onReady === "function" ? onReady : null;
    this.Zotero = Zotero;
    this.window = window;
    this.rendererURL = rendererURL || "chrome://library-icon-view/content/thumbnail-renderer.html";
    this.maxEntries = maxEntries;
    this.maxCacheBytes = maxCacheBytes;
    // Longest side of a preview in pixels: the largest grid cell (400 CSS px)
    // at 2x. It is part of the disk-cache key, so changing it regenerates previews.
    this.previewSize = previewSize;
    // A dense grid without captions can mount several hundred cards at once.
    // Offscreen jobs are pruned by setVisibleItems(), so this only bounds other callers.
    this.maxQueuedJobs = maxQueuedJobs;
    // Recent answers by cache key, in the order they were last used:
    // {result, bytes, attachmentID, failure}.
    this._cache = new Map();
    this._cacheBytes = 0;
    // Jobs queued or running, by cache key: a second request for a file joins
    // the first.
    this._pending = new Map();
    // Only compact file references survive memory-cache eviction. Never retain
    // the full image strings or decoded cards for every item in a large library.
    this._ready = new Map();
    // What each requested item previews: its file, page, and why none was made.
    this._status = new Map();
    // The number of pages of each PDF drawn in this session, by attachment ID.
    this._pageCounts = new Map();
    this.pageOf = typeof pageOf === "function" ? pageOf : null;
    this.fileOf = typeof fileOf === "function" ? fileOf : null;
    this.coverOf = typeof coverOf === "function" ? coverOf : null;
    this.snapshots = snapshots && typeof snapshots.render === "function" ? snapshots : null;
    // The two sizes of one preview share its files' name; "small" serves dense grids.
    this.diskFormat = diskFormat === "webp" ? "webp" : "png";
    this.quality = quality;
    this.smallSize = Number(smallSize) > 0 && Number(smallSize) < previewSize ? Math.floor(smallSize) : 0;
    this.tier = "large";
    // Milliseconds since the person last used the keyboard or the mouse.
    this.idleTime = typeof idleTime === "function" ? idleTime : () => Infinity;
    this.prepareIdle = prepareIdle;
    // The previews being made ahead, {items, index, onPrepare}, or null.
    this._prepare = null;
    // Jobs waiting for a look at the cache on disk, then jobs waiting for a
    // render lane.
    this._diskQueue = [];
    this._diskRunning = 0;
    this._queue = [];
    // The items whose cards are mounted and, among them, those in view: both
    // are given by setVisibleItems().
    this._visibleItems = new Set();
    this._priorityItems = new Set();
    this._destroyed = false;
    // Raised by clearQueue(): work begun for an earlier list of items is dropped.
    this._generation = 0;
    this.maxConcurrentRenders = Number.isFinite(maxConcurrentRenders)
      ? Math.max(1, Math.min(8, Math.floor(maxConcurrentRenders))) : 3;
    // Each lane owns a document and PDF worker. A renderer document has mutable
    // PDF.js state and must never be used by two jobs at once.
    this._renderers = Array.from({ length: this.maxConcurrentRenders }, () => ({
      browser: null, promise: null, abortActive: null, cancelLoad: null, job: null
    }));
    this._epubCover = typeof LibraryEPUBCover === "undefined" ? null
      : new LibraryEPUBCover({ Zotero, window });
    // The cache folder, in the Zotero profile; null without a profile or without
    // Zotero's md5, which names the files. Then previews live in memory only.
    // Every path is put together by PathUtils.join, with the separator of the
    // system: on Windows, Gecko refuses a path that holds a "/".
    this._diskDirectory = diskCache && Zotero.Profile?.dir && Zotero.Utilities?.Internal?.md5
      ? PathUtils.join(Zotero.Profile.dir, "cache", "zoteroThumbLibrary", "v2") : null;
    // Earlier versions kept lossless PNG files there: removed once, in the background.
    this._legacyDirectory = this._diskDirectory
      ? PathUtils.join(Zotero.Profile.dir, "cache", "zoteroThumbLibrary", "v1") : null;
    this.maxDiskEntries = maxDiskEntries;
    this.maxDiskBytes = maxDiskBytes;
    this._diskReady = null;
    // After a failure the cache on disk is left alone until this time.
    this._diskPausedUntil = 0;
    this._diskWrites = 0;
    this._diskWriteSequence = 0;
    // Part of the name of temporary files, different for each engine, so that
    // two windows never write the same one.
    this._diskNonce = Date.now().toString(36) + Math.random().toString(36).slice(2);
    // An 800 px photograph can exceed 2 MiB as a lossless PNG.
    this._maxPNGBytes = 6 * 1024 * 1024;
  }

  // The preview of the same file in the size in use: the reduced copy has its own key.
  _tierKey(key) {
    return this.smallSize && this.tier === "small" ? key + "|s" : key;
  }

  /** "small" for dense grids, "large" otherwise. Previews already shown keep their image. */
  setTier(tier) {
    this.tier = tier === "small" && this.smallSize ? "small" : "large";
  }

  /** A display hint for scroll-back; get() still validates the source file. */
  peek(item) {
    if (this._destroyed || !item) return undefined;
    const ready = this._ready.get(item.id);
    return ready?.diskResult || this._cache.get(ready?.key)?.result;
  }

  /**
   * What the last get() of this item used: {reason, attachmentID, mime, filename,
   * snapshot, page, pages}. reason is null for a preview, otherwise one of
   * notFile, noAttachment, link, unsupported, missing, empty, tooLarge,
   * encrypted, damaged, noCover, failed.
   */
  status(itemID) {
    return this._destroyed ? undefined : this._status.get(itemID);
  }

  // What a status says of an attachment: its ID, its type, its file name, and
  // whether it is a saved web page.
  _describe(attachment) {
    if (!attachment) return {};
    let filename = "";
    try { filename = attachment.attachmentFilename || ""; } catch (_) {}
    return { attachmentID: attachment.id, mime: attachment.attachmentContentType || "", filename,
      snapshot: !!attachment.isSnapshotAttachment?.() };
  }

  // The 1-based page of a PDF to preview. Anything but a later page is page one.
  _page(attachment) {
    let page = 1;
    try { page = Math.floor(Number(this.pageOf?.(attachment))); } catch (_) {}
    return Number.isFinite(page) && page > 1 ? page : 1;
  }

  // The file Zotero itself would open for an item: a PDF first, then the file whose
  // address is the item's own, then the oldest (the order of Zotero's
  // getBestAttachments). It is read from what Zotero holds in memory, and Zotero's
  // database is never asked: a question put to it while a file is being saved makes
  // Zotero load a half-saved copy of that file, which its own item pane then fails
  // to show.
  // Resolves to the attachment, or to false when the item has none to show.
  async _bestAttachment(item) {
    // Not an item of Zotero's own (a test double): there is nothing in memory to read.
    if (typeof item.getAttachments !== "function" || !this.Zotero.Items?.get) return item.getBestAttachment();
    let ids = null;
    try { ids = item.getAttachments(); }
    catch (_) {
      // Zotero is reading the list of this item's files again, as it does while one of
      // them is saved. Wait for the save; if the list is still out of reach the item
      // has no file for now, and it is looked at again when Zotero announces the file.
      try { await this.Zotero.DB?.waitForTransaction?.(); } catch (_) {}
      try { ids = item.getAttachments(); } catch (_) { return false; }
    }
    let address = "";
    try { address = item.getField("url") || ""; } catch (_) {}
    const linked = this.Zotero.Attachments?.LINK_MODE_LINKED_URL;
    const files = [];
    for (const id of ids || []) {
      try {
        const file = this.Zotero.Items.get(id);
        // Not there yet, or not wholly: it is announced once saved, and looked for again.
        if (!file || file.deleted || (linked !== undefined && file.attachmentLinkMode === linked)) continue;
        const type = file.attachmentContentType, own = file.getField("url");
        files.push({ file, id, type: type === "application/pdf" ? 2 : type ? 1 : 0,
          address: own ? (own === address ? 2 : 1) : 0, added: String(file.dateAdded || "") });
      }
      catch (_) {}
    }
    files.sort((a, b) => b.type - a.type || b.address - a.address
      || (a.added < b.added ? -1 : a.added > b.added ? 1 : a.id - b.id));
    return files[0]?.file || false;
  }

  // The file to preview for this item: {attachment, mime, path, stat}, or
  // {reason, attachment} when there is none. The reasons are those of status();
  // a null reason means that the request was abandoned meanwhile. item is a
  // regular item or an attachment; eligible() says whether the answer is still
  // wanted. Of the file itself, only its size and its date are read here.
  async _locate(item, eligible) {
    let attachment = null;
    const none = reason => ({ reason, attachment });
    if (!item.isAttachment?.()) {
      if (!item.isRegularItem?.()) return none("notFile");
      // fileOf() answers at once, so the best attachment is asked for without a delay.
      let chosen = null;
      try { chosen = this.fileOf?.(item) || null; } catch (_) {}
      item = chosen || await this._bestAttachment(item);
    }
    if (!item || !eligible()) return none("noAttachment");
    attachment = item;
    const mime = item.attachmentContentType || "";
    if (item.isFileAttachment?.() === false) return none("link");
    const page = /^(?:text\/html|application\/xhtml\+xml)$/.test(mime);
    if (mime !== "application/pdf" && mime !== "application/epub+zip" && !mime.startsWith("image/")
      && !(page && this.snapshots)) return none("unsupported");
    const path = await item.getFilePathAsync();
    if (!path || !eligible()) return none("missing");
    const stat = await IOUtils.stat(path);
    if (!eligible()) return none(null);
    // Avoid reading arbitrarily large attachments into memory just for a preview.
    if (!stat.size) return none("empty");
    if (stat.size > (page ? 64 : 256) * 1024 * 1024) return none("tooLarge");
    return { attachment, mime, path, stat };
  }

  /**
   * The preview of an item. Resolves to {src, width, height, attachmentID},
   * where src is the address of a file of the cache or a data URL, or to null
   * when there is no preview or when the request is no longer wanted.
   * visibleOnly drops the request as soon as the card of the item is no longer
   * mounted (see setVisibleItems()); background puts it behind everything the
   * grid asks for.
   */
  async get(item, { visibleOnly = false, background = false } = {}) {
    if (this._destroyed || !item) return null;
    const generation = this._generation;
    // A parent library card and the attachment it previews have different IDs.
    const requestedItemID = item.id;
    const requested = item;
    const eligible = () => this._eligible(generation, requestedItemID, visibleOnly);
    if (!eligible()) return null;
    let attachment = null;
    // A card that is still wanted learns why it stays a placeholder.
    const without = reason => {
      if (eligible()) {
        this._ready.delete(requestedItemID);
        this._status.set(requestedItemID, { reason, ...this._describe(attachment) });
      }
      return null;
    };
    try {
      let source = await this._locate(item, eligible);
      attachment = source.attachment;
      if (!eligible()) return null;
      let online = false;
      if (source.reason && this.coverOf && requested.isRegularItem?.()) {
        // No preview of its own: a cover found for the book, when that is switched on.
        let cover = null;
        try { cover = await this.coverOf(requested, source.reason); } catch (error) { this._log(error); }
        if (!eligible()) return null;
        if (cover?.path) {
          try {
            const stat = await IOUtils.stat(cover.path);
            if (stat.size) { source = { attachment: null, mime: cover.mime || "image/jpeg", path: cover.path, stat }; online = true; }
          } catch (_) {}
          if (!eligible()) return null;
        }
      }
      if (source.reason) return without(source.reason);
      if (source.reason === null) return null;
      const { mime, path, stat } = source;
      item = source.attachment;
      const sourceID = online ? `cover:${requestedItemID}` : item.id;
      // The first page keeps the key it always had, so existing previews stay valid.
      const page = mime === "application/pdf" ? this._page(item) : 1;
      const info = online ? { online: true, mime, page: 1 } : { ...this._describe(item), page };
      // The size and the date of the file are part of the key: a file that
      // changes gets a new preview.
      const key = this._tierKey(`${sourceID}|${path}|${stat.size}|${stat.lastModified}` + (page > 1 ? `|p${page}` : ""));
      const attachmentID = online ? null : item.id;
      const ready = this._ready.get(requestedItemID);
      if (ready && ready.key !== key) this._ready.delete(requestedItemID);
      const diskResult = ready?.key === key ? ready.diskResult : this._cache.get(key)?.result;
      if (diskResult?.src.startsWith("file:")) {
        // A user or disk-cleanup utility may have removed the file. Recover it
        // without making every scroll-back read/checksum/base64-encode the file.
        let diskStat;
        try { diskStat = await IOUtils.stat(this._diskPath(key)); } catch (_) {}
        if (!eligible()) return null;
        if (diskStat?.size === diskResult.cacheSize && diskStat?.lastModified === diskResult.cacheModified) {
          if ((Number.isFinite(this.maxDiskEntries) || Number.isFinite(this.maxDiskBytes))
            && Date.now() - diskStat.lastModified > 3600000) {
            try {
              await IOUtils.setModificationTime(this._diskPath(key));
              diskResult.cacheModified = (await IOUtils.stat(this._diskPath(key))).lastModified;
            } catch (_) {}
            if (!eligible()) return null;
          }
          this._rememberReady({ key, requestedItemID, attachmentID, info }, diskResult);
          return diskResult;
        }
        this._forget(key);
      }
      // Answered a moment ago, perhaps by a failure worth remembering.
      if (this._cache.has(key)) {
        const value = this._cache.get(key);
        this._cache.delete(key);
        this._cache.set(key, value);
        this._rememberReady({ key, requestedItemID, attachmentID, info }, value.result, value.failure);
        return value.result;
      }
      // Share the attachment work across parents and unrestricted/visible calls,
      // but track each consumer separately so one disappearing card cannot cancel
      // a different card's request or start a duplicate render in another lane.
      let job = this._pending.get(key);
      // The UI should request only visible cards. This cap also protects other callers.
      if (!job && this._queue.length + this._diskQueue.length >= this.maxQueuedJobs) return null;
      let resolve;
      const promise = new Promise(done => { resolve = done; });
      const consumer = { requestedItemID, visibleOnly, background, resolve };
      if (job) {
        job.consumers.push(consumer);
        this._prioritizeQueues();
      }
      else {
        job = { key, attachmentID, path, mime, sourceSize: stat.size, page, info,
          generation, consumers: [consumer] };
        this._pending.set(key, job);
        this._diskQueue.push(job);
        this._prioritizeQueues();
        this._pumpDisk();
      }
      const result = await promise;
      return eligible() ? result : null;
    }
    catch (error) {
      this._log(error);
      // A file that vanished between two steps is missing; the rest is a failure.
      return without(error?.name === "NotFoundError" ? "missing" : "failed");
    }
  }

  /**
   * One page of an item drawn large, for a closer look: {src, width, height, page,
   * pages, mime, attachmentID}, {failure} when it has no preview, or null when a
   * newer call replaced this one. Nothing is kept on disk.
   */
  async large(item, { page = null, size = 1600 } = {}) {
    if (this._destroyed || !item) return null;
    const token = this._largeToken = (this._largeToken || 0) + 1;
    const eligible = () => !this._destroyed && token === this._largeToken;
    // A lane of its own, apart from those of the grid.
    const lane = this._largeLane ||= { browser: null, promise: null, abortActive: null, cancelLoad: null, job: null };
    // Only the newest request matters: a slow page must not delay the next one.
    lane.abortActive?.();
    try {
      let source = await this._locate(item, eligible);
      if (!eligible()) return null;
      if (source.reason && this.coverOf && item.isRegularItem?.()) {
        let cover = null;
        try { cover = await this.coverOf(item, source.reason); } catch (_) {}
        if (!eligible()) return null;
        if (cover?.path) {
          try {
            const stat = await IOUtils.stat(cover.path);
            if (stat.size) source = { attachment: null, mime: cover.mime || "image/jpeg", path: cover.path, stat };
          } catch (_) {}
        }
      }
      if (!eligible()) return null;
      if (source.reason !== undefined) return { failure: source.reason || "failed", ...this._describe(source.attachment) };
      const { attachment, mime, path, stat } = source;
      const chosen = page === null && mime === "application/pdf" && attachment ? this._page(attachment) : page;
      const job = { key: "large", large: true, attachmentID: attachment?.id ?? null, path, mime, sourceSize: stat.size,
        page: Math.max(1, Math.floor(Number(chosen)) || 1), size: Math.max(64, Math.min(4096, Math.floor(size))),
        info: {}, eligible, consumers: [] };
      // The request just abandoned leaves the lane first.
      while (lane.job && eligible()) await new Promise(resolve => this.window.setTimeout(resolve, 15));
      if (!eligible()) return null;
      lane.job = job;
      let result;
      try { result = await this._render(job, lane); }
      finally { lane.job = null; }
      if (!eligible()) return null;
      if (!result) return { failure: "failed", ...this._describe(attachment) };
      if (result.failure) return { failure: result.failure, ...this._describe(attachment) };
      const pages = attachment ? this._pageCounts.get(attachment.id) || null : null;
      return { src: result.src, width: result.width, height: result.height, mime, attachmentID: job.attachmentID,
        page: job.info.page || job.page, pages };
    }
    catch (error) {
      if (!eligible()) return null;
      this._log(error);
      return { failure: error?.name === "NotFoundError" ? "missing" : "failed" };
    }
  }

  // Whether work begun under `generation` for an item is still wanted: the
  // engine lives, the list of items has not been replaced since, and, for a
  // visibleOnly request, the card is still mounted.
  _eligible(generation, requestedItemID, visibleOnly) {
    return !this._destroyed && generation === this._generation
      && (!visibleOnly || this._visibleItems.has(requestedItemID));
  }

  // A job is wanted as long as one of those who asked for it wants it.
  _jobEligible(job) {
    return job.consumers.some(consumer => this._eligible(job.generation,
      consumer.requestedItemID, consumer.visibleOnly));
  }

  /**
   * Update the rendered card IDs (including overscan) before requesting previews.
   * priorityItems are the cards in view, which are served first. Queued jobs
   * that nobody wants any more are dropped; one already running goes on.
   */
  setVisibleItems(ids, { priorityItems = [] } = {}) {
    this._visibleItems = new Set(ids);
    this._priorityItems = new Set(priorityItems);
    for (const name of ["_queue", "_diskQueue"]) {
      this[name] = this[name].filter(job => {
        job.consumers = job.consumers.filter(consumer => {
          if (!consumer.visibleOnly || this._visibleItems.has(consumer.requestedItemID)) return true;
          consumer.resolve(null);
          return false;
        });
        if (job.consumers.length) return true;
        this._finish(job, null);
        return false;
      });
    }
    this._prioritizeQueues();
  }

  // Order both queues: the cards in view, then the other mounted cards, then
  // the previews made ahead.
  _prioritizeQueues() {
    const priority = job => job.consumers.some(consumer => this._priorityItems.has(consumer.requestedItemID)) ? 2
      : job.consumers.some(consumer => !consumer.background) ? 1 : 0;
    for (const queue of [this._diskQueue, this._queue]) {
      // Stable sorting preserves FIFO order within the viewport and overscan.
      queue.sort((a, b) => priority(b) - priority(a));
    }
  }

  // A job is over: note the outcome for each item that asked (its preview, or
  // why it has none) and answer every request. result is null for no preview.
  _finish(job, result, failure = null) {
    if (job.finished) return;
    job.finished = true;
    if (this._pending.get(job.key) === job) this._pending.delete(job.key);
    for (const consumer of job.consumers) {
      if (this._eligible(job.generation, consumer.requestedItemID, false)) {
        if (result) this._rememberReady({ ...job, requestedItemID: consumer.requestedItemID }, result);
        else if (failure) this._status.set(consumer.requestedItemID, { ...job.info, reason: failure });
      }
      consumer.resolve(result);
    }
  }

  // Disk hits never wait behind PDF rendering. Bound concurrent reads so fast
  // scrolling also remains inexpensive on a slow or network-backed profile.
  _pumpDisk() {
    while (this._diskRunning < 4 && this._diskQueue.length && !this._destroyed) {
      const job = this._diskQueue.shift();
      this._diskRunning++;
      (async () => {
        let result = null;
        let transferred = false;
        try {
          if (!this._jobEligible(job)) return;
          result = this._cache.has(job.key) ? this._cache.get(job.key).result : await this._readDisk(job);
          if (!this._jobEligible(job)) { result = null; return; }
          if (result) {
            this._remember(job.key, result, job.attachmentID);
          }
          else {
            transferred = true;
            this._queue.push(job);
            this._prioritizeQueues();
            this._pump();
            return;
          }
        }
        catch (error) { this._log(error); }
        finally {
          // A cache miss transfers ownership to the renderer pool.
          if (!transferred) this._finish(job, result);
          this._diskRunning--;
          this._pumpDisk();
        }
      })();
    }
  }

  // Give the waiting jobs to the free render lanes. Each job is drawn, written
  // to the cache on disk, remembered and answered; an error marks the preview
  // as failed and leaves the lane free for the next job.
  _pump() {
    if (this._destroyed) return;
    for (const lane of this._renderers) {
      if (lane.job || !this._queue.length) continue;
      const job = this._queue.shift();
      lane.job = job;
      (async () => {
        let result = null, failure = null, remember = false;
        try {
          if (this._jobEligible(job)) {
            if (this._cache.has(job.key)) result = this._cache.get(job.key).result;
            if (!this._jobEligible(job)) result = null;
            else {
              if (!result) {
                result = await this._render(job, lane);
                // A file that cannot have a preview is an answer, not an error, and
                // it is kept: the file is not opened again until it changes.
                if (result?.failure) { failure = String(result.failure); remember = true; result = null; }
                else if (result && this._eligible(job.generation, null, false)) {
                  result = await this._writeDisk(job, result) || this._tierResult(job, result);
                }
                else if (result) result = this._tierResult(job, result);
              }
              if (!this._eligible(job.generation, null, false)) result = failure = null;
              else if (result) {
                this._remember(job.key, result, job.attachmentID);
              }
              else if (remember) this._remember(job.key, null, job.attachmentID, failure);
            }
          }
        }
        catch (error) {
          this._log(error);
          if (this._jobEligible(job)) {
            failure = "failed";
            this._remember(job.key, null, job.attachmentID, failure);
          }
        }
        finally {
          this._finish(job, result, failure);
          lane.job = null;
          this._pump();
        }
      })();
    }
  }

  // Draw one job in a lane. Resolves to {src, width, height, attachmentID},
  // with small when a reduced copy was made, to {failure} when the file cannot
  // have a preview (the caller remembers that), or to null when the job is no
  // longer wanted. Rejects on an error, when the lane is
  // told to stop (lane.abortActive) and after thirty seconds of work; the
  // document of the lane is then thrown away, since nobody knows what state it
  // is in.
  async _render(job, lane) {
    let timer;
    let stopped = false;
    const eligible = () => !stopped
      && (job.eligible ? job.eligible() : this._eligible(job.generation, null, false));
    // A closer look is drawn at its own size and never kept; a grid preview is
    // drawn once in the cache's format, with its reduced copy.
    const size = job.large ? job.size : this.previewSize;
    const output = job.large ? { type: this.diskFormat === "webp" ? "image/webp" : "image/png", quality: 0.9 }
      : { ...(this.diskFormat === "webp" ? { type: "image/webp", quality: this.quality } : {}),
        ...(this.smallSize ? { smallSize: this.smallSize } : {}) };
    // Wins the race below when the lane is told to stop or the time is up.
    // The thirty seconds run from the call of arm().
    let arm;
    const watchdog = new Promise((_, reject) => {
      lane.abortActive = () => { stopped = true; reject(new Error("Thumbnail render cancelled")); };
      arm = () => {
        timer ??= this.window.setTimeout(() => {
          stopped = true;
          reject(new Error("Thumbnail render timed out"));
        }, 30000);
      };
    });
    // Saved pages are drawn one at a time by their own renderer, each for up to
    // some twenty-five seconds: a page waiting behind another is timed from its
    // turn, which that renderer announces. Everything else is timed from now.
    const waitsForTurn = /^(?:text\/html|application\/xhtml\+xml)$/.test(job.mime);
    if (!waitsForTurn) arm();
    try {
      return await Promise.race([
        watchdog,
        (async () => {
          // EPUB previews use the actual cover image, not a rendered book page.
          // PDF and image rendering stays inside Zotero on every platform.
          let bytes, mime = job.mime;
          if (/^(?:text\/html|application\/xhtml\+xml)$/.test(mime)) {
            // A saved web page is drawn by its own renderer, scripts and network off.
            const drawn = await this.snapshots?.render({ path: job.path, size, ...output, eligible, onStart: arm });
            if (!eligible()) return null;
            if (!drawn?.src) return { failure: drawn?.failure || "failed" };
            return { src: String(drawn.src), width: Number(drawn.width), height: Number(drawn.height),
              ...(drawn.small ? { small: drawn.small } : {}), attachmentID: job.attachmentID };
          }
          if (mime === "application/epub+zip") {
            const cover = await this._epubCover?.extract(job.path, { eligible });
            if (!eligible()) return null;
            if (!cover) return { failure: "noCover" };
            ({ bytes, mime } = cover);
          }
          // The hidden document of the lane. Its objects are reached through
          // wrappedJSObject and the options are copied into it with cloneInto: Gecko
          // keeps the scripts of the two documents apart.
          const rendererWindow = await this._getRenderer(lane);
          if (!eligible()) return null;
          const renderer = rendererWindow.wrappedJSObject.LibraryThumbnailRenderer;
          // A renderer that can read the file itself is given its path; otherwise
          // the bytes are read here and copied over.
          const localPDF = mime === "application/pdf" && renderer.supportsLocalPDFRange === true;
          if (!bytes && !localPDF) bytes = await IOUtils.read(job.path);
          if (!eligible()) return null;
          const options = Components.utils.cloneInto({
            ...(localPDF ? { path: job.path, size: job.sourceSize } : { bytes }),
            mime,
            ...(job.page > 1 ? { page: job.page } : {}),
            maxWidth: size,
            maxHeight: size,
            ...output
          }, rendererWindow);
          const result = await renderer.render(options);
          if (!eligible()) return null;
          if (!result) return { failure: "failed" };
          // Copy primitives out of the renderer realm before destroying/replacing it.
          if (result.failure) return { failure: String(result.failure) };
          if (Number(result.pages) > 0) this._pageCounts.set(job.attachmentID, Number(result.pages));
          // A page past the end of the document was replaced by its last page.
          if (Number(result.page) > 0 && job.info) job.info = { ...job.info, page: Number(result.page) };
          return {
            src: String(result.src),
            width: Number(result.width),
            height: Number(result.height),
            ...(result.small ? { small: { src: String(result.small.src), width: Number(result.small.width),
              height: Number(result.small.height) } } : {}),
            attachmentID: job.attachmentID
          };
        })()
      ]);
    }
    catch (error) {
      this._resetRenderer(lane);
      throw error;
    }
    finally {
      stopped = true;
      this.window.clearTimeout(timer);
      lane.abortActive = null;
    }
  }

  // The window of the lane's hidden document, created at the first use: a
  // <browser> added to the main window, far off screen, that loads
  // thumbnail-renderer.html. Resolves once that page has defined
  // LibraryThumbnailRenderer; rejects if the page loaded without it, which
  // means that Zotero's PDF.js is not where it was.
  _getRenderer(lane) {
    if (lane.promise) return lane.promise;
    lane.promise = new Promise((resolve, reject) => {
      const browser = this.window.document.createXULElement("browser");
      lane.browser = browser;
      browser.setAttribute("type", "content");
      browser.setAttribute("disableglobalhistory", "true");
      browser.setAttribute("aria-hidden", "true");
      browser.setAttribute("tabindex", "-1");
      browser.style.cssText = "position:fixed;left:-10000px;top:-10000px;width:1px;height:1px;visibility:hidden;pointer-events:none;";
      const onLoad = () => {
        try {
          const win = browser.contentWindow;
          if (win?.wrappedJSObject?.LibraryThumbnailRenderer) {
            cleanup();
            resolve(win);
          }
          else if (win?.location?.href === this.rendererURL && win.document.readyState === "complete") {
            cleanup();
            reject(new Error("Zotero's bundled PDF renderer could not be loaded"));
          }
        }
        catch (error) { cleanup(); reject(error); }
      };
      const cleanup = () => {
        browser.removeEventListener("load", onLoad, true);
        lane.cancelLoad = null;
      };
      lane.cancelLoad = () => { cleanup(); reject(new Error("Thumbnail render cancelled")); };
      browser.addEventListener("load", onLoad, true);
      browser.setAttribute("src", this.rendererURL);
      this.window.document.documentElement.appendChild(browser);
    });
    return lane.promise;
  }

  // The cache file of a key: a digest of the key and of the size of previews,
  // with the extension of the cache's format. Null without a cache folder.
  _diskPath(key) {
    if (!this._diskDirectory) return null;
    // The reduced copy sits beside the full one, under the same name.
    const small = key.endsWith("|s");
    const digest = this.Zotero.Utilities.Internal.md5(`v2|${this.previewSize}x${this.previewSize}|`
      + (small ? key.slice(0, -2) : key));
    return PathUtils.join(this._diskDirectory, digest + (small ? ".s." : ".") + this.diskFormat);
  }

  // The cache on disk failed: a full disk, a folder removed while Zotero runs.
  // Previews live in memory for a minute; then the folder is made again and
  // the disk is tried again, instead of staying switched off until Zotero is
  // restarted.
  _pauseDisk(error) {
    this._diskReady = null;
    this._diskPausedUntil = Date.now() + 60000;
    this._log(error);
  }

  // Create the cache folder, once. Resolves to false when there is none to use,
  // when it cannot be created, or while the cache is paused after a failure:
  // previews then live in memory only.
  async _ensureDisk() {
    if (!this._diskDirectory || Date.now() < this._diskPausedUntil) return false;
    if (!this._diskReady) {
      this._diskReady = IOUtils.makeDirectory(this._diskDirectory, {
        ignoreExisting: true, createAncestors: true, permissions: 0o700
      }).then(() => {
        this._scheduleDiskPrune();
        // The PNG cache of earlier versions is never read again.
        if (this._legacyDirectory) {
          try { IOUtils.remove(this._legacyDirectory, { recursive: true, ignoreAbsent: true })?.catch?.(() => {}); }
          catch (_) {}
        }
        return true;
      }).catch(error => {
        this._pauseDisk(error);
        return false;
      });
    }
    return this._diskReady;
  }

  // The pixel size a cache file announces in its first bytes, PNG or WebP, or
  // null when it is neither or larger than a preview can be. The grid reports a
  // file that then fails to decode with discard(), so it is drawn again.
  _dimensions(bytes) {
    if (!bytes || bytes.length < 30) return null;
    const text = (offset, length) => String.fromCharCode(...bytes.subarray(offset, offset + length));
    let width = 0, height = 0;
    if (bytes[0] === 137 && text(1, 3) === "PNG" && bytes[4] === 13 && bytes[5] === 10 && bytes[6] === 26 && bytes[7] === 10) {
      if (text(12, 4) !== "IHDR") return null;
      const read32 = offset => ((bytes[offset] * 0x1000000) + (bytes[offset + 1] << 16)
        + (bytes[offset + 2] << 8) + bytes[offset + 3]) >>> 0;
      width = read32(16); height = read32(20);
    }
    else if (text(0, 4) === "RIFF" && text(8, 4) === "WEBP") {
      const kind = text(12, 4);
      if (kind === "VP8 ") {
        if (bytes[23] !== 0x9d || bytes[24] !== 0x01 || bytes[25] !== 0x2a) return null;
        width = (bytes[26] | (bytes[27] << 8)) & 0x3fff;
        height = (bytes[28] | (bytes[29] << 8)) & 0x3fff;
      }
      else if (kind === "VP8L") {
        if (bytes[20] !== 0x2f) return null;
        const bits = (bytes[21] | (bytes[22] << 8) | (bytes[23] << 16) | (bytes[24] << 24)) >>> 0;
        width = (bits & 0x3fff) + 1;
        height = ((bits >>> 14) & 0x3fff) + 1;
      }
      else if (kind === "VP8X") {
        width = 1 + (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16));
        height = 1 + (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16));
      }
      else return null;
    }
    else return null;
    if (!width || width > this.previewSize || !height || height > this.previewSize) return null;
    return { width, height };
  }

  // Kept under its earlier name for callers that validate a PNG.
  _pngDimensions(bytes) {
    return bytes && bytes.length <= this._maxPNGBytes ? this._dimensions(bytes) : null;
  }

  // Bytes as a data URL in the cache's format, for when the address of the
  // file cannot be had.
  _dataURL(bytes) {
    let binary = "";
    for (let offset = 0; offset < bytes.length; offset += 32768) {
      binary += String.fromCharCode(...bytes.subarray(offset, offset + 32768));
    }
    return `data:image/${this.diskFormat};base64,` + this.window.btoa(binary);
  }

  // The bytes of a data URL in the cache's format, or null for anything else.
  _decoded(src) {
    const prefix = `data:image/${this.diskFormat};base64,`;
    if (typeof src !== "string" || !src.startsWith(prefix)) return null;
    const text = src.slice(prefix.length);
    if (typeof Uint8Array.fromBase64 === "function") {
      try { return Uint8Array.fromBase64(text); } catch (_) { return null; }
    }
    const binary = this.window.atob(text);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
    return bytes;
  }

  // The answer that points at a file of the cache: its address, followed by
  // the date of the file so that a file written again is loaded again, and the
  // size and date that get() compares later.
  _diskResult(job, dimensions, stat) {
    const src = this.Zotero.File?.pathToFileURI?.(this._diskPath(job.key));
    return src ? { src: src + "?v=" + stat.lastModified, width: dimensions.width, height: dimensions.height,
      attachmentID: job.attachmentID, cacheSize: stat.size, cacheModified: stat.lastModified } : null;
  }

  // What a render answers for the size this job asked for.
  _tierResult(job, result) {
    const small = job.key.endsWith("|s") && result.small;
    const chosen = small || result;
    return { src: chosen.src, width: chosen.width, height: chosen.height, attachmentID: job.attachmentID };
  }

  // Note that an item has its answer: the key that served it, so that peek()
  // and get() find it again, and its status. A preview is announced through
  // onReady, which is how the grid learns its shape.
  _rememberReady(job, result, failure = null) {
    this._ready.set(job.requestedItemID, { key: job.key, attachmentID: job.attachmentID,
      diskResult: result?.src.startsWith("file:") ? result : null });
    if (result && this.onReady) {
      try { this.onReady(job.requestedItemID, result); } catch (_) {}
    }
    if (job.info) {
      const pages = this._pageCounts.get(job.attachmentID);
      this._status.set(job.requestedItemID, { ...job.info, reason: result ? null : failure || "failed",
        page: pages ? Math.min(job.info.page, pages) : job.info.page, pages });
    }
  }

  // Look for the preview of a job in the cache on disk. Resolves to the answer
  // or to null; a file that is not a preview is removed.
  async _readDisk(job) {
    if (!(await this._ensureDisk())) return null;
    const path = this._diskPath(job.key);
    try {
      let stat = await IOUtils.stat(path);
      if (!stat.size || stat.size > this._maxPNGBytes) throw new Error("Invalid thumbnail cache size");
      // Its first bytes say what the file is and how large the image is: the
      // image itself is read once, by the grid, when it is shown.
      const head = await IOUtils.read(path, { maxBytes: 64 });
      const dimensions = this._dimensions(head);
      if (!dimensions) throw new Error("Invalid thumbnail cache file");
      // Explicitly limited caches use filesystem timestamps as their disk LRU.
      if ((Number.isFinite(this.maxDiskEntries) || Number.isFinite(this.maxDiskBytes))
        && Date.now() - stat.lastModified > 3600000) {
        try {
          await IOUtils.setModificationTime(path);
          stat = await IOUtils.stat(path);
        } catch (_) {}
      }
      return this._diskResult(job, dimensions, stat)
        || { src: this._dataURL(await IOUtils.read(path, { maxBytes: this._maxPNGBytes + 1 })), ...dimensions,
          attachmentID: job.attachmentID };
    }
    catch (error) {
      // Missing entries are normal. Removing a corrupt/oversized entry is safe,
      // and any filesystem failure falls back to ordinary in-memory rendering.
      if (error.name !== "NotFoundError") {
        try { await IOUtils.remove(path, { ignoreAbsent: true }); } catch (_) {}
      }
      return null;
    }
  }

  // Keep a preview just drawn on disk, in both sizes when there are two.
  // Resolves to the answer that points at the file of the size asked for, or
  // to undefined when nothing was written: the caller then answers with the
  // data URL. A write that fails pauses the disk cache: see _pauseDisk().
  async _writeDisk(job, result) {
    if (!(await this._ensureDisk())) return;
    const bytes = this._decoded(result.src);
    if (!bytes) return;
    try {
      if (bytes.length > this._maxPNGBytes || !this._dimensions(bytes)) return;
      const small = job.key.endsWith("|s");
      const base = small ? job.key.slice(0, -2) : job.key;
      // A collection change can cancel a consumer while its disk write is still
      // settling. A new request for that key must get a distinct atomic temp file.
      const write = async (key, data) => {
        const path = this._diskPath(key);
        const nonce = this._diskNonce + (++this._diskWriteSequence).toString(36);
        await IOUtils.write(path, data, { tmpPath: path + "." + nonce + ".tmp", permissions: 0o600 });
        this._diskWrites++;
        return path;
      };
      const path = await write(base, bytes);
      let smallPath = null, smallShape = null;
      if (this.smallSize) {
        // An image that is already small is its own reduced copy.
        const reduced = result.small ? this._decoded(result.small.src) : bytes;
        smallShape = reduced && this._dimensions(reduced);
        if (smallShape && reduced.length <= this._maxPNGBytes) smallPath = await write(base + "|s", reduced);
      }
      // Prune in a deferred batch, keeping up to maxDiskEntries previews (2,000 by default).
      // Coalesce writes so cleanup does not scan the library for every file.
      if (Number.isFinite(this.maxDiskEntries) || Number.isFinite(this.maxDiskBytes)) this._scheduleDiskPrune();
      if (small) {
        return smallPath ? this._diskResult(job, smallShape, await IOUtils.stat(smallPath)) : undefined;
      }
      return this._diskResult(job, result, await IOUtils.stat(path));
    }
    catch (error) { this._pauseDisk(error); }
  }

  // Prune a second from now. Requests made meanwhile count as one; a request
  // made during a prune runs another one afterwards.
  _scheduleDiskPrune() {
    if (this._destroyed) return;
    if (this._prunePromise) { this._pruneDirty = true; return; }
    if (this._pruneTimer) return;
    this._pruneTimer = this.window.setTimeout(() => {
      this._pruneTimer = null;
      this._prunePromise = this._pruneDisk().catch(error => this._log(error))
        .finally(() => {
          this._prunePromise = null;
          if (this._pruneDirty) { this._pruneDirty = false; this._scheduleDiskPrune(); }
        });
    }, 1000);
  }

  // Bring the cache on disk within its limits by removing the previews used
  // least recently, a preview being its two files together. Temporary files
  // abandoned for more than a day go too. With no limit, only those are sought.
  // Files are known by their names, which follow "/" or, on Windows, "\".
  async _pruneDisk() {
    if (!this._diskDirectory || Date.now() < this._diskPausedUntil || this._destroyed) return;
    const limited = Number.isFinite(this.maxDiskEntries) || Number.isFinite(this.maxDiskBytes);
    const children = (await IOUtils.getChildren(this._diskDirectory))
      .filter(path => limited || path.endsWith(".tmp"));
    // A preview is its full-size file and, beside it, its reduced copy: they are
    // counted, kept and removed together.
    const previews = new Map();
    // Limit concurrent disk operations and yield between batches so a large
    // pre-existing cache cannot monopolize the Zotero window's event loop.
    for (let offset = 0; offset < children.length && !this._destroyed; offset += 32) {
      const batch = children.slice(offset, offset + 32)
        .filter(path => /[\\/][0-9a-f]{32}(?:\.s)?\.(?:png|webp)(?:\.[a-z0-9]+\.tmp)?$/.test(path));
      const stats = await Promise.all(batch.map(async path => {
        try { return { path, ...(await IOUtils.stat(path)) }; } catch (_) { return null; }
      }));
      for (const file of stats.filter(Boolean)) {
        if (file.path.endsWith(".tmp")) {
          // Clean only this cache's abandoned atomic-write files. A recent
          // temporary file may still belong to another live Zotero window.
          if (Date.now() - file.lastModified > 24 * 3600000) {
            try { await IOUtils.remove(file.path, { ignoreAbsent: true }); } catch (_) {}
          }
        }
        else {
          const name = file.path.match(/[\\/]([0-9a-f]{32})(?:\.s)?\.(?:png|webp)$/)[1];
          const preview = previews.get(name) || { paths: [], size: 0, lastModified: 0 };
          preview.paths.push(file.path);
          preview.size += file.size;
          preview.lastModified = Math.max(preview.lastModified, file.lastModified);
          previews.set(name, preview);
        }
      }
      await new Promise(resolve => this.window.setTimeout(resolve, 0));
    }
    const files = [...previews.values()].sort((a, b) => b.lastModified - a.lastModified);
    let bytes = 0, count = 0;
    for (let offset = 0; offset < files.length && !this._destroyed; offset += 16) {
      const remove = [];
      for (const file of files.slice(offset, offset + 16)) {
        if (count >= this.maxDiskEntries || bytes + file.size > this.maxDiskBytes) {
          for (const path of file.paths) remove.push(IOUtils.remove(path, { ignoreAbsent: true }).catch(() => {}));
        }
        else { count++; bytes += file.size; }
      }
      await Promise.all(remove);
      await new Promise(resolve => this.window.setTimeout(resolve, 0));
    }
  }

  /** How much the cache holds on disk: {previews, bytes}. */
  async diskUsage() {
    if (!this._diskDirectory || !(await this._ensureDisk())) return { previews: 0, bytes: 0 };
    const names = new Set();
    let bytes = 0;
    let children = [];
    try { children = await IOUtils.getChildren(this._diskDirectory); } catch (_) {}
    for (let offset = 0; offset < children.length && !this._destroyed; offset += 64) {
      const sizes = await Promise.all(children.slice(offset, offset + 64).map(async path => {
        const match = path.match(/[\\/]([0-9a-f]{32})(?:\.s)?\.(?:png|webp)$/);
        if (!match) return 0;
        try { const { size } = await IOUtils.stat(path); names.add(match[1]); return size; } catch (_) { return 0; }
      }));
      for (const size of sizes) bytes += size;
    }
    return { previews: names.size, bytes };
  }

  /** Remove every preview kept on disk and in memory; they are drawn again when shown. */
  async emptyDisk() {
    this.clear();
    if (!this._diskDirectory || !(await this._ensureDisk())) return;
    let children = [];
    try { children = await IOUtils.getChildren(this._diskDirectory); } catch (_) {}
    for (let offset = 0; offset < children.length; offset += 64) {
      await Promise.all(children.slice(offset, offset + 64)
        .filter(path => /[\\/][0-9a-f]{32}(?:\.s)?\.(?:png|webp)(?:\.[a-z0-9]+\.tmp)?$/.test(path))
        .map(path => IOUtils.remove(path, { ignoreAbsent: true }).catch(() => {})));
    }
  }

  /** The image shown for this item could not be decoded: forget it and its files. */
  async discard(itemID) {
    const ready = this._ready.get(itemID);
    if (!ready) return;
    this._forget(ready.key);
    const base = ready.key.endsWith("|s") ? ready.key.slice(0, -2) : ready.key;
    for (const key of this.smallSize ? [base, base + "|s"] : [base]) {
      this._forget(key);
      try { await IOUtils.remove(this._diskPath(key), { ignoreAbsent: true }); } catch (_) {}
    }
  }

  /**
   * Draw, while nobody is using the computer and nothing is wanted on screen,
   * the previews of these items that are not on disk yet, one at a time.
   * onPrepare({done, total}) follows the progress; a new list replaces the old.
   */
  prepare(items, onPrepare = null) {
    this.stopPreparing();
    if (this._destroyed || !items?.length) return;
    this._prepare = { items: [...items], index: 0, onPrepare };
    this._prepareSoon(500);
  }

  // Stop making previews ahead.
  stopPreparing() {
    this._prepare = null;
    this.window.clearTimeout(this._prepareTimer);
    this._prepareTimer = null;
  }

  // Take the next step of the preparation after a delay.
  _prepareSoon(delay) {
    if (this._destroyed || !this._prepare) return;
    this.window.clearTimeout(this._prepareTimer);
    this._prepareTimer = this.window.setTimeout(() => { this._prepareTimer = null; this._prepareStep(); }, delay);
  }

  // One step: the next item of the list that has no answer yet is asked for,
  // in the background. The step is put off by a second while the grid has
  // work waiting or the person is at the keyboard.
  async _prepareStep() {
    const run = this._prepare;
    if (!run || this._destroyed || this._preparing) return;
    if (run.index >= run.items.length) {
      this._prepare = null;
      try { run.onPrepare?.({ done: run.items.length, total: run.items.length }); } catch (_) {}
      return;
    }
    // Never in the way: what the grid wants comes first, and so does the person.
    if (this._queue.length || this._diskQueue.length || this._renderers.some(lane => lane.job)
      || !(this.idleTime() >= this.prepareIdle)) return this._prepareSoon(1000);
    const item = run.items[run.index++];
    let waited = false;
    this._preparing = true;
    try {
      if (!this._ready.has(item.id)) { waited = true; await this.get(item, { background: true }); }
    }
    catch (_) {}
    finally { this._preparing = false; }
    // Another list was handed over while this preview was being drawn, and its
    // own first step, finding this one at work, gave up: it is started here.
    if (this._prepare !== run) return this._prepareSoon(40);
    try { run.onPrepare?.({ done: run.index, total: run.items.length }); } catch (_) {}
    this._prepareSoon(waited ? 40 : 0);
  }

  // Keep an answer in memory under its key, the most recent last, within the
  // limits on entries and on bytes (the length of src, which is what a data
  // URL weighs). A null result with a failure remembers that the file has no
  // preview, so that it is not drawn again.
  _remember(key, result, attachmentID, failure = null) {
    const bytes = result ? result.src.length * 2 : 0;
    if (bytes > this.maxCacheBytes) return;
    const prior = this._cache.get(key);
    if (prior) this._cacheBytes -= prior.bytes;
    this._cache.set(key, { result, bytes, attachmentID, failure });
    this._cacheBytes += bytes;
    while (this._cache.size > this.maxEntries || this._cacheBytes > this.maxCacheBytes) {
      const first = this._cache.keys().next().value;
      this._cacheBytes -= this._cache.get(first).bytes;
      this._cache.delete(first);
    }
  }

  // Drop a key from memory, and with it the items it served.
  _forget(key) {
    const value = this._cache.get(key);
    if (value) this._cacheBytes -= value.bytes;
    this._cache.delete(key);
    for (const [id, ready] of this._ready) {
      if (ready.key === key) this._ready.delete(id);
    }
  }

  // Forget everything known about an item or an attachment, by its ID: called
  // when it is deleted, and when what it previews has changed.
  invalidate(itemID) {
    for (const [key, value] of this._cache) {
      if (value.attachmentID === Number(itemID)) {
        this._forget(key);
      }
    }
    for (const [id, ready] of this._ready) {
      if (id === Number(itemID) || ready.attachmentID === Number(itemID)) this._ready.delete(id);
    }
    for (const [id, status] of this._status) {
      if (id === Number(itemID) || status.attachmentID === Number(itemID)) this._status.delete(id);
    }
    this._pageCounts.delete(Number(itemID));
  }

  /** Change the number of previews kept on disk; a smaller limit prunes soon. */
  setDiskLimit(entries) {
    if (entries === this.maxDiskEntries) return;
    this.maxDiskEntries = entries;
    if (this._diskReady && Date.now() >= this._diskPausedUntil) this._scheduleDiskPrune();
  }

  // The list of items was replaced: drop everything queued, answer null to
  // those who asked, and stop the renders in progress. The answers already
  // remembered stay.
  clearQueue() {
    this.stopPreparing();
    this._generation++;
    this._queue.length = this._diskQueue.length = 0;
    for (const job of this._pending.values()) this._finish(job, null);
    for (const lane of this._renderers) lane.abortActive?.();
  }

  // Forget also every answer, status and page count held in memory. The cache
  // on disk is not touched.
  clear() {
    this.clearQueue();
    this._cache.clear();
    this._cacheBytes = 0;
    this._ready.clear();
    this._status.clear();
    this._pageCounts.clear();
  }

  // Throw away the hidden document of a lane, cancelling what it was doing;
  // the next job creates another.
  _resetRenderer(lane) {
    lane.cancelLoad?.();
    try { lane.browser?.contentWindow?.wrappedJSObject?.LibraryThumbnailRenderer?.cancel(); }
    catch (_) {}
    lane.browser?.remove();
    lane.browser = null;
    lane.promise = null;
  }

  // The window closes or the plugin stops: nothing more is drawn, and the
  // hidden documents are removed. Safe to call twice.
  destroy() {
    if (this._destroyed) return;
    this._destroyed = true;
    this.window.clearTimeout(this._pruneTimer);
    this._pruneTimer = null;
    this.clear();
    this._largeToken = (this._largeToken || 0) + 1;
    for (const lane of this._renderers) this._resetRenderer(lane);
    if (this._largeLane) { this._largeLane.abortActive?.(); this._resetRenderer(this._largeLane); }
    try { this.snapshots?.destroy?.(); } catch (_) {}
  }

  // Errors go to Zotero's debug output, not to its error console: a preview
  // that fails is an ordinary event. A cancellation is not an error.
  _log(error) {
    if (!this._destroyed && error?.message !== "Thumbnail render cancelled") {
      this.Zotero.debug(`[Library Icon View] ${error?.message || error}`);
    }
  }
};
