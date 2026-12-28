// Stopping and starting the plugin: nothing of it stays behind, and its settings are kept.
errors();
const { AddonManager } = ChromeUtils.importESModule("resource://gre/modules/AddonManager.sys.mjs");
let addon = await AddonManager.getAddonByID(PLUGIN_ID);
let own = ["ziv-root", "ziv-toggle", "ziv-sort-menu", "ziv-page-menu", "ziv-page-separator", "ziv-file-menu", "ziv-options-menu", "ziv-viewer"];
// Everything of the grid has been in use by now, the closer look included.
ctl().viewport.focus();
if (ctl().items.length) { await ctl().select(ctl().items[0].id, {}); typist()(" "); await until(() => ctl().viewer?.open); typist()("Escape"); }
check("the plugin's elements are in the window", own.filter(id => doc.getElementById(id)).length >= 7, own.filter(id => !doc.getElementById(id)));
Zotero.Prefs.set("libraryIconView.size", 190);
ctl().setFields(["creator", "year", "tags"]);
let tree = doc.getElementById("zotero-items-tree"), pane = doc.getElementById("zotero-items-pane");
let paneID = ctl().constructor.paneID;
await addon.disable();
await until(() => !win.ZoteroIconView && !doc.getElementById("ziv-root"));
same("stopped: the controller is gone", win.ZoteroIconView ?? null, null);
same("none of its elements remain", own.filter(id => doc.getElementById(id)), []);
same("nor its style sheet", doc.querySelectorAll('link[href*="grid.css"]').length, 0);
same("Zotero's list is visible again", [tree.style.visibility, tree.getAttribute("aria-hidden"), pane.style.position], ["", null, ""]);
check("its page of the settings is gone", !Zotero.PreferencePanes.pluginPanes.some(candidate => candidate.pluginID === PLUGIN_ID), Zotero.PreferencePanes.pluginPanes.map(candidate => candidate.id));
// Keys and the item menu behave as without the plugin.
typist()("j", { meta: true, shift: true });
doc.getElementById("zotero-itemmenu").dispatchEvent(new win.Event("popupshowing"));
await sleep(300);
same("its shortcut does nothing any more", win.ZoteroIconView ?? null, null);
// Gecko tells its observers of every request of the application. The plugin is among them only while it
// draws a saved page, opened off screen: counted here with the plugin stopped, for the comparison below.
const watchers = () => ["http-on-opening-request", "http-on-modify-request"].map(topic => [...Services.obs.enumerateObservers(topic)].length);
const offScreen = () => [...doc.documentElement.children].filter(node => node.localName === "browser" && node.style.left === "-20000px").length;
let quiet = watchers();
await addon.enable();
await until(() => ctl()?.root && ctl().viewport, 20000);
await until(() => ctl().constructor.paneID);
check("started again: the grid is back", !!doc.getElementById("ziv-root") && !!doc.getElementById("ziv-toggle"));
same("exactly once", [doc.querySelectorAll("#ziv-root").length, doc.querySelectorAll("#ziv-toggle").length, doc.querySelectorAll("#ziv-file-menu").length,
  doc.querySelectorAll("#ziv-options-menu").length, doc.querySelectorAll('link[href*="grid.css"]').length], [1, 1, 1, 1, 1]);
same("its settings were kept", [ctl().size, ctl().fields], [190, ["creator", "year", "tags"]]);
check("its page of the settings is registered again, once", Zotero.PreferencePanes.pluginPanes.filter(candidate => candidate.pluginID === PLUGIN_ID).length === 1);

// ---- Stopped while a saved page is being drawn: nothing of the render stays behind ----
// The pause between the load of the page and its picture is made longer, so that the stop falls within it.
if (!ctl().enabled) ctl().toggle();
let renderer = ctl().pageRenderer, plain = renderer._sleep.bind(renderer);
renderer._sleep = delay => plain(delay === 300 ? 6000 : delay);
let midway = await stock("Stopped midway", [["webpage", "Z Page being drawn", "page.html"]]);
await show(midway.collection);
let caught = await until(() => { let now = watchers(); return now[0] > quiet[0] && now[1] > quiet[1] && offScreen() === 1; }, 20000);
check("a saved page is being drawn: its requests are watched, its page is open off screen", !!caught, [watchers(), quiet, offScreen()]);
await addon.disable();
await until(() => !win.ZoteroIconView && !doc.getElementById("ziv-root"));
same("stopped meanwhile: no observer of requests and no page off screen stay behind", [watchers(), offScreen()], [quiet, 0]);
// The render that was stopped would have taken its picture by now.
await sleep(800);
same("nor do they come back", [watchers(), offScreen()], [quiet, 0]);
same("stopping in the middle of a render logs no error", errors(), []);
await addon.enable();
await until(() => ctl()?.root && ctl().viewport, 20000);
await until(() => ctl().constructor.paneID);
await show(midway.collection);
if (!ctl().enabled) ctl().toggle();
await settled();
check("started again, the page is drawn", hasImage(cardOf("Z Page being drawn")), describe(cardOf("Z Page being drawn")));
same("and the watch on its requests ended with the picture", [watchers(), offScreen()], [quiet, 0]);

Zotero.Prefs.set("libraryIconView.size", 172);
ctl().setFields(["creator", "year"]);
same("no error is logged", errors(), []);
return results;
