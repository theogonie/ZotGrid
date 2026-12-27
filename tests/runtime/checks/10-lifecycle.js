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
await addon.enable();
await until(() => ctl()?.root && ctl().viewport, 20000);
await until(() => ctl().constructor.paneID);
check("started again: the grid is back", !!doc.getElementById("ziv-root") && !!doc.getElementById("ziv-toggle"));
same("exactly once", [doc.querySelectorAll("#ziv-root").length, doc.querySelectorAll("#ziv-toggle").length, doc.querySelectorAll("#ziv-file-menu").length,
  doc.querySelectorAll("#ziv-options-menu").length, doc.querySelectorAll('link[href*="grid.css"]').length], [1, 1, 1, 1, 1]);
same("its settings were kept", [ctl().size, ctl().fields], [190, ["creator", "year", "tags"]]);
check("its page of the settings is registered again, once", Zotero.PreferencePanes.pluginPanes.filter(candidate => candidate.pluginID === PLUGIN_ID).length === 1);
Zotero.Prefs.set("libraryIconView.size", 172);
ctl().setFields(["creator", "year"]);
same("no error is logged", errors(), []);
return results;
