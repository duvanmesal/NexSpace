"""Práctica del reemplazo de la barra de tareas: recuperación ante fallos, con la barra de práctica de NexSpace.

  python bench/Test-TaskbarGuard.py <NexSpace.CorePilot.exe> [salida.json]

Habla directamente con el proceso de guardia (`--taskbar-guard`). Comprueba, en cada caso, que la barra de práctica se
oculta y vuelve, que la nota de recuperación se borra y que la barra de tareas REAL de Windows no cambia (visible,
misma posición, mismo estado). El atajo se envía con SendInput (automatización, no teclado físico).
"""
import ctypes, json, os, queue, subprocess, sys, tempfile, threading, time
from ctypes import wintypes as t

u, sh = ctypes.windll.user32, ctypes.windll.shell32
u.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4))
core = os.path.abspath(sys.argv[1])
folder = tempfile.mkdtemp(prefix="nexspace-guard-")
results = []


class AppBar(ctypes.Structure):
    _fields_ = [("cb", t.DWORD), ("hwnd", t.HWND), ("msg", t.UINT), ("edge", t.UINT), ("rc", t.RECT), ("l", t.LPARAM)]


def real_taskbar():
    h = u.FindWindowW("Shell_TrayWnd", None)
    r = t.RECT()
    u.GetWindowRect(h, ctypes.byref(r))
    d = AppBar(cb=ctypes.sizeof(AppBar))
    return dict(hwnd=h, visible=bool(u.IsWindowVisible(h)), state=sh.SHAppBarMessage(4, ctypes.byref(d)))


BASE = real_taskbar()


def bar_visible(pid):
    found = []

    @ctypes.WINFUNCTYPE(ctypes.c_bool, t.HWND, t.LPARAM)
    def each(h, _):
        p = t.DWORD()
        u.GetWindowThreadProcessId(h, ctypes.byref(p))
        if p.value == pid:
            text = ctypes.create_unicode_buffer(80)
            u.GetWindowTextW(h, text, 80)
            if text.value == "Barra de práctica de NexSpace":
                found.append(bool(u.IsWindowVisible(h)))
        return True

    u.EnumWindows(each, 0)
    return found[0] if found else None


class Guard:
    def __init__(self, name):
        self.journal = os.path.join(folder, name + ".json")
        self.p = subprocess.Popen([core, "--taskbar-guard", self.journal], stdin=subprocess.PIPE, stdout=subprocess.PIPE, creationflags=0x08000000)
        self.lines = queue.Queue()
        threading.Thread(target=lambda: [self.lines.put(json.loads(l)) for l in self.p.stdout], daemon=True).start()
        self.beating = True
        threading.Thread(target=self._beat, daemon=True).start()

    def _beat(self):
        while self.beating:
            self.say("beat")
            time.sleep(1)

    def say(self, line):
        try:
            self.p.stdin.write((line + "\n").encode())
            self.p.stdin.flush()
        except OSError:
            pass

    def wait(self, seconds):
        try:
            return self.lines.get(timeout=seconds)
        except queue.Empty:
            return None


def check(name, ok, detail=""):
    results.append(dict(name=name, ok=bool(ok), detail=str(detail)))
    print("PASS" if ok else "FAIL", name, detail, flush=True)


def hotkey():
    for vk in (0x11, 0x12, 0x10, 0x52):
        u.keybd_event(vk, 0, 0, 0)
    for vk in (0x52, 0x10, 0x12, 0x11):
        u.keybd_event(vk, 0, 2, 0)


def case(name, act, reason, within):
    g = Guard(name)
    time.sleep(1)
    shown = bar_visible(g.p.pid)
    m = g.wait(8)
    hidden = bar_visible(g.p.pid)
    noted = os.path.exists(g.journal)
    at = time.time()
    act(g)
    r = g.wait(within)
    took = time.time() - at
    back = bar_visible(g.p.pid)
    ok = shown and m and m["state"] == "hidden" and hidden is False and noted and r and r["state"] == "restored" and r["reason"] == reason and back and not os.path.exists(g.journal) and real_taskbar() == BASE
    check(f"{name}: se oculta, vuelve por «{reason}» en {took:.1f} s y la barra de Windows no cambia", ok, dict(antes=shown, oculta=hidden, nota=noted, aviso=r, despues=back))
    g.beating = False
    if g.p.poll() is None:
        g.p.stdin.close() if not g.p.stdin.closed else None
        try:
            g.p.wait(8)
        except subprocess.TimeoutExpired:
            g.p.kill()
    return g


def gone(g):
    g.beating = False
    time.sleep(1.1)
    g.p.stdin.close()


print("Barra de Windows al empezar:", BASE)
case("a-petición", lambda g: g.say("restore"), "asked", 3)
case("atajo", lambda g: hotkey(), "hotkey", 3)
case("nexspace-cerrado", gone, "host", 5)
case("sin-respuesta", lambda g: setattr(g, "beating", False), "silence", 9)
case("límite", lambda g: None, "limit", 34)

# Otro programa tiene el atajo: no se oculta nada.
if u.RegisterHotKey(None, 1, 0x4007, 0x52):
    g = Guard("atajo-ocupado")
    m = g.wait(6)
    g.p.wait(6)
    check("atajo ocupado: se niega a ocultar nada", m and m["state"] == "refused" and m["reason"] == "hotkey" and not os.path.exists(g.journal), m)
    g.beating = False
    u.UnregisterHotKey(None, 1)

# El propio guardia muere con la barra oculta: queda la nota para el siguiente arranque.
g = Guard("guardia-terminado")
g.wait(8)
g.p.kill()
g.p.wait(5)
g.beating = False
check("guardia terminado a la fuerza: queda la nota de recuperación y la barra de Windows no cambia", os.path.exists(g.journal) and real_taskbar() == BASE, json.load(open(g.journal)))

bad = [r for r in results if not r["ok"]]
print(f"{len(results) - len(bad)}/{len(results)} correctas")
if len(sys.argv) > 2:
    json.dump(dict(results=results, taskbar=BASE), open(sys.argv[2], "w", encoding="utf8"), ensure_ascii=False, indent=1)
sys.exit(bool(bad))
