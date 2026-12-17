//! mockups-estilos-logo (approved 2026-12-16) · The user's own picture or GIF for NexDock's «Logo» module.
//!
//! The picture is dropped on the logo or chosen with «Elegir imagen o GIF…». NexSpace keeps a **copy** in its data
//! folder (`<data>/logo/logo-<hash>.<ext>`), so the logo survives if the original is moved or deleted; the original is
//! only read, never moved, renamed or changed. Only PNG, JPEG, WebP and GIF (checked by their first bytes, not by the
//! name) up to 20 MB. Only one copy is kept: choosing another picture or going back to NexSpace's logo removes the
//! previous one (files of this folder that NexSpace wrote, by their name pattern; nothing else is touched).
//!
//! While a file is dragged over the bar, the dock is told where it is and whether it is a picture, so the logo can
//! light up («Suelta para usarla»); the paths stay here and the page only gets a token to take the dropped one.

use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};

use serde_json::json;
use tauri::{DragDropEvent, Manager, WebviewWindow};

use crate::logs;

/// Biggest picture accepted (bytes).
pub const MAX_BYTES: u64 = 20 * 1024 * 1024;
static DIR: OnceLock<PathBuf> = OnceLock::new();
/// Files over the dock right now (and the token of the last drop).
static PENDING: Mutex<Option<(u64, Vec<PathBuf>)>> = Mutex::new(None);
static SERIAL: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

/// Called once at startup with NexSpace's data root.
pub fn open(root: &Path) {
    let _ = DIR.set(root.join("logo"));
}

fn dir() -> Result<&'static PathBuf, String> {
    DIR.get().ok_or_else(|| "logo-unavailable".to_owned())
}

/// What a file is, from its first bytes: (extension, MIME type).
pub fn sniff(head: &[u8]) -> Option<(&'static str, &'static str)> {
    if head.starts_with(&[0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A]) {
        Some(("png", "image/png"))
    } else if head.starts_with(&[0xFF, 0xD8, 0xFF]) {
        Some(("jpg", "image/jpeg"))
    } else if head.starts_with(b"GIF87a") || head.starts_with(b"GIF89a") {
        Some(("gif", "image/gif"))
    } else if head.len() >= 12 && &head[0..4] == b"RIFF" && &head[8..12] == b"WEBP" {
        Some(("webp", "image/webp"))
    } else {
        None
    }
}

/// By the name only (to light the logo while dragging, before anything is read).
fn looks_like_picture(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| matches!(e.to_ascii_lowercase().as_str(), "png" | "jpg" | "jpeg" | "webp" | "gif"))
}

/// Names NexSpace gives its copies (the same rule as `LOGO_FILE` in engine/taskbar.ts).
pub fn is_copy_name(name: &str) -> bool {
    let Some(rest) = name.strip_prefix("logo-") else { return false };
    let Some((hash, ext)) = rest.split_once('.') else { return false };
    (8..=32).contains(&hash.len())
        && hash.bytes().all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase())
        && matches!(ext, "png" | "jpg" | "jpeg" | "webp" | "gif")
}

fn fnv(bytes: &[u8]) -> u64 {
    let mut h: u64 = 0xcbf2_9ce4_8422_2325;
    for b in bytes {
        h ^= *b as u64;
        h = h.wrapping_mul(0x0000_0100_0000_01b3);
    }
    h
}

/// Copies a picture into `dir` and removes the earlier copies. Returns the new file name.
pub fn copy_into(dir: &Path, source: &Path) -> Result<String, String> {
    let meta = std::fs::metadata(source).map_err(|_| "logo-missing".to_owned())?;
    if !meta.is_file() {
        return Err("logo-missing".into());
    }
    if meta.len() > MAX_BYTES {
        return Err("logo-too-big".into());
    }
    let bytes = std::fs::read(source).map_err(|_| "logo-read".to_owned())?;
    if bytes.len() as u64 > MAX_BYTES {
        return Err("logo-too-big".into());
    }
    let (ext, _) = sniff(&bytes[..bytes.len().min(16)]).ok_or_else(|| "logo-format".to_owned())?;
    std::fs::create_dir_all(dir).map_err(|_| "logo-write".to_owned())?;
    let name = format!("logo-{:016x}.{ext}", fnv(&bytes) ^ logs::now_ms());
    let tmp = dir.join(format!("{name}.tmp"));
    std::fs::write(&tmp, &bytes).map_err(|_| "logo-write".to_owned())?;
    std::fs::rename(&tmp, dir.join(&name)).map_err(|_| {
        let _ = std::fs::remove_file(&tmp);
        "logo-write".to_owned()
    })?;
    remove_copies(dir, Some(&name));
    Ok(name)
}

/// Removes NexSpace's copies in `dir` (all but `keep`). Only names NexSpace writes.
pub fn remove_copies(dir: &Path, keep: Option<&str>) {
    let Ok(list) = std::fs::read_dir(dir) else { return };
    for e in list.flatten() {
        let name = e.file_name().to_string_lossy().into_owned();
        if Some(name.as_str()) != keep && (is_copy_name(&name) || name.strip_suffix(".tmp").is_some_and(is_copy_name)) {
            let _ = std::fs::remove_file(e.path());
        }
    }
}

const B64: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
pub fn base64(bytes: &[u8]) -> String {
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let n = (chunk[0] as u32) << 16 | (*chunk.get(1).unwrap_or(&0) as u32) << 8 | *chunk.get(2).unwrap_or(&0) as u32;
        out.push(B64[(n >> 18) as usize & 63] as char);
        out.push(B64[(n >> 12) as usize & 63] as char);
        out.push(if chunk.len() > 1 { B64[(n >> 6) as usize & 63] as char } else { '=' });
        out.push(if chunk.len() > 2 { B64[n as usize & 63] as char } else { '=' });
    }
    out
}

fn bar_only(window: &WebviewWindow) -> Result<(), String> {
    if matches!(window.label(), "dock" | "dockpanel") {
        Ok(())
    } else {
        Err("not-allowed".into())
    }
}

fn store(source: &Path) -> Result<String, String> {
    let dir = dir()?;
    let result = copy_into(dir, source);
    match &result {
        Ok(name) => logs::info("host", "logo.set", "Imagen propia del logo guardada", json!({ "file": name })),
        Err(code) => logs::warn("host", "logo.refused", "Imagen del logo no admitida", json!({ "code": code })),
    }
    result
}

/// A file dropped on the dock: the page asks for it with the token it was given (only when it fell on the logo).
#[tauri::command]
pub async fn logo_take(window: WebviewWindow, token: u64) -> Result<String, String> {
    bar_only(&window)?;
    let path = {
        let pending = PENDING.lock().map_err(|_| "logo-unavailable".to_owned())?;
        match pending.as_ref() {
            Some((t, paths)) if *t == token && paths.len() == 1 => paths[0].clone(),
            Some((t, _)) if *t == token => return Err("logo-many".into()),
            _ => return Err("logo-missing".into()),
        }
    };
    tauri::async_runtime::spawn_blocking(move || store(&path)).await.map_err(|_| "logo-write".to_owned())?
}

/// «Elegir imagen o GIF…». `None` when the dialog is closed. The menu closes as soon as the dialog takes the focus, so
/// the dialog belongs to NexDock and NexDock is told the result (it saves the picture, or shows what was wrong on the logo).
#[tauri::command]
pub async fn logo_pick(window: WebviewWindow) -> Result<Option<String>, String> {
    bar_only(&window)?;
    let dock = window.app_handle().get_webview_window("dock");
    let owner = dock.clone().unwrap_or_else(|| window.clone());
    let picked = tauri::async_runtime::spawn_blocking(move || {
        rfd::FileDialog::new()
            .set_parent(&owner)
            .set_title("Imagen o GIF para el logo de NexDock")
            .add_filter("Imágenes y GIF", &["png", "jpg", "jpeg", "webp", "gif"])
            .pick_file()
    })
    .await
    .map_err(|_| "logo-unavailable".to_owned())?;
    let Some(path) = picked else { return Ok(None) };
    let result = tauri::async_runtime::spawn_blocking(move || store(&path)).await.map_err(|_| "logo-write".to_owned())?;
    if let Some(dock) = dock {
        let detail = match &result {
            Ok(name) => json!({ "name": name }),
            Err(code) => json!({ "error": code }),
        };
        let _ = dock.eval(format!("window.dispatchEvent(new CustomEvent('nx-logo-picked',{{detail:{detail}}}))"));
    }
    result.map(Some)
}

/// The copy as a `data:` URL, for the bar (read once and kept by the page).
#[tauri::command]
pub async fn logo_read(window: WebviewWindow, name: String) -> Result<String, String> {
    bar_only(&window)?;
    if !is_copy_name(&name) {
        return Err("logo-missing".into());
    }
    let path = dir()?.join(&name);
    tauri::async_runtime::spawn_blocking(move || {
        let bytes = std::fs::read(&path).map_err(|_| "logo-missing".to_owned())?;
        let (_, mime) = sniff(&bytes[..bytes.len().min(16)]).ok_or_else(|| "logo-format".to_owned())?;
        Ok(format!("data:{mime};base64,{}", base64(&bytes)))
    })
    .await
    .map_err(|_| "logo-read".to_owned())?
}

/// «Volver al logo de NexSpace»: the copy is removed.
#[tauri::command]
pub fn logo_clear(window: WebviewWindow) -> Result<(), String> {
    bar_only(&window)?;
    remove_copies(dir()?, None);
    logs::info("host", "logo.cleared", "Vuelve el logo de NexSpace", json!({}));
    Ok(())
}

/// «Mover» in the logo's menu: NexDock gets the focus back and lifts the logo for the keyboard (arrows, Space, Escape).
#[tauri::command]
pub fn logo_move(window: WebviewWindow) -> Result<(), String> {
    bar_only(&window)?;
    let dock = window.app_handle().get_webview_window("dock").ok_or_else(|| "logo-unavailable".to_owned())?;
    let _ = dock.set_focus();
    dock.eval("window.dispatchEvent(new CustomEvent('nx-logo-move'))").map_err(|e| e.to_string())
}

/// Files dragged over the dock window: tell the page where and whether it is one picture (it decides if it is over
/// the logo). The paths are kept here for `logo_take`.
pub fn drag(win: &tauri::Window, event: &DragDropEvent) {
    let Some(view) = win.app_handle().get_webview_window(win.label()) else { return };
    let scale = win.scale_factor().unwrap_or(1.0);
    let (phase, at, token) = match event {
        DragDropEvent::Enter { paths, position } => {
            if let Ok(mut p) = PENDING.lock() {
                *p = Some((0, paths.clone()));
            }
            ("over", Some(*position), 0)
        }
        DragDropEvent::Over { position } => ("over", Some(*position), 0),
        DragDropEvent::Drop { paths, position } => {
            let token = SERIAL.fetch_add(1, std::sync::atomic::Ordering::Relaxed) + 1;
            if let Ok(mut p) = PENDING.lock() {
                *p = Some((token, paths.clone()));
            }
            ("drop", Some(*position), token)
        }
        DragDropEvent::Leave => ("leave", None, 0),
        _ => return,
    };
    let ok = PENDING
        .lock()
        .ok()
        .and_then(|p| p.as_ref().map(|(_, paths)| paths.len() == 1 && looks_like_picture(&paths[0])))
        .unwrap_or(false);
    let detail = json!({
        "phase": phase,
        "x": at.map(|p| p.x / scale),
        "y": at.map(|p| p.y / scale),
        "ok": ok,
        "token": token,
    });
    let _ = view.eval(format!("window.dispatchEvent(new CustomEvent('nx-logo-drag',{{detail:{detail}}}))"));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sniffs_by_content() {
        assert_eq!(sniff(&[0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A, 0]).map(|s| s.0), Some("png"));
        assert_eq!(sniff(b"GIF89a....").map(|s| s.0), Some("gif"));
        assert_eq!(sniff(&[0xFF, 0xD8, 0xFF, 0xE0]).map(|s| s.0), Some("jpg"));
        assert_eq!(sniff(b"RIFF\0\0\0\0WEBPVP8 ").map(|s| s.0), Some("webp"));
        assert_eq!(sniff(b"MZ\x90\0 not a picture"), None);
    }

    #[test]
    fn copy_names_are_strict() {
        assert!(is_copy_name("logo-0123456789abcdef.gif"));
        assert!(!is_copy_name("logo-0123456789ABCDEF.gif"));
        assert!(!is_copy_name("logo-../../x.gif"));
        assert!(!is_copy_name("foto.png"));
        assert!(!is_copy_name("logo-0123456789abcdef.exe"));
    }

    #[test]
    fn base64_matches_reference() {
        assert_eq!(base64(b""), "");
        assert_eq!(base64(b"f"), "Zg==");
        assert_eq!(base64(b"fo"), "Zm8=");
        assert_eq!(base64(b"foobar"), "Zm9vYmFy");
    }

    #[test]
    fn copies_without_touching_the_original_and_keeps_one() {
        let root = std::env::temp_dir().join(format!("nexspace-logo-test-{}", logs::now_ms()));
        let src = root.join("origen");
        let dir = root.join("logo");
        std::fs::create_dir_all(&src).unwrap();
        let gif = src.join("prueba.gif");
        let bytes = b"GIF89a\x01\0\x01\0\0\0\0;".to_vec();
        std::fs::write(&gif, &bytes).unwrap();
        // A file of the user's in the same folder is never touched.
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("nota.txt"), b"no es de NexSpace").unwrap();
        let first = copy_into(&dir, &gif).unwrap();
        assert!(is_copy_name(&first));
        assert_eq!(std::fs::read(&gif).unwrap(), bytes, "the original is unchanged");
        let png = src.join("otra.png");
        std::fs::write(&png, [0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A, 1, 2, 3]).unwrap();
        let second = copy_into(&dir, &png).unwrap();
        assert!(second.ends_with(".png"));
        let mut names: Vec<String> = std::fs::read_dir(&dir).unwrap().flatten().map(|e| e.file_name().to_string_lossy().into_owned()).collect();
        names.sort();
        assert_eq!(names, vec![second.clone(), "nota.txt".to_owned()], "only the newest copy is kept");
        assert!(gif.exists() && png.exists(), "originals stay where they were");
        // Not a picture (whatever its name says), and too big.
        let fake = src.join("falsa.png");
        std::fs::write(&fake, b"MZ not a picture").unwrap();
        assert_eq!(copy_into(&dir, &fake), Err("logo-format".to_owned()));
        assert_eq!(copy_into(&dir, &src.join("no-existe.gif")), Err("logo-missing".to_owned()));
        remove_copies(&dir, None);
        assert!(dir.join("nota.txt").exists());
        std::fs::remove_dir_all(&root).unwrap();
    }
}
