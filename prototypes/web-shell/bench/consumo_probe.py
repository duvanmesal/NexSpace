"""CPU y GPU de un piloto, por papel (host, núcleo, vistas, gráficos…). Solo lee contadores de Windows.

Queda abierto: cada línea «m» que recibe responde con lo gastado desde la anterior. Uso: python consumo_probe.py <pid>
CPU en % de UN núcleo; GPU en % de su tiempo (suma de motores), como el Administrador de tareas.
"""
import ctypes as C
import json
import sys
import time
from ctypes import wintypes as W
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import pilot_probe

k32, pdh = C.WinDLL("kernel32"), C.WinDLL("pdh")
k32.OpenProcess.restype = W.HANDLE


class Item(C.Structure):
    _fields_ = [("name", W.LPWSTR), ("status", W.DWORD), ("pad", W.DWORD), ("value", C.c_double)]


def cpu_ms(handle):
    t = [W.FILETIME() for _ in range(4)]
    if not k32.GetProcessTimes(W.HANDLE(handle), *[C.byref(x) for x in t]):
        return None
    return sum((x.dwHighDateTime << 32 | x.dwLowDateTime) for x in t[2:]) / 1e4


def main(pid):
    procs = {p["pid"]: (p["role"], k32.OpenProcess(0x1000, False, p["pid"])) for p in pilot_probe.memory(pid)["processes"]}
    query, counter = W.HANDLE(), W.HANDLE()
    pdh.PdhOpenQueryW(None, None, C.byref(query))
    gpu = pdh.PdhAddEnglishCounterW(query, "\\GPU Engine(*)\\Utilization Percentage", None, C.byref(counter)) == 0

    def gpu_read():
        size, count = W.DWORD(0), W.DWORD(0)
        pdh.PdhGetFormattedCounterArrayW(counter, 0x200 | 0x8000, C.byref(size), C.byref(count), None)
        if not size.value:
            return None
        buf = (C.c_byte * size.value)()
        if pdh.PdhGetFormattedCounterArrayW(counter, 0x200 | 0x8000, C.byref(size), C.byref(count), buf):
            return None
        rows = C.cast(buf, C.POINTER(Item))
        return round(sum(rows[i].value for i in range(count.value)
                         if rows[i].status in (0, 1) and int(rows[i].name.split("_")[1]) in procs), 2)

    def read():
        return time.perf_counter(), {p: cpu_ms(h) for p, (_, h) in procs.items()}

    if gpu:
        pdh.PdhCollectQueryData(query)
    last = read()
    print("listo", flush=True)
    for _ in sys.stdin:
        if gpu:
            pdh.PdhCollectQueryData(query)
        now = read()
        span, out = (now[0] - last[0]) * 1000, {}
        for p, (role, _) in procs.items():
            if now[1][p] is not None and last[1][p] is not None:
                out[role] = out.get(role, 0) + (now[1][p] - last[1][p]) / span * 100
        print(json.dumps({"ms": round(span), "cpu": round(sum(out.values()), 2), "gpu": gpu_read() if gpu else None,
                          "roles": {r: round(v, 2) for r, v in out.items() if v >= 0.05}}), flush=True)
        last = now


if __name__ == "__main__":
    main(int(sys.argv[1]))
