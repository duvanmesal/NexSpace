"""NexSpace 0.3.0-beta.2 · icons served by the taskbar agent for pinned programs (op «icon»).

Starts a standalone agent (`--taskbar 0 --demo`), asks for the icon of a few Windows programs (read only: the agent
never runs them), decodes each PNG and checks: 64 px, not empty, and different between programs (no generic icon).
Also checks that an invalid request (not .exe / missing) is refused without an icon.

    python -X utf8 bench/Test-AgentIcons.py <NexSpace.CorePilot.exe> <out-dir>
"""
import base64, hashlib, json, os, struct, subprocess, sys, threading, time, zlib

exe, out = sys.argv[1], sys.argv[2]
os.makedirs(out, exist_ok=True)
windir = os.environ.get("WINDIR", r"C:\Windows")
programs = {
    "notepad": os.path.join(windir, "System32", "notepad.exe"),
    "cmd": os.path.join(windir, "System32", "cmd.exe"),
    "explorer": os.path.join(windir, "explorer.exe"),
    "regedit": os.path.join(windir, "regedit.exe"),
    "charmap": os.path.join(windir, "System32", "charmap.exe"),
}
proc = subprocess.Popen([exe, "--taskbar", "0", "--demo"], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                        stderr=subprocess.DEVNULL, creationflags=0x08000000, text=True, encoding="utf-8")
icons, replies = {}, []
def read():
    for line in proc.stdout:
        try:
            m = json.loads(line)
        except ValueError:
            continue
        if m.get("t") == "icon":
            icons[m["key"]] = m["data"]
        elif "error" in m or m.get("t") == "reply":
            replies.append(m)
threading.Thread(target=read, daemon=True).start()
time.sleep(2.0)
for path in programs.values():
    proc.stdin.write(json.dumps({"op": "icon", "path": path}) + "\n")
proc.stdin.write(json.dumps({"op": "icon", "path": os.path.join(windir, "win.ini")}) + "\n")
proc.stdin.write(json.dumps({"op": "icon", "path": "relative.exe"}) + "\n")
proc.stdin.flush()
time.sleep(3.0)
proc.stdin.close(); proc.wait(5)

def png_size(data):
    raw = base64.b64decode(data.split(",", 1)[-1])
    assert raw[:8] == b"\x89PNG\r\n\x1a\n"
    w, h = struct.unpack(">II", raw[16:24])
    return raw, w, h

rows, digests = [], set()
for name, path in programs.items():
    data = icons.get(path.lower())
    if not data:
        rows.append({"program": name, "result": "FAIL", "why": "sin icono"}); continue
    raw, w, h = png_size(data)
    digest = hashlib.sha256(raw).hexdigest()[:16]
    open(os.path.join(out, f"{name}.png"), "wb").write(raw)
    ok = w == 64 and h == 64 and len(raw) > 400 and digest not in digests
    digests.add(digest)
    rows.append({"program": name, "size": [w, h], "bytes": len(raw), "sha": digest, "result": "PASS" if ok else "FAIL"})
refused = not any(k.endswith("win.ini") or k == "relative.exe" for k in icons)
rows.append({"program": "win.ini / ruta relativa", "result": "PASS" if refused else "FAIL", "why": "rechazados sin icono"})
for r in rows: print(json.dumps(r, ensure_ascii=False))
json.dump({"rows": rows, "replies": replies[:5]}, open(os.path.join(out, "icons.json"), "w", encoding="utf-8"), indent=2, ensure_ascii=False)
sys.exit(0 if all(r["result"] == "PASS" for r in rows) else 1)
