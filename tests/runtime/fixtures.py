# SPDX-License-Identifier: AGPL-3.0-or-later
"""Made-up files for the runtime checks: PDFs (several pages, encrypted, damaged, empty),
EPUBs with and without a cover, PNG images, a saved web page, an Office file.

Nothing here is real content, and only the Python standard library is used.
`make(folder)` writes the files of the checks; `make_bench(folder, pdfs, images)` writes
larger, more lifelike files for the measurements: pages of text and photograph-like images.
"""
import hashlib, os, random, struct, zipfile, zlib

# The 32 bytes with which the PDF format pads a password before hashing it.
PAD = bytes([0x28, 0xBF, 0x4E, 0x5E, 0x4E, 0x75, 0x8A, 0x41, 0x64, 0x00, 0x4E, 0x56, 0xFF, 0xFA, 0x01, 0x08,
             0x2E, 0x2E, 0x00, 0xB6, 0xD0, 0x68, 0x3E, 0x80, 0x2F, 0x0C, 0xA9, 0xFE, 0x64, 0x53, 0x69, 0x7A])
# The colours of the made-up pages: red, green and blue, each from 0 to 1.
PALETTE = [(0.82, 0.30, 0.25), (0.20, 0.50, 0.75), (0.25, 0.62, 0.40), (0.85, 0.65, 0.20), (0.55, 0.35, 0.70),
           (0.20, 0.60, 0.62), (0.75, 0.40, 0.55)]
# The vocabulary of the made-up texts.
WORDS = ("river meander atlas plate survey field margin quiet glass water delta harbour ledger archive index "
         "figure table method sample result estimate valley ridge season record letter volume chapter note "
         "source report measure station bridge channel current basin shore island map legend scale").split()


# The RC4 cipher, which the oldest protected PDFs use and the standard library
# lacks. Encrypting and decrypting are the same operation.
def rc4(key, data):
    box = list(range(256))
    j = 0
    for i in range(256):
        j = (j + box[i] + key[i % len(key)]) & 255
        box[i], box[j] = box[j], box[i]
    out = bytearray()
    i = j = 0
    for byte in data:
        i = (i + 1) & 255
        j = (j + box[i]) & 255
        box[i], box[j] = box[j], box[i]
        out.append(byte ^ box[(box[i] + box[j]) & 255])
    return bytes(out)


# Write a PDF 1.4 file by hand: the catalog, the page tree, two fonts, then for
# each page its object and its content stream, the table of offsets and the
# trailer. With a password, the streams are encrypted in the oldest way the
# format knows (RC4 with a 40-bit key), and the file opens only with that
# password: this is the "protected" file of the checks.
def write_pdf(path, streams, box=(420, 560), password=None):
    """One page per content stream, drawn with Helvetica (/F1 bold, /F2 regular)."""
    # The ID of the file takes part in the key. It comes from the file's name, so
    # that the same name always gives the same bytes.
    file_id = hashlib.md5(os.path.basename(path).encode()).digest()
    key = encrypt = None
    if password is not None:
        user = (password.encode() + PAD)[:32]
        owner = rc4(hashlib.md5(user).digest()[:5], user)  # the owner password is the user password
        permissions = -4
        key = hashlib.md5(user + owner + struct.pack("<i", permissions) + file_id).digest()[:5]
        encrypt = (owner, rc4(key, PAD), permissions)

    # Each object is encrypted with a key of its own, made from the key of the
    # file and from the number of the object.
    def cipher(number, data):
        if key is None:
            return data
        return rc4(hashlib.md5(key + struct.pack("<I", number)[:3] + b"\x00\x00").digest()[:10], data)

    # The objects by number: 1 the catalog, 2 the page tree, 3 and 4 the fonts,
    # then two for each page (the page, its content), then the encryption if any.
    objects = {}
    count = len(streams)
    kids = " ".join(f"{5 + i * 2} 0 R" for i in range(count))
    objects[1] = b"<< /Type /Catalog /Pages 2 0 R >>"
    objects[2] = f"<< /Type /Pages /Kids [{kids}] /Count {count} >>".encode()
    objects[3] = b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>"
    objects[4] = b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"
    for i, stream in enumerate(streams):
        page, content = 5 + i * 2, 6 + i * 2
        stream = cipher(content, stream.encode("latin-1"))
        objects[page] = (f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {box[0]} {box[1]}] "
                         f"/Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents {content} 0 R >>").encode()
        objects[content] = b"<< /Length %d >>\nstream\n" % len(stream) + stream + b"\nendstream"
    last = max(objects)
    if encrypt:
        last += 1
        owner, user_entry, permissions = encrypt
        objects[last] = (b"<< /Filter /Standard /V 1 /R 2 /O <" + owner.hex().encode() + b"> /U <"
                         + user_entry.hex().encode() + b"> /P " + str(permissions).encode() + b" >>")
    # The file itself: a header, each object with its offset noted, the table of
    # those offsets, and the trailer that says where the table starts.
    body = bytearray(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
    offsets = {}
    for number in sorted(objects):
        offsets[number] = len(body)
        body += b"%d 0 obj\n" % number + objects[number] + b"\nendobj\n"
    xref = len(body)
    body += b"xref\n0 %d\n0000000000 65535 f \n" % (last + 1)
    for number in range(1, last + 1):
        body += b"%010d 00000 n \n" % offsets[number]
    trailer = b"<< /Size %d /Root 1 0 R /ID [<%s> <%s>]" % (last + 1, file_id.hex().encode(), file_id.hex().encode())
    if encrypt:
        trailer += b" /Encrypt %d 0 R" % last
    body += b"trailer\n" + trailer + b" >>\nstartxref\n%d\n%%%%EOF\n" % xref
    with open(path, "wb") as handle:
        handle.write(body)


def plate_pdf(path, pages, password=None):
    """pages: (title, (r, g, b)). A coloured page with a big page number, easy to tell apart."""
    count = len(pages)
    streams = [(f"{r} {g} {b} rg 0 0 420 560 re f\n1 1 1 rg 30 300 360 200 re f\n"
                f"0.1 0.1 0.1 rg BT /F1 150 Tf 150 345 Td ({i + 1}) Tj ET\n"
                f"BT /F1 22 Tf 30 250 Td ({title}) Tj ET\n"
                f"BT /F1 16 Tf 30 60 Td (Synthetic page {i + 1} of {count}) Tj ET\n")
               for i, (title, (r, g, b)) in enumerate(pages)]
    write_pdf(path, streams, password=password)


def text_pdf(path, seed, pages=3, box=(595, 842)):
    """Pages of running text under a title, like an article: what most libraries hold."""
    rng = random.Random(seed)
    streams = []
    for page in range(pages):
        lines = [f"BT /F1 17 Tf 56 780 Td (A made-up article, number {seed}) Tj ET"] if page == 0 else []
        y = 745 if page == 0 else 790
        while y > 60:
            text = " ".join(rng.choice(WORDS) for _ in range(rng.randint(11, 15)))
            lines.append(f"BT /F2 10 Tf 56 {y} Td ({text}) Tj ET")
            y -= 14 if rng.random() > 0.08 else 26
        lines.append(f"BT /F2 9 Tf 290 34 Td ({page + 1}) Tj ET")
        streams.append("0.1 0.1 0.1 rg\n" + "\n".join(lines) + "\n")
    write_pdf(path, streams, box=box)


# The bytes of a PNG file: 8 bits per channel, red-green-blue, not interlaced.
# rows holds, for each line, a filter byte (0: none) followed by its pixels.
def png_bytes(width, height, rows):
    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(bytes(rows), 6)) + chunk(b"IEND", b""))


def band_png(path, width, height, colours):
    """Diagonal bands of the given colours."""
    rows = bytearray()
    for y in range(height):
        rows.append(0)
        for x in range(width):
            rows += bytes(colours[((x + y) // 40) % len(colours)])
    data = png_bytes(width, height, rows)
    with open(path, "wb") as handle:
        handle.write(data)
    return data


def photo_png(path, width, height, seed):
    """A photograph-like image: a gradient, coarse patches and fine grain, so that it
    compresses about as badly as a real picture does."""
    rng = random.Random(seed)
    base = [rng.randint(40, 215) for _ in range(3)]
    slope = [rng.randint(-70, 70) for _ in range(3)]
    block = 6
    rows = bytearray()
    patches = None
    for y in range(height):
        if y % block == 0:
            coarse = rng.randbytes(width // block + 1)
            patches = b"".join(bytes([value // 4]) * 3 * block for value in coarse)[:width * 3]
        shade = [max(0, min(176, base[c] + slope[c] * y // height)) for c in range(3)]
        gradient = bytes(shade) * width
        grain = rng.randbytes(width * 3)
        rows.append(0)
        rows += bytes(g + p + (n & 15) for g, p, n in zip(gradient, patches, grain))
    data = png_bytes(width, height, rows)
    with open(path, "wb") as handle:
        handle.write(data)
    return data


# A minimal EPUB 3 with one page of text. When cover (the bytes of a PNG) is
# given, the cover is declared in both ways readers look for: the property of
# the manifest, and the older "meta" element.
def epub(path, cover=None):
    with zipfile.ZipFile(path, "w") as archive:
        archive.writestr(zipfile.ZipInfo("mimetype"), "application/epub+zip")
        archive.writestr("META-INF/container.xml", """<?xml version="1.0"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
<rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>""")
        items = '<item id="text" href="text.xhtml" media-type="application/xhtml+xml"/>'
        meta = ""
        if cover:
            items += '<item id="cover-image" href="cover.png" media-type="image/png" properties="cover-image"/>'
            meta = '<meta name="cover" content="cover-image"/>'
            archive.writestr("OEBPS/cover.png", cover)
        archive.writestr("OEBPS/content.opf", f"""<?xml version="1.0"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">synthetic</dc:identifier>
<dc:title>Synthetic book</dc:title><dc:language>en</dc:language>{meta}</metadata>
<manifest>{items}</manifest><spine><itemref idref="text"/></spine></package>""")
        archive.writestr("OEBPS/text.xhtml", "<html xmlns='http://www.w3.org/1999/xhtml'><body><p>Synthetic.</p></body></html>")


# A saved web page that tries everything a page can to run a script and to reach
# the network: scripts in the page and from a server, a style sheet, images, a
# frame, fetch, a preconnection. %(there)s receives the address of the counting
# server. Drawn as it must be, it shows "static text" on light blue, and the
# server hears nothing.
PAGE = """<!DOCTYPE html><html><head><meta charset="utf-8"><title>Synthetic web page</title>
<link rel="preconnect" href="%(there)s/"><link rel="stylesheet" href="%(there)s/style.css">
<script src="%(there)s/script.js"></script>
<script>document.title = "SCRIPT RAN"; window.scriptRan = true; document.documentElement.setAttribute("data-script", "ran");
document.body && (document.body.style.background = "#ff0000"); fetch("%(there)s/fetch"); new Image().src = "%(there)s/beacon.gif";</script></head>
<body style="margin:0;background:#cfe8ff;font:28px sans-serif"><h1 style="margin:40px">Synthetic snapshot</h1>
<p id="marker" style="margin:40px">static text</p><img src="%(there)s/pixel.png" alt="">
<iframe src="%(there)s/frame.html" width="200" height="60"></iframe>
<img src="https://example.invalid/tracker.gif" alt="">
<script>document.getElementById("marker").textContent = "SCRIPT RAN"; document.body.style.background = "#ff0000";</script>
<noscript><p style="margin:40px">no script here</p></noscript></body></html>"""
# A page that asks to be replaced at once by an address on the counting server.
LEAVING = """<!DOCTYPE html><html><head><meta charset="utf-8"><title>Leaving page</title>
<meta http-equiv="refresh" content="0; url=%(there)s/refresh"></head>
<body style="margin:0;background:#ffe9c9;font:28px sans-serif"><h1 style="margin:40px">A page that tries to leave</h1></body></html>"""


def make(folder, port=9, apart=9):
    """The files of the checks, by name. The saved pages point at a web server on this
    computer, at the port given, that counts what reaches it."""
    os.makedirs(folder, exist_ok=True)
    at = lambda name: os.path.join(folder, name)
    plate_pdf(at("atlas.pdf"), [(f"Atlas plate {i + 1}", PALETTE[i % 7]) for i in range(5)])
    plate_pdf(at("report.pdf"), [(f"Field report {i + 1}", PALETTE[(i + 2) % 7]) for i in range(12)])
    plate_pdf(at("single.pdf"), [("One page only", PALETTE[4])])
    plate_pdf(at("locked.pdf"), [("Locked", PALETTE[0])], password="synthetic-secret")
    text_pdf(at("article.pdf"), 7)
    # Files the plugin must refuse without harm: not a PDF, empty, too large.
    with open(at("damaged.pdf"), "wb") as handle:
        handle.write(b"This is not a PDF at all. " * 40)
    open(at("empty.pdf"), "wb").close()
    with open(at("huge.pdf"), "wb") as handle:
        handle.truncate(256 * 1024 * 1024 + 4096)  # sparse: over the 256 MiB limit, no disk used
    cover = band_png(at("cover.png"), 300, 440, [(40, 90, 150), (230, 200, 90), (245, 245, 240)])
    band_png(at("photo.png"), 640, 420, [(200, 80, 60), (60, 140, 110), (250, 240, 220), (40, 60, 110)])
    band_png(at("tall.png"), 300, 700, [(120, 60, 150), (240, 180, 80)])
    band_png(at("wide.png"), 900, 300, [(30, 110, 120), (240, 230, 200), (200, 90, 50)])
    band_png(at("jacket.png"), 360, 540, [(150, 40, 60), (245, 235, 215)])
    epub(at("book.epub"), cover)
    epub(at("plain.epub"))
    # Saved pages whose scripts must never run, and whose every way of reaching the network
    # (image, style sheet, frame, script, fetch, preconnect, redirection) must stay unused.
    there = "http://127.0.0.1:%d" % port
    with open(at("page.html"), "w", encoding="utf-8") as handle:
        handle.write(PAGE % {"there": there})
    with open(at("redirect.html"), "w", encoding="utf-8") as handle:
        handle.write(LEAVING % {"there": there})
    # The same two pages, pointing at a second server. They are never given to Zotero: only
    # the plugin opens them, so whatever that server receives was let out by the plugin.
    for name, page in (("apart.html", PAGE), ("apart-leaving.html", LEAVING)):
        with open(at(name), "w", encoding="utf-8") as handle:
            handle.write(page % {"there": "http://127.0.0.1:%d" % apart})
    # Kinds of files that have no preview.
    with zipfile.ZipFile(at("minutes.docx"), "w") as archive:
        archive.writestr("word/document.xml", "<w:document/>")
    with open(at("data.csv"), "w") as handle:
        handle.write("a,b\n1,2\n")
    return {name: at(name) for name in sorted(os.listdir(folder))}


def cover_pdf(path, lines, author, colour, band):
    """A made-up book cover: a coloured page, a band, a title and an author."""
    (r, g, b), (br, bg, bb) = colour, band
    title = "".join(f"BT /F1 32 Tf 34 {420 - 40 * i} Td ({line}) Tj ET\n" for i, line in enumerate(lines))
    stream = (f"{r} {g} {b} rg 0 0 420 600 re f\n{br} {bg} {bb} rg 0 470 420 44 re f\n"
              f"{br} {bg} {bb} rg 34 120 60 6 re f\n1 1 1 rg\n{title}"
              f"BT /F2 18 Tf 34 84 Td ({author}) Tj ET\n")
    write_pdf(path, [stream], box=(420, 600))


def scene_png(path, width, height, seed):
    """A made-up landscape: a sky, a sun and three ridges, one behind the other."""
    import math
    rng = random.Random(seed)
    sky_top = [rng.randint(60, 150), rng.randint(110, 190), rng.randint(170, 235)]
    sky_low = [rng.randint(225, 250), rng.randint(190, 225), rng.randint(150, 200)]
    hue = [rng.randint(40, 90), rng.randint(70, 120), rng.randint(80, 130)]
    sun = (rng.uniform(0.2, 0.8) * width, rng.uniform(0.18, 0.4) * height, min(width, height) * rng.uniform(0.06, 0.1))
    ridges = []
    for layer in range(3):
        base = height * (0.5 + 0.15 * layer)
        waves = [(height * rng.uniform(0.03, 0.09), rng.uniform(1.5, 4.5) * math.pi / width, rng.uniform(0, 6.28)) for _ in range(3)]
        edge = [base + sum(a * math.sin(x * f + ph) for a, f, ph in waves) for x in range(width)]
        shade = 1.25 - 0.3 * layer
        ridges.append((edge, bytes(max(0, min(255, int(c * shade))) for c in hue)))
    rows = bytearray()
    for y in range(height):
        t = y / height
        sky = bytes(int(sky_top[c] + (sky_low[c] - sky_top[c]) * t) for c in range(3))
        rows.append(0)
        for x in range(width):
            pixel = sky
            if (x - sun[0]) ** 2 + (y - sun[1]) ** 2 < sun[2] ** 2:
                pixel = b"\xfb\xee\xc8"
            for edge, colour in ridges:
                if y > edge[x]:
                    pixel = colour
            rows += pixel
    data = png_bytes(width, height, rows)
    with open(path, "wb") as handle:
        handle.write(data)
    return data


def make_gallery(folder):
    """Made-up covers, landscapes and articles for the pictures of the README."""
    os.makedirs(folder, exist_ok=True)
    at = lambda name: os.path.join(folder, name)
    covers = [(["Atlas of", "Quiet Rivers"], "I. Lindqvist", (0.16, 0.36, 0.52), (0.93, 0.74, 0.35)),
              (["The Ledger", "of Seasons"], "C. Moreau", (0.55, 0.20, 0.22), (0.95, 0.88, 0.78)),
              (["Field Notes", "on Glass"], "H. Tanaka", (0.18, 0.42, 0.36), (0.90, 0.82, 0.55)),
              (["Harbours", "and Basins"], "A. Singh", (0.25, 0.24, 0.45), (0.85, 0.55, 0.40)),
              (["A Short Index", "of Ridges"], "M. Alvarez", (0.80, 0.52, 0.18), (0.24, 0.22, 0.30)),
              (["Margins"], "N. Okafor", (0.20, 0.22, 0.26), (0.75, 0.30, 0.30))]
    names = []
    for index, (lines, author, colour, band) in enumerate(covers):
        cover_pdf(at(f"cover-{index}.pdf"), lines, author, colour, band)
        names.append(f"cover-{index}.pdf")
    shapes = [(720, 480), (480, 720), (640, 640), (900, 420), (540, 720), (800, 600), (600, 800), (760, 500)]
    for index, (width, height) in enumerate(shapes):
        scene_png(at(f"scene-{index}.png"), width, height, 40 + index)
        names.append(f"scene-{index}.png")
    for index in range(3):
        text_pdf(at(f"paper-{index}.pdf"), 300 + index, pages=4)
        names.append(f"paper-{index}.pdf")
    plate_pdf(at("plates.pdf"), [(f"Plate {i + 1}", PALETTE[(i + 1) % 7]) for i in range(6)])
    names.append("plates.pdf")
    # A saved web page that needs nothing from outside.
    paragraphs = "".join(f"<p>{' '.join(random.Random(70 + i).choice(WORDS) for _ in range(46))}.</p>" for i in range(5))
    with open(at("saved.html"), "w", encoding="utf-8") as handle:
        handle.write('<!doctype html><html><head><meta charset="utf-8"><title>A made-up page</title><style>'
                     'body{margin:0;font:22px/1.5 Georgia,serif;color:#222;background:#fbf8f1}'
                     'header{background:#274c5e;color:#fff;padding:46px 60px;font:bold 44px Helvetica,Arial,sans-serif}'
                     'main{padding:30px 60px}h2{font:bold 30px Helvetica,Arial,sans-serif;color:#b5503c}'
                     '</style></head><body><header>The Made-up Gazette</header><main>'
                     f'<h2>Notes from a river that does not exist</h2>{paragraphs}</main></body></html>')
    names.append("saved.html")
    return {name: at(name) for name in names}


def make_bench(folder, pdfs=40, images=12):
    """Lifelike files for the measurements: pages of text and photograph-like images."""
    os.makedirs(folder, exist_ok=True)
    names = []
    for index in range(pdfs):
        name = f"article-{index:03d}.pdf"
        text_pdf(os.path.join(folder, name), 1000 + index, pages=2 + index % 4)
        names.append(name)
    shapes = [(900, 1200), (1200, 900), (800, 1200), (1000, 1000)]
    for index in range(images):
        name = f"picture-{index:03d}.png"
        width, height = shapes[index % len(shapes)]
        photo_png(os.path.join(folder, name), width, height, 2000 + index)
        names.append(name)
    return {name: os.path.join(folder, name) for name in names}


# Run by itself: writes the files of the checks into the folder given, and
# prints their names.
if __name__ == "__main__":
    import sys
    print(sorted(make(sys.argv[1])))
