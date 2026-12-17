//! «Informar de un problema» (plan R3, docs/phase-4/PLAN_REGISTROS_Y_REPORTES.md).
//!
//! The person describes what happened and when; NexSpace shows exactly what the package will contain (preview) and,
//! only after «Crear paquete», writes a .zip in the folder they choose. Nothing is sent anywhere. What is written is
//! the previewed content itself (kept by the host under a token), plus the description.

use crate::logs::{self, read_tail, scrub_value, utc};
use serde_json::{json, Value};
use std::{
    path::{Path, PathBuf},
    sync::Mutex,
};
use tauri::{Manager, WebviewWindow};

const MAX_SPAN_MS: u64 = 3 * 3_600_000;
const MAX_LINES: usize = 5000;
const MAX_DESCRIPTION: usize = 4000;
const MAX_SETTINGS: usize = 16 * 1024;

struct Prepared {
    token: String,
    from: u64,
    to: u64,
    system: Value,
    settings: Value,
    lines: Vec<String>,
}

static PREPARED: Mutex<Option<Prepared>> = Mutex::new(None);
static LAST: Mutex<Option<PathBuf>> = Mutex::new(None);

fn organizer_only(window: &WebviewWindow) -> Result<(), String> {
    if window.label() == "organize" { Ok(()) } else { Err("invalid-window".into()) }
}

/// Lines of the log between two moments (the hour of each line is UTC ISO text, so it compares as text).
pub fn lines_between(all: Vec<String>, from: u64, to: u64) -> Vec<String> {
    let (a, b) = (utc(from), utc(to));
    let mut out: Vec<String> = all
        .into_iter()
        .filter(|l| {
            let t = serde_json::from_str::<Value>(l).ok().and_then(|v| v.get("t").and_then(Value::as_str).map(str::to_owned));
            t.is_some_and(|t| t.as_str() >= a.as_str() && t.as_str() <= b.as_str())
        })
        .collect();
    if out.len() > MAX_LINES {
        out.drain(..out.len() - MAX_LINES);
    }
    out
}

fn system(window: &WebviewWindow) -> Value {
    let app = window.app_handle();
    let support = crate::material::support();
    let primary = app.primary_monitor().ok().flatten().map(|m| *m.position());
    let monitors: Vec<Value> = app
        .available_monitors()
        .unwrap_or_default()
        .iter()
        .map(|m| json!({
            "width": m.size().width, "height": m.size().height, "scale": m.scale_factor(),
            "primary": primary.is_some_and(|p| p == *m.position())
        }))
        .collect();
    json!({
        "nexspace": { "version": app.package_info().version.to_string(), "build": option_env!("NEXSPACE_BUILD_ID").unwrap_or("unversioned") },
        "windows": { "build": support.build, "transparency": support.transparency, "highContrast": support.high_contrast, "composition": support.composition },
        "webview2": tauri::webview_version().ok(),
        "monitors": monitors,
        "created": utc(logs::now_ms())
    })
}

/// Shows what the package will contain. Nothing is written yet.
#[tauri::command]
pub async fn report_preview(window: WebviewWindow, from: u64, to: u64, settings: Value) -> Result<Value, String> {
    organizer_only(&window)?;
    if to <= from || to - from > MAX_SPAN_MS {
        return Err("invalid-range".into());
    }
    let system = system(&window);
    let mut settings = scrub_value(settings, 0);
    if settings.to_string().len() > MAX_SETTINGS {
        settings = json!({"truncated": true});
    }
    let lines = tauri::async_runtime::spawn_blocking(move || {
        logs::flush(std::time::Duration::from_millis(500));
        logs::folder().map(|d| lines_between(read_tail(&d, 50_000), from, to)).unwrap_or_default()
    })
    .await
    .map_err(|e| e.to_string())?;
    let token = format!("{:x}", logs::now_ms() ^ (lines.len() as u64) << 40);
    let view = json!({ "token": token, "from": utc(from), "to": utc(to), "system": system, "settings": settings, "lines": lines });
    *PREPARED.lock().map_err(|e| e.to_string())? = Some(Prepared { token, from, to, system, settings, lines });
    Ok(view)
}

pub fn readme(from: u64, to: u64, now: u64, lines: usize) -> String {
    [
        "Informe de NexSpace".to_owned(),
        format!("Creado: {} (UTC)", utc(now)),
        format!("Franja del registro: {} a {} (UTC), {} líneas", utc(from), utc(to), lines),
        String::new(),
        "Contenido:".to_owned(),
        "- descripcion.txt: lo que escribiste, tal cual.".to_owned(),
        "- sistema.json: versión de NexSpace, de Windows y de WebView2, y los monitores (tamaño y escala).".to_owned(),
        "- ajustes.json: estilo, material y ajustes de NexDock, sin rutas ni nombres de apps o contenedores.".to_owned(),
        "- registro.jsonl: las líneas del registro de esa franja (las rutas y los correos ya están sustituidos).".to_owned(),
        String::new(),
        "NexSpace no ha enviado este archivo a ningún sitio. Revísalo antes de compartirlo.".to_owned(),
    ]
    .join("\r\n")
        + "\r\n"
}

fn files(p: &Prepared, description: &str, now: u64) -> Vec<(String, Vec<u8>)> {
    let description: String = description.chars().take(MAX_DESCRIPTION).collect();
    let pretty = |v: &Value| serde_json::to_string_pretty(v).unwrap_or_default().replace('\n', "\r\n").into_bytes();
    vec![
        ("LEEME.txt".into(), readme(p.from, p.to, now, p.lines.len()).into_bytes()),
        ("descripcion.txt".into(), (description.replace("\r\n", "\n").replace('\n', "\r\n") + "\r\n").into_bytes()),
        ("sistema.json".into(), pretty(&p.system)),
        ("ajustes.json".into(), pretty(&p.settings)),
        ("registro.jsonl".into(), p.lines.iter().map(|l| format!("{l}\r\n")).collect::<String>().into_bytes()),
    ]
}

/// A free name in the folder: never overwrites a file.
pub fn free_name(dir: &Path, now: u64) -> PathBuf {
    let stamp: String = utc(now).chars().filter(|c| c.is_ascii_digit()).take(14).collect();
    let base = format!("NexSpace-informe-{}-{}", &stamp[..8.min(stamp.len())], &stamp[8.min(stamp.len())..]);
    let mut path = dir.join(format!("{base}.zip"));
    let mut n = 2;
    while path.exists() {
        path = dir.join(format!("{base}-{n}.zip"));
        n += 1;
    }
    path
}

/// Writes the package the person saw, in the folder they choose. `null` if they cancelled.
#[tauri::command]
pub async fn report_create(window: WebviewWindow, token: String, description: String) -> Result<Value, String> {
    organizer_only(&window)?;
    let owner = window.clone();
    let picked = tauri::async_runtime::spawn_blocking(move || {
        rfd::FileDialog::new().set_parent(&owner).set_title("Carpeta donde guardar el informe").pick_folder()
    })
    .await
    .map_err(|e| e.to_string())?;
    let Some(dir) = picked.filter(|p| p.is_absolute()) else { return Ok(Value::Null) };
    let now = logs::now_ms();
    let content = {
        let prepared = PREPARED.lock().map_err(|e| e.to_string())?;
        let p = prepared.as_ref().filter(|p| p.token == token).ok_or("preview-expired")?;
        files(p, &description, now)
    };
    let path = free_name(&dir, now);
    std::fs::write(&path, zip(&content, now)).map_err(|_| "write-failed".to_string())?;
    let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    logs::info("host", "report.created", "Paquete de informe creado", json!({"files": content.len()}));
    *LAST.lock().map_err(|e| e.to_string())? = Some(path);
    Ok(json!({ "file": name }))
}

/// Shows the package just created, selected in the Explorer.
#[tauri::command]
pub fn report_reveal(window: WebviewWindow) -> Result<(), String> {
    organizer_only(&window)?;
    let path = LAST.lock().map_err(|e| e.to_string())?.clone().ok_or("no-report")?;
    std::process::Command::new("explorer.exe")
        .arg(format!("/select,{}", path.display()))
        .spawn()
        .map(|_| ())
        .map_err(|_| "open-failed".into())
}

// ───────── .zip without compression (no new dependency) ─────────

pub fn crc32(data: &[u8]) -> u32 {
    let mut crc = 0xFFFF_FFFFu32;
    for &b in data {
        crc ^= u32::from(b);
        for _ in 0..8 {
            crc = if crc & 1 != 0 { (crc >> 1) ^ 0xEDB8_8320 } else { crc >> 1 };
        }
    }
    !crc
}

fn dos_time(ms: u64) -> (u16, u16) {
    let secs = ms / 1000;
    let (y, m, d) = logs::civil(secs / 86_400);
    let rem = secs % 86_400;
    let time = ((rem / 3600) << 11 | (rem % 3600 / 60) << 5 | (rem % 60) / 2) as u16;
    let date = (((y - 1980).max(0) as u32) << 9 | m << 5 | d) as u16;
    (time, date)
}

/// A .zip with every file stored as is (method 0), UTF-8 names.
pub fn zip(files: &[(String, Vec<u8>)], ms: u64) -> Vec<u8> {
    let (time, date) = dos_time(ms);
    let mut out: Vec<u8> = Vec::new();
    let mut central: Vec<u8> = Vec::new();
    let u16le = |v: &mut Vec<u8>, x: u16| v.extend_from_slice(&x.to_le_bytes());
    let u32le = |v: &mut Vec<u8>, x: u32| v.extend_from_slice(&x.to_le_bytes());
    for (name, data) in files {
        let crc = crc32(data);
        let offset = out.len() as u32;
        u32le(&mut out, 0x0403_4b50);
        for x in [20, 0x0800, 0, time, date] {
            u16le(&mut out, x);
        }
        u32le(&mut out, crc);
        u32le(&mut out, data.len() as u32);
        u32le(&mut out, data.len() as u32);
        u16le(&mut out, name.len() as u16);
        u16le(&mut out, 0);
        out.extend_from_slice(name.as_bytes());
        out.extend_from_slice(data);

        u32le(&mut central, 0x0201_4b50);
        for x in [20, 20, 0x0800, 0, time, date] {
            u16le(&mut central, x);
        }
        u32le(&mut central, crc);
        u32le(&mut central, data.len() as u32);
        u32le(&mut central, data.len() as u32);
        u16le(&mut central, name.len() as u16);
        for x in [0, 0, 0, 0] {
            u16le(&mut central, x);
        }
        u32le(&mut central, 0);
        u32le(&mut central, offset);
        central.extend_from_slice(name.as_bytes());
    }
    let start = out.len() as u32;
    let size = central.len() as u32;
    out.extend_from_slice(&central);
    u32le(&mut out, 0x0605_4b50);
    for x in [0, 0, files.len() as u16, files.len() as u16] {
        u16le(&mut out, x);
    }
    u32le(&mut out, size);
    u32le(&mut out, start);
    u16le(&mut out, 0);
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Reads back a stored .zip: names and contents through the central directory, checking every CRC.
    fn unzip(bytes: &[u8]) -> Vec<(String, Vec<u8>)> {
        let r16 = |at: usize| u16::from_le_bytes([bytes[at], bytes[at + 1]]) as usize;
        let r32 = |at: usize| u32::from_le_bytes(bytes[at..at + 4].try_into().unwrap()) as usize;
        let end = bytes.len() - 22;
        assert_eq!(r32(end), 0x0605_4b50);
        let (count, mut at) = (r16(end + 10), r32(end + 16));
        let mut out = Vec::new();
        for _ in 0..count {
            assert_eq!(r32(at), 0x0201_4b50);
            let (crc, size, nlen, local) = (r32(at + 16), r32(at + 24), r16(at + 28), r32(at + 42));
            let name = String::from_utf8(bytes[at + 46..at + 46 + nlen].to_vec()).unwrap();
            assert_eq!(r32(local), 0x0403_4b50);
            let data_at = local + 30 + r16(local + 26) + r16(local + 28);
            let data = bytes[data_at..data_at + size].to_vec();
            assert_eq!(crc32(&data) as usize, crc, "{name}");
            out.push((name, data));
            at += 46 + nlen;
        }
        out
    }

    #[test]
    fn crc_and_zip_round_trip() {
        assert_eq!(crc32(b"123456789"), 0xCBF4_3926);
        let files = vec![("LEEME.txt".to_owned(), "hola · ñ\r\n".as_bytes().to_vec()), ("vacío.json".to_owned(), Vec::new())];
        let bytes = zip(&files, 1_797_411_903_042);
        // NEXSPACE_ZIP_CHECK=<ruta>: leaves the file there so an independent reader (Python zipfile) can open it.
        if let Ok(path) = std::env::var("NEXSPACE_ZIP_CHECK") {
            std::fs::write(path, &bytes).unwrap();
        }
        let back = unzip(&bytes);
        assert_eq!(back, files);
        assert_eq!(dos_time(1_797_411_903_042), ((9 << 11 | 5 << 5 | 1) as u16, ((2026 - 1980) << 9 | 12 << 5 | 16) as u16));
    }

    #[test]
    fn only_the_lines_of_the_chosen_time_and_never_too_many() {
        let at = |s: u64| format!(r#"{{"t":"{}","lvl":"info","ev":"x","n":{s}}}"#, utc(1_797_411_903_000 + s * 1000));
        let all: Vec<String> = (0..10).map(at).chain(["roto".to_owned()]).collect();
        let got = lines_between(all, 1_797_411_903_000 + 3000, 1_797_411_903_000 + 6000);
        assert_eq!(got, (3..=6).map(at).collect::<Vec<_>>());
    }

    #[test]
    fn the_package_has_the_previewed_content_the_description_and_never_overwrites() {
        let p = Prepared { token: "t".into(), from: 0, to: 600_000, system: json!({"a": 1}), settings: json!({"b": 2}), lines: vec!["{\"x\":1}".into()] };
        let f = files(&p, &format!("Se cerró NexDock\nal mover el widget{}", "x".repeat(5000)), 1_000);
        let names: Vec<&str> = f.iter().map(|(n, _)| n.as_str()).collect();
        assert_eq!(names, ["LEEME.txt", "descripcion.txt", "sistema.json", "ajustes.json", "registro.jsonl"]);
        let text = String::from_utf8(f[1].1.clone()).unwrap();
        assert!(text.starts_with("Se cerró NexDock\r\nal mover") && text.chars().count() <= MAX_DESCRIPTION + 3);
        assert_eq!(f[4].1, b"{\"x\":1}\r\n");
        assert!(String::from_utf8(f[0].1.clone()).unwrap().contains("no ha enviado este archivo"));
        let dir = std::env::temp_dir().join(format!("nexspace-report-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let first = free_name(&dir, 1_797_411_903_042);
        assert!(first.ends_with("NexSpace-informe-20261216-090503.zip"), "{first:?}");
        std::fs::write(&first, b"ya existe").unwrap();
        assert!(free_name(&dir, 1_797_411_903_042).ends_with("NexSpace-informe-20261216-090503-2.zip"));
        let _ = std::fs::remove_dir_all(&dir);
    }
}
