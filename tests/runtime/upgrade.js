// An earlier version is replaced by this one, then the plugin is removed for good.
// Run with: python3 tests/runtime/run.py --from <the earlier package>
errors();
const { AddonManager } = ChromeUtils.importESModule("resource://gre/modules/AddonManager.sys.mjs");
// Install a package as Zotero's Plugins window does from a file, through Gecko's add-on manager.
let installFile = async path => { let install = await AddonManager.getInstallForFile(Zotero.File.pathToFile(path)); await install.install(); };
// The folder where the plugin keeps its previews, and the sorted names in a folder (null
// when the folder does not exist).
let cache = PathUtils.join(Zotero.Profile.dir, "cache", "zoteroThumbLibrary");
let names = async folder => (await IOUtils.exists(folder)) ? (await IOUtils.getChildren(folder)).map(path => PathUtils.filename(path)).sort() : null;

// ---- The earlier version, used as its user would ----
await installFile(PREVIOUS);
await until(() => ctl()?.root, 15000);
let earlier = await AddonManager.getAddonByID(PLUGIN_ID);
check("the earlier version is installed under the same identifier", earlier.isActive && earlier.version !== VERSION, [earlier.name, earlier.version]);
let before = [earlier.name, earlier.version];
win.resizeTo(1280, 900);
let { collection, items } = await stock("Before", [["book", "A Atlas", "atlas.pdf"], ["book", "B Article", "article.pdf"],
  ["artwork", "C Harbour", "photo.png"], ["book", "D Paper", null]]);
await show(collection);
if (!ctl().enabled) ctl().toggle();
ctl().setSize(214);
ctl().setCaptions(false);
Zotero.Prefs.set("libraryIconView.cacheLimit", 800);
await ctl().setSort("title", 1);
await settled();
let atlas = Zotero.Items.get(items["A Atlas"].getAttachments()[0]);
ctl().setPreviewPage(atlas.id, 2, 4);
await until(() => ctl().engine.status(items["A Atlas"].id)?.page === 2, 15000);
await settled();
// Versions up to 0.3.0 keep their previews as PNG files in "v1"; from 0.4.0 on they are WebP files in "v2",
// which this version reads as they are. What the earlier version wrote tells which of the two it is.
let old = PathUtils.join(cache, "v1"), fresh = PathUtils.join(cache, "v2");
let webp = async () => ((await names(fresh)) || []).filter(name => name.endsWith(".webp"));
// The previews of a folder with the time each was last written.
let stamped = async folder => {
  let stamps = {};
  for (let name of (await names(folder)) || []) {
    if (name !== "shapes.json") stamps[name] = (await IOUtils.stat(PathUtils.join(folder, name))).lastModified;
  }
  return stamps;
};
await until(async () => ((await names(old)) || []).length >= 3 || (await webp()).length >= 6, 15000);
let legacy = ((await names(old)) || []).length >= 3;
let oldFiles = legacy ? await names(old) : await webp(), oldBytes = 0, written = {};
if (legacy) {
  check("it keeps its previews as PNG files in its own folder", oldFiles.every(name => name.endsWith(".png")), oldFiles);
  for (let name of oldFiles) oldBytes += (await IOUtils.stat(PathUtils.join(old, name))).size;
}
else {
  // Let the last of its files reach the disk before their times are noted.
  await sleep(1500);
  written = await stamped(fresh);
  check("it keeps its previews in the format of this version, in two sizes", Object.keys(written).length >= 6
    && Object.keys(written).every(name => name.endsWith(".webp")) && Object.keys(written).some(name => name.includes(".s.")), Object.keys(written));
}
let pages = Zotero.Prefs.get("libraryIconView.previewPages");

// ---- Updated to this version ----
await installFile(XPI);
await until(async () => (await AddonManager.getAddonByID(PLUGIN_ID))?.version === VERSION && ctl()?.root && ctl().constructor.paneID, 30000);
let addon = await AddonManager.getAddonByID(PLUGIN_ID);
same("updated: the new version runs under its new name", [addon.name, addon.version, addon.isActive], [PLUGIN_NAME, VERSION, true]);
same("one grid, one button, one of each menu", ["#ziv-root", "#ziv-toggle", "#ziv-sort-menu", "#ziv-page-menu", "#ziv-file-menu", "#ziv-options-menu"]
  .map(selector => doc.querySelectorAll(selector).length), [1, 1, 1, 1, 1, 1]);
same("the settings of the earlier version are kept", [ctl().enabled, ctl().size, ctl().captions, Zotero.Prefs.get("libraryIconView.cacheLimit"),
  ctl().engine.maxDiskEntries, Zotero.Prefs.get("libraryIconView.previewPages")], [true, 214, false, 800, 800, pages]);
same("the settings nobody touched are at their defaults", ["captionFields", "wall", "hideNoPreview", "perCollection", "onlineCovers", "snapshots", "prepare", "viewer", "quickLook", "shortcutKey"]
  .map(name => Zotero.Prefs.get("libraryIconView." + name)), ["creator,year", false, false, true, false, true, true, true, false, "J"]);
same("no request is made for covers", [ctl().covers.enabled(), ctl().covers.requests], [false, 0]);
await show(collection);
await settled();
check("the grid shows the collection again", hasImage(cardOf("A Atlas")) && hasImage(cardOf("C Harbour")) && !hasImage(cardOf("D Paper")), mounted().map(describe));
same("the page chosen for the PDF is still its preview", ctl().engine.status(items["A Atlas"].id).page, 2);
if (legacy) {
  await until(async () => !(await IOUtils.exists(old)), 20000);
  same("the previews of the earlier version are removed", await IOUtils.exists(old), false);
  await until(async () => (await webp()).length >= 6, 20000);
  let newFiles = (await names(fresh)).filter(name => name !== "shapes.json");
  check("and made again in the lighter format, in two sizes", newFiles.every(name => name.endsWith(".webp")) && newFiles.some(name => name.includes(".s.")), newFiles);
  let newBytes = 0;
  for (let name of newFiles.filter(name => !name.includes(".s."))) newBytes += (await IOUtils.stat(PathUtils.join(fresh, name))).size;
  check("the same previews take less room", newBytes < oldBytes, { before: oldBytes, after: newBytes, files: [oldFiles.length, newFiles.length] });
}
else {
  // Time for a preview to be made again, if one were.
  await sleep(2000);
  let now = await stamped(fresh);
  same("the previews of the earlier version are read as they are: none is made again", Object.keys(written).filter(name => now[name] !== written[name]), []);
  same("and no folder of an older format appears", await IOUtils.exists(old), false);
}
same("no error is logged by the update", errors(), []);

// ---- Installed over itself: nothing is lost ----
// The shapes file is written when the grid stops: only the previews are compared.
let previews = async () => ((await names(fresh)) || []).filter(name => name !== "shapes.json");
let kept = await previews();
await installFile(XPI);
await sleep(1500);
await until(() => ctl()?.root && ctl().constructor.paneID, 30000);
same("installed again over itself, the previews stay", await previews(), kept);
same("and the settings", [ctl().size, ctl().captions, Zotero.Prefs.get("libraryIconView.previewPages")], [214, false, pages]);

// ---- Switched off: the previews stay for the next time ----
addon = await AddonManager.getAddonByID(PLUGIN_ID);
await addon.disable();
await until(() => !win.ZoteroIconView);
same("switched off, the previews stay on disk", await previews(), kept);
await addon.enable();
await until(() => ctl()?.root, 20000);

// ---- Removed for good ----
let tree = doc.getElementById("zotero-items-tree");
addon = await AddonManager.getAddonByID(PLUGIN_ID);
await addon.uninstall();
await until(() => !win.ZoteroIconView && !doc.getElementById("ziv-root"));
await until(async () => !(await IOUtils.exists(cache)), 20000);
same("uninstalled: nothing of it is left in the window", ["ziv-root", "ziv-toggle", "ziv-sort-menu", "ziv-page-menu", "ziv-page-separator", "ziv-file-menu",
  "ziv-options-menu", "ziv-viewer"].filter(id => doc.getElementById(id)).concat([...doc.querySelectorAll('link[href*="grid.css"]')].map(link => link.href)), []);
same("its previews, covers and shapes are removed from the disk", await IOUtils.exists(cache), false);
same("Zotero's list is shown", [tree.style.visibility, tree.getAttribute("aria-hidden")], ["", null]);
check("Zotero's own files are untouched", await IOUtils.exists(await atlas.getFilePathAsync()) && (await Zotero.Items.getAsync(items["A Atlas"].id)).getAttachments().length === 1);
same("it is no longer known to Zotero", (await AddonManager.getAddonByID(PLUGIN_ID)) ?? null, null);
check("its page of the settings is gone", !Zotero.PreferencePanes.pluginPanes.some(pane => pane.pluginID === PLUGIN_ID));
same("no error is logged", errors(), []);
results.unshift(["(from " + before.join(" ") + ")", true, ""]);
return results;
