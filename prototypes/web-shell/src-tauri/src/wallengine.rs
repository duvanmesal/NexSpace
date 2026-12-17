//! «Colores del fondo de pantalla» with Wallpaper Engine (2026-12-16, user's request after a manual test).
//!
//! Wallpaper Engine does not change the Windows wallpaper: it draws its own over the desktop, so Windows keeps
//! reporting the old picture and never says that it changed. While Wallpaper Engine is running, NexSpace reads, never
//! writes, its `config.json` (the wallpaper chosen for each monitor) and takes the colours from that wallpaper's own
//! preview picture (`preview.jpg`, `preview.gif`…). Nothing of Wallpaper Engine is copied, changed or kept; the logs
//! carry no path or name.

use serde_json::Value;
use std::path::{Path, PathBuf};
use std::time::SystemTime;

const PREVIEW_EXT: [&str; 6] = ["jpg", "jpeg", "png", "gif", "bmp", "webp"];

/// Steam's own folder, as Steam writes it in the user's registry (read only).
fn steam_root() -> Option<PathBuf> {
    use windows::core::w;
    use windows::Win32::System::Registry::{RegGetValueW, HKEY_CURRENT_USER, RRF_RT_REG_SZ};
    let mut buf = vec![0u16; 1024];
    let mut size = (buf.len() * 2) as u32;
    let ok = unsafe { RegGetValueW(HKEY_CURRENT_USER, w!("Software\\Valve\\Steam"), w!("SteamPath"), RRF_RT_REG_SZ, None, Some(buf.as_mut_ptr() as *mut _), Some(&mut size)) };
    if ok.is_err() {
        return None;
    }
    let len = buf.iter().position(|&c| c == 0).unwrap_or(0);
    let text = String::from_utf16_lossy(&buf[..len]);
    (!text.is_empty()).then(|| PathBuf::from(text.replace('/', "\\")))
}

/// The library folders listed in Steam's `libraryfolders.vdf` (`"path"  "D:\\SteamLibrary"`).
pub(crate) fn libraries(vdf: &str) -> Vec<PathBuf> {
    vdf.lines()
        .filter_map(|line| {
            let line = line.trim();
            if !line.to_ascii_lowercase().starts_with("\"path\"") {
                return None;
            }
            let rest = line[6..].trim();
            let value = rest.strip_prefix('"')?.strip_suffix('"')?;
            Some(PathBuf::from(value.replace("\\\\", "\\")))
        })
        .collect()
}

/// `config.json` of Wallpaper Engine, in Steam's folder or in any of its libraries.
pub fn config_path() -> Option<PathBuf> {
    let root = steam_root()?;
    let mut places = vec![root.clone()];
    if let Ok(vdf) = std::fs::read_to_string(root.join("steamapps").join("libraryfolders.vdf")) {
        places.extend(libraries(&vdf));
    }
    places.into_iter().map(|p| p.join("steamapps").join("common").join("wallpaper_engine").join("config.json")).find(|p| p.is_file())
}

/// Whether Wallpaper Engine is drawing the desktop now (its process is running).
pub fn running() -> bool {
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::Diagnostics::ToolHelp::{CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS};
    unsafe {
        let Ok(snap) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else { return false };
        let mut entry = PROCESSENTRY32W { dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32, ..Default::default() };
        let mut found = false;
        if Process32FirstW(snap, &mut entry).is_ok() {
            loop {
                let len = entry.szExeFile.iter().position(|&c| c == 0).unwrap_or(entry.szExeFile.len());
                let name = String::from_utf16_lossy(&entry.szExeFile[..len]).to_ascii_lowercase();
                if name == "wallpaper32.exe" || name == "wallpaper64.exe" {
                    found = true;
                    break;
                }
                if Process32NextW(snap, &mut entry).is_err() {
                    break;
                }
            }
        }
        let _ = CloseHandle(snap);
        found
    }
}

/// The wallpaper chosen for each monitor: (monitor key, wallpaper file).
pub(crate) fn selected(config: &str) -> Vec<(String, PathBuf)> {
    let Ok(json) = serde_json::from_str::<Value>(config) else { return Vec::new() };
    let Some(users) = json.as_object() else { return Vec::new() };
    for user in users.values() {
        let Some(chosen) = user.pointer("/general/wallpaperconfig/selectedwallpapers").and_then(Value::as_object) else { continue };
        let list: Vec<(String, PathBuf)> = chosen
            .iter()
            .filter_map(|(monitor, w)| w.get("file").and_then(Value::as_str).filter(|f| !f.is_empty()).map(|f| (monitor.clone(), PathBuf::from(f))))
            .collect();
        if !list.is_empty() {
            return list;
        }
    }
    Vec::new()
}

/// The wallpaper for the monitor with this device path and position. Wallpaper Engine names monitors either by their
/// device path or as «Monitor0», «Monitor1»…; with one entry (one monitor, or one wallpaper spanned) that one.
pub(crate) fn for_monitor<'a>(list: &'a [(String, PathBuf)], device: &str, index: u32) -> Option<&'a PathBuf> {
    list.iter()
        .find(|(k, _)| k.eq_ignore_ascii_case(device))
        .or_else(|| list.iter().find(|(k, _)| k.eq_ignore_ascii_case(&format!("Monitor{index}"))))
        .or_else(|| list.first())
        .map(|(_, f)| f)
}

/// The preview picture that Wallpaper Engine keeps next to each wallpaper (`preview.jpg`, `preview.gif`…).
pub(crate) fn preview_of(file: &Path) -> Option<PathBuf> {
    let dir = if file.is_dir() { file } else { file.parent()? };
    let mut found: Vec<PathBuf> = std::fs::read_dir(dir)
        .ok()?
        .flatten()
        .map(|e| e.path())
        .filter(|p| {
            p.is_file()
                && p.file_stem().and_then(|s| s.to_str()).is_some_and(|s| s.eq_ignore_ascii_case("preview"))
                && p.extension().and_then(|e| e.to_str()).is_some_and(|e| PREVIEW_EXT.contains(&e.to_ascii_lowercase().as_str()))
        })
        .collect();
    // A still picture first (a GIF is read by its first frame).
    found.sort_by_key(|p| p.extension().and_then(|e| e.to_str()).is_some_and(|e| e.eq_ignore_ascii_case("gif")));
    found.into_iter().next()
}

/// The preview of the wallpaper Wallpaper Engine shows on that monitor, when it is running.
pub fn preview_for(device: &str, index: u32) -> Option<PathBuf> {
    if !running() {
        return None;
    }
    let text = std::fs::read_to_string(config_path()?).ok()?;
    let list = selected(&text);
    preview_of(for_monitor(&list, device, index)?)
}

/// What changes when another wallpaper is chosen, or Wallpaper Engine is opened or closed.
pub fn state() -> (bool, Option<SystemTime>) {
    let on = running();
    let when = config_path().and_then(|p| std::fs::metadata(p).ok()).and_then(|m| m.modified().ok());
    (on, when)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_steam_libraries() {
        let vdf = "\"libraryfolders\"\n{\n\t\"0\"\n\t{\n\t\t\"path\"\t\t\"C:\\\\Program Files (x86)\\\\Steam\"\n\t}\n\t\"1\"\n\t{\n\t\t\"path\"\t\t\"D:\\\\Juegos\\\\Steam\"\n\t\t\"label\"\t\t\"\"\n\t}\n}\n";
        assert_eq!(libraries(vdf), vec![PathBuf::from("C:\\Program Files (x86)\\Steam"), PathBuf::from("D:\\Juegos\\Steam")]);
    }

    #[test]
    fn finds_the_wallpaper_of_each_monitor() {
        // The shape of Wallpaper Engine's config.json (made-up names, never the user's file).
        let config = r#"{ "prueba": { "general": { "wallpaperconfig": { "selectedwallpapers": {
            "Monitor0": { "file": "C:/wp/uno/scene.pkg" },
            "Monitor1": { "file": "C:/wp/dos/video.mp4" } } } } } }"#;
        let list = selected(config);
        assert_eq!(list.len(), 2);
        assert_eq!(for_monitor(&list, "\\\\?\\DISPLAY#X", 1), Some(&PathBuf::from("C:/wp/dos/video.mp4")));
        assert_eq!(for_monitor(&list, "\\\\?\\DISPLAY#X", 0), Some(&PathBuf::from("C:/wp/uno/scene.pkg")));
        // By device path, whatever its position.
        let by_path = selected(r#"{ "u": { "general": { "wallpaperconfig": { "selectedwallpapers": { "\\\\?\\DISPLAY#ABC": { "file": "C:/wp/tres/index.html" } } } } } }"#);
        assert_eq!(for_monitor(&by_path, "\\\\?\\display#abc", 4), Some(&PathBuf::from("C:/wp/tres/index.html")));
        // Nothing chosen, or not JSON: nothing.
        assert!(selected("{}").is_empty());
        assert!(selected("no es json").is_empty());
    }

    #[test]
    fn takes_the_still_preview_next_to_the_wallpaper() {
        let dir = std::env::temp_dir().join(format!("nexspace-we-test-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("scene.pkg"), b"x").unwrap();
        std::fs::write(dir.join("preview.gif"), b"x").unwrap();
        assert_eq!(preview_of(&dir.join("scene.pkg")), Some(dir.join("preview.gif")));
        std::fs::write(dir.join("preview.jpg"), b"x").unwrap();
        assert_eq!(preview_of(&dir.join("scene.pkg")), Some(dir.join("preview.jpg")));
        std::fs::remove_file(dir.join("preview.jpg")).unwrap();
        std::fs::remove_file(dir.join("preview.gif")).unwrap();
        assert_eq!(preview_of(&dir.join("scene.pkg")), None);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
