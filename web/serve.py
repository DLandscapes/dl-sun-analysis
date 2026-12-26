"""DL Sun Analysis - serves the `code` folder on this computer only, and tells the browser not to keep old copies,
so that a changed file shows on a plain reload. Usage: py -3.14 serve.py [port] [--open] [--hidden]
--open: opens the tool in the browser, once the server can answer. If the tool is already running, only opens it.
--hidden: for a start without a window (pyw): the server ends by itself when no page of the tool has asked for 3 minutes (an open page asks every minute).

/blend: the tool's Blender buttons. Only when one is pressed, the installed Blender runs in the background, without a window and with
settings of its own, turns the scene into a .blend or back (../blender/exchange.py), and ends. Scripts inside a .blend are not run."""
import sys, os, pathlib, functools, threading, webbrowser, urllib.request, subprocess, tempfile, re, time
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer


def blender():
    """The newest installed Blender: (version, program), or None."""
    found = [(tuple(map(int, m[1].split("."))), p) for p in pathlib.Path(os.environ.get("ProgramFiles", "C:/Program Files"), "Blender Foundation").glob("Blender */blender.exe") if (m := re.search(r"Blender (\d+\.\d+)$", p.parent.name))]
    return max(found) if found else None


def exchange(way, data):
    """way "save": GLB -> .blend, "read": .blend -> GLB. One at a time."""
    with busy, tempfile.TemporaryDirectory(prefix="dl-sun-blender-", ignore_cleanup_errors=True) as d:
        came, goes = pathlib.Path(d, "in.glb" if way == "save" else "in.blend"), pathlib.Path(d, "out.blend" if way == "save" else "out.glb")
        came.write_bytes(data)
        script = pathlib.Path(__file__).resolve().parents[1] / "blender" / "exchange.py"
        env = {**os.environ, "TEMP": d, "TMP": d, "PYTHONDONTWRITEBYTECODE": "1", **{f"BLENDER_USER_{k}": os.path.join(d, k) for k in ("CONFIG", "SCRIPTS", "EXTENSIONS", "DATAFILES")}}
        before, after = ([], [came, goes]) if way == "save" else ([came], [goes])
        run = subprocess.run([blender()[1], "-b", "--factory-startup", "--disable-autoexec", *before, "--python-exit-code", "1", "-P", script, "--", way, *after],
                             env=env, capture_output=True, text=True, errors="replace", timeout=600, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        if run.returncode or not goes.exists():
            print(run.stdout[-2000:], run.stderr[-2000:], flush=True)
            raise RuntimeError((re.findall(r"^(?:\w*Error|Error): ?.*$", run.stdout + run.stderr, re.M) or ["Blender could not use it"])[-1])
        return goes.read_bytes()


busy = threading.Lock()
heard = [time.monotonic(), 0]                 # the last request's time, requests under way


class Fresh(SimpleHTTPRequestHandler):
    def own(self):                      # only this tool's own page may ask, no other site open in the browser
        host = self.headers.get("Host", "")
        return re.fullmatch(r"(localhost|127\.0\.0\.1):\d+", host) and self.headers.get("Origin", f"http://{host}") == f"http://{host}"

    def reply(self, code, data, kind="text/plain; charset=utf-8"):
        self.send_response(code)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def handle_one_request(self):
        heard[0] = time.monotonic(); heard[1] += 1
        try:
            super().handle_one_request()
        finally:
            heard[0] = time.monotonic(); heard[1] -= 1

    def log_message(self, *args):         # without a window there is nowhere to write
        if sys.stderr:
            super().log_message(*args)

    def do_GET(self):
        if self.path == "/alive":
            return self.reply(204, b"")
        if self.path != "/blend":
            return super().do_GET()
        b = blender()
        self.reply(200, (".".join(map(str, b[0])) if b else "").encode())

    def do_POST(self):
        size = int(self.headers.get("Content-Length") or 0)
        if self.path not in ("/blend/save", "/blend/read") or not self.own() or not self.headers.get("Origin"):
            return self.reply(403, b"not allowed")
        if not 0 < size <= 1_000_000_000:
            return self.reply(413, b"the file is too large")
        try:
            self.reply(200, exchange(self.path[7:], self.rfile.read(size)), "application/octet-stream")
        except Exception as e:
            self.reply(500, str(e).encode())

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


class Server(ThreadingHTTPServer):
    allow_reuse_address = False         # on Windows, reuse would let two servers share one port unnoticed


def running(url):
    try:
        return b"<title>DL Sun Analysis</title>" in urllib.request.urlopen(url, timeout=2).read()
    except OSError:
        return False


args = [a for a in sys.argv[1:] if a != "--open"]
port = int(args[0]) if args else 8833
url = f"http://127.0.0.1:{port}/web/"
root = pathlib.Path(__file__).resolve().parents[1]
if "--open" in sys.argv and running(url):
    webbrowser.open(url)
    sys.exit()
server = Server(("127.0.0.1", port), functools.partial(Fresh, directory=str(root)))   # listening from here on
print(f"DL Sun Analysis is running at {url}  -  close this window to stop it.", flush=True)
if "--open" in sys.argv:
    threading.Thread(target=webbrowser.open, args=(url,), daemon=True).start()     # the server answers meanwhile
if "--hidden" in sys.argv:
    def watch():
        while heard[1] or time.monotonic() - heard[0] < 180:
            time.sleep(10)
        server.shutdown()
    threading.Thread(target=watch, daemon=True).start()
server.serve_forever()
