"""NexSpace 0.3.0-beta.2 · NexDock visibility across monitors, maximized and full-screen windows (real Win32 windows).

Opens ISOLATED tkinter test windows on each monitor (normal, maximized, full screen) and records, for each scenario:
  · agent: the `fullscreen` events of a taskbar agent started standalone (`--taskbar 0 --demo`, so it lists only the
    pilot's demo processes) — used to compare the old and the new agent with the same windows (A/B);
  · pilot: the state of the isolated pilot's NexDock window (visible, topmost, monitor) found by the host PID.
Nothing outside the test windows is touched: no Explorer, no taskbar, no settings. Each scenario lasts ~1.5 s.

    python -X utf8 bench/Test-DockVisibility.py agent <NexSpace.CorePilot.exe> [--json out.json]
    python -X utf8 bench/Test-DockVisibility.py pilot <hostPid> [--json out.json]
Scenarios the machine cannot run (a single monitor, no foreground for the test window) are reported BLOCKED.
"""
import ctypes
import ctypes.wintypes as wt
import json
import queue
import subprocess
import sys
import threading
import time
import tkinter as tk

user32 = ctypes.windll.user32
user32.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4))  # physical pixels, like the host and the agent


class MONITORINFO(ctypes.Structure):
    _fields_ = [("cbSize", wt.DWORD), ("rcMonitor", wt.RECT), ("rcWork", wt.RECT), ("dwFlags", wt.DWORD)]


def monitors():
    found = []
    proc = ctypes.WINFUNCTYPE(ctypes.c_int, wt.HMONITOR, wt.HDC, ctypes.POINTER(wt.RECT), wt.LPARAM)

    def cb(h, _dc, _r, _p):
        info = MONITORINFO(cbSize=ctypes.sizeof(MONITORINFO))
        user32.GetMonitorInfoW(h, ctypes.byref(info))
        r, w = info.rcMonitor, info.rcWork
        found.append({"primary": bool(info.dwFlags & 1), "bounds": [r.left, r.top, r.right - r.left, r.bottom - r.top],
                      "work": [w.left, w.top, w.right - w.left, w.bottom - w.top]})
        return 1
    user32.EnumDisplayMonitors(None, None, proc(cb), 0)
    return sorted(found, key=lambda m: not m["primary"])


def rect(hwnd):
    r = wt.RECT()
    user32.GetWindowRect(hwnd, ctypes.byref(r))
    return [r.left, r.top, r.right - r.left, r.bottom - r.top]


def dock_state(host_pid):
    """The pilot's NexDock bar: title NexDock, owned by the host, wider than tall (the panel is the other NexDock)."""
    out = []
    proc = ctypes.WINFUNCTYPE(ctypes.c_bool, wt.HWND, wt.LPARAM)

    def cb(hwnd, _):
        pid = wt.DWORD()
        user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
        if pid.value != host_pid:
            return True
        title = ctypes.create_unicode_buffer(64)
        user32.GetWindowTextW(hwnd, title, 64)
        r = rect(hwnd)
        if title.value == "NexDock" and r[2] > r[3] and r[3] < 260:
            ex = user32.GetWindowLongPtrW(hwnd, -20)
            out.append({"visible": bool(user32.IsWindowVisible(hwnd)), "topmost": bool(ex & 0x8), "rect": r})
        return True
    user32.EnumWindows(proc(cb), 0)
    return out[0] if out else None


def on(mon, r):
    cx, cy = r[0] + r[2] / 2, r[1] + r[3] / 2
    b = mon["bounds"]
    return b[0] <= cx < b[0] + b[2] and b[1] <= cy < b[1] + b[3]


class Agent:
    """Standalone taskbar agent; only `fullscreen` lines are kept (window titles are never stored)."""

    def __init__(self, exe):
        self.events = queue.Queue()
        self.proc = subprocess.Popen([exe, "--taskbar", "0", "--demo"], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                     stderr=subprocess.DEVNULL, creationflags=0x08000000, text=True, encoding="utf-8")
        threading.Thread(target=self._read, daemon=True).start()

    def _read(self):
        for line in self.proc.stdout:
            if '"t":"fullscreen"' in line:
                try:
                    self.events.put(json.loads(line))
                except ValueError:
                    pass

    current = {"value": False, "monitor": None}

    def drain(self):
        while not self.events.empty():
            self.current = self.events.get()
        return self.current

    def close(self):
        try:
            self.proc.stdin.close()
            self.proc.wait(5)
        except Exception:
            self.proc.kill()


def main():
    mode, arg = sys.argv[1], sys.argv[2]
    out = sys.argv[sys.argv.index("--json") + 1] if "--json" in sys.argv else None
    mons = monitors()
    result = {"mode": mode, "monitors": mons, "scenarios": []}
    agent = Agent(arg) if mode == "agent" else None
    host = int(arg) if mode == "pilot" else None
    time.sleep(2.0)
    if agent:
        agent.drain()
    root = tk.Tk()
    root.withdraw()
    current = {"win": None}

    def settle(seconds=1.4):
        end = time.time() + seconds
        while time.time() < end:
            root.update()
            time.sleep(0.02)

    def scenario(name, mon, kind, expect):
        # A NEW window per scenario: like clicking another application, the foreground really changes.
        if current["win"] is not None:
            current["win"].destroy()
        win = tk.Toplevel(root)
        current["win"] = win
        win.title("NexSpace · ventana de prueba (visibilidad de NexDock)")
        tk.Label(win, text="Ventana de prueba aislada de NexSpace 0.3.0-beta.2", font=("Segoe UI", 16)).pack(expand=True, fill="both")
        b = mon["bounds"]
        if kind == "fullscreen":
            # Borderless window covering its whole monitor (what games and browsers in F11 do).
            win.overrideredirect(True)
            win.geometry(f"{b[2]}x{b[3]}+{b[0]}+{b[1]}")
        else:
            w = mon["work"]
            win.geometry(f"640x420+{w[0] + 200}+{w[1] + 150}")
        settle(0.3)
        if kind == "maximized":
            win.state("zoomed")
        win.lift()
        win.focus_force()
        settle()
        hwnd = user32.GetParent(win.winfo_id()) or win.winfo_id()
        fg = user32.GetForegroundWindow()
        row = {"name": name, "monitor": "primary" if mon["primary"] else "secondary", "window": kind,
               "foreground": fg == hwnd, "windowRect": rect(hwnd)}
        if agent:
            ev = agent.drain()
            row["agentFullscreen"] = bool(ev.get("value"))
            row["agentMonitor"] = ev.get("monitor")
        if host is not None:
            row["dock"] = dock_state(host)
        row["expect"] = expect
        result["scenarios"].append(row)
        print(json.dumps(row, ensure_ascii=False))

    primary = mons[0]
    second = mons[1] if len(mons) > 1 else None
    scenario("normal-primary", primary, "normal", {"fullscreen": False, "dock": "topmost"})
    if second:
        scenario("maximized-secondary", second, "maximized", {"fullscreen": False, "dock": "topmost"})
        scenario("fullscreen-secondary", second, "fullscreen", {"fullscreenOn": "secondary", "dock": "topmost"})
    scenario("maximized-primary", primary, "maximized", {"fullscreen": False, "dock": "topmost"})
    scenario("fullscreen-primary", primary, "fullscreen", {"fullscreenOn": "primary", "dock": "hidden"})
    scenario("normal-again", primary, "normal", {"fullscreen": False, "dock": "topmost"})
    if current["win"] is not None:
        current["win"].destroy()
    root.destroy()
    if agent:
        agent.close()
    if not second:
        result["blocked"] = "Solo hay un monitor: los escenarios entre monitores no se pueden ejecutar."
    if out:
        with open(out, "w", encoding="utf-8") as f:
            json.dump(result, f, ensure_ascii=False, indent=2)


if __name__ == "__main__":
    main()
