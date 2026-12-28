/* The entry point of the plugin: the functions Zotero calls. startup() and
   shutdown() when the plugin starts and stops, onMainWindowLoad() and
   onMainWindowUnload() for each main window, install() and uninstall().
   Zotero 11 adds onLibraryViewLoad() and onLibraryViewUnload(), for each library
   tab. It loads the other scripts into one shared scope and gives each library
   pane its own grid (grid.js): one for a window in Zotero 10, one for each library
   tab in Zotero 11. The grids of a window are kept in window.ZoteroIconViews, and
   window.ZoteroIconView is the one of the library in front. Zotero provides the
   globals used here: Zotero, Services, Cc, Ci, ChromeUtils, Components, IOUtils
   and PathUtils. */

// scope: the object the plugin's scripts are loaded into, null while the plugin
// is stopped. chromeHandle: the registration of the plugin's chrome:// address,
// kept to undo it.
var scope, chromeHandle;

// Called by Zotero when the plugin starts: at launch, after an install or an
// update, or when it is switched on. id is the plugin's identifier, rootURI the
// address of its package, version the one of its manifest.
async function startup({ id, rootURI, version }) {
  // chrome://library-icon-view/content/ now points at the root of the package.
  // thumbnails.js opens thumbnail-renderer.html at that address: a page opened
  // there is privileged, which lets it load Zotero's bundled PDF.js and read
  // local files.
  chromeHandle = Cc["@mozilla.org/addons/addon-manager-startup;1"]
    .getService(Ci.amIAddonManagerStartup)
    .registerChrome(Services.io.newURI(rootURI + "manifest.json"), [
      ["content", "library-icon-view", ""]
    ]);
  // One scope for all the files: each declares one global there (a class or an
  // object) that the others find by name.
  scope = { Zotero, Services, ChromeUtils, Components, IOUtils, PathUtils, rootURI, version };
  for (let file of ["epub-cover.js", "thumbnails.js", "model.js", "strings.js", "covers.js", "snapshot.js",
    "viewer.js", "grid.js"]) {
    Services.scriptloader.loadSubScript(rootURI + file, scope);
  }
  // The ZotGrid page of Zotero's settings. Zotero takes it away itself when the plugin stops.
  // Zotero loads the scripts listed into a scope of the page's own, which cannot
  // see `scope`: prefs-pane.js asks the main window for its grid instead. The
  // identifier Zotero answers with is left on the class, for the "ZotGrid
  // Settings…" entry of the grid's options menu. An older Zotero without
  // PreferencePanes simply has no such page.
  try {
    let pane = Zotero.PreferencePanes?.register({
      pluginID: id, src: rootURI + "prefs.xhtml", label: "ZotGrid", image: rootURI + "icons/icon.svg",
      scripts: [rootURI + "strings.js", rootURI + "model.js", rootURI + "prefs-pane.js"]
    });
    Promise.resolve(pane).then(paneID => { if (scope) scope.LibraryIconView.paneID = paneID; })
      .catch(error => Zotero.logError(error));
  }
  catch (error) { Zotero.logError(error); }
  // The windows already open: Zotero itself only announces those opened later.
  for (let window of Zotero.getMainWindows()) await onMainWindowLoad({ window });
}

// Zotero 11 has library tabs. Each has a view of its own, made when the tab is first shown and
// taken down when the tab is closed or put to sleep, and a window may have none: there the grid
// goes with each view, which Zotero announces through onLibraryViewLoad. Zotero 10 has one
// library pane, which lives as long as its window: there the grid goes with the window.
function hasLibraryViews(window) {
  return typeof window.ZoteroPane?.getLibraryView === "function";
}

// The grids of a window, by library view; in Zotero 10 the only one is under the key null.
function gridsOf(window) {
  if (!window.ZoteroIconViews) {
    window.ZoteroIconViews = new Map();
    // The grid of the library in front, for the settings page and whoever looks from outside.
    Object.defineProperty(window, "ZoteroIconView", { configurable: true, get() {
      let grids = window.ZoteroIconViews;
      if (!grids?.size) return undefined;
      return grids.get(window.ZoteroPane?.libraryView ?? null) || grids.values().next().value;
    } });
  }
  return window.ZoteroIconViews;
}

// Builds the grid of one library pane: that of the library view given (Zotero 11), or with null
// that of the window (Zotero 10). A window closed meanwhile, a plugin stopped meanwhile, or a
// pane that already has its grid is left alone. If the grid cannot be built, because Zotero's
// interface is not what it expects, the error is logged and whatever was added to the window is
// taken away again.
async function attach(window, libraryView) {
  if (!scope || window.closed) return;
  let grids = gridsOf(window);
  if (grids.has(libraryView)) return;
  let controller = new scope.LibraryIconView(window, scope.rootURI, scope.version, libraryView);
  grids.set(libraryView, controller);
  try { await controller.init(); }
  catch (error) {
    Zotero.logError(error);
    try { controller.destroy(); }
    catch (cleanupError) { Zotero.logError(cleanupError); }
    if (grids.get(libraryView) === controller) grids.delete(libraryView);
  }
}

// Takes the grid of one library pane away, with everything it added. An error is logged, never
// thrown: the other grids and the rest of the stopping must go on.
function detach(window, libraryView) {
  let controller = window.ZoteroIconViews?.get(libraryView);
  if (!controller) return;
  window.ZoteroIconViews.delete(libraryView);
  try { controller.destroy(); }
  catch (error) { Zotero.logError(error); }
}

// Called by Zotero for each main window that opens, and by startup() for those already open,
// once the window's interface is ready. In Zotero 10 this builds the window's grid. In Zotero 11
// it builds one for each library tab already shown; the tabs shown later come through
// onLibraryViewLoad(), and a window may well have no library tab at all.
async function onMainWindowLoad({ window }) {
  await window.Zotero?.uiReadyPromise;
  if (!scope || window.closed) return;
  if (!hasLibraryViews(window)) return attach(window, null);
  // The views that are already there; Zotero announces each one that comes later.
  for (let view of window.ZoteroPane.libraryViews || []) if (view.loaded) await attach(window, view);
}

// Zotero 11 only: a library tab has been shown for the first time, or has woken up.
function onLibraryViewLoad({ window, libraryView }) {
  return attach(window, libraryView);
}

// Zotero 11 only: a library tab is closed or put to sleep, or its window closes.
function onLibraryViewUnload({ window, libraryView }) {
  detach(window, libraryView);
}

// Called by Zotero when a main window closes, and by shutdown() for each one still open: the
// grids of the window are taken away, and the two names left on the window with them.
function onMainWindowUnload({ window }) {
  for (let view of [...(window.ZoteroIconViews?.keys() || [])]) detach(window, view);
  delete window.ZoteroIconViews;
  delete window.ZoteroIconView;
}

// Called by Zotero when the plugin stops: switched off, updated, removed, or Zotero quitting.
// Every window gives its grids back, then the chrome:// address and the scope are let go of.
function shutdown() {
  for (let window of Zotero.getMainWindows()) onMainWindowUnload({ window });
  chromeHandle?.destruct();
  chromeHandle = null;
  scope = null;
}

// Called by Zotero when the plugin is installed or updated. Nothing to prepare.
function install() {}

// Removed for good (not updated, not switched off): the previews, covers and shapes kept on
// disk go with the plugin. They are only copies: Zotero's files are never touched.
// Zotero also calls this function before an update, with another reason: hence
// the test. 6 is the number Gecko's add-on manager gives to a removal.
async function uninstall(data, reason) {
  const ADDON_UNINSTALL = 6;
  if (reason !== ADDON_UNINSTALL) return;
  try {
    let folder = PathUtils.join(Zotero.Profile.dir, "cache", "zoteroThumbLibrary");
    await IOUtils.remove(folder, { recursive: true, ignoreAbsent: true });
  }
  catch (error) { Zotero.logError(error); }
}
