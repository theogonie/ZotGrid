/* SPDX-License-Identifier: AGPL-3.0-or-later */
/* A picture of a saved web page. The page is opened in a separate content
   process, off screen, with its scripts switched off and every request to the
   network cancelled: it is drawn from the files saved with it and nothing else.
   grid.js creates one for each grid and gives it to the preview engine
   (thumbnails.js), which calls render() for an attachment that is an HTML
   file. Everything here uses Gecko's own interfaces for a page in another
   process, none of which is promised to plugins: each is used inside one
   try block, and a page is not drawn at all if one of them is missing. */
var LibrarySnapshots = class {
  // width and height are the size, in CSS pixels, of the window the page is
  // laid out in: the picture is of that much of its top. timeout bounds the
  // loading and the drawing, each.
  constructor({ Zotero, window, width = 1000, height = 1250, timeout = 12000 }) {
    this.Zotero = Zotero;
    this.window = window;
    this.width = width;
    this.height = height;
    this.timeout = timeout;
    this.chain = Promise.resolve();
    // How many requests the pages tried to make, and were refused.
    this.blocked = 0;
    this.rendered = 0;
    // One function for each page that is open, which closes it and stops
    // watching its requests: for destroy(), when a render cannot reach its end.
    this.open = new Set();
  }

  // One page at a time: each takes a content process of its own.
  // options are those of _render(), and so is the answer. A render that fails
  // does not stop those that follow.
  render(options) {
    let run = this.chain.then(() => this._render(options));
    this.chain = run.catch(() => {});
    return run;
  }

  // A pause, on the timer of the window.
  _sleep(delay) {
    return new Promise(resolve => this.window.setTimeout(resolve, delay));
  }

  // The promise, or `otherwise` if it has not settled after `delay` milliseconds.
  _within(promise, delay, otherwise = null) {
    return Promise.race([promise, this._sleep(delay).then(() => otherwise)]);
  }

  // Draw the top of the saved page at `path`. Resolves to {src, width, height},
  // src being a data URL of the type asked for, with small: {src, width, height}
  // when smallSize is given and the picture is larger than that; to
  // {failure: "failed"} when the page cannot be drawn safely or in time; to
  // null when eligible() says that nobody wants the picture any more.
  // onStart() is called when the turn of this page has come: a page asked for
  // while another is drawn waits, and whoever times the render starts there.
  async _render({ path, size = 800, type = "image/png", quality, smallSize = 0, eligible = () => true, onStart = null }) {
    if (this.destroyed || !eligible()) return null;
    try { onStart?.(); } catch (_) {}
    const { interfaces: Ci, results: Cr } = Components;
    let doc = this.window.document;
    let browser = doc.createXULElement("browser");
    let blocker = null, listener = null;
    // Set when Gecko announces a request that does not say which browser it
    // belongs to: the watch on this page's requests can then not be relied on.
    let blind = false;
    // Close the page, then stop watching its requests: in that order, so that
    // the page is never open without its watch. Called when the picture is
    // taken or given up, and by destroy(). Safe to call twice.
    let close = () => {
      this.open.delete(close);
      if (listener) try { browser.webProgress.removeProgressListener(listener); } catch (_) {}
      listener = null;
      try { browser.remove(); } catch (_) {}
      if (blocker) {
        try { Services.obs.removeObserver(blocker, "http-on-opening-request"); } catch (_) {}
        try { Services.obs.removeObserver(blocker, "http-on-modify-request"); } catch (_) {}
      }
      blocker = null;
    };
    this.open.add(close);
    try {
      // A remote browser of the kind Gecko uses for local files: the page gets a
      // content process, apart from Zotero's own. E10SUtils is the module of
      // Gecko that names that kind of process.
      let address = this.Zotero.File.pathToFileURI(path);
      let { E10SUtils } = ChromeUtils.importESModule("resource://gre/modules/E10SUtils.sys.mjs");
      // Which kind of content process opens the page. Zotero 10's engine answers through
      // E10SUtils, Zotero 11's through ChromeUtils; with neither, nothing is opened.
      let remoteType = typeof E10SUtils.getRemoteTypeForURI == "function"
        ? E10SUtils.getRemoteTypeForURI(address, true, false, E10SUtils.DEFAULT_REMOTE_TYPE, null, {})
        : ChromeUtils.predictRemoteTypeForURI(address, {
          preferredRemoteType: E10SUtils.DEFAULT_REMOTE_TYPE, useRemoteTabs: true, useRemoteSubframes: false });
      for (let [name, value] of [["type", "content"], ["remote", "true"], ["remoteType", remoteType],
        ["maychangeremoteness", "true"], ["disableglobalhistory", "true"]]) browser.setAttribute(name, value);
      // Off screen but laid out: a hidden frame is drawn black.
      browser.style.cssText = `position:fixed;left:-20000px;top:0;width:${this.width}px;height:${this.height}px;`
        + "visibility:hidden;pointer-events:none;";
      doc.documentElement.appendChild(browser);
      // The browser gets its browsing context once its frame exists: wait for it,
      // two seconds at most.
      for (let waited = 0; !browser.browsingContext && waited < 2000; waited += 50) await this._sleep(50);
      let context = browser.browsingContext;
      if (!context) return { failure: "failed" };
      // No script, no network. If one of these switches cannot be set, nothing is opened.
      // 0x10 and 0x80 are Gecko's sandbox flags for an origin of its own and for no
      // automatic features, such as a redirection after a delay; allowJavascript
      // and forceOffline are fields of Gecko's BrowsingContext.
      // Each field is read before it is written. Writing to a field that Gecko
      // does not have, or no longer has under that name, would create a plain
      // property that reads back what was written and switches nothing off.
      if (typeof context.sandboxFlags !== "number" || typeof context.allowJavascript !== "boolean"
        || typeof context.forceOffline !== "boolean") return { failure: "failed" };
      context.sandboxFlags |= 0x10 | 0x80;
      context.allowJavascript = false;
      context.forceOffline = true;
      // And read again: a switch that did not take what was written is not set.
      if ((context.sandboxFlags & (0x10 | 0x80)) !== (0x10 | 0x80) || context.allowJavascript !== false
        || context.forceOffline !== true) return { failure: "failed" };
      // A second barrier for the network. Gecko announces every HTTP request it is
      // about to open to observers in this process: those of this browser, known by
      // its id, are cancelled and counted. The observers are told of the requests
      // of the whole application, and are removed as soon as the picture is taken.
      // The id must be a number of its own: compared with a request that has no
      // id either, anything else would match the requests of all of Zotero.
      let id = browser.browserId;
      if (typeof id !== "number" || !(id > 0)) return { failure: "failed" };
      blocker = { observe: subject => {
        try {
          let channel = subject.QueryInterface(Ci.nsIHttpChannel);
          // A request that does not say whose it is may be Zotero's own: it is
          // left alone, and the page is not drawn.
          if (typeof channel.browserId !== "number") blind = true;
          else if (channel.browserId === id) {
            this.blocked++;
            channel.cancel(Cr.NS_BINDING_ABORTED);
          }
        }
        catch (_) {}
      } };
      Services.obs.addObserver(blocker, "http-on-opening-request");
      Services.obs.addObserver(blocker, "http-on-modify-request");
      // Resolves when the page itself, not one of its frames, has stopped loading.
      let loaded = new Promise(resolve => {
        listener = { onStateChange(progress, request, flags) {
          if (progress.isTopLevel && (flags & Ci.nsIWebProgressListener.STATE_STOP)
            && (flags & Ci.nsIWebProgressListener.STATE_IS_WINDOW)) resolve(true);
        }, QueryInterface: ChromeUtils.generateQI(["nsIWebProgressListener", "nsISupportsWeakReference"]) };
        browser.webProgress.addProgressListener(listener, Ci.nsIWebProgress.NOTIFY_STATE_WINDOW);
      });
      // Opening a file: address from here takes the system principal.
      browser.loadURI(Services.io.newURI(address), {
        triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() });
      if (!(await this._within(loaded, this.timeout, false))) return { failure: "failed" };
      // Images of the page finish decoding.
      await this._sleep(300);
      if (this.destroyed || !eligible()) return null;
      context = browser.browsingContext;
      // The page that is drawn must be the saved file, with its switches still
      // off and its requests watched all along.
      if (!context || blind || context.allowJavascript !== false || !(context.sandboxFlags & 0x80)
        || context.forceOffline !== true
        || !String(browser.currentURI?.spec || "").startsWith("file:")) return { failure: "failed" };
      let page = context.currentWindowGlobal;
      if (!page) return { failure: "failed" };
      // Gecko paints the page of the other process into a bitmap, scaled so that
      // its longest side is `size`.
      let scale = size / Math.max(this.width, this.height);
      let bitmap = await this._within(
        page.drawSnapshot(new this.window.DOMRect(0, 0, this.width, this.height), scale, "white"), this.timeout);
      if (!bitmap) return { failure: "failed" };
      // The bitmap as a data URL, at a given size.
      let encode = (width, height) => {
        let canvas = doc.createElementNS("http://www.w3.org/1999/xhtml", "canvas");
        canvas.width = width;
        canvas.height = height;
        let drawing = canvas.getContext("2d");
        drawing.imageSmoothingQuality = "high";
        drawing.drawImage(bitmap, 0, 0, width, height);
        return { src: canvas.toDataURL(type, quality), width, height };
      };
      let result = encode(bitmap.width, bitmap.height);
      let longest = Math.max(bitmap.width, bitmap.height);
      if (smallSize && longest > smallSize) {
        result.small = encode(Math.max(1, Math.round(bitmap.width * smallSize / longest)),
          Math.max(1, Math.round(bitmap.height * smallSize / longest)));
      }
      bitmap.close?.();
      this.rendered++;
      return result;
    }
    catch (error) {
      this.Zotero.debug?.("ZotGrid saved page: " + error.message);
      return { failure: "failed" };
    }
    // Whatever happened: close the browser, and stop watching the requests.
    finally { close(); }
  }

  // The window closes or the plugin stops: renders not yet begun are dropped,
  // and the one in progress stops at its next step. Its page is closed here and
  // now, with the observers of its requests: a closing window never runs its
  // timers again, so that render would not reach its own end, and observers
  // left with Gecko would be called for every request until Zotero quits.
  destroy() {
    this.destroyed = true;
    for (let close of [...this.open]) close();
  }
};
// For the tests, which load this file in Node.
if (typeof module !== "undefined") module.exports = LibrarySnapshots;
