#!/usr/bin/env python3
# SPDX-License-Identifier: AGPL-3.0-or-later
"""Run the checks of tests/runtime/checks inside a real Zotero.

Zotero is started without a window, on a profile and a data folder made for the occasion in
a temporary folder: no existing library is read or changed, and no request leaves the
computer. The built plugin is installed there, each check file is evaluated in Zotero
through its debugging port, and Zotero is then closed.

    python3 tests/runtime/run.py                    # every check
    python3 tests/runtime/run.py 03 07              # those whose file name starts so
    python3 tests/runtime/run.py --locale en-US --keep
    python3 tests/runtime/run.py --script try.js    # a script of your own, after the install
    python3 tests/runtime/run.py --captures docs/images   # the pictures of the README
    python3 tests/runtime/run.py --bench 5000       # measurements on a made-up library
    python3 tests/runtime/run.py --from old.xpi     # update from an earlier package, then uninstall
    python3 tests/runtime/run.py --script tests/runtime/zotero-alone.js   # what Zotero logs by itself

Every file used is made up by fixtures.py. Only the Python standard library is needed.
"""
import argparse, glob, http.server, json, os, platform, shutil, socket, subprocess, sys, tempfile, threading, time, uuid

# The folder of this file, and the root of the project two levels above.
HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
# fixtures.py sits next to this file, which may be run from any folder.
sys.path.insert(0, HERE)
import fixtures  # noqa: E402

# The settings of the throwaway profile, written into its user.js: where the data
# folder is, no first-run windows, no synchronisation, no word-processor plugins,
# the debugging port open without a prompt, and no way out to the network.
# %(data)s receives the path of the data folder, as a JSON string.
PREFS = """
user_pref("extensions.zotero.dataDir", %(data)s);
user_pref("extensions.zotero.useDataDir", true);
user_pref("extensions.zotero.firstRun2", false);
user_pref("extensions.zotero.firstRunGuidance", false);
user_pref("extensions.zotero.httpServer.enabled", false);
user_pref("extensions.zotero.automaticScraperUpdates", false);
user_pref("extensions.zotero.sync.autoSync", false);
user_pref("extensions.zotero.streaming.enabled", false);
user_pref("extensions.zotero.retractions.enabled", false);
user_pref("extensions.zotero.showPostUpgradeBanner", false);
user_pref("extensions.zotero.sync.reminder.setUp.enabled", false);
user_pref("extensions.zotero.sync.reminder.autoSync.enabled", false);
user_pref("extensions.zoteroMacWordIntegration.skipInstallation", true);
user_pref("extensions.zoteroOpenOfficeIntegration.skipInstallation", true);
user_pref("devtools.debugger.remote-enabled", true);
user_pref("devtools.debugger.prompt-connection", false);
user_pref("devtools.chrome.enabled", true);
user_pref("app.update.enabled", false);
user_pref("browser.shell.checkDefaultBrowser", false);
// As on a 2x display, where previews need twice the pixels.
user_pref("layout.css.devPixelsPerPx", "2.0");
// No request leaves the computer: everything goes to a port where nobody answers, Zotero may
// not go around it for its own requests, and it does not look for updates.
user_pref("network.proxy.failover_direct", false);
user_pref("extensions.update.enabled", false);
user_pref("extensions.update.autoUpdateDefault", false);
user_pref("network.proxy.type", 1);
user_pref("network.proxy.http", "127.0.0.1");
user_pref("network.proxy.http_port", 9);
user_pref("network.proxy.ssl", "127.0.0.1");
user_pref("network.proxy.ssl_port", 9);
user_pref("network.proxy.no_proxies_on", "");
// Zotero's item pane previews the files of the selected item by itself, saved web pages
// included, and that preview can reach the counting server (seen with the plugin switched
// off). This setting closes the preview of an item's files; lib.js replaces the one of a
// selected file. What the server receives can then only come from the plugin.
user_pref("extensions.zotero.showAttachmentPreview", false);
"""

# The JavaScript wrapped around every script sent to Zotero. It hands the script
# its constants (paths, ports, the identity of the plugin), waits for Zotero and
# for its main window, refuses to run anywhere but in the test profile, and writes
# what the script returns, or the error it throws, as JSON into the file named by
# %(out)s. The result goes through a file because the debugging protocol answers
# with the promise itself, not with the value it resolves to. The script is pasted
# at %(body)s, inside an async function: hence its "await" and its "return" at
# the top level.
ENVELOPE = """(async () => {
  let payload;
  try {
    const { Zotero } = ChromeUtils.importESModule("chrome://zotero/content/zotero.mjs");
    const ROOT = %(root)s, XPI = %(xpi)s, VERSION = %(version)s, PLUGIN_ID = %(id)s, PLUGIN_NAME = %(name)s,
      CAPTURES = %(captures)s, FILES = %(files)s, BENCH = %(bench)s, REPO = %(repo)s,
      SERVER = %(server)s, HITS = %(hits)s, PREVIOUS = %(previous)s, GALLERY = %(gallery)s,
      APART = %(apart)s, APART_HITS = %(apart_hits)s;
    await Zotero.initializationPromise;
    // Never anywhere but in the profile made for these checks.
    if (!Zotero.DataDirectory.dir.startsWith(ROOT) || !PathUtils.profileDir.startsWith(ROOT)) throw new Error("not the test profile");
    for (let i = 0; i < 300 && !Zotero.getMainWindow()?.ZoteroPane; i++) await new Promise(resolve => setTimeout(resolve, 100));
    const win = Zotero.getMainWindow();
    let value = await (async () => {
%(body)s
    })();
    payload = { ok: true, value: value === undefined ? null : value };
  }
  catch (error) {
    payload = { ok: false, error: String(error), stack: String(error && error.stack || "") };
  }
  await IOUtils.writeUTF8(%(out)s, JSON.stringify(payload));
})();"""


class Debugger:
    """The few messages of Firefox's remote debugging protocol that are needed."""

    # Connect to the port Zotero listens on; the server speaks first.
    def __init__(self, port, timeout):
        self.socket = socket.create_connection(("127.0.0.1", port), timeout=timeout)
        self.buffer = b""
        self.receive()  # greeting

    # A packet is its length in bytes, a colon, then JSON.
    def send(self, packet):
        data = json.dumps(packet).encode()
        self.socket.sendall(str(len(data)).encode() + b":" + data)

    # Read one whole packet, and keep what came after it for the next call.
    def receive(self):
        while b":" not in self.buffer:
            self.buffer += self.read()
        head, rest = self.buffer.split(b":", 1)
        size = int(head)
        while len(rest) < size:
            rest += self.read()
        self.buffer = rest[size:]
        return json.loads(rest[:size])

    # One piece from the socket; an empty piece means the other end has closed.
    def read(self):
        piece = self.socket.recv(65536)
        if not piece:
            raise EOFError("Zotero closed the connection")
        return piece

    # Send a packet and skip the answers until wanted(answer) is true: the server
    # also sends events nobody asked for.
    def ask(self, packet, wanted):
        self.send(packet)
        while True:
            answer = self.receive()
            if wanted(answer):
                return answer

    # Evaluate code in Zotero's main process, with every privilege: find the
    # process, then its console, then ask the console to evaluate. The first answer
    # only carries an ID; the result comes later, as an event bearing the same ID.
    # The names of these messages are those of Firefox's debugger and may change
    # with the version of Firefox that Zotero is built on.
    def evaluate(self, code):
        process = self.ask({"to": "root", "type": "getProcess", "id": 0}, lambda r: "processDescriptor" in r or "error" in r)
        target = self.ask({"to": process["processDescriptor"]["actor"], "type": "getTarget"}, lambda r: "process" in r or "error" in r)
        self.send({"to": target["process"]["consoleActor"], "type": "evaluateJSAsync", "text": code})
        result = None
        while True:
            answer = self.receive()
            if "resultID" in answer and answer.get("type") != "evaluationResult":
                result = answer["resultID"]
            elif answer.get("type") == "evaluationResult" and (result is None or answer.get("resultID") == result):
                return answer


# Run body inside the envelope, in Zotero, and return what it wrote:
# {"ok": True, "value": …} or {"ok": False, "error": …, "stack": …}. Each script
# gets a new connection. The result file is looked for every tenth of a second,
# and read again when it is found half written.
def evaluate(port, root, constants, body, timeout):
    out = os.path.join(root, "out", "result-%s.json" % uuid.uuid4().hex)
    code = ENVELOPE % dict(constants, body=body, out=json.dumps(out))
    answer = Debugger(port, timeout).evaluate(code)
    if answer.get("exceptionMessage"):
        return {"ok": False, "error": answer["exceptionMessage"]}
    deadline = time.time() + timeout
    while time.time() < deadline:
        if os.path.exists(out):
            try:
                with open(out, encoding="utf-8") as handle:
                    data = json.load(handle)
                os.remove(out)
                return data
            except json.JSONDecodeError:
                pass
        time.sleep(0.1)
    return {"ok": False, "error": "no result after %d s" % timeout}


# Where Zotero is usually installed on this system.
def default_zotero():
    system = platform.system()
    if system == "Darwin":
        return "/Applications/Zotero.app/Contents/MacOS/zotero"
    if system == "Windows":
        return os.path.join(os.environ.get("ProgramFiles", r"C:\Program Files"), "Zotero", "zotero.exe")
    return shutil.which("zotero") or "zotero"


# Delete the temporary folder, trying again for a few seconds: Zotero may still
# be closing its files.
def remove(root):
    # macOS forbids deleting the folders it creates in a home folder (Library, Downloads): lift that first.
    if platform.system() == "Darwin":
        subprocess.run(["chmod", "-R", "-N", root], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    for _ in range(10):
        shutil.rmtree(root, ignore_errors=True)
        if not os.path.exists(root):
            return
        time.sleep(0.5)
    print("Could not remove %s" % root)


def counting_server(log):
    """A web server on this computer only, which writes down every connection and every
    request it receives. The made-up saved page points at it: a page drawn with the network
    switched off must leave this log empty. A second file, the log's name followed by
    ".detail", says when each connection was opened, what it carried and when it closed."""
    # One thread serves each connection: the lock keeps their lines whole. numbers
    # gives each connection, by the address of its client, the number it received
    # when it was accepted.
    lock = threading.Lock()
    numbers = {}

    # Write line, when there is one, into the log that the checks read, and detail,
    # with the time in milliseconds, into the second file.
    def note(line, detail):
        with lock:
            if line:
                with open(log, "a", encoding="utf-8") as handle:
                    handle.write(line + "\n")
            with open(log + ".detail", "a", encoding="utf-8") as handle:
                handle.write("%d %s\n" % (time.time() * 1000, detail))

    # Answers every request with a short text, after writing it down.
    class Handler(http.server.BaseHTTPRequestHandler):
        # The number of this connection, and how many requests it has carried.
        def setup(self):
            super().setup()
            self.number, self.carried = numbers.pop(self.client_address, 0), 0

        def answer(self):
            self.carried += 1
            note("%s %s" % (self.command, self.path), "connection %d: %s %s" % (self.number, self.command, self.path))
            body = b"counted"
            self.send_response(200)
            self.send_header("Content-Type", "text/plain")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Access-Control-Allow-Origin", "*")
            self.end_headers()
            if self.command != "HEAD":
                self.wfile.write(body)
        # Every method is answered alike.
        do_GET = do_HEAD = do_POST = do_OPTIONS = answer

        # Called when the connection closes.
        def finish(self):
            note(None, "connection %d closed, %d request(s) carried" % (self.number, self.carried))
            super().finish()

        # Nothing on the terminal: the two files are enough.
        def log_message(self, *args):
            pass

    # Writes a connection down as soon as it is accepted, even if no request ever
    # comes on it: this is how a preconnection shows.
    class Server(http.server.ThreadingHTTPServer):
        daemon_threads = True

        def get_request(self):
            request = super().get_request()
            with lock:
                self.opened = number = getattr(self, "opened", 0) + 1
                numbers[request[1]] = number
            note("connection", "connection %d opened" % number)
            return request

    # Both files exist, empty, before the first connection. Port 0 lets the system
    # choose a free port; the caller reads it from server.server_address.
    open(log, "w").close()
    open(log + ".detail", "w").close()
    server = Server(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server


# A port nobody uses at this moment, for Zotero's debugging server.
def free_port():
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        return probe.getsockname()[1]


# Read the options, build the package, make the profile and the files, start
# Zotero, run the scripts and print their results, then close Zotero and remove
# everything. Exits with 1 when a check failed or could not run.
def main():
    parser = argparse.ArgumentParser(description="Run the plugin's checks in a real, windowless Zotero on a throwaway profile.")
    parser.add_argument("only", nargs="*", help="run only the checks whose file name starts with one of these")
    parser.add_argument("--zotero", default=default_zotero(), help="the Zotero program (default: %(default)s)")
    parser.add_argument("--locale", help="Zotero's language, for example fr or en-US (default: the system's)")
    parser.add_argument("--keep", action="store_true", help="keep the temporary profile after the checks")
    parser.add_argument("--timeout", type=int, default=240, help="seconds allowed to each check (default: %(default)s)")
    parser.add_argument("--script", metavar="FILE", action="append", default=[], help="after the install, evaluate this file and print what it returns, instead of the checks")
    parser.add_argument("--captures", metavar="FOLDER", help="instead of the checks, write the README's pictures into this folder")
    parser.add_argument("--bench", metavar="ITEMS", type=int, help="instead of the checks, measure the plugin on a made-up library of this many items")
    parser.add_argument("--from", dest="previous", metavar="FILE", help="instead of the checks, install this earlier package, update it to the built one, then uninstall")
    parser.add_argument("--xpi", metavar="FILE", help="install this package instead of building the source (to measure an earlier version)")
    options = parser.parse_args()

    # The name, the version and the ID of the plugin come from its manifest. The
    # package is built from the sources, unless one is given.
    with open(os.path.join(REPO, "manifest.json"), encoding="utf-8") as handle:
        manifest = json.load(handle)
    version, name, identifier = manifest["version"], manifest["name"], manifest["applications"]["zotero"]["id"]
    if options.xpi:
        xpi = os.path.abspath(options.xpi)
    else:
        subprocess.run([sys.executable, os.path.join(REPO, "scripts", "build.py")], check=True, stdout=subprocess.DEVNULL)
        xpi = os.path.join(REPO, "dist", "%s-%s.xpi" % (name, version))
    if not os.path.exists(options.zotero) and not shutil.which(options.zotero):
        sys.exit("Zotero was not found at %s: give its path with --zotero" % options.zotero)

    # A space and an accent in the path, as real profiles have ("Application Support").
    root = os.path.realpath(tempfile.mkdtemp(prefix="zotgrid check é-"))
    # profile and data are Zotero's; home stands for the person's home folder, so
    # that nothing of the real one is read or written; out receives results and
    # logs; files receives the made-up documents.
    for folder in ("profile", "data", "home", "out", "files"):
        os.makedirs(os.path.join(root, folder))
    with open(os.path.join(root, "profile", "user.js"), "w", encoding="utf-8") as handle:
        handle.write(PREFS % {"data": json.dumps(os.path.join(root, "data"))})
        if options.locale:
            handle.write('user_pref("intl.locale.requested", %s);\n' % json.dumps(options.locale))
    # The plugin is installed from a copy: a later build does not disturb checks that are running.
    installed = os.path.join(root, "out", os.path.basename(xpi))
    shutil.copy(xpi, installed)
    previous = None
    if options.previous:
        previous = os.path.join(root, "out", "previous.xpi")
        shutil.copy(os.path.abspath(options.previous), previous)
    # The server that the made-up saved pages point at, and the log of what it receives.
    hits = os.path.join(root, "out", "hits.log")
    server = counting_server(hits)
    # A second server, for the saved pages that only the plugin opens.
    apart_hits = os.path.join(root, "out", "apart-hits.log")
    apart = counting_server(apart_hits)
    files = fixtures.make(os.path.join(root, "files"), server.server_address[1], apart.server_address[1])
    bench = None
    if options.bench:
        bench = {"items": options.bench, "files": fixtures.make_bench(os.path.join(root, "files", "bench"))}

    gallery = fixtures.make_gallery(os.path.join(root, "files", "gallery")) if options.captures else None

    # Zotero starts without a window (MOZ_HEADLESS), its home folder moved into the
    # temporary folder, and listens for a debugger on the port.
    port = free_port()
    environment = dict(os.environ, HOME=os.path.join(root, "home"), CFFIXED_USER_HOME=os.path.join(root, "home"), MOZ_HEADLESS="1")
    log = open(os.path.join(root, "out", "zotero.log"), "w")
    zotero = subprocess.Popen([options.zotero, "-profile", os.path.join(root, "profile"), "-datadir", os.path.join(root, "data"),
                               "-no-remote", "-start-debugger-server", str(port)], env=environment, stdout=log, stderr=subprocess.STDOUT)
    captures = os.path.abspath(options.captures) if options.captures else None
    if captures:
        os.makedirs(captures, exist_ok=True)
    # What the envelope gives to every script, each value written as JSON.
    constants = {"root": json.dumps(root), "xpi": json.dumps(installed), "version": json.dumps(version), "id": json.dumps(identifier),
                 "name": json.dumps(name), "captures": json.dumps(captures), "files": json.dumps(files), "bench": json.dumps(bench),
                 "repo": json.dumps(REPO), "server": json.dumps(server.server_address[1]), "hits": json.dumps(hits),
                 "previous": json.dumps(previous), "gallery": json.dumps(gallery),
                 "apart": json.dumps(apart.server_address[1]), "apart_hits": json.dumps(apart_hits)}
    failures = 0
    try:
        # Wait until the debugging port answers; give up when Zotero has stopped, or
        # after a minute and a half.
        deadline = time.time() + 90
        while True:
            try:
                socket.create_connection(("127.0.0.1", port), timeout=2).close()
                break
            except OSError:
                if zotero.poll() is not None:
                    sys.exit("Zotero stopped before it could be reached; see %s" % log.name)
                if time.time() > deadline:
                    sys.exit("Zotero did not open its debugging port; see %s" % log.name)
                time.sleep(0.5)
        # lib.js is pasted before every script: its helpers are common to all.
        with open(os.path.join(HERE, "lib.js"), encoding="utf-8") as handle:
            library = handle.read()
        ready = evaluate(port, root, constants, "await Zotero.uiReadyPromise; return [Zotero.version, Zotero.locale, Services.appinfo.OS];", 120)
        if not ready.get("ok"):
            sys.exit("Zotero could not be driven: %s" % ready.get("error"))
        print("Zotero %s, %s, %s; %s %s" % (*ready["value"], os.path.basename(xpi), "" if options.xpi else version))
        # Which scripts run: the checks in the order of their names, or the first check
        # (the install) followed by the script asked for. A check returns a list of
        # [label, passed, detail]; a "free" script returns any value, printed as it is.
        paths = sorted(glob.glob(os.path.join(HERE, "checks", "*.js")))
        first = [path for path in paths if os.path.basename(path).startswith("01")]
        free = [os.path.abspath(path) for path in options.script]
        if previous:
            # The update check installs both packages itself.
            paths = [os.path.join(HERE, "upgrade.js")]
            options.only = []
        elif captures:
            paths = first + [os.path.join(HERE, "captures.js")]
            free = [paths[-1]]
        elif options.bench:
            paths = first + [os.path.join(HERE, "bench.js")]
            free = [paths[-1]]
        elif free:
            paths = first + free
        for path in paths:
            file_name = os.path.basename(path)
            is_free = os.path.abspath(path) in free
            # The first check installs the plugin: it always runs.
            if options.only and not captures and not is_free and not file_name.startswith("01") and not any(file_name.startswith(prefix) for prefix in options.only):
                continue
            # A mark in the detailed logs of both servers: it tells which script a
            # connection belongs to.
            for detail in (hits, apart_hits):
                with open(detail + ".detail", "a", encoding="utf-8") as handle:
                    handle.write("%d ---- %s starts\n" % (time.time() * 1000, file_name))
            with open(path, encoding="utf-8") as handle:
                result = evaluate(port, root, constants, library + "\n" + handle.read(), 3600 if options.bench else options.timeout)
            print("\n" + file_name)
            if not result.get("ok"):
                failures += 1
                print("  DID NOT RUN  %s\n%s" % (result.get("error"), result.get("stack", "")))
                continue
            if is_free:
                print(json.dumps(result["value"], ensure_ascii=False, indent=1))
                continue
            for label, passed, detail in result["value"]:
                failures += not passed
                print("  %s  %s%s" % ("ok  " if passed else "FAIL", label, "" if passed else "\n        " + detail))
        # After a failure, everything the two servers received is shown.
        if failures:
            for title, detail in (("the counting server", hits), ("the second server", apart_hits)):
                with open(detail + ".detail", encoding="utf-8") as handle:
                    # Lines come from this runner and from Zotero: they are put in the order of their times.
                    lines = sorted(handle, key=lambda line: int(line.split(" ", 1)[0]) if line[:1].isdigit() else 0)
                print("\nWhat %s received, with the time in milliseconds:\n%s" % (title, "".join("  " + line for line in lines)))
        print("\n%s" % ("Every check passes." if not failures else "%d check(s) failed." % failures))
    finally:
        try:
            # Zotero is asked to quit by itself, a moment after its answer is written, and
            # is stopped by force when it does not.
            evaluate(port, root, constants, "setTimeout(() => Services.startup.quit(Services.startup.eForceQuit), 200); return true;", 10)
            zotero.wait(timeout=30)
        except Exception:
            zotero.terminate()
        log.close()
        if options.keep:
            print("Profile kept in %s" % root)
        else:
            remove(root)
    sys.exit(1 if failures else 0)


if __name__ == "__main__":
    main()
