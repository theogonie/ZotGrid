var scope, chromeHandle;

async function startup({ id, rootURI, version }) {
  chromeHandle = Cc["@mozilla.org/addons/addon-manager-startup;1"]
    .getService(Ci.amIAddonManagerStartup)
    .registerChrome(Services.io.newURI(rootURI + "manifest.json"), [
      ["content", "library-icon-view", ""]
    ]);
  scope = { Zotero, Services, ChromeUtils, Components, IOUtils, PathUtils, rootURI, version };
  for (let file of ["epub-cover.js", "thumbnails.js", "model.js", "strings.js", "covers.js", "snapshot.js",
    "viewer.js", "grid.js"]) {
    Services.scriptloader.loadSubScript(rootURI + file, scope);
  }
  // The ZotGrid page of Zotero's settings. Zotero takes it away itself when the plugin stops.
  try {
    let pane = Zotero.PreferencePanes?.register({
      pluginID: id, src: rootURI + "prefs.xhtml", label: "ZotGrid", image: rootURI + "icons/icon.svg",
      scripts: [rootURI + "strings.js", rootURI + "model.js", rootURI + "prefs-pane.js"]
    });
    Promise.resolve(pane).then(paneID => { if (scope) scope.LibraryIconView.paneID = paneID; })
      .catch(error => Zotero.logError(error));
  }
  catch (error) { Zotero.logError(error); }
  for (let window of Zotero.getMainWindows()) await onMainWindowLoad({ window });
}

async function onMainWindowLoad({ window }) {
  await window.Zotero?.uiReadyPromise;
  if (!scope || window.closed || window.ZoteroIconView) return;
  try {
    let controller = new scope.LibraryIconView(window, scope.rootURI, scope.version);
    window.ZoteroIconView = controller;
    await controller.init();
  }
  catch (error) {
    Zotero.logError(error);
    try { window.ZoteroIconView?.destroy(); }
    catch (cleanupError) { Zotero.logError(cleanupError); }
    finally { delete window.ZoteroIconView; }
  }
}

function onMainWindowUnload({ window }) {
  window.ZoteroIconView?.destroy();
  delete window.ZoteroIconView;
}

function shutdown() {
  for (let window of Zotero.getMainWindows()) onMainWindowUnload({ window });
  chromeHandle?.destruct();
  chromeHandle = null;
  scope = null;
}

function install() {}

// Removed for good (not updated, not switched off): the previews, covers and shapes kept on
// disk go with the plugin. They are only copies: Zotero's files are never touched.
async function uninstall(data, reason) {
  const ADDON_UNINSTALL = 6;
  if (reason !== ADDON_UNINSTALL) return;
  try {
    let folder = PathUtils.join(Zotero.Profile.dir, "cache", "zoteroThumbLibrary");
    await IOUtils.remove(folder, { recursive: true, ignoreAbsent: true });
  }
  catch (error) { Zotero.logError(error); }
}
