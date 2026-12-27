/* SPDX-License-Identifier: AGPL-3.0-or-later */
/* A picture of a saved web page. The page is opened in a separate content
   process, off screen, with its scripts switched off and every request to the
   network cancelled: it is drawn from the files saved with it and nothing else. */
var LibrarySnapshots = class {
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
  }

  // One page at a time: each takes a content process of its own.
  render(options) {
    let run = this.chain.then(() => this._render(options));
    this.chain = run.catch(() => {});
    return run;
  }

  _sleep(delay) {
    return new Promise(resolve => this.window.setTimeout(resolve, delay));
  }

  _within(promise, delay, otherwise = null) {
    return Promise.race([promise, this._sleep(delay).then(() => otherwise)]);
  }

  async _render({ path, size = 800, type = "image/png", quality, smallSize = 0, eligible = () => true }) {
    if (this.destroyed || !eligible()) return null;
    const { interfaces: Ci, results: Cr } = Components;
    let doc = this.window.document;
    let browser = doc.createXULElement("browser");
    let blocker = null, listener = null;
    try {
      let address = this.Zotero.File.pathToFileURI(path);
      let { E10SUtils } = ChromeUtils.importESModule("resource://gre/modules/E10SUtils.sys.mjs");
      let remoteType = E10SUtils.getRemoteTypeForURI(address, true, false, E10SUtils.DEFAULT_REMOTE_TYPE, null, {});
      for (let [name, value] of [["type", "content"], ["remote", "true"], ["remoteType", remoteType],
        ["maychangeremoteness", "true"], ["disableglobalhistory", "true"]]) browser.setAttribute(name, value);
      // Off screen but laid out: a hidden frame is drawn black.
      browser.style.cssText = `position:fixed;left:-20000px;top:0;width:${this.width}px;height:${this.height}px;`
        + "visibility:hidden;pointer-events:none;";
      doc.documentElement.appendChild(browser);
      for (let waited = 0; !browser.browsingContext && waited < 2000; waited += 50) await this._sleep(50);
      let context = browser.browsingContext;
      if (!context) return { failure: "failed" };
      // No script, no network. If one of these switches cannot be set, nothing is opened.
      context.sandboxFlags |= 0x10 | 0x80;
      context.allowJavascript = false;
      context.forceOffline = true;
      let id = browser.browserId;
      blocker = { observe: subject => {
        try {
          let channel = subject.QueryInterface(Ci.nsIHttpChannel);
          if (channel.browserId === id) {
            this.blocked++;
            channel.cancel(Cr.NS_BINDING_ABORTED);
          }
        }
        catch (_) {}
      } };
      Services.obs.addObserver(blocker, "http-on-opening-request");
      Services.obs.addObserver(blocker, "http-on-modify-request");
      let loaded = new Promise(resolve => {
        listener = { onStateChange(progress, request, flags) {
          if (progress.isTopLevel && (flags & Ci.nsIWebProgressListener.STATE_STOP)
            && (flags & Ci.nsIWebProgressListener.STATE_IS_WINDOW)) resolve(true);
        }, QueryInterface: ChromeUtils.generateQI(["nsIWebProgressListener", "nsISupportsWeakReference"]) };
        browser.webProgress.addProgressListener(listener, Ci.nsIWebProgress.NOTIFY_STATE_WINDOW);
      });
      browser.loadURI(Services.io.newURI(address), {
        triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() });
      if (!(await this._within(loaded, this.timeout, false))) return { failure: "failed" };
      // Images of the page finish decoding.
      await this._sleep(300);
      if (this.destroyed || !eligible()) return null;
      context = browser.browsingContext;
      // The page that is drawn must be the saved file, with its switches still off.
      if (!context || context.allowJavascript !== false || !(context.sandboxFlags & 0x80)
        || !String(browser.currentURI?.spec || "").startsWith("file:")) return { failure: "failed" };
      let page = context.currentWindowGlobal;
      if (!page) return { failure: "failed" };
      let scale = size / Math.max(this.width, this.height);
      let bitmap = await this._within(
        page.drawSnapshot(new this.window.DOMRect(0, 0, this.width, this.height), scale, "white"), this.timeout);
      if (!bitmap) return { failure: "failed" };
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
    finally {
      if (blocker) {
        try { Services.obs.removeObserver(blocker, "http-on-opening-request"); } catch (_) {}
        try { Services.obs.removeObserver(blocker, "http-on-modify-request"); } catch (_) {}
      }
      if (listener) try { browser.webProgress.removeProgressListener(listener); } catch (_) {}
      browser.remove();
    }
  }

  destroy() {
    this.destroyed = true;
  }
};
if (typeof module !== "undefined") module.exports = LibrarySnapshots;
