# Ventanas visibles de un proceso, en orden de apilado (solo lectura). Uso: python pilot_windows.py <pid>
import ctypes,sys,json
from ctypes import wintypes as w
u=ctypes.windll.user32; u.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4)); pid=int(sys.argv[1]); out=[]
@ctypes.WINFUNCTYPE(w.BOOL,w.HWND,w.LPARAM)
def f(h,_):
    p=w.DWORD(); u.GetWindowThreadProcessId(h,ctypes.byref(p))
    if p.value==pid and u.IsWindowVisible(h):
        t=ctypes.create_unicode_buffer(200); u.GetWindowTextW(h,t,200); r=w.RECT(); u.GetWindowRect(h,ctypes.byref(r))
        if r.right-r.left>4: out.append(dict(t=t.value,r=[r.left,r.top,r.right,r.bottom],top=bool(u.GetWindowLongW(h,-20)&8),fg=u.GetForegroundWindow()==h))
    return True
u.EnumWindows(f,0); print(json.dumps(out))
