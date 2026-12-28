// List or grid, remembered for each collection.
errors();
win.resizeTo(1280, 900);
let make = async name => (await stock(name, [["book", name + " book", null]])).collection;
let first = await make("Modes one"), second = await make("Modes two"), third = await make("Modes three");
let tree = doc.getElementById("zotero-items-tree");
let state = () => [ctl().enabled, !ctl().root.hidden, tree.style.visibility !== "hidden"];
let go = async collection => {
  await show(collection);
  await sleep(350);
};
same("the setting is on by default", [Zotero.Prefs.get("libraryIconView.perCollection"), ctl().perCollection], [true, true]);
Zotero.Prefs.set("libraryIconView.viewModes", "{}");
ctl().modes = {};
await go(first);
if (!ctl().enabled) ctl().toggle();
same("the first collection is in the grid", state(), [true, true, false]);
ctl().button.click();
same("the button switches it to the list", state(), [false, false, true]);
same("and the choice is written down for this collection", JSON.parse(Zotero.Prefs.get("libraryIconView.viewModes")), { ["C" + first.id]: false });
await go(second);
same("a collection never seen keeps the view in use", state(), [false, false, true]);
ctl().button.click();
same("it is switched to the grid", state(), [true, true, false]);
same("both choices are kept", JSON.parse(Zotero.Prefs.get("libraryIconView.viewModes")), { ["C" + first.id]: false, ["C" + second.id]: true });
await go(first);
same("back in the first: the list, by itself", state(), [false, false, true]);
await go(second);
same("back in the second: the grid, by itself", state(), [true, true, false]);
same("the grid lists the second collection", ctl().items.map(item => item.getDisplayTitle()), ["Modes two book"]);
await go(third);
same("a third collection, never seen, keeps the grid", state(), [true, true, false]);
same("without a choice being written for it", Object.keys(JSON.parse(Zotero.Prefs.get("libraryIconView.viewModes"))).length, 2);
await go(first);
await go(null);
same("the whole library, never seen, keeps the list it was reached from", state(), [false, false, true]);
ctl().button.click();
same("and has its own choice", JSON.parse(Zotero.Prefs.get("libraryIconView.viewModes"))["L" + userLibrary], true);
await go(first);
same("the first collection is still a list", state(), [false, false, true]);
// With the list in use, the shortcut and the button still work.
typist()("j", { meta: true, shift: true });
await until(() => ctl().enabled);
same("the shortcut changes the choice of the collection shown", JSON.parse(Zotero.Prefs.get("libraryIconView.viewModes"))["C" + first.id], true);
typist()("j", { meta: true, shift: true });
await until(() => !ctl().enabled);

// ---- Switched off: one view for the whole library, as before ----
Zotero.Prefs.set("libraryIconView.perCollection", false);
await go(second);
same("switched off, a collection no longer brings its view", state(), [false, false, true]);
ctl().button.click();
await go(first);
same("the view in use stays", state(), [true, true, false]);
same("and nothing more is written per collection", JSON.parse(Zotero.Prefs.get("libraryIconView.viewModes"))["C" + first.id], false);
Zotero.Prefs.set("libraryIconView.perCollection", true);
await go(second);
same("switched on again, choices made before are followed", state(), [true, true, false]);
await go(first);
same("each one", state(), [false, false, true]);
ctl().button.click();
same("the last choice is the default at the next start", Zotero.Prefs.get("libraryIconView.enabled"), true);
// Choices pile up over the years: the setting must stay small, as Zotero's engine asks of a preference.
// The setting is what is read before a choice is written, since another grid may have added to it:
// it is filled here to just under 4 KiB, past which Zotero's engine itself logs a warning.
let many = {};
for (let index = 0; index < 270; index++) many["C" + (90000 + index)] = index % 2 === 0;
Zotero.Prefs.set("libraryIconView.viewModes", JSON.stringify(many));
ctl().button.click();
ctl().button.click();
let kept = Zotero.Prefs.get("libraryIconView.viewModes");
check("the setting stays well under 4 KiB, the oldest choices dropped first", kept.length <= 3600 && kept.length > 3000
  && ("C" + first.id) in JSON.parse(kept) && "C90269" in JSON.parse(kept) && !("C90000" in JSON.parse(kept)), [JSON.stringify(many).length, kept.length, Object.keys(JSON.parse(kept)).length]);
Zotero.Prefs.set("libraryIconView.viewModes", "{}");
ctl().modes = {};
if (!ctl().enabled) ctl().toggle();
same("no error is logged", errors(), []);
return results;
