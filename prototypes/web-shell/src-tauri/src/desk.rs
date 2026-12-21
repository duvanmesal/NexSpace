//! widgets-v2 (aprobado 2026-12-17) · Los widgets del escritorio: Reloj, Temporizador de enfoque, Equipo, Accesos
//! y Nota rápida. Cada uno es una ventana FLOATING pequeña (sin botón en la barra de tareas, no siempre encima),
//! creada solo cuando la persona lo pone en el escritorio desde el Espacio de trabajo y destruida cuando lo quita:
//! un widget apagado no cuesta memoria.
//!
//! Lo que recuerdan (dónde están y sus pocos datos propios: el texto de la nota, la duración del temporizador, el
//! contenedor de Accesos) vive en `widgets.json`, junto al resto de datos de NexSpace. Nunca se guarda una ruta de
//! archivo: Accesos solo recuerda qué contenedor muestra; sus elementos son las referencias de ese contenedor.

use crate::{err, floating, logs, placement};
use serde_json::{json, Value};
use std::{
    path::{Path, PathBuf},
    sync::{Mutex, OnceLock},
    time::Duration,
};
use tauri::{AppHandle, Manager, WebviewWindow};

/// Los cinco widgets, en el orden en que se colocan la primera vez (una columna a la derecha de la pantalla).
pub const KINDS: [&str; 5] = ["clock", "timer", "stats", "links", "note"];
/// Aire alrededor del vidrio (px lógicos) para su sombra; el mismo número que `ROOM` en widgets/desk.ts.
const ROOM: f64 = 10.;
/// Lo más que ocupan los datos propios de un widget. Solo crece Nota: ocho notas de 8000 letras (`MAX_NOTES` en
/// widgets/model.ts), que en el peor caso ocupan 24 KB cada una.
const MAX_DATA: usize = 224 * 1024;

static FILE: OnceLock<PathBuf> = OnceLock::new();
static STATE: Mutex<Option<Value>> = Mutex::new(None);

pub fn label_of(kind: &str) -> String {
    format!("widget-{kind}")
}
/// `widget-clock` → `clock`; cualquier otra ventana → None.
pub fn kind_of(label: &str) -> Option<&'static str> {
    let rest = label.strip_prefix("widget-")?;
    KINDS.iter().copied().find(|k| *k == rest)
}
/// ADR-032 · los tamaños de cada widget en celdas de la cuadrícula; el primero es el de siempre (`DESK_SIZES` en
/// engine/grid.ts).
pub fn sizes(kind: &str) -> &'static [(u32, u32)] {
    match kind {
        "clock" => &[(4, 1), (2, 1), (4, 2), (2, 2), (4, 3)],
        "timer" => &[(4, 1), (2, 1), (2, 2)],
        "stats" => &[(4, 2), (2, 2), (4, 1)],
        "links" => &[(4, 2), (4, 3), (4, 1), (1, 4)],
        _ => &[(4, 2), (2, 2), (4, 3)],
    }
}
/// El tamaño elegido de un widget (o el de siempre).
fn size_of(kind: &str) -> (u32, u32) {
    let saved = load()["size"][kind].clone();
    let want = (saved[0].as_u64().unwrap_or(0) as u32, saved[1].as_u64().unwrap_or(0) as u32);
    sizes(kind).iter().copied().find(|s| *s == want).unwrap_or(sizes(kind)[0])
}
/// Vidrio de cada widget (px lógicos): un tramo exacto de celdas. La ventana suma `ROOM` por cada lado.
fn glass(kind: &str) -> (f64, f64) {
    let (w, h) = size_of(kind);
    let cell = crate::grid::current().cell;
    (crate::grid::span_logical(w, cell), crate::grid::span_logical(h, cell))
}
fn window_size(kind: &str) -> (f64, f64) {
    let (w, h) = glass(kind);
    (w + 2. * ROOM, h + 2. * ROOM)
}
fn title(kind: &str) -> &'static str {
    match kind {
        "clock" => "Reloj",
        "timer" => "Temporizador de enfoque",
        "stats" => "Equipo",
        "links" => "Accesos",
        _ => "Nota rápida",
    }
}

/// Llamado una vez al arrancar con la carpeta de datos de NexSpace.
pub fn open(root: &Path) {
    let _ = FILE.set(root.join("widgets.json"));
}

fn empty() -> Value {
    json!({ "v": 1, "on": {}, "data": {}, "size": {} })
}
/// Lo guardado, limpio: solo widgets conocidos, posiciones finitas y datos de tamaño razonable.
pub fn normalize(raw: &Value) -> Value {
    let mut out = empty();
    if let Some(on) = raw["on"].as_object() {
        for (k, at) in on {
            let Some(kind) = KINDS.iter().find(|x| *x == k) else { continue };
            let place = match (at["x"].as_f64(), at["y"].as_f64()) {
                (Some(x), Some(y)) if x.is_finite() && y.is_finite() && x.abs() < 1e5 && y.abs() < 1e5 => json!({ "x": x.round(), "y": y.round() }),
                _ => Value::Null,
            };
            out["on"][*kind] = place;
        }
    }
    if let Some(size) = raw["size"].as_object() {
        for (k, v) in size {
            let Some(kind) = KINDS.iter().find(|x| *x == k) else { continue };
            let want = (v[0].as_u64().unwrap_or(0) as u32, v[1].as_u64().unwrap_or(0) as u32);
            if sizes(kind).contains(&want) {
                out["size"][*kind] = json!([want.0, want.1]);
            }
        }
    }
    if let Some(data) = raw["data"].as_object() {
        for (k, v) in data {
            if KINDS.contains(&k.as_str()) && v.is_object() && v.to_string().len() <= MAX_DATA {
                out["data"][k.as_str()] = v.clone();
            }
        }
    }
    out
}

fn load() -> Value {
    let mut cache = match STATE.lock() {
        Ok(c) => c,
        Err(_) => return empty(),
    };
    if let Some(v) = cache.as_ref() {
        return v.clone();
    }
    let read = FILE
        .get()
        .and_then(|f| std::fs::read_to_string(f).ok())
        .and_then(|t| serde_json::from_str::<Value>(&t).ok())
        .map(|v| normalize(&v))
        .unwrap_or_else(empty);
    *cache = Some(read.clone());
    read
}
fn store(next: Value) -> Result<(), String> {
    let next = normalize(&next);
    if let Some(file) = FILE.get() {
        let tmp = file.with_extension("json.tmp");
        std::fs::write(&tmp, serde_json::to_vec_pretty(&next).map_err(err)?).map_err(|_| "widgets-write".to_owned())?;
        std::fs::rename(&tmp, file).map_err(|_| "widgets-write".to_owned())?;
    }
    *STATE.lock().map_err(err)? = Some(next);
    Ok(())
}
fn change(f: impl FnOnce(&mut Value)) -> Result<Value, String> {
    let mut v = load();
    f(&mut v);
    store(v)?;
    Ok(load())
}

pub fn is_on(kind: &str) -> bool {
    load()["on"].get(kind).is_some()
}
pub fn current_size(kind: &str) -> (u32, u32) {
    size_of(kind)
}
/// ADR-032 · «Devolver al escritorio» desde un organizador: vuelve a su primer sitio del escritorio.
pub async fn enable_from_organizer(app: &AppHandle, kind: &str) -> Result<(), String> {
    change(|v| v["on"][kind] = Value::Null)?;
    show(app, kind).await?;
    tell_organizer(app);
    Ok(())
}

/// Widgets encendidos, en el orden de `KINDS`.
fn enabled() -> Vec<&'static str> {
    let on = load()["on"].clone();
    KINDS.iter().copied().filter(|k| on.get(*k).is_some()).collect()
}

/// Primer sitio de un widget: una columna junto al borde derecho del monitor principal, en el orden de `KINDS`.
fn default_at(app: &AppHandle, kind: &str) -> (f64, f64) {
    let Ok(m) = placement::primary(app) else { return (80., 80.) };
    let s = m.scale_factor();
    let work = placement::area(&m);
    let (w, h) = window_size(kind);
    let mut y = work.y / s + 24.;
    for k in KINDS.iter().take_while(|k| **k != kind) {
        y += window_size(k).1 - 2. * ROOM + 12.;
    }
    let settings = crate::grid::current();
    let first = crate::grid::snap_logical(app, &settings, ((work.x + work.width) / s - w - 24., y), (w, h), ROOM);
    // ADR-032 · el primer hueco libre desde arriba a la derecha, columna a columna: nunca encima de un contenedor,
    // otro widget o el reproductor (antes volvía a su sitio fijo aunque hubiera algo).
    let taken = obstacles(app, kind);
    let free = |at: (f64, f64)| {
        let glass = (at.0 + ROOM, at.1 + ROOM, w - 2. * ROOM, h - 2. * ROOM);
        !taken.iter().any(|o| glass.0 < o.0 + o.2 && o.0 < glass.0 + glass.2 && glass.1 < o.1 + o.3 && o.1 < glass.1 + glass.3)
    };
    if free(first) {
        return first;
    }
    let pitch = crate::grid::span_logical(1, settings.cell) + crate::grid::GAP_LOGICAL;
    let (left, top) = (work.x / s, work.y / s);
    let (right, bottom) = ((work.x + work.width) / s, (work.y + work.height) / s);
    let mut x = right - w - 24.;
    while x >= left {
        let mut y = top + 24.;
        while y + h <= bottom {
            let at = crate::grid::snap_logical(app, &settings, (x, y), (w, h), ROOM);
            if free(at) {
                return at;
            }
            y += pitch;
        }
        x -= pitch;
    }
    first
}
/// Lo que ya ocupa el escritorio (px lógicos): contenedores, los demás widgets y el reproductor.
fn obstacles(app: &AppHandle, kind: &str) -> Vec<(f64, f64, f64, f64)> {
    let own = label_of(kind);
    app.webview_windows()
        .into_iter()
        .filter(|(label, w)| (label.starts_with("group_") || label.starts_with("widget-") || label == "player") && *label != own && w.is_visible().unwrap_or(false))
        .filter_map(|(label, w)| {
            let s = w.scale_factor().ok()?;
            let (p, z) = (w.outer_position().ok()?, w.outer_size().ok()?);
            // Widgets and the player keep a transparent margin around their glass.
            let room = if label.starts_with("group_") { 0. } else { ROOM };
            Some((p.x as f64 / s + room, p.y as f64 / s + room, z.width as f64 / s - 2. * room, z.height as f64 / s - 2. * room))
        })
        .collect()
}
/// Un sitio guardado en un monitor que ya no está dejaría el widget fuera de la vista: vuelve a su primer sitio.
fn on_screen(app: &AppHandle, kind: &str, at: (f64, f64)) -> (f64, f64) {
    let (w, h) = window_size(kind);
    let (cx, cy) = (at.0 + w / 2., at.1 + h / 2.);
    let seen = app.available_monitors().unwrap_or_default().iter().any(|m| {
        let s = m.scale_factor();
        let (p, z) = (m.position(), m.size());
        let (mx, my, mw, mh) = (p.x as f64 / s, p.y as f64 / s, z.width as f64 / s, z.height as f64 / s);
        cx >= mx && cx <= mx + mw && cy >= my && cy <= my + mh
    });
    if seen { at } else { default_at(app, kind) }
}

async fn ensure(app: &AppHandle, kind: &str) -> Result<WebviewWindow, String> {
    let label = label_of(kind);
    for _ in 0..80 {
        if let Some(view) = app.get_webview_window(&label) {
            return Ok(view);
        }
        let (w, h) = window_size(kind);
        match floating::build(app, &label, title(kind), placement::Rect::new(0., 0., w, h), false) {
            Ok(view) => {
                return Ok(view);
            }
            Err(e) if e == "label-closing" => tokio::time::sleep(Duration::from_millis(25)).await,
            Err(e) => return Err(e),
        }
    }
    Err("window-timeout".into())
}

async fn show(app: &AppHandle, kind: &str) -> Result<(), String> {
    let saved = load()["on"][kind].clone();
    let at = match (saved["x"].as_f64(), saved["y"].as_f64()) {
        (Some(x), Some(y)) => on_screen(app, kind, (x, y)),
        _ => default_at(app, kind),
    };
    let view = ensure(app, kind).await?;
    let (w, h) = window_size(kind);
    view.set_size(tauri::LogicalSize::new(w, h)).map_err(err)?;
    view.set_position(tauri::LogicalPosition::new(at.0, at.1)).map_err(err)?;
    if !view.is_visible().unwrap_or(false) {
        floating::memory_target(&view, false);
        floating::reveal(&view)?;
    }
    Ok(())
}

/// Quita un widget del escritorio: deja de estar encendido y su ventana se destruye (su nota o su duración se quedan).
pub fn disable(app: &AppHandle, kind: &str) -> Result<(), String> {
    change(|v| {
        if let Some(on) = v["on"].as_object_mut() {
            on.remove(kind);
        }
    })?;
    if let Some(view) = app.get_webview_window(&label_of(kind)) {
        let _ = view.destroy();
    }
    logs::info("host", "widget.off", "Widget quitado del escritorio", json!({ "kind": kind }));
    tell_organizer(app);
    Ok(())
}
/// ADR-036 · antes de reiniciar por la caída de WebView2: guarda dónde está cada widget visible, por si se movió sin
/// soltarlo (al soltar ya se guarda). Los que no tienen ventana o están ocultos conservan su sitio guardado.
pub fn remember_positions(app: &AppHandle) {
    let mut seen = vec![];
    for kind in enabled() {
        let Some(view) = app.get_webview_window(&label_of(kind)) else { continue };
        if !view.is_visible().unwrap_or(false) {
            continue;
        }
        let (Ok(p), Ok(s)) = (view.outer_position(), view.scale_factor()) else { continue };
        seen.push((kind, (p.x as f64 / s).round(), (p.y as f64 / s).round()));
    }
    if seen.is_empty() {
        return;
    }
    let _ = change(|v| {
        for (kind, x, y) in &seen {
            if v["on"].get(*kind).is_some() {
                v["on"][*kind] = json!({ "x": x, "y": y });
            }
        }
    });
}
async fn enable(app: &AppHandle, kind: &str) -> Result<(), String> {
    // ADR-032 · un widget está en un solo sitio: si estaba en un organizador, sale de él.
    crate::organizer::forget_widget(kind)?;
    change(|v| {
        if v["on"].get(kind).is_none() {
            v["on"][kind] = Value::Null;
        }
    })?;
    show(app, kind).await?;
    logs::info("host", "widget.on", "Widget puesto en el escritorio", json!({ "kind": kind }));
    tell_organizer(app);
    Ok(())
}
/// ADR-032 · cambió el tamaño de las celdas: cada widget del escritorio toma su tramo nuevo.
pub fn resize_all(app: &AppHandle) {
    for kind in enabled() {
        if let Some(view) = app.get_webview_window(&label_of(kind)) {
            let (w, h) = window_size(kind);
            let _ = view.set_size(tauri::LogicalSize::new(w, h));
        }
    }
}
/// Dónde está cada widget encendido (px lógicos de su ventana) y su tamaño en celdas: el modo organizar los dibuja.
fn placed(app: &AppHandle) -> Value {
    let v = load();
    let mut out = serde_json::Map::new();
    for kind in enabled() {
        let (w, h) = size_of(kind);
        let (ww, wh) = window_size(kind);
        // Sin sitio guardado (aún no se ha movido): donde está su ventana de verdad.
        let at = match app.get_webview_window(&label_of(kind)).and_then(|view| Some((view.outer_position().ok()?, view.scale_factor().ok()?))) {
            Some((p, s)) if v["on"][kind]["x"].is_null() => json!({ "x": p.x as f64 / s, "y": p.y as f64 / s }),
            _ => v["on"][kind].clone(),
        };
        out.insert(kind.into(), json!({ "at": at, "cells": [w, h], "window": [ww, wh], "room": ROOM, "sizes": sizes(kind) }));
    }
    Value::Object(out)
}
/// Pone un widget en un sitio (px lógicos de su ventana) y, si se da, en otro tamaño. Lo usan el modo organizar y
/// el menú «Tamaño».
async fn put(app: &AppHandle, kind: &str, at: Option<(f64, f64)>, cells: Option<(u32, u32)>) -> Result<(), String> {
    if let Some(c) = cells {
        if !sizes(kind).contains(&c) {
            return Err("invalid-request".into());
        }
        change(|v| v["size"][kind] = json!([c.0, c.1]))?;
    }
    if let Some((x, y)) = at {
        change(|v| {
            if v["on"].get(kind).is_some() {
                v["on"][kind] = json!({ "x": x, "y": y });
            }
        })?;
    }
    if let Some(view) = app.get_webview_window(&label_of(kind)) {
        let (w, h) = window_size(kind);
        view.set_size(tauri::LogicalSize::new(w, h)).map_err(err)?;
        if let Some((x, y)) = at {
            view.set_position(tauri::LogicalPosition::new(x, y)).map_err(err)?;
        }
        let _ = view.eval("window.dispatchEvent(new Event('nx-widget-size'))");
    }
    tell_organizer(app);
    Ok(())
}
fn tell_organizer(app: &AppHandle) {
    if let Some(org) = app.get_webview_window("organize") {
        let _ = org.eval("window.dispatchEvent(new Event('nx-widgets'))");
    }
}

/// Al arrancar: vuelven los widgets que estaban en el escritorio.
pub fn restore(app: &AppHandle) {
    let handle = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_millis(1800)).await;
        for kind in enabled() {
            if let Err(e) = show(&handle, kind).await {
                logs::warn("host", "widget.restore", "Un widget no pudo volver al escritorio", json!({ "kind": kind, "code": e }));
            }
        }
    });
}

/// Espacio libre de la unidad del sistema (bytes): lo único nuevo que lee el widget Equipo.
#[cfg(windows)]
fn disk() -> Option<(u64, u64, String)> {
    use windows::core::HSTRING;
    use windows::Win32::Storage::FileSystem::GetDiskFreeSpaceExW;
    let drive = std::env::var("SystemDrive").ok().filter(|d| d.len() == 2 && d.ends_with(':')).unwrap_or_else(|| "C:".into());
    let (mut free, mut total) = (0u64, 0u64);
    unsafe { GetDiskFreeSpaceExW(&HSTRING::from(format!("{drive}\\")), Some(&mut free), Some(&mut total), None) }.ok()?;
    Some((free, total, drive))
}
#[cfg(not(windows))]
fn disk() -> Option<(u64, u64, String)> {
    None
}

/// Uso del procesador entre esta lectura y la anterior (0-100). La primera lectura no tiene con qué comparar.
static CPU: Mutex<Option<(u64, u64)>> = Mutex::new(None);
#[cfg(windows)]
fn cpu() -> Option<u8> {
    use windows::Win32::Foundation::FILETIME;
    use windows::Win32::System::Threading::GetSystemTimes;
    let (mut idle, mut kernel, mut user) = (FILETIME::default(), FILETIME::default(), FILETIME::default());
    unsafe { GetSystemTimes(Some(&mut idle), Some(&mut kernel), Some(&mut user)) }.ok()?;
    let n = |f: FILETIME| ((f.dwHighDateTime as u64) << 32) | f.dwLowDateTime as u64;
    // El tiempo de núcleo incluye el ocioso.
    let (idle, busy_all) = (n(idle), n(kernel) + n(user));
    let mut last = CPU.lock().ok()?;
    let before = last.replace((idle, busy_all))?;
    let (di, dt) = (idle.saturating_sub(before.0), busy_all.saturating_sub(before.1));
    (dt > 0).then(|| (100. * (1. - di as f64 / dt as f64)).round().clamp(0., 100.) as u8)
}
#[cfg(not(windows))]
fn cpu() -> Option<u8> {
    None
}
/// Memoria física en uso y total, en bytes.
#[cfg(windows)]
fn memory() -> Option<(u64, u64)> {
    use windows::Win32::System::SystemInformation::{GlobalMemoryStatusEx, MEMORYSTATUSEX};
    let mut m = MEMORYSTATUSEX { dwLength: std::mem::size_of::<MEMORYSTATUSEX>() as u32, ..Default::default() };
    unsafe { GlobalMemoryStatusEx(&mut m) }.ok()?;
    Some((m.ullTotalPhys.saturating_sub(m.ullAvailPhys), m.ullTotalPhys))
}
#[cfg(not(windows))]
fn memory() -> Option<(u64, u64)> {
    None
}

/// ADR-034 · el programa que más memoria usa, sumando todos sus procesos (memoria privada en uso, la que enseña el
/// Administrador de tareas): su nombre para mostrar y los bytes. Se vuelve a mirar como mucho cada 10 s, solo mientras
/// Equipo lo enseña; no se guarda ni se anota en ningún registro.
#[cfg(windows)]
fn top_memory() -> Option<(String, u64)> {
    use std::{collections::HashMap, time::Instant};
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::Diagnostics::ToolHelp::{CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS};
    use windows::Win32::System::ProcessStatus::{K32GetProcessMemoryInfo, PROCESS_MEMORY_COUNTERS_EX2};
    use windows::Win32::System::Threading::{OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION};
    type Seen = (Instant, Option<(String, u64)>);
    static LAST: Mutex<Option<Seen>> = Mutex::new(None);
    let mut last = LAST.lock().ok()?;
    if let Some((_, known)) = last.as_ref().filter(|(at, _)| at.elapsed() < Duration::from_secs(10)) {
        return known.clone();
    }
    let mut by_name: HashMap<String, (u64, u64, u32)> = HashMap::new(); // total, el mayor y su proceso
    unsafe {
        let snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0).ok()?;
        let mut e = PROCESSENTRY32W { dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32, ..Default::default() };
        let mut more = Process32FirstW(snap, &mut e).is_ok();
        while more {
            if let Ok(p) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, e.th32ProcessID) {
                let size = std::mem::size_of::<PROCESS_MEMORY_COUNTERS_EX2>() as u32;
                let mut m = PROCESS_MEMORY_COUNTERS_EX2 { cb: size, ..Default::default() };
                if K32GetProcessMemoryInfo(p, &mut m as *mut _ as *mut _, size).as_bool() {
                    let len = e.szExeFile.iter().position(|c| *c == 0).unwrap_or(e.szExeFile.len());
                    let used = m.PrivateWorkingSetSize as u64;
                    let sum = by_name.entry(String::from_utf16_lossy(&e.szExeFile[..len])).or_insert((0, 0, e.th32ProcessID));
                    sum.0 += used;
                    if used > sum.1 {
                        (sum.1, sum.2) = (used, e.th32ProcessID);
                    }
                }
                let _ = CloseHandle(p);
            }
            more = Process32NextW(snap, &mut e).is_ok();
        }
        let _ = CloseHandle(snap);
    }
    let found = by_name.into_iter().max_by_key(|(_, v)| v.0).filter(|(_, v)| v.0 > 0).map(|(exe, (total, _, pid))| {
        let stem = exe.strip_suffix(".exe").or_else(|| exe.strip_suffix(".EXE")).unwrap_or(&exe).to_owned();
        (product_name(pid).unwrap_or(stem).chars().take(48).collect(), total)
    });
    *last = Some((Instant::now(), found.clone()));
    found
}
#[cfg(not(windows))]
fn top_memory() -> Option<(String, u64)> {
    None
}
/// Cómo se llama un programa para quien lo usa («Google Chrome»): la descripción que trae su ejecutable.
#[cfg(windows)]
fn product_name(pid: u32) -> Option<String> {
    use windows::core::{HSTRING, PWSTR};
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::Storage::FileSystem::{GetFileVersionInfoSizeW, GetFileVersionInfoW, VerQueryValueW};
    use windows::Win32::System::Threading::{OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION};
    unsafe {
        let p = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
        let mut path = vec![0u16; 1024];
        let mut len = path.len() as u32;
        let asked = QueryFullProcessImageNameW(p, PROCESS_NAME_WIN32, PWSTR(path.as_mut_ptr()), &mut len);
        let _ = CloseHandle(p);
        asked.ok()?;
        let path = HSTRING::from_wide(&path[..len as usize]);
        let size = GetFileVersionInfoSizeW(&path, None);
        if size == 0 {
            return None;
        }
        let mut info = vec![0u8; size as usize];
        GetFileVersionInfoW(&path, None, size, info.as_mut_ptr().cast()).ok()?;
        let (mut at, mut n) = (std::ptr::null_mut(), 0u32);
        if !VerQueryValueW(info.as_ptr().cast(), &HSTRING::from("\\VarFileInfo\\Translation"), &mut at, &mut n).as_bool() || n < 4 {
            return None;
        }
        let (lang, page) = (*(at as *const u16), *(at as *const u16).add(1));
        let key = HSTRING::from(format!("\\StringFileInfo\\{lang:04x}{page:04x}\\FileDescription"));
        if !VerQueryValueW(info.as_ptr().cast(), &key, &mut at, &mut n).as_bool() || n == 0 {
            return None;
        }
        let text = String::from_utf16_lossy(std::slice::from_raw_parts(at as *const u16, n as usize));
        let text = text.trim_matches(|c: char| c == '\0' || c.is_whitespace()).to_owned();
        (!text.is_empty()).then_some(text)
    }
}

/// `list` / `set` llegan del Espacio de trabajo; `read` / `save` / `move` / `end` / `close` / `load` de cada widget,
/// y solo sobre sí mismo. Posiciones: px lógicos de la esquina superior izquierda de la ventana.
async fn stats(with_top: bool) -> Result<Value, String> {
    let (used, total) = memory().unwrap_or((0, 0));
    // Recorrer los procesos tarda unos milisegundos: fuera del hilo de los comandos, y solo si el tamaño lo enseña.
    let top = if with_top { tauri::async_runtime::spawn_blocking(top_memory).await.ok().flatten() } else { None };
    Ok(json!({
        "top": top.map(|(name, bytes)| json!({ "name": name, "bytes": bytes })),
        "cpu": cpu(),
        "memory": if total > 0 { json!({ "used": used, "total": total }) } else { Value::Null },
        "disk": disk().map(|(free, total, drive)| json!({ "free": free, "total": total, "drive": drive })),
    }))
}

#[tauri::command]
pub async fn desk_widget(window: WebviewWindow, op: String, kind: Option<String>, on: Option<bool>, x: Option<f64>, y: Option<f64>, data: Option<Value>) -> Result<Value, String> {
    let app = window.app_handle();
    let label = window.label().to_owned();
    if label == "organize" || label == "arrange" {
        let kind_arg = || kind.as_deref().and_then(|k| KINDS.iter().copied().find(|x| *x == k)).ok_or("invalid-request");
        return match op.as_str() {
            "list" => Ok(json!({ "on": enabled(), "placed": placed(app), "inside": crate::organizer::widget_homes() })),
            // ADR-032 · «Listo» del modo organizar: sitio (x, y lógicos de la ventana) y, en data, el tamaño en celdas.
            "place" => {
                let k = kind_arg()?;
                let at = match (x, y) {
                    (Some(x), Some(y)) if x.is_finite() && y.is_finite() && x.abs() < 1e5 && y.abs() < 1e5 => Some((x.round(), y.round())),
                    _ => None,
                };
                let cells = data.as_ref().and_then(|d| Some((d["cells"][0].as_u64()? as u32, d["cells"][1].as_u64()? as u32)));
                put(app, k, at, cells).await?;
                Ok(json!({ "on": enabled(), "placed": placed(app) }))
            }
            "set" if label == "organize" => {
                let kind = kind_arg()?;
                if on.ok_or("invalid-request")? { enable(app, kind).await? } else { disable(app, kind)? }
                Ok(json!({ "on": enabled() }))
            }
            _ => Err("unsupported-operation".into()),
        };
    }
    // ADR-032 · dentro de un organizador, el panel dibuja el widget: lee y guarda lo suyo (nada más).
    if let Some(inside) = crate::organizer::embedded_kind(&label, kind.as_deref()) {
        return match op.as_str() {
            "read" => Ok(load()["data"][inside].clone()),
            "save" => {
                let data = data.filter(Value::is_object).ok_or("invalid-request")?;
                if data.to_string().len() > MAX_DATA {
                    return Err("too-large".into());
                }
                change(|v| v["data"][inside] = data)?;
                Ok(Value::Null)
            }
            "load" if inside == "stats" => stats(data.is_some_and(|d| d["top"] == true)).await,
            _ => Err("unsupported-operation".into()),
        };
    }
    let mine = kind_of(&label).ok_or("invalid-window")?;
    let at = match (x, y) {
        (Some(x), Some(y)) if x.is_finite() && y.is_finite() && x.abs() < 1e5 && y.abs() < 1e5 => Some((x.round(), y.round())),
        _ => None,
    };
    match op.as_str() {
        "read" => Ok(load()["data"][mine].clone()),
        "save" => {
            let data = data.filter(Value::is_object).ok_or("invalid-request")?;
            if data.to_string().len() > MAX_DATA {
                return Err("too-large".into());
            }
            change(|v| v["data"][mine] = data)?;
            Ok(Value::Null)
        }
        "move" | "end" => {
            let (mut x, mut y) = at.ok_or("invalid-request")?;
            // ADR-032 · al soltarlo, el vidrio toma la celda más cercana (con Alt, donde se suelte).
            let settings = crate::grid::current();
            if op == "end" && settings.snap && !crate::grid::alt_down() {
                (x, y) = crate::grid::snap_logical(app, &settings, (x, y), window_size(mine), ROOM);
            }
            window.set_position(tauri::LogicalPosition::new(x, y)).map_err(err)?;
            if op == "end" {
                change(|v| {
                    if v["on"].get(mine).is_some() {
                        v["on"][mine] = json!({ "x": x, "y": y });
                    }
                })?;
            }
            Ok(Value::Null)
        }
        "close" => {
            disable(app, mine)?;
            Ok(Value::Null)
        }
        // ADR-032 · «Tamaño»: sin x/y, lo que tiene y lo que puede tener; con x = columnas, y = filas, lo cambia. El
        // vidrio conserva su esquina de arriba a la izquierda.
        "size" => {
            if let (Some(w), Some(h)) = (x, y) {
                if !(1. ..=8.).contains(&w) || !(1. ..=8.).contains(&h) {
                    return Err("invalid-request".into());
                }
                put(app, mine, None, Some((w as u32, h as u32))).await?;
            }
            let (w, h) = size_of(mine);
            Ok(json!({ "cells": [w, h], "sizes": sizes(mine) }))
        }
        // Equipo lee el equipo él mismo: el agente de NexDock solo corre con la barra Taskbar, y el widget también
        // tiene que funcionar con NexDock clásico.
        "load" if mine == "stats" => stats(data.is_some_and(|d| d["top"] == true)).await,
        // ADR-034 · Accesos: cuándo se abrió cada acceso (identificador interno → hora).
        "recent" if mine == "links" => Ok(crate::recent::all()),
        _ => Err("unsupported-operation".into()),
    }
}

/// Lo único que un widget pide a la biblioteca: el estilo (todos) y, Accesos, las referencias del contenedor que
/// muestra y abrirlas con un clic. Nunca crea, cambia ni quita nada.
pub fn may_ask(label: &str, op: &str, category: bool) -> bool {
    match kind_of(label) {
        Some("links") => op == "manifest" || (matches!(op, "page" | "open") && !category),
        Some(_) => op == "manifest",
        None => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn labels_only_name_known_widgets() {
        assert_eq!(kind_of("widget-clock"), Some("clock"));
        assert_eq!(kind_of("widget-note"), Some("note"));
        assert_eq!(kind_of("widget-"), None);
        assert_eq!(kind_of("widget-clockx"), None);
        assert_eq!(kind_of("player"), None);
        assert_eq!(label_of("links"), "widget-links");
    }

    #[test]
    fn what_is_saved_is_cleaned() {
        let raw = json!({
            "on": { "clock": { "x": 10.4, "y": -3.6 }, "timer": null, "evil": { "x": 1, "y": 2 }, "note": { "x": "a" }, "stats": { "x": 1e9, "y": 0 } },
            "data": { "note": { "text": "hola" }, "links": "no", "paths": { "a": "C:\\x" } }
        });
        let v = normalize(&raw);
        assert_eq!(v["on"]["clock"], json!({ "x": 10.0, "y": -4.0 }));
        assert!(v["on"]["timer"].is_null() && v["on"].get("timer").is_some());
        assert!(v["on"].get("evil").is_none());
        assert!(v["on"]["note"].is_null());
        assert!(v["on"]["stats"].is_null());
        assert_eq!(v["data"]["note"]["text"], "hola");
        assert!(v["data"].get("links").is_none() && v["data"].get("paths").is_none());
    }

    #[cfg(windows)]
    #[test]
    fn the_busiest_program_has_a_name_and_a_size() {
        let (name, bytes) = top_memory().expect("some program uses memory");
        assert!(!name.is_empty() && !name.contains('\\') && bytes > 1024 * 1024, "{name} {bytes}");
    }

    #[test]
    fn eight_long_notes_fit() {
        let notes: Vec<Value> = (0..8).map(|_| json!({ "text": "ñ".repeat(8000), "at": 1 })).collect();
        let v = normalize(&json!({ "data": { "note": { "notes": notes } } }));
        assert_eq!(v["data"]["note"]["notes"].as_array().map(Vec::len), Some(8));
    }

    #[test]
    fn a_huge_note_is_not_kept() {
        let big = "x".repeat(MAX_DATA + 10);
        let v = normalize(&json!({ "data": { "note": { "text": big } } }));
        assert!(v["data"].get("note").is_none());
    }

    #[test]
    fn widgets_only_read_the_library() {
        for kind in KINDS {
            let label = label_of(kind);
            assert!(may_ask(&label, "manifest", false), "{kind}");
            for op in ["setUi", "remove", "rename", "createGroup", "deleteGroup", "moveItem", "import", "removeItems", "searchAll"] {
                assert!(!may_ask(&label, op, false), "{kind} {op}");
            }
        }
        assert!(may_ask("widget-links", "page", false) && may_ask("widget-links", "open", false));
        assert!(!may_ask("widget-links", "page", true) && !may_ask("widget-links", "open", true));
        assert!(!may_ask("widget-note", "open", false) && !may_ask("widget-clock", "page", false));
        assert!(!may_ask("player", "manifest", false));
    }
}
