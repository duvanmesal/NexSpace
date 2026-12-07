"""NexSpace 0.3.0-beta.2 · read-only probes of an isolated pilot session (benchmarks only).

    python -X utf8 bench/pilot_probe.py watch <hostPid>     # JSON line per visibility change of the host's windows
    python -X utf8 bench/pilot_probe.py memory <hostPid>    # one JSON snapshot of the pilot's process tree

watch: polls the top-level windows of the host process (~1 ms) and prints {"t": epoch ms, "hwnd", "title", "visible",
       "rect"} whenever a window appears, disappears or changes visibility. It stops when stdin closes.
dialog: waits for the host's standard Windows file dialog (#32770) and either types the given names into its
       «File name» box and presses Open (several steps separated by «|», e.g. a folder then the file names), or
       presses Cancel («cancel»). Only the dialog opened by the isolated pilot is touched.
shots: waits for a line on stdin («go»), then grabs from the SCREEN (what the user sees, not the page) the rectangle of
       the host's window with the given title at each offset in ms, as PNG files <prefix>-<ms>ms.png. Only that rectangle
       is captured; a window not yet visible is reported, not captured.
memory: private bytes (PrivatePageCount) and working set of every process in the host's tree, classified as host,
       NexCore, TaskbarAgent or WebView2 (by its --type), plus the host's top-level windows (visible / hidden).
Nothing is changed: no window is moved, shown or focused, and no process other than PowerShell (CIM query) is started.
"""
import ctypes
import ctypes.wintypes as wt
import json
import struct
import zlib
import subprocess
import sys
import threading
import time

user32 = ctypes.windll.user32
user32.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4))
ENUM = ctypes.WINFUNCTYPE(ctypes.c_bool, wt.HWND, wt.LPARAM)


def windows(pid):
    found = {}

    def cb(hwnd, _):
        owner = wt.DWORD()
        user32.GetWindowThreadProcessId(hwnd, ctypes.byref(owner))
        if owner.value == pid:
            title = ctypes.create_unicode_buffer(128)
            user32.GetWindowTextW(hwnd, title, 128)
            r = wt.RECT()
            user32.GetWindowRect(hwnd, ctypes.byref(r))
            found[hwnd] = (title.value, bool(user32.IsWindowVisible(hwnd)), [r.left, r.top, r.right - r.left, r.bottom - r.top])
        return True
    user32.EnumWindows(ENUM(cb), 0)
    return found


def watch(pid):
    stop = threading.Event()
    threading.Thread(target=lambda: (sys.stdin.read(), stop.set()), daemon=True).start()
    last = {}
    while not stop.is_set():
        now = windows(pid)
        t = time.time() * 1000
        for hwnd, (title, visible, rect) in now.items():
            if last.get(hwnd, (None, None))[:2] != (title, visible):
                print(json.dumps({"t": round(t, 1), "hwnd": hwnd, "title": title, "visible": visible, "rect": rect},
                                 ensure_ascii=False), flush=True)
        for hwnd in last.keys() - now.keys():
            print(json.dumps({"t": round(t, 1), "hwnd": hwnd, "title": last[hwnd][0], "visible": False, "gone": True},
                             ensure_ascii=False), flush=True)
        last = now
        time.sleep(0.001)


def memory(pid):
    script = ("Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,Name,CommandLine,"
              "PrivatePageCount,WorkingSetSize,@{n='Started';e={$_.CreationDate.ToFileTimeUtc()}} | ConvertTo-Json -Compress")
    rows = json.loads(subprocess.run(["powershell", "-NoProfile", "-Command", script], capture_output=True, text=True,
                                     encoding="utf-8", creationflags=0x08000000).stdout)
    # Children are only processes started after the host (a reused parent PID must not adopt older processes).
    host_start = next(r["Started"] for r in rows if r["ProcessId"] == pid)
    tree, changed = {pid}, True
    while changed:
        extra = {r["ProcessId"] for r in rows if r["ParentProcessId"] in tree and r["Started"] >= host_start} - tree
        changed = bool(extra)
        tree |= extra
    out = []
    for r in rows:
        if r["ProcessId"] not in tree:
            continue
        cmd = r.get("CommandLine") or ""
        name = (r.get("Name") or "").lower()
        if r["ProcessId"] == pid:
            role = "host"
        elif "corepilot" in name:
            role = "taskbar-agent" if "--taskbar" in cmd else "nexcore"
        elif "msedgewebview2" in name:
            kind = next((p.split("=", 1)[1] for p in cmd.split() if p.startswith("--type=")), "browser")
            role = "webview2-" + kind.strip('"')
        else:
            role = name
        out.append({"pid": r["ProcessId"], "role": role, "privateMB": round(int(r["PrivatePageCount"]) / 2**20, 1),
                    "workingSetMB": round(int(r["WorkingSetSize"]) / 2**20, 1)})
    wins = windows(pid)
    totals, ws = {}, {}
    for p in out:
        group = "webview2" if p["role"].startswith("webview2") else p["role"]
        totals[group] = round(totals.get(group, 0) + p["privateMB"], 1)
        ws[group] = round(ws.get(group, 0) + p["workingSetMB"], 1)
    return {"t": round(time.time() * 1000), "processes": sorted(out, key=lambda p: p["role"]),
            "privateMB": totals, "privateTotalMB": round(sum(totals.values()), 1),
            "workingSetMB": ws, "workingSetTotalMB": round(sum(ws.values()), 1),
            "processCount": len(out), "webviewRenderers": sum(p["role"] == "webview2-renderer" for p in out),
            "windows": {"visible": sum(v[1] for v in wins.values()), "hidden": sum(not v[1] for v in wins.values()),
                        "titles": sorted({v[0] for v in wins.values() if v[0]})}}


WM_SETTEXT, WM_COMMAND, IDOK, IDCANCEL = 0x000C, 0x0111, 1, 2


def dialog_of(pid):
    found = []

    def cb(hwnd, _):
        owner = wt.DWORD()
        user32.GetWindowThreadProcessId(hwnd, ctypes.byref(owner))
        cls = ctypes.create_unicode_buffer(32)
        user32.GetClassNameW(hwnd, cls, 32)
        if owner.value == pid and cls.value == "#32770" and user32.IsWindowVisible(hwnd):
            found.append(hwnd)
        return True
    user32.EnumWindows(ENUM(cb), 0)
    return found[0] if found else None


def name_box(dlg):
    """The «File name» edit: control 1148 (combo box) → its edit, or a direct edit with id 1148/1152."""
    combo = user32.GetDlgItem(dlg, 1148)
    if combo:
        edit = user32.FindWindowExW(combo, None, "ComboBox", None) or combo
        inner = user32.FindWindowExW(edit, None, "Edit", None)
        if inner:
            return inner
        inner = user32.FindWindowExW(combo, None, "Edit", None)
        if inner:
            return inner
        cls = ctypes.create_unicode_buffer(32)
        user32.GetClassNameW(combo, cls, 32)
        if cls.value == "Edit":
            return combo
    found = []

    def cb(hwnd, _):
        cls = ctypes.create_unicode_buffer(32)
        user32.GetClassNameW(hwnd, cls, 32)
        if cls.value == "Edit" and user32.IsWindowVisible(hwnd):
            found.append(hwnd)
        return True
    user32.EnumChildWindows(dlg, ENUM(cb), 0)
    return found[-1] if found else None


def drive(pid, steps, timeout=15):
    end = time.time() + timeout
    dlg = None
    while time.time() < end and not (dlg := dialog_of(pid)):
        time.sleep(0.05)
    if not dlg:
        return {"ok": False, "error": "no-dialog"}
    title = ctypes.create_unicode_buffer(128)
    user32.GetWindowTextW(dlg, title, 128)
    time.sleep(0.6)  # let the dialog finish building its view
    if steps == "cancel":
        user32.PostMessageW(dlg, WM_COMMAND, IDCANCEL, 0)
    else:
        for step in steps.split("|"):
            if step == "=ok":  # press Open / Select folder without typing (e.g. select the folder just opened)
                user32.PostMessageW(dlg, WM_COMMAND, IDOK, 0)
                time.sleep(1.0)
                if not user32.IsWindow(dlg):
                    break
                continue
            box = name_box(dlg)
            if not box:
                return {"ok": False, "error": "no-name-box", "title": title.value}
            user32.SendMessageW(box, WM_SETTEXT, 0, ctypes.c_wchar_p(step))
            user32.PostMessageW(dlg, WM_COMMAND, IDOK, 0)
            time.sleep(1.0)
            if not user32.IsWindow(dlg):
                break
    end = time.time() + 10
    while time.time() < end and user32.IsWindow(dlg):
        time.sleep(0.05)
    return {"ok": not user32.IsWindow(dlg), "title": title.value, "steps": steps}


gdi32 = ctypes.windll.gdi32


def png(path, width, height, bgra):
    rows = b"".join(b"\x00" + _rgb(bgra, width, y) for y in range(height))

    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)
    with open(path, "wb") as f:
        f.write(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)) +
                chunk(b"IDAT", zlib.compress(rows, 6)) + chunk(b"IEND", b""))


def _rgb(bgra, width, y):
    line = bgra[y * width * 4:(y + 1) * width * 4]
    out = bytearray(width * 3)
    out[0::3], out[1::3], out[2::3] = line[2::4], line[1::4], line[0::4]
    return bytes(out)


def grab(rect):
    x, y, w, h = rect
    screen = user32.GetDC(0)
    dc = gdi32.CreateCompatibleDC(screen)
    bmp = gdi32.CreateCompatibleBitmap(screen, w, h)
    old = gdi32.SelectObject(dc, bmp)
    gdi32.BitBlt(dc, 0, 0, w, h, screen, x, y, 0x00CC0020 | 0x40000000)  # SRCCOPY | CAPTUREBLT
    header = struct.pack("<IiiHHIIiiII", 40, w, -h, 1, 32, 0, 0, 0, 0, 0, 0)
    buf = ctypes.create_string_buffer(w * h * 4)
    gdi32.GetDIBits(dc, bmp, 0, h, buf, ctypes.c_char_p(header), 0)
    gdi32.SelectObject(dc, old)
    gdi32.DeleteObject(bmp)
    gdi32.DeleteDC(dc)
    user32.ReleaseDC(0, screen)
    return buf.raw


def shots(pid, title, prefix, offsets):
    sys.stdin.readline()
    start = time.time()
    taken = []
    for ms in sorted(int(o) for o in offsets.split(",")):
        while (time.time() - start) * 1000 < ms:
            time.sleep(0.001)
        hit = next((v for v in windows(pid).values() if v[0] == title and v[1]), None)
        if not hit:
            taken.append({"ms": ms, "visible": False})
            continue
        rect = hit[2]
        path = f"{prefix}-{ms}ms.png"
        png(path, rect[2], rect[3], grab(rect))
        taken.append({"ms": ms, "visible": True, "rect": rect, "file": path})
    return taken


if __name__ == "__main__":
    command, host = sys.argv[1], int(sys.argv[2])
    if command == "watch":
        watch(host)
    elif command == "shots":
        print(json.dumps(shots(host, sys.argv[3], sys.argv[4], sys.argv[5]), ensure_ascii=False))
    elif command == "dialog":
        print(json.dumps(drive(host, sys.argv[3]), ensure_ascii=False))
    else:
        print(json.dumps(memory(host), ensure_ascii=False))
