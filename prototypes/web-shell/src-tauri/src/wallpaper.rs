//! mockups-gif-adaptativo (approved 2026-12-16) · «Colores del fondo de pantalla».
//!
//! Reads, never writes: which picture each monitor shows (IDesktopWallpaper) and whether a slideshow is on. The
//! picture is decoded by Windows (WIC) straight into a 48 × 27 copy in memory, from which the page takes five
//! colours; nothing is copied to disk, kept or sent anywhere. Logs carry no path or name.
//!
//! When: only after Windows says the desktop wallpaper or the displays changed (WM_SETTINGCHANGE with
//! SPI_SETDESKWALLPAPER, WM_DISPLAYCHANGE), heard by a hidden window of our own that is never shown. Each picture is
//! read once: the result is kept in memory by file, size and date, so a photo that comes back in a slideshow is not
//! decoded again.
//!
//! Wallpaper Engine draws its own wallpaper over the desktop without telling Windows: while it runs, its own preview
//! of the chosen wallpaper is read instead (`wallengine.rs`), and its `config.json` is looked at every 3 s for a new
//! choice, once a page has asked for colours in this session. «Tomar colores de una imagen…» reads a picture the
//! user chooses the same way (reduced in memory, never copied).

use crate::logs;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::ffi::c_void;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{mpsc, Mutex, OnceLock};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager, WebviewWindow};

const W: u32 = 48;
const H: u32 = 27;
/// Each photo of a slideshow folder is read smaller; at most this many photos, spread over the folder.
const CAROUSEL_W: u32 = 24;
const CAROUSEL_H: u32 = 14;
const CAROUSEL_MAX: usize = 16;
const CACHE_MAX: usize = 64;
const IMAGE_EXT: [&str; 9] = ["jpg", "jpeg", "png", "bmp", "gif", "tif", "tiff", "webp", "jfif"];

static CACHE: OnceLock<Mutex<HashMap<String, Vec<u8>>>> = OnceLock::new();
static WATCH: OnceLock<Mutex<mpsc::Sender<()>>> = OnceLock::new();
/// A page asked for the wallpaper's colours in this session: from then on Wallpaper Engine is looked at.
static WANTED: AtomicBool = AtomicBool::new(false);

fn cache() -> &'static Mutex<HashMap<String, Vec<u8>>> {
    CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

/// File, size and date: the same picture, unchanged.
fn key_of(path: &Path, w: u32) -> Option<String> {
    let meta = std::fs::metadata(path).ok()?;
    let modified = meta.modified().ok()?.duration_since(std::time::UNIX_EPOCH).ok()?.as_millis();
    Some(format!("{}|{}|{}|{}", path.display(), meta.len(), modified, w))
}

/// The picture reduced by Windows to `w` × `h` BGRA pixels (read only).
fn decode(path: &Path, w: u32, h: u32) -> windows::core::Result<Vec<u8>> {
    use windows::core::HSTRING;
    use windows::Win32::Foundation::GENERIC_READ;
    use windows::Win32::Graphics::Imaging::{
        CLSID_WICImagingFactory, GUID_WICPixelFormat32bppBGRA, IWICImagingFactory, IWICPalette, WICBitmapDitherTypeNone,
        WICBitmapInterpolationModeFant, WICBitmapPaletteTypeCustom, WICDecodeMetadataCacheOnDemand,
    };
    use windows::Win32::System::Com::{CoCreateInstance, CLSCTX_INPROC_SERVER};
    unsafe {
        let factory: IWICImagingFactory = CoCreateInstance(&CLSID_WICImagingFactory, None, CLSCTX_INPROC_SERVER)?;
        let decoder = factory.CreateDecoderFromFilename(&HSTRING::from(path.as_os_str()), None, GENERIC_READ, WICDecodeMetadataCacheOnDemand)?;
        let frame = decoder.GetFrame(0)?;
        let scaler = factory.CreateBitmapScaler()?;
        scaler.Initialize(&frame, w, h, WICBitmapInterpolationModeFant)?;
        let converter = factory.CreateFormatConverter()?;
        converter.Initialize(&scaler, &GUID_WICPixelFormat32bppBGRA, WICBitmapDitherTypeNone, None::<&IWICPalette>, 0.0, WICBitmapPaletteTypeCustom)?;
        let mut pixels = vec![0u8; (w * h * 4) as usize];
        converter.CopyPixels(std::ptr::null(), w * 4, &mut pixels)?;
        Ok(pixels)
    }
}

/// Cached reduced copy; `None` when the file cannot be read (gone, no codec, no access).
fn sample(path: &Path, w: u32, h: u32) -> Option<(Vec<u8>, bool)> {
    let key = key_of(path, w)?;
    if let Some(hit) = cache().lock().ok()?.get(&key) {
        return Some((hit.clone(), true));
    }
    let pixels = decode(path, w, h).ok()?;
    if let Ok(mut c) = cache().lock() {
        if c.len() >= CACHE_MAX {
            c.clear();
        }
        c.insert(key, pixels.clone());
    }
    Some((pixels, false))
}

/// Up to `CAROUSEL_MAX` pictures of the slideshow, spread evenly over the folder (sorted by name).
fn carousel_files(items: &[PathBuf]) -> Vec<PathBuf> {
    let mut files = Vec::new();
    for item in items {
        if item.is_dir() {
            let Ok(dir) = std::fs::read_dir(item) else { continue };
            let mut found: Vec<PathBuf> = dir
                .flatten()
                .map(|e| e.path())
                .filter(|p| p.is_file() && p.extension().and_then(|e| e.to_str()).is_some_and(|e| IMAGE_EXT.contains(&e.to_ascii_lowercase().as_str())))
                .collect();
            found.sort();
            files.extend(found);
        } else if item.is_file() {
            files.push(item.clone());
        }
        if files.len() > 2000 {
            break;
        }
    }
    spread(files, CAROUSEL_MAX)
}

fn spread<T: Clone>(all: Vec<T>, max: usize) -> Vec<T> {
    if all.len() <= max {
        return all;
    }
    (0..max).map(|i| all[i * all.len() / max].clone()).collect()
}

struct Desktop {
    pixels: Option<Vec<u8>>,
    cached: bool,
    solid: bool,
    slideshow: bool,
    tick_ms: u32,
    carousel: Option<(Vec<u8>, usize)>,
    /// «windows», «wallpaper-engine» or «solid».
    source: &'static str,
}

/// What the monitor whose area holds the point (`x`, `y`, physical pixels) shows.
fn read_desktop(x: i32, y: i32, want_carousel: bool) -> Result<Desktop, String> {
    use windows::core::PWSTR;
    use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize, CLSCTX_ALL, COINIT_APARTMENTTHREADED, COINIT_DISABLE_OLE1DDE};
    use windows::Win32::UI::Shell::{DesktopWallpaper, IDesktopWallpaper, DESKTOP_SLIDESHOW_OPTIONS, DSS_ENABLED, DSS_SLIDESHOW, SIGDN_FILESYSPATH};
    let take = |p: PWSTR| -> String {
        let text = unsafe { p.to_string() }.unwrap_or_default();
        unsafe { CoTaskMemFree(Some(p.0 as *const _)) };
        text
    };
    unsafe {
        let init = CoInitializeEx(None, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE);
        let result = (|| -> Result<Desktop, String> {
            let wall: IDesktopWallpaper = CoCreateInstance(&DesktopWallpaper, None, CLSCTX_ALL).map_err(|_| "wallpaper-unavailable")?;
            // The monitor under the window; else the first one that answers.
            let mut chosen: Option<String> = None;
            let mut index = 0u32;
            let count = wall.GetMonitorDevicePathCount().unwrap_or(0);
            for i in 0..count {
                let Ok(id) = wall.GetMonitorDevicePathAt(i) else { continue };
                let id = take(id);
                let Ok(r) = wall.GetMonitorRECT(&windows::core::HSTRING::from(id.as_str())) else { continue };
                if chosen.is_none() || (x >= r.left && x < r.right && y >= r.top && y < r.bottom) {
                    let inside = x >= r.left && x < r.right && y >= r.top && y < r.bottom;
                    chosen = Some(id);
                    index = i;
                    if inside {
                        break;
                    }
                }
            }
            // Wallpaper Engine running: what it shows on that monitor, by its own preview.
            if let Some(preview) = crate::wallengine::preview_for(chosen.as_deref().unwrap_or(""), index) {
                if let Some((pixels, cached)) = sample(&preview, W, H) {
                    return Ok(Desktop { pixels: Some(pixels), cached, solid: false, slideshow: false, tick_ms: 0, carousel: None, source: "wallpaper-engine" });
                }
            }
            let path = match &chosen {
                Some(id) => wall.GetWallpaper(&windows::core::HSTRING::from(id.as_str())).map(|p| take(p)).unwrap_or_default(),
                None => String::new(),
            };
            let status = wall.GetStatus().map(|s| s.0).unwrap_or(0);
            let slideshow = status & DSS_ENABLED.0 != 0 && status & DSS_SLIDESHOW.0 != 0;
            let mut tick_ms = 0u32;
            if slideshow {
                let mut options = DESKTOP_SLIDESHOW_OPTIONS(0);
                let _ = wall.GetSlideshowOptions(&mut options, &mut tick_ms);
            }
            let mut desktop = Desktop { pixels: None, cached: false, solid: false, slideshow, tick_ms, carousel: None, source: "windows" };
            if !path.is_empty() {
                if let Some((pixels, cached)) = sample(Path::new(&path), W, H) {
                    desktop.pixels = Some(pixels);
                    desktop.cached = cached;
                }
            }
            if desktop.pixels.is_none() {
                // No picture (a solid colour), or one Windows cannot read: the background colour.
                if let Ok(c) = wall.GetBackgroundColor() {
                    let (r, g, b) = ((c.0 & 0xff) as u8, ((c.0 >> 8) & 0xff) as u8, ((c.0 >> 16) & 0xff) as u8);
                    desktop.pixels = Some([b, g, r, 255].repeat(16));
                    desktop.solid = true;
                    desktop.source = "solid";
                }
            }
            if want_carousel && slideshow {
                if let Ok(items) = wall.GetSlideshow() {
                    let mut roots = Vec::new();
                    for i in 0..items.GetCount().unwrap_or(0) {
                        let Ok(item) = items.GetItemAt(i) else { continue };
                        let Ok(name) = item.GetDisplayName(SIGDN_FILESYSPATH) else { continue };
                        roots.push(PathBuf::from(take(name)));
                    }
                    let files = carousel_files(&roots);
                    let mut all = Vec::new();
                    let mut used = 0;
                    for f in &files {
                        if let Some((p, _)) = sample(f, CAROUSEL_W, CAROUSEL_H) {
                            all.extend(p);
                            used += 1;
                        }
                    }
                    if used > 0 {
                        desktop.carousel = Some((all, used));
                    }
                }
            }
            Ok(desktop)
        })();
        if init.is_ok() {
            CoUninitialize();
        }
        result
    }
}

/// The wallpaper of the monitor this window is on, reduced. `carousel`: also one sample of every photo of a slideshow.
#[tauri::command]
pub async fn wallpaper_sample(window: WebviewWindow, carousel: bool) -> Result<Value, String> {
    let (x, y) = match (window.outer_position(), window.outer_size()) {
        (Ok(p), Ok(s)) => (p.x + s.width as i32 / 2, p.y + s.height as i32 / 2),
        _ => (0, 0),
    };
    WANTED.store(true, Ordering::Relaxed);
    let started = Instant::now();
    let desktop = tauri::async_runtime::spawn_blocking(move || read_desktop(x, y, carousel))
        .await
        .map_err(|_| "wallpaper-unavailable".to_owned())??;
    let ms = started.elapsed().as_millis() as u64;
    if !desktop.cached || desktop.carousel.is_some() {
        logs::info(
            "host",
            "wallpaper.sample",
            "Colores del fondo leídos",
            json!({ "ms": ms, "source": desktop.source, "solid": desktop.solid, "slideshow": desktop.slideshow, "photos": desktop.carousel.as_ref().map(|c| c.1).unwrap_or(0), "found": desktop.pixels.is_some() }),
        );
    }
    Ok(json!({
        "pixels": desktop.pixels,
        "carousel": desktop.carousel.map(|c| c.0),
        "slideshow": { "on": desktop.slideshow, "tickMs": desktop.tick_ms },
        "source": desktop.source,
    }))
}

/// «Tomar colores de una imagen…»: a picture the user chooses, reduced to 48 × 27 in memory (never copied or kept).
/// `None` when the dialog is closed. For wallpaper programs NexSpace cannot read, or any picture the user likes.
#[tauri::command]
pub async fn wallpaper_pick_image(window: WebviewWindow) -> Result<Option<Value>, String> {
    let owner = window.clone();
    let picked = tauri::async_runtime::spawn_blocking(move || {
        rfd::FileDialog::new()
            .set_parent(&owner)
            .set_title("Imagen de la que tomar los colores")
            .add_filter("Imágenes", &["png", "jpg", "jpeg", "webp", "gif", "bmp"])
            .pick_file()
    })
    .await
    .map_err(|_| "wallpaper-unavailable".to_owned())?;
    let Some(path) = picked else { return Ok(None) };
    let pixels = tauri::async_runtime::spawn_blocking(move || unsafe {
        use windows::Win32::System::Com::{CoInitializeEx, CoUninitialize, COINIT_APARTMENTTHREADED, COINIT_DISABLE_OLE1DDE};
        let init = CoInitializeEx(None, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE);
        let pixels = decode(&path, W, H).ok();
        if init.is_ok() {
            CoUninitialize();
        }
        pixels
    })
    .await
    .map_err(|_| "wallpaper-unavailable".to_owned())?;
    let Some(pixels) = pixels else {
        logs::warn("host", "wallpaper.image", "No se pudo leer la imagen elegida", json!({}));
        return Err("wallpaper-image".into());
    };
    logs::info("host", "wallpaper.image", "Colores tomados de una imagen elegida", json!({}));
    Ok(Some(json!({ "pixels": pixels })))
}

/// Starts listening for Windows' «the wallpaper changed» (and «the displays changed»). Cheap: a hidden window that
/// is never shown and a thread that waits. The windows are told with an `nx-wallpaper` event, at most every 600 ms.
pub fn watch(app: AppHandle) {
    let (tx, rx) = mpsc::channel::<()>();
    if WATCH.set(Mutex::new(tx)).is_err() {
        return;
    }
    std::thread::spawn(move || {
        while rx.recv().is_ok() {
            // Several messages come together (one per monitor, and Explorer repeats them): wait for quiet.
            while rx.recv_timeout(Duration::from_millis(600)).is_ok() {}
            logs::info("host", "wallpaper.changed", "Windows avisa de un cambio de fondo o de pantallas", json!({}));
            for (_, view) in app.webview_windows() {
                let _ = view.eval("window.dispatchEvent(new CustomEvent('nx-wallpaper'))");
            }
        }
    });
    std::thread::spawn(listen);
    // Wallpaper Engine tells Windows nothing: every 3 s, once colours were asked for, whether it was opened or closed
    // or another wallpaper was chosen (the date of its config.json). Only a date and a process list are read.
    std::thread::spawn(|| {
        let mut last = None;
        loop {
            std::thread::sleep(Duration::from_secs(3));
            if !WANTED.load(Ordering::Relaxed) {
                continue;
            }
            let now = crate::wallengine::state();
            if last.is_some() && last != Some(now) {
                logs::info("host", "wallpaper.engine", "Wallpaper Engine cambió de fondo, se abrió o se cerró", json!({ "running": now.0 }));
                if let Some(tx) = WATCH.get().and_then(|m| m.lock().ok()) {
                    let _ = tx.send(());
                }
            }
            last = Some(now);
        }
    });
}

#[link(name = "user32")]
extern "system" {
    fn RegisterClassW(class: *const WndClass) -> u16;
    fn CreateWindowExW(ex_style: u32, class: *const u16, name: *const u16, style: u32, x: i32, y: i32, width: i32, height: i32, parent: *mut c_void, menu: *mut c_void, instance: *mut c_void, param: *mut c_void) -> *mut c_void;
    fn DefWindowProcW(hwnd: isize, msg: u32, wparam: usize, lparam: isize) -> isize;
    fn GetMessageW(msg: *mut [usize; 6], hwnd: isize, min: u32, max: u32) -> i32;
    fn DispatchMessageW(msg: *const [usize; 6]) -> isize;
}

#[link(name = "kernel32")]
extern "system" {
    fn GetModuleHandleW(name: *const u16) -> isize;
}

#[repr(C)]
struct WndClass {
    style: u32,
    proc_: unsafe extern "system" fn(isize, u32, usize, isize) -> isize,
    cls_extra: i32,
    wnd_extra: i32,
    instance: isize,
    icon: isize,
    cursor: isize,
    background: isize,
    menu_name: *const u16,
    class_name: *const u16,
}

const WM_SETTINGCHANGE: u32 = 0x001A;
const WM_DISPLAYCHANGE: u32 = 0x007E;
const SPI_SETDESKWALLPAPER: usize = 0x0014;

unsafe extern "system" fn proc_(hwnd: isize, msg: u32, wparam: usize, lparam: isize) -> isize {
    if (msg == WM_SETTINGCHANGE && wparam == SPI_SETDESKWALLPAPER) || msg == WM_DISPLAYCHANGE {
        if let Some(tx) = WATCH.get().and_then(|m| m.lock().ok()) {
            let _ = tx.send(());
        }
    }
    unsafe { DefWindowProcW(hwnd, msg, wparam, lparam) }
}

/// A top-level window (broadcasts do not reach message-only windows) that is never shown and has no taskbar entry.
fn listen() {
    let class: Vec<u16> = "NexSpaceWallpaperWatch\0".encode_utf16().collect();
    unsafe {
        let instance = GetModuleHandleW(std::ptr::null());
        let wc = WndClass { style: 0, proc_, cls_extra: 0, wnd_extra: 0, instance, icon: 0, cursor: 0, background: 0, menu_name: std::ptr::null(), class_name: class.as_ptr() };
        if RegisterClassW(&wc) == 0 {
            logs::warn("host", "wallpaper.watch", "No se pudo escuchar los cambios de fondo", json!({}));
            return;
        }
        // WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE, WS_POPUP; never shown.
        let null = std::ptr::null_mut();
        let hwnd = CreateWindowExW(0x0000_0080 | 0x0800_0000, class.as_ptr(), class.as_ptr(), 0x8000_0000, 0, 0, 0, 0, null, null, instance as *mut c_void, null);
        if hwnd.is_null() {
            logs::warn("host", "wallpaper.watch", "No se pudo escuchar los cambios de fondo", json!({}));
            return;
        }
        let mut msg = [0usize; 6];
        while GetMessageW(&mut msg, 0, 0, 0) > 0 {
            DispatchMessageW(&msg);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[link(name = "user32")]
    extern "system" {
        fn FindWindowExW(parent: isize, after: isize, class: *const u16, name: *const u16) -> isize;
        fn GetWindowThreadProcessId(hwnd: isize, pid: *mut u32) -> u32;
    }

    #[test]
    fn the_hidden_listener_window_exists_and_hears_a_wallpaper_change() {
        let (tx, rx) = mpsc::channel::<()>();
        let _ = WATCH.set(Mutex::new(tx));
        std::thread::spawn(listen);
        let class: Vec<u16> = "NexSpaceWallpaperWatch\0".encode_utf16().collect();
        let mut hwnd = 0;
        for _ in 0..50 {
            // The window of this process (a running NexSpace has its own window of the same class).
            let mut next = 0;
            loop {
                next = unsafe { FindWindowExW(0, next, class.as_ptr(), std::ptr::null()) };
                if next == 0 {
                    break;
                }
                let mut pid = 0;
                unsafe { GetWindowThreadProcessId(next, &mut pid) };
                if pid == std::process::id() {
                    hwnd = next;
                    break;
                }
            }
            if hwnd != 0 {
                break;
            }
            std::thread::sleep(Duration::from_millis(20));
        }
        assert_ne!(hwnd, 0, "the listener window was not created");
        // Only to this window (never a broadcast): «the wallpaper changed».
        #[link(name = "user32")]
        extern "system" {
            fn SendMessageW(hwnd: isize, msg: u32, wparam: usize, lparam: isize) -> isize;
        }
        unsafe { SendMessageW(hwnd, WM_SETTINGCHANGE, SPI_SETDESKWALLPAPER, 0) };
        assert!(rx.recv_timeout(Duration::from_secs(2)).is_ok(), "the change was not heard");
        // Other setting changes are ignored.
        unsafe { SendMessageW(hwnd, WM_SETTINGCHANGE, 0x2F, 0) };
        assert!(rx.recv_timeout(Duration::from_millis(200)).is_err());
    }

    #[test]
    fn spreads_a_large_slideshow_evenly() {
        let all: Vec<usize> = (0..100).collect();
        let picked = spread(all, 16);
        assert_eq!(picked.len(), 16);
        assert_eq!(picked[0], 0);
        assert_eq!(picked[15], 93);
        assert_eq!(spread(vec![1, 2, 3], 16), vec![1, 2, 3]);
    }

    #[test]
    fn reduces_a_generated_picture_to_48_by_27() {
        // A generated test image (never a personal file): left half red, right half blue, written as a BMP.
        let dir = std::env::temp_dir().join(format!("nexspace-wall-test-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("muestra.bmp");
        let (w, h) = (96u32, 54u32);
        let row = (w * 3 + 3) & !3;
        let size = 54 + row * h;
        let mut bmp = Vec::with_capacity(size as usize);
        bmp.extend(b"BM");
        bmp.extend(size.to_le_bytes());
        bmp.extend([0u8; 4]);
        bmp.extend(54u32.to_le_bytes());
        bmp.extend(40u32.to_le_bytes());
        bmp.extend((w as i32).to_le_bytes());
        bmp.extend((h as i32).to_le_bytes());
        bmp.extend(1u16.to_le_bytes());
        bmp.extend(24u16.to_le_bytes());
        bmp.extend([0u8; 24]);
        for _ in 0..h {
            for x in 0..w {
                bmp.extend(if x < w / 2 { [0u8, 0, 255] } else { [255u8, 0, 0] });
            }
            bmp.extend(vec![0u8; (row - w * 3) as usize]);
        }
        std::fs::write(&file, &bmp).unwrap();
        unsafe {
            use windows::Win32::System::Com::{CoInitializeEx, CoUninitialize, COINIT_APARTMENTTHREADED};
            let init = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
            let (pixels, cached) = sample(&file, W, H).expect("decoded");
            assert!(!cached);
            assert_eq!(pixels.len(), (W * H * 4) as usize);
            // BGRA: first pixel red, last pixel blue.
            assert_eq!(&pixels[0..3], &[0, 0, 255]);
            let last = pixels.len() - 4;
            assert_eq!(&pixels[last..last + 3], &[255, 0, 0]);
            assert!(sample(&file, W, H).unwrap().1, "the second read comes from memory");
            if init.is_ok() {
                CoUninitialize();
            }
        }
        let _ = std::fs::remove_dir_all(&dir);
    }
}
