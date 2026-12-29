<img src="icons/icon.svg" width="96" height="96" align="right" alt="ZotGrid logo: six book covers on a violet tile, one of them brighter">

# ZotGrid

**English** · [Français](README.fr.md)

*Formerly “ZoteroThumbLibrary” (this fork): only the name changes. The plugin keeps its identifier, so ZotGrid replaces the earlier version and keeps its settings.*

ZotGrid is a Zotero plugin that shows the library as a scrollable grid of previews in place of the table: a page of each PDF, the cover of each EPUB, images, and saved web pages. A button in the library toolbar, or **⇧⌘J**, switches between the grid and Zotero's list.

> **Modified version.** ZotGrid is a modified version of [ZoteroThumbLibrary by gchapron](https://github.com/gchapron/ZoteroThumbLibrary), based on its version 0.1.10 and developed in this fork. Version 0.2.0, dated 18 December 2026, adds a titles toggle, pinch and scroll zoom, sharper previews, and a lighter grid style. Version 0.3.0, dated 21 December 2026, adds a French interface, a sort control, a choice of the PDF page used as a preview, labelled cards for items without a preview, and a configurable cache limit. Version 0.4.0, dated 27 December 2026, renames the fork ZotGrid and adds a wall of images, a choice of what is written under each card, keyboard and mouse navigation, a settings page, a view remembered for each collection, a built-in closer look, a choice of the previewed file, optional covers from Open Library, previews of saved web pages, and a lighter, faster preview cache. The modifications are listed under [Changes in this fork](#changes-in-this-fork). The original work and this version are both licensed under AGPL-3.0-or-later.

![The grid with titles: the sort control and the display options in the toolbar, book covers, landscapes and articles above their captions, the publication under author and year, one item selected with a ring and a highlighted title, a saved web page drawn like the other previews, and a note showing its text](docs/images/grid-titles.png)

| The wall of images | A closer look |
| --- | --- |
| ![The grid without titles, as a wall: every row filled from edge to edge with previews of the same height](docs/images/grid-wall.png) | ![The closer look over the grid: the third page of a PDF shown large, with its title, the page number and the keys underneath](docs/images/viewer.png) |

| Without titles, in square cells | The ZotGrid page of Zotero's settings |
| --- | --- |
| ![The grid with titles hidden: bare previews in square cells, and items without a preview showing their title](docs/images/grid-minimal.png) | ![The settings page: display, previews, covers from Open Library switched off, the cache with its size and the button that empties it, and the keyboard](docs/images/settings.png) |

The captures use made-up files and notes in a disposable Zotero profile, with Zotero in English.

## Install

Built for **Zotero 9, 10 and 11**. Version 0.4.1 was checked in **Zotero 10.0.11 and Zotero 11.0 on macOS** only, on isolated profiles with made-up files, in French and in English; Zotero 9, Windows and Linux were not tried with this version.

1. Download **`ZotGrid-0.4.2.xpi`** from the [latest release](https://github.com/theogonie/ZotGrid/releases/latest). The source-code ZIP and TAR archives cannot be installed as plugins.
2. In Zotero, choose **Tools → Plugins**.
3. Open the gear menu, choose **Install Plugin From File…**, and select the XPI.
4. Restart Zotero if prompted.

From version 0.4.0 on, Zotero finds later versions of ZotGrid by itself, through the update file attached to the releases of this repository. Versions up to 0.3.0 had no update address: coming from one of them, install 0.4.0 once by hand. Settings are kept, and the previews are generated once more, in the new format.

**Installing a new version by hand.** Install the new file over the old one, without clicking **Remove** first. In Zotero 10.0.11, removing a plugin and then installing it again in the same Plugins window makes it disappear at the next restart: the removal stays pending, and Zotero applies it to the version just installed. After a **Remove**, click **Undo** or close the Plugins window before installing.

ZotGrid has the same plugin ID as the original ZoteroThumbLibrary, whose [releases](https://github.com/gchapron/ZoteroThumbLibrary/releases) contain the original plugin without the changes of this fork: installing one replaces the other and keeps your settings. The plugin can be switched off or removed from Zotero's Plugins window. Switching it off keeps its previews on disk; removing it deletes them, and never touches Zotero's own files.

To build the package from the source, see [Build and test](#build-and-test).

## Use

### The grid

- Each parent item uses its best attachment; standalone attachments have their own cards.
- Collections, saved searches, tags, and quick search use Zotero's existing filtered item view and sort order. Zotero 10 can select several collections or libraries at once; the grid follows the full selection.
- Click to select a card and view its metadata. Double-click or press Enter to open it normally. Right-click for Zotero's normal item actions.
- Choose the order with the **sort control** in the grid's toolbar. It shows the field and direction of Zotero's own item list, and its menu changes that same sort: the list's visible columns, then Title, Creator, Date, Date Added, Date Modified and Item Type when their column is hidden, and Ascending or Descending. A sort made in the list shows up in the grid, and the reverse. Views with a fixed order, such as Recently Read, disable the control.
- Resize cards with the slider in the grid's toolbar, by **pinching on a trackpad**, or by scrolling with **⌘** or **Ctrl** held. Gesture zoom keeps the row under the pointer in place; the slider keeps the same item at the top of the viewport. Cell widths range from 80 to 400 pixels, and column changes animate.
- **List or grid is remembered for each collection**, each library and each saved search. A place never visited keeps the view in use. This can be switched off in the settings, to have one view everywhere as before.
- The plugin's own labels, tooltips, and menus are in **French** when Zotero runs in French, and in English otherwise.

Switch to list view for a secondary sort, choosing columns, expanding multiple attachments, and other table-specific operations. Expanded children are grouped into their parent's card. Disabling the plugin removes its controls and renderer and restores the original list.

### What the cards show

The **Display options** button of the grid's toolbar opens a menu:

- **Under each card**: Author, Year, Publication and Tags, each on or off. Author and year share a line; the publication and the tags each have their own. With none ticked, a card shows its title alone.
- **Wall of images (no titles)**: the previews fill each row from edge to edge at the same height, like a photo library, with a small gap between them. Each keeps its proportions; a row is cut where its height comes closest to the size of the slider, and the last row is not stretched. Ticking it hides the titles. The arrow keys follow the rows: up and down go to the image above or below the middle of the current one.
- **Hide items without a preview**: only the items that have an image remain, and the toolbar counts the others, as in “12 items · 3 hidden”. An item comes back as soon as it gains a file.
- **ZotGrid Settings…** opens the plugin's page of Zotero's settings.

The **titles button** next to the slider hides titles and metadata. The grid then shows bare previews in tighter square cells, without the hint bar; each card's tooltip still gives its title, creator, and year, and an item without a preview shows its title in place of the image.

### Keyboard and mouse

- **Arrow keys** move the selection, **Home** and **End** go to the first and last card, **Page Up** and **Page Down** move by a screen. **⌘A** selects the displayed items.
- **Type the first letters of a title** to go to it. Case, accents and opening punctuation are ignored (“et” finds « Être et le temps »), and the same letter typed again goes through the titles that start with it. Typing stops counting after a second without a key.
- **⇧⌘J** (Ctrl+Shift+J on Windows and Linux) switches between the list and the grid, from either of them. The letter can be changed or removed in the settings.
- **Space** shows a **closer look** at the selected item, over the grid: its preview in large, drawn again at the size of the window. **←** and **→** go to the previous and next item, **↑** and **↓** (or Page Up, Page Down, Home, End) through the pages of a PDF, **Enter** opens the item, **Space** or **Esc** closes. A note shows its text, and an item without a preview says why. If you prefer **Zotero7QuickLook** for the space bar, tick the matching box in the settings; its ⌘Y shortcut works from the grid either way.
- Use **⌘-click** or **Shift-click** for multiple selection, or **draw a rectangle** with the mouse from an empty spot of the grid: the cards it touches are selected. Hold ⌘ to toggle them, Shift to add them; the grid scrolls when the pointer nears its top or bottom edge.
- Press the Mac **Delete (⌫)** key above Return to apply Zotero's normal delete action to the selected entries. In the library this moves them to Trash; in a collection it removes them from that collection, including all selected collections in Zotero 10. **⌘Delete** moves collection items to Trash. In Trash, Zotero's permanent-deletion confirmation applies. Native permissions and confirmation dialogs are preserved. Holding the key does not delete successive entries.
- Press **1–9** to toggle the corresponding colored tag on the selected items, or **0** to remove their colored tags. Assign colors and shortcut positions in Zotero's tag panel first. Number-pad keys work too. The native Zotero handler determines how mixed selections toggle; Zotero 10 disables these shortcuts when multiple libraries are selected. Read-only libraries cannot be changed. Tag and Delete actions use Zotero 10's native Undo behavior.
- Drag a card onto a tag in Zotero's bottom-left tag panel to assign that tag. Dragging an already-selected card includes all selected items; dragging an unselected card selects that item first. On macOS, hold **⌘** while dropping to remove the tag.
- Drag files from Finder into empty space in icon view to import them into the current library or selected collections. Drop onto a parent-item card to attach the files to that item. As in list view, a normal drop copies files into Zotero; **⌘-drop** moves them and **⌘⌥-drop** links to the originals. Zotero's usual permissions, file renaming, and automatic metadata retrieval apply.

### Choosing the preview

Right-click a card; the entries are at the end of Zotero's item menu, when one card is selected.

- **Preview File** chooses which attached file the card shows: Automatic (the file Zotero itself would open), or any attached PDF, EPUB, image or saved page, named by its title and file name. **Add a Cover Image…** attaches an image of your choice to the item, titled “Cover”, and uses it as the preview: this gives a cover to a book you only have on paper. The image becomes an ordinary attachment of the item, synced like the others.
- **Preview Page** shows another page of a PDF: Next Page, Previous Page, Choose Page…, or Back to First Page. The card keeps its current image until the new page is ready.

Both choices are kept on this computer and are not synced. They do not change the files, their annotations, or what Zotero opens.

### Settings

**Zotero's Settings → ZotGrid** holds what is not in the grid's toolbar:

- **Display**: the wall of images, hiding the items without a preview, list or grid remembered for each collection, and what is written under each card.
- **Previews**: drawing saved web pages, preparing previews while the computer is idle, and looking for covers on Open Library (off by default, see below).
- **Cache**: the number of previews kept on disk, from 100 to 20,000, how many there are and the room they take, and a button that empties the cache.
- **Keyboard**: the letter of the list-or-grid shortcut, whether the space bar opens the closer look, and whether it is left to Zotero7QuickLook.

## What leaves your computer

By default, nothing: previews are made on your computer from your own files.

One setting changes that, and it is off unless you tick it: **Look for the covers of books without a file on Open Library**. When it is on, for an item that has a valid ISBN and no file ZotGrid can preview, the plugin asks for one image at `https://covers.openlibrary.org/b/isbn/<ISBN>-L.jpg`.

- **What is sent**: the ISBN, in that address. No title, author, note, tag or identifier of your library; no cookie and no referrer. As with any request, the servers see your IP address.
- **Who receives it**: Open Library, which answers by redirecting to the Internet Archive servers that hold its images, so both see the request.
- **How often**: one request every 3.5 seconds at most, below the limit Open Library sets for covers by ISBN. An ISBN is asked for once; an absent cover is remembered for 30 days, and after a failure the service is left alone for 10 minutes.
- **What is kept**: the image, under its ISBN, in the plugin's cache folder of the Zotero profile. It is not added to your library and not synced; emptying the cache removes it. The closer look names Open Library as the source.

Switching the setting off stops the requests at once and hides those covers.

## Previews and limits

Previews are rendered up to **800 pixels** on their longest side, so the largest cells stay sharp on a 2× display. A smaller image keeps its own pixel dimensions and is never enlarged beyond them. PDFs, EPUBs, and images must be available locally. Missing attachments are not downloaded automatically.

A card without a preview says what the item is and why it has none, on the card and in its tooltip:

- a **note** shows the beginning of its text, or “Empty note”;
- an item **without an attached file** shows its item type, and one whose only attachment is a web link is treated the same way;
- a **saved web page** is drawn like any other file; if drawing saved pages is switched off in the settings, its card says “Web page not rendered”;
- an **Office document** or any other file type is named, by its extension when it has one, with “File type not previewed”;
- a PDF, EPUB, or image is labelled “File not on this computer”, “Empty file”, “File too large” (over **256 MiB**), “Password-protected”, “Damaged file”, or “No cover image”;
- anything else that fails shows “Preview unavailable”.

With titles hidden, such a card shows its title, and its kind too once the cell is at least 150 pixels; the reason stays in the tooltip.

Saved web pages are drawn from the files saved with them, and from nothing else. The page is opened off screen, in a separate content process, with its scripts switched off and every request to the network cancelled; a picture of its top is then taken, as a sheet of 4 by 5. What the saved copy does not contain (a font, an image or a style sheet left on the web) is missing from the picture. Pages are drawn one at a time and kept in the cache like any preview. The setting **Draw saved web pages** switches this off. Zotero itself also opens saved pages, in its own ways: its item pane previews the attachment that is selected, and it reads the text of a page when the file is added, to index it. Both are Zotero's and are not changed by ZotGrid; in the checks of version 0.4.0, each of them let a request of the page reach the network on rare occasions (see that version's notes below).

The page chosen with **Preview Page** is stored per attachment, by library and item key, in the local preference `extensions.zotero.libraryIconView.previewPages`. It is not synced and does not change the file, its annotations, or the page Zotero opens. A page number beyond the end of the file shows its last page. The first time the menu opens in a session it may show “Page 2” without the page count, which is known once the PDF has been rendered in that session.

PDF previews use Zotero's bundled PDF.js on every platform, including macOS. Generation stays inside Zotero and does not launch Quick Look processes, eliminating the repeated process activity associated with Dock flickering. No extra software is needed. Version 0.1.9 uses **three independent renderers and PDF.js workers**, reusing each worker between files while releasing document resources after rendering. On supported Zotero builds, PDFs above 512 KiB are read in requested byte ranges instead of copying the entire file just to render page one; PDF.js background fetching is disabled. Smaller PDFs use one local read, avoiding range-request overhead. Some large files can still require most of their contents. The hidden-renderer scheduler avoids the former one-second delay per page. Quick Look is invoked only when you request it through your separate preview plugin.

EPUB covers come directly from the book's declared cover image, including EPUB 3 cover-image metadata, EPUB 2 cover metadata, and cover pages that wrap a raster image in HTML or SVG. They retain the cover's natural proportions without an extra white page around the artwork. Only local archive resources are read; book HTML is not opened or executed.

The plugin does not modify attachment files or annotations. It renders only cards near the visible area, reprioritizes pending work for the current viewport ahead of offscreen preloading, and discards obsolete queued requests when scrolling. A render already in progress finishes and is cached, even if its card has scrolled away. Scroll events are coalesced into animation frames. Returning farther back reattaches the **same loaded image elements**, while source validation runs in the background. Four concurrent cache lookups run independently of new PDF rendering, so slow PDFs cannot hold up saved previews. Requests for the same attachment share one job, including requests from different parent cards. Reduced-motion preferences are respected. Both thumbnail toolbars use a compact 32-pixel row.

When the setting **Prepare the previews of the collection shown while the computer is idle** is on, as it is by default, the previews of the items of the current view that are not on screen yet are made ahead, in the order of the grid, so that scrolling finds them ready. This happens only after two seconds without a key or a mouse movement, stops at the first of either, and never goes past the number of previews the cache keeps.

Generated previews are kept in a local cache that survives Zotero restarts, limited to **2,000 previews** by default. Each preview is stored as **WebP in two sizes**: the full one, up to 800 pixels, and a small one of 320 pixels at most, which the grid uses while no card shows more than that (cells up to about 170 points wide on a 2× display), so that a dense grid decodes small images. Deferred cleanup removes the previews used least recently when the limit is exceeded; removed previews are generated again if revisited. If this build of Zotero could not write WebP, the plugin would fall back to PNG.

The limit is set in **Zotero's Settings → ZotGrid**, from **100 to 20,000** previews; the same page shows how many previews are on disk and the room they take, and its **Empty the Cache** button removes them all, covers from Open Library included. The value is the preference `extensions.zotero.libraryIconView.cacheLimit`: a value outside the range is brought to the nearest bound, and zero or a negative number means the default of 2,000. A change applies at once: a lower limit removes the previews used least recently within a few seconds.

The disk cache and decoded images have different lifetimes. Earlier versions kept only 48 detached cards and created new image elements on distant scroll-back, which could load and decode the cached images again even below the 2,000-file limit. Version 0.1.9 retains up to **2,000 loaded image elements** separately from those 48 cards and pins a recently used decoded working set through Gecko's image API. Pins are limited to **512 MiB of estimated RGBA pixels** and released on eviction or shutdown. This is not a cap on total process memory: compressed images, scaled surfaces, and PDF workers consume additional memory. Images outside the pinned working set remain reusable, but Gecko may decode their pixels again under memory pressure. The DOM stays virtualized, and fallback image strings remain bounded.

The disk cache is stored under `cache/zoteroThumbLibrary/v2` in the Zotero profile directory, and the covers from Open Library under `cache/zoteroThumbLibrary/covers`. Version 0.4.0 changes the format, so previews are generated once more after updating; the folder `v1` of earlier versions is removed at the first start. Source path, attachment ID, file size, modification time, and, for a PDF page other than the first, the page number determine the cache key, so changed files and other pages get their own previews while ordinary metadata edits retain them. Removed or damaged cache files are regenerated, and a filesystem failure falls back to bounded in-memory caching; the disk is tried again a minute later. Removing the plugin from Zotero deletes this folder; switching it off or updating it does not. The first preview of a new or changed file still needs rendering. Each renderer has an independent 30-second timeout; a failed renderer is reset without interrupting the others.

The PDF renderer uses an unthrottled, cancellable scheduler inside its dedicated hidden document; this avoids Gecko's approximately one-second hidden-animation-frame delay without changing page display settings or the visible Zotero window. Earlier isolated testing generated ten simple PDFs in about half a second using this path. Complex scans and vector-heavy files can take longer.

The plugin uses internal Zotero interfaces and permits installation on Zotero 9, 10 and 11: a later major version of Zotero switches it off until it has been tried there. Its collection adapter supports Zotero 10's multiple selected collections and retains Zotero 9's single-collection interface. In Zotero 11 each library tab has its own grid. Other operating systems have not been tested, and version 0.4.1 was tried in Zotero 10.0.11 and 11.0 only. From version 0.4.0 on, the manifest names the update file attached to the releases of this repository, so Zotero offers later versions by itself.

## Changes in this fork

Version 0.2.0 modifies version 0.1.10 of the original plugin. All modifications to the plugin were made on 18 December 2026; the Git history shows them as changes on top of the upstream `v0.1.10` commit.

- **Titles toggle.** A button in the grid's toolbar hides titles and metadata. The layout switches to square cells with a 12-pixel gap, the hint bar is hidden, and an item without a preview shows its title on its placeholder. The choice is stored in the new preference `extensions.zotero.libraryIconView.showTitles`.
- **Gesture zoom.** A trackpad pinch, or scrolling with ⌘ or Ctrl held, resizes the cells and keeps the row under the pointer in place, including across column changes. Zoom steps are proportional, so a gesture feels the same at every size. The size range is 80–400 pixels instead of 120–260, and the slider follows the gestures.
- **Sharper previews.** Previews are rendered up to 800 pixels on their longest side instead of 360 × 480, which keeps the largest cells sharp on a 2× display. Previews are regenerated once after updating and take more disk space; see [Previews and limits](#previews-and-limits).
- **Grid style.** The selection is a ring around the preview with a highlighted title, in place of a tinted card frame. Previews sit directly above their captions, metadata follows a one-line title without a blank line, shadows are lighter, and the size slider looks the same in light and dark themes.
- **Dense grids.** The preview queue accepts several hundred visible cards at once, which small cells on a large window can reach, and a grid of more than 160 mounted cards reflows without per-card animation.

Changed files: `grid.js`, `grid.css`, `model.js`, `thumbnails.js`, `prefs.js`, `manifest.json`, this README, and the tests under `tests/`. The original 0.1.10 appearance is shown in [docs/images/ZoteroThumbLibrary.png](docs/images/ZoteroThumbLibrary.png).

A physical trackpad pinch was not part of the automated checks: they sent the grid the Ctrl+wheel events that Zotero's engine produces for a pinch.

A French translation of this document, [README.fr.md](README.fr.md), was added on 21 December 2026.

### Version 0.3.0

Version 0.3.0 modifies version 0.2.0 of this fork. All of its modifications were made on 21 December 2026.

- **French interface.** The plugin's labels, tooltips, hint bar, and menus are in French when Zotero's language is French, and in English for every other language. The texts are in the new file `strings.js`.
- **Sort control.** A button in the grid's toolbar shows the sort field and direction of Zotero's item list, and its menu sorts that list, so the grid and the list always agree and the choice is saved with Zotero's column settings. On a profile that has no stored column settings yet, the plugin first records the two columns involved, as Zotero's own column menu does, because Zotero otherwise forgets the direction.
- **Preview page.** A **Preview Page** submenu at the end of Zotero's item menu selects the PDF page shown on a card, with a way back to the first page. The page is stored in the new preference `extensions.zotero.libraryIconView.previewPages` and is part of the cache key.
- **Cards without a preview.** A note shows its text. Other cards name the kind of item and the reason, as listed under [Previews and limits](#previews-and-limits). Web snapshots are labelled and not rendered.
- **Cache limit.** The number of cached previews is the new preference `extensions.zotero.libraryIconView.cacheLimit`, from 100 to 20,000 and 2,000 by default, applied while Zotero runs.

Changed files: `grid.js`, `grid.css`, `model.js`, `thumbnails.js`, `thumbnail-renderer.js`, `prefs.js`, `bootstrap.js`, `manifest.json`, `scripts/build.py`, the new `strings.js`, both README files, the two captures `docs/images/grid-titles.png` and `docs/images/grid-minimal.png`, and the tests under `tests/`, including the new `tests/strings.test.cjs` and `tests/grid-options.test.cjs`.

What the checks of 0.3.0 did and did not cover: every item above was exercised in a windowless Zotero 10.0.11 on macOS, on a disposable profile with synthetic files, in French and in English. Right-clicks were synthetic mouse events, the menus were read and operated through their elements because a windowless Zotero does not draw pop-up menus into a capture, and the page prompt was Zotero's real dialog. Zotero 9 was not run, and neither were Windows or Linux.

### Version 0.4.0

Version 0.4.0 modifies version 0.3.0 of this fork. All of its modifications were made on 27 December 2026. The fork is renamed **ZotGrid** and gets a logo (`icons/`); the plugin's identifier and its preferences keep their earlier names, so that it replaces the earlier versions and keeps their settings.

- **Wall of images.** Without titles, the previews can fill each row from edge to edge at one height. The rows are computed from the proportions of the previews, which the plugin notes as they are made and keeps in `shapes.json` in its cache folder, so that the layout does not wait for the images.
- **What is written under a card.** Author, year, publication and tags are each shown or not; the choice is the new preference `extensions.zotero.libraryIconView.captionFields`.
- **Items without a preview** can be left out of the grid, with their number in the toolbar (`hideNoPreview`).
- **Keyboard and mouse.** Typing the start of a title goes to it, Page Up and Page Down move by a screen, a rectangle drawn from the empty space selects the cards it touches, and ⇧⌘J switches between the list and the grid (`shortcutKey`).
- **List or grid for each collection.** The view is remembered for each collection, library and saved search (`perCollection`, `viewModes`).
- **Closer look.** The space bar shows the selected item large over the grid, drawn again at the size of the window, with the pages of a PDF (`viewer.js`; preferences `viewer` and `quickLook`).
- **Preview file and cover image.** A **Preview File** submenu chooses which attached file a card shows, and attaches an image as a cover (`previewFiles`).
- **Covers from Open Library.** Optional and off by default: for a book with an ISBN and no file, the cover is asked for by ISBN (`covers.js`, preference `onlineCovers`). See [What leaves your computer](#what-leaves-your-computer).
- **Saved web pages** are drawn with their scripts switched off and the network cut (`snapshot.js`, preference `snapshots`).
- **Settings page.** The plugin has a page in Zotero's settings (`prefs.xhtml`, `prefs-pane.js`), with the size of the cache and a button that empties it.
- **Cache.** Previews are kept as WebP in two sizes under `cache/zoteroThumbLibrary/v2`, and the previews of the collection shown are made ahead while the computer is idle (`prepare`). A cached preview is no longer read from the disk by the plugin and then again by the image: only its first bytes are read, for its dimensions, and the image is loaded from the file. Previews are encoded off Zotero's main thread, the two sizes at the same time.
- **Updates.** The manifest names an update file attached to the releases of this repository.

Three defects were corrected on the way:

- **Looking up an item's file.** To find the file an item previews, the plugin asked Zotero's database for the item's best attachment, as the original plugin did. While Zotero is saving a file that was just added, that question made Zotero load a half-saved copy of the file, which its own item pane then failed to show, logging errors. The plugin now reads what Zotero already holds in memory, in Zotero's own order (a PDF first, then the file whose address is the item's, then the oldest), and waits for the save in progress when the list is being reloaded.
- **Stored choices.** The pages, files and views chosen are kept in preferences as JSON; each is now held under 3,600 bytes by dropping the oldest entries, because Zotero's engine warns about preferences over 4 KiB.
- **Removing the plugin** now deletes its cache folder. Switching it off or updating it keeps the folder.

**Measured.** Versions 0.3.0 and 0.4.0 were measured one after the other with `tests/runtime/bench.js`, on the same made-up library of 5,000 items (4,000 with a PDF of text, 750 with a picture, 250 without a file), in a windowless Zotero 10.0.11 at a 2× scale, on one Mac. These are single runs on made-up files, and they vary by some ten percent from one run to the next.

| | 0.3.0 | 0.4.0 |
| --- | --- | --- |
| A preview of a picture on disk | 1,113 kB | 46 kB, both sizes together |
| A preview of a page of text on disk | 132 kB | 98 kB, both sizes together |
| Pictures: first screen, nothing cached | 972 ms | 264 ms |
| Pictures: previews made per second while scrolling | 19 | 84 |
| Pictures: first screen from the cache | 178 ms | 35 ms |
| Pictures: cards per second while scrolling, from the cache | 92 | 621 |
| Pages of text: first screen, nothing cached | 302 ms | 365 ms |
| Pages of text: previews made per second while scrolling | 83 | 87 |
| Pages of text: first screen from the cache | 47 ms | 38 ms |
| Pages of text: cards per second while scrolling, from the cache | 402 | 641 |
| Dense grid (80-pixel cells): first screen from the cache | 167 ms | 51 ms |
| Dense grid: cards per second while scrolling, from the cache | 644 | 3,298 |
| Dense grid: decoded images in memory after five screens | 581 MB | 121 MB |

What did not change: making the preview of a page of text takes as long as before, and so does the first screen of a dense grid with nothing cached (1,063 and 1,093 ms). The list of 5,000 items is recomputed in 3 ms in both versions, so nothing was changed there. The memory of the whole Zotero process varied too much from run to run to conclude anything. An intermediate build encoded WebP on Zotero's main thread and made previews of text 2.4 times slower than 0.3.0 (35 per second); the measurements showed it, and the encoding was moved off that thread. New in 0.4.0, on the same library: the rows of the wall are computed for all 5,000 items in 1 ms, the first screen of the wall comes from the cache in 43 ms, and previews are made ahead at 7 to 14 per second while the computer is idle.

Changed files: `grid.js`, `grid.css`, `model.js`, `thumbnails.js`, `thumbnail-renderer.js`, `prefs.js`, `strings.js`, `bootstrap.js`, `manifest.json`, `scripts/build.py`, both README files, the captures under `docs/images/`, and the tests `tests/model.test.cjs`, `tests/thumbnails.test.cjs`, `tests/grid-options.test.cjs` and `tests/grid-file-drop.test.cjs`. New files: `viewer.js`, `covers.js`, `snapshot.js`, `prefs.xhtml`, `prefs-pane.js`, the logo under `icons/`, `tests/covers.test.cjs`, and the checks that run inside Zotero under `tests/runtime/`.

**Checked.** Everything below was done in Zotero 10.0.11 on macOS, started without a window on throwaway profiles, with made-up files.

- The 209 portable tests pass.
- The 381 checks of `tests/runtime/checks/` pass in French and in English: nine runs in a row in French and eight in English, and once more with the computer deliberately kept busy. The update check passes in both languages: 0.3.0 is installed and used, updated to 0.4.0, then uninstalled (24 checks).
- **Events are made up.** Key, wheel, pointer and drag events are sent to the grid by the checks. No real keyboard, mouse or trackpad was used. The file dialog of **Add a Cover Image…** is not driven: the import behind it is checked with a path.
- **Saved pages and the network.** Two small servers on the test computer write down every connection and every request they receive. The made-up page asks for a style sheet, a script, an image, a frame, a fetch, a beacon and a connection opened in advance. A page that only the plugin opens names the second server, which received nothing in any run. It received nothing either when the plugin drew such pages 300 times in a row, or 300 times while Zotero was indexing another page: each time the plugin refused every request of the page.
- **What Zotero does by itself with a saved page.** Zotero opens a saved page on two occasions of its own: its item pane previews the selected file, and it reads the text of a page just added in a hidden browser, to index it. In these checks, a request for an image that the page names reached the server through them. With the plugin switched off, a script that adds and selects saved pages saw it in 1 round of 40, in each of three runs. In the whole checks, where the plugin is active and Zotero's preview already replaced, it arrived in 2 runs out of 15: the server's log shows the request leaving the hidden browser of the indexing 12 ms after that browser started, while the plugin was drawing nothing. Adding pages over and over on its own did not show it again (300 pages with the plugin switched off, 220 with it on), so what triggers it is not understood. The checks replace both by stand-ins, so that the servers count what the plugin lets out, and `tests/runtime/zotero-alone.js` puts them back. Both openings are Zotero's own code, in which ZotGrid takes no part.
- **Open Library.** In the checks its answers are made up and the look-up is pointed at the counting server: nothing is sent to openlibrary.org. The real service was asked twice by hand, for an ISBN it has and for one it does not.
- **Not tried:** an existing library, a real keyboard, mouse or trackpad, Windows, Linux, and any Zotero other than 10.0.11. The package accepts Zotero 9, which was not tried with this version.

### Version 0.4.2

The GitHub account that publishes the plugin was renamed: the address where the plugin looks for its updates follows. The plugin's code is that of 0.4.1.

### Version 0.4.1

A maintenance version: Zotero 11, the defects found by a review of the whole code, and comments throughout the code. It adds no feature.

**Zotero 11.** The package now installs in Zotero 11: `strict_max_version` is `11.*`, where 0.4.0 said `10.0.*` and was refused. Three things had to change.

- **Library tabs.** Zotero 11 can show the library in several tabs, each with its own list. Each tab now has its own grid, built when the tab loads and removed when Zotero puts the tab to sleep. With 0.4.0 forced into Zotero 11, only the first tab had a grid.
- **Saved pages.** Zotero 11's engine no longer says through `E10SUtils` which kind of process opens a page; the plugin asks `ChromeUtils` there. Without this, no saved page was drawn.
- **Interfaces the engine dropped** (`ownerGlobal`) are no longer used, and the plugin answers Zotero 11's window notifications.

**Defects fixed.**

- **Several grids at once** (two library tabs in Zotero 11, two windows in Zotero 10). Size, titles, grid or list, preview page, preview file and shortcut letter are followed by all of them at once, and a choice made in one grid is no longer written over by another. Open Library is asked at one pace for all of them together.
- **Items without a card.** Delete, the number keys, a drag and the item menu no longer reach an item that is selected in Zotero's list but has no card in the grid: an open child row, or an item hidden for having no preview. Such items are deselected first.
- **Saved pages.** A page no longer uses up its thirty seconds while it waits behind another, so fewer cards read "Preview unavailable" in a collection of many pages. A page that failed is not tried again at every scroll. Closing the window or stopping the plugin while a page is drawn leaves no observer of requests and no hidden page behind. A page is not opened at all when one of the switches that keep it away from the network cannot be read back.
- **Cache on disk.** It is tried again a minute after an error, instead of staying off until Zotero restarts. Previews made ahead no longer stop when the list changes meanwhile.
- **Covers from Open Library.** A cover that cannot be saved pauses the look-ups for ten minutes, instead of being asked for again and again. A cover whose file was deleted is fetched again.
- **Stopping after an error.** Each step of the clean-up is tried on its own: Zotero's list comes back, and no button or menu is left.
- **Settings page.** The boxes of **Under each card** follow what the grid's own menu chooses while the settings are open.
- **Windows.** Paths of the cache and of the covers are built with the separator of the system, and the help texts name Ctrl. Windows itself was not run.
- **Small things.** The tooltip of the grid button follows the shortcut letter, and previews sharpen after the window moves to a screen of another density.

**Known, and left as they are.**

- The choices kept per item (preview page, preview file) and per collection (grid or list) are stored in a setting held under about 3,600 characters: past that, the oldest are dropped without a word.
- With several grids, the settings page counts and empties the cache through the grid in front. The files are removed for all, but the other grids keep the images they hold in memory until their list is read again.
- Covers downloaded from Open Library are not counted in the cache limit and never pruned; **Empty the Cache** removes them.
- On a very large library, each change of the list is still worked out again in full.

**Checked.** Everything below was done in Zotero 10.0.11 and in Zotero 11.0 on macOS, started without a window on throwaway profiles, with made-up files, in French and in English.

- The 239 portable tests pass; 30 of them are new and each was seen failing before its fix.
- The checks of `tests/runtime/checks/` pass in both versions and both languages: 392 in Zotero 10 and 408 in Zotero 11, where a file more is about library tabs. They now cover two library tabs, a tab put to sleep and woken, the plugin stopped while a saved page is being drawn, and the settings closed and a choice made afterwards.
- The update check passes: 0.4.0 is installed, then 0.4.1 over it, and settings, choices and previews are kept.
- **A defect of Zotero 11 itself.** A library tab shown again in the very instant it is put to sleep makes Zotero 11 log `this.tree is undefined` and leaves the tab loading for ever, with or without the plugin. A person cannot do that by hand; the checks wait a moment between the two.
- **Not tried:** Zotero 9, which the package still accepts; Windows and Linux; a real keyboard, mouse or trackpad; an existing library; several real screens.

## Build and test

The complete plugin source is at the repository root. Build with Python 3 using only its standard library:

```sh
python3 scripts/build.py
```

The script writes the reproducible XPI, `updates.json` (the file Zotero reads to learn of a new version) and `SHA256SUMS.txt` to `dist/`. This generated directory is ignored by Git; installers and checksums are distributed as GitHub Release assets. It packages only the runtime files and license, with fixed ZIP timestamps and permissions. From `dist/`, run `shasum -a 256 -c SHA256SUMS.txt` on macOS to check the package.

Run the dependency-free tests with Node:

```sh
node --test tests/*.test.cjs
```

Tests cover large-library layout bounds, selection, attachment grouping, window reopening, scroll coalescing, zoom anchoring, reuse of 2,000 image elements, decoded-image lock limits and release, reduced motion, native item dragging, incoming file drops and native import delegation, colored-tag shortcuts, Delete-key handling and selection continuity, QuickLook shortcut forwarding, EPUB cover extraction, shared attachment jobs, source-file invalidation, the 2,000-file disk limit, cache recovery, independent cache reads during a stalled PDF render, renderer concurrency and per-worker failure isolation, range reads and cancellation, viewport priority, rapid scrolling, hidden-renderer scheduling, the French and English texts, the sort control, the preview page and its cache key, the labels of cards without a preview, the cache limit, the rows of the wall of images, what is written under a card, typing a title, rectangle selection, the stored views and preview files and their size bound, ISBN validation, the store of online covers and its pacing, the two sizes of preview, previews made ahead, and the look-up of an item's file in memory.

The current build includes 239 passing portable tests. Those added in 0.4.0 cover the rows of the wall (full rows, last row, a library of 100,000 items, the row at a given height), moving with the arrow keys in the grid and in the wall, the cards touched by a rectangle, caption lines and row heights, type-ahead with accents and repeated letters, the stored choices and their size bound, valid and invalid ISBNs, the cover store (one request at a time, pacing, remembered misses, pause after a failure, nothing sent while the setting is off), the small and large previews and their cache keys, their encoding off the main thread, previews made ahead and their stop at the first key, the order of an item's files read from memory, and the wait for a save in progress without asking the database. Those added in 0.3.0 cover the choice of language and its plural rules, the matching French and English texts, the sort menu, sorting through Zotero's own list on a profile with and without stored column settings, fixed-order views, the page menu and prompt, the stored pages and the page in the cache key, pages beyond the end of a file, the reason recorded for each kind of missing preview, the text of a note card, and the bounds and live change of the cache limit. Those added in 0.2.0 cover the caption-free layout, zoom steps for pinch and modifier scrolling, pointer anchoring across column changes and back, the size limits, the titles toggle and its saved preference, card captions and tooltips, the 800-pixel preview size and cache key, and queueing for dense grids. Compatibility tests cover plural collection contexts, idle refresh detection, collection changes during deletion and file imports, native drag cancellation, and tag permissions. File-drop tests cover native row targeting, import modifiers, rejected and internal drags, changed contexts, error handling, and listener cleanup. Earlier actual Zotero checks exercise card drag events through the native tag panel, multiple selection, Command-drop removal, numbered colored-tag toggling, range-selection anchoring, and the read-only shortcut guard.

Version 0.4.0 adds checks that run inside a real Zotero, under `tests/runtime/`. They need Zotero installed (found in `/Applications` on macOS, or named with `--zotero`) and only the Python standard library:

```sh
python3 tests/runtime/run.py                   # every check, in the system's language
python3 tests/runtime/run.py --locale en-US    # in English; --locale fr for French
python3 tests/runtime/run.py 03 07             # the checks whose file name starts so
python3 tests/runtime/run.py --from old.xpi    # update from an earlier package, then uninstall
python3 tests/runtime/run.py --bench 5000      # measurements on a made-up library
python3 tests/runtime/run.py --captures docs/images   # the pictures of this README
python3 tests/runtime/run.py --script tests/runtime/zotero-alone.js   # what Zotero does by itself
```

Each run builds the package, starts Zotero without a window on a profile and a data folder made for the occasion in a temporary folder, installs the package there, evaluates the files of `tests/runtime/checks/` through Zotero's debugging port, and closes Zotero. No existing library is read or changed. The files are made up by `fixtures.py`, and the profile is kept off the network; two small servers on this computer count what saved pages and the cover look-up would have asked for. The current build passes 381 checks in 11 files in each language, and 24 in the update check. In these checks, Zotero's own preview of the selected file and its own reading of a saved page's text are replaced by stand-ins (see Version 0.4.0); when a check fails, the runner prints what the two servers received, with the time of each line and what Zotero and the plugin were opening at that moment.


`tests/file-drop-runtime-result.json` records the packaged 0.1.10 checks inside Zotero 10.0.4: imports into an empty collection, matching stored bytes and preserved sources, new cards appearing, attachments dropped onto parent cards, Command-move, Command-Option-link, and rejection of unsupported targets and read-only libraries. `tests/runtime-file-drop.js` dispatches synthetic native-file drag events in a guarded disposable profile; it does not automate a Finder gesture. Multiple-file imports were not runtime-tested because Gecko's constructed transfer rejected a second native file. The read-only warning display was stubbed while the native permission check remained active.

`tests/preview-performance-runtime-result.json` records the packaged 0.1.7 checks against 0.1.6 inside headless Zotero 10.0.4 on macOS. Generating 96 distinct tiny synthetic PDFs took **326.5 ms**, versus **5,450.2 ms** before. After traversing 220 attachments, returning to the top immediately displayed decoded cached images with **zero plugin PNG reads or PDF renders**. Cached previews also resolved while a new PDF render was deliberately stalled. These are synthetic timing measurements, not a promise for complex scans or vector-heavy files; verification used the actual DOM and PDF.js renderer, without screenshot-based visual review.

Those earlier engine counters did not measure browser image loads or decoded-surface eviction. The 0.1.9 regression probe, `tests/runtime-preview-rich.js`, also counts image element creation, image load events, and explicit decode calls, and applies memory pressure after traversing 480 image/vector PDFs. It separately benchmarks one versus three renderers and source reads for a large multipage PDF. The fixtures can be regenerated with `tests/make-preview-runtime-fixtures.py`; all integration probes require an isolated synthetic-only profile and must not be run against a personal library.

`tests/preview-rich-runtime-result.json` records the packaged 0.1.9 result: the same image element and identical canvas pixels after scroll-back and memory pressure, with zero new image loads, decode events, or PDF renders. All 480 retained image locks were released on shutdown. Rendering 96 image/vector PDFs took **2.004 s with three renderers versus 2.358 s with one**; 0.1.8 took 2.394 s. A 76.98 MB PDF needed only **6.33 MB of source reads**, taking 19 ms versus 53 ms previously. These are single-machine synthetic measurements. The 480-image working set fits within the decoded-pixel budget; the test does not imply that all 2,000 maximum-size images remain pinned simultaneously.

`tests/zotero10-runtime-result.json` records the 0.1.6 checks inside Zotero 10.0.4: multiple selected collections and libraries, native tagging and Undo/Redo, Delete and Trash Undo, PDF and EPUB previews, cache reuse, zoom continuity, lifecycle cleanup, and a cold restart. The separate QuickLook test copy was limited to Zotero 9, so its integration was not enabled in the Zotero 10 profile; shortcut forwarding remains covered by portable tests.

`tests/runtime-zotero10-*.js` contain integration checks for the guarded disposable development harness and its synthetic fixtures. They are not standalone tests and must not be run against a personal library.

`tests/delete-runtime-result.json` records the 0.1.5 Delete-key checks in a disposable Zotero profile: native confirmation and cancellation, multiple selection, library Trash, collection removal versus Command-Delete, repeat protection, and read-only handling.

`tests/runtime-results.json` preserves the preceding releases' actual Zotero verification using a disposable profile and synthetic files. Checks included a decoded **360 × 466** first-page PNG, native selection, collection filtering, search and empty states, view switching, disable/enable cleanup, main-window reopening, and a cold application restart. Runtime checks inspected live DOM and application state; no screenshot-based visual review was completed. A real library containing 100,000 PDFs was not loaded; large-library bounds were checked by the portable model tests.

## Publish a release

1. Set the intended version in `manifest.json`, update the README, and run the tests and build above. The build writes `ZotGrid-<version>.xpi`, `updates.json` and `SHA256SUMS.txt` to `dist/`.
2. Verify the installer in a disposable Zotero profile: `python3 tests/runtime/run.py` in French and in English, and `--from` the package of the previous release.
3. Commit and push the source, then create a Git tag matching the manifest version (for example, `v0.4.0`) on that exact commit.
4. Create a GitHub Release for the tag, add release notes, and attach the generated XPI, `updates.json` and `SHA256SUMS.txt`. Verify the assets before publishing. Zotero reads `updates.json` from the latest release, at the address the manifest names: a release without that file would stop the updates.

The tag preserves the release source; its assets provide the installable package. Keep generated files out of commits.

## Development references

- [Zotero plugin development](https://www.zotero.org/support/dev/client_coding/plugin_development)
- [Zotero 10 plugin migration](https://www.zotero.org/support/dev/zotero_10_for_developers)
- [Zotero plugin lifecycle and reader hooks](https://www.zotero.org/support/dev/zotero_7_for_developers)
- [Zotero source](https://github.com/zotero/zotero)
- [Zotero reader source](https://github.com/zotero/reader)
- [EPUB 3.3 specification](https://www.w3.org/TR/epub-33/)

License: **AGPL-3.0-or-later**. See [LICENSE](LICENSE). This fork is a modified version of [gchapron/ZoteroThumbLibrary](https://github.com/gchapron/ZoteroThumbLibrary) and is distributed under the same license, with its complete source in this repository.
