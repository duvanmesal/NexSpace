//! Native window material (Windows DWM acrylic) for the floating surfaces.
//!
//! Detection is read-only: it reads the user's "Transparency effects" switch, the high-contrast state and the
//! OS build, and never changes them. The native material is applied only when every condition holds; otherwise
//! the caller keeps the CSS glass, so a disabled or unsupported system never shows a black or opaque window.
//!
//! What "native" does to a window (DWM, documented attributes only):
//!  - DWMWA_SYSTEMBACKDROP_TYPE (38) = DWMSBT_TRANSIENTWINDOW (3): the system acrylic behind the client area;
//!  - DWMWA_WINDOW_CORNER_PREFERENCE (33) = DWMWCP_ROUND (2): real rounded corners clipped by DWM;
//!  - DWMWA_USE_IMMERSIVE_DARK_MODE (20) = 1: dark tint, matching the dark glass of Concept C;
//! The frame is NOT extended into the client area: on these frameless windows (WS_CAPTION | WS_SYSMENU) an
//! extended frame makes DWM paint ghost minimise/maximise/close buttons over the header (seen in the isolated
//! pilot, ADR-019). The backdrop already shows behind the transparent WebView2 without it.
//! Turning it off restores DWMSBT_NONE, square corners and a zero frame, i.e. the pre-existing behaviour.
use serde_json::{json, Value};

/// First build with DWMWA_SYSTEMBACKDROP_TYPE (Windows 11 22H2).
pub const MIN_BUILD: u32 = 22621;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Support {
    pub build: u32,
    /// None when the setting could not be read (treated as "off": never guess transparency on).
    pub transparency: Option<bool>,
    pub high_contrast: bool,
    pub composition: bool,
    /// Windows accent colour (0x00BBGGRR) read from the user's DWM settings; None when unreadable.
    /// Read-only: NexSpace offers to copy it as its own accent, it never writes it back.
    pub accent: Option<u32>,
}

impl Support {
    /// Why the native material cannot be used, or None when it can.
    pub fn blocker(&self) -> Option<&'static str> {
        if self.build < MIN_BUILD {
            Some("os-build")
        } else if !self.composition {
            Some("composition-off")
        } else if self.high_contrast {
            Some("high-contrast")
        } else if self.transparency != Some(true) {
            Some("transparency-off")
        } else {
            None
        }
    }
    pub fn to_json(self) -> Value {
        json!({
            "native": self.blocker().is_none(),
            "reason": self.blocker(),
            "build": self.build,
            "transparency": self.transparency,
            "highContrast": self.high_contrast,
            "accent": self.accent.map(accent_hex),
        })
    }
}

/// Whether a window may take the native material at all, by its label. DWM paints the acrylic over the whole
/// window rectangle, so it only suits windows whose glass IS the window: the containers (`group_*`) and the
/// workspace manager (`organize`). Every other surface keeps transparent room around its shape (the desktop
/// widgets and the player, 10 px for the shadow; NexDock and its waves; the dock and category popups; the
/// context menu; the arrange overlay), and acrylic there shows a grey box outside the rounded glass. Those keep
/// the CSS glass (Cristal) even if the page asks for native. Mirrors `takesNative` in ui/appearance.ts.
pub fn takes_native(label: &str) -> bool {
    label.starts_with("group_") || label == "organize"
}

/// DWM stores the accent as 0xAABBGGRR; CSS wants #rrggbb.
pub fn accent_hex(abgr: u32) -> String {
    format!("#{:02x}{:02x}{:02x}", abgr & 0xff, (abgr >> 8) & 0xff, (abgr >> 16) & 0xff)
}

#[cfg(windows)]
mod sys {
    use std::ffi::c_void;

    #[repr(C)]
    pub struct Margins {
        pub left: i32,
        pub right: i32,
        pub top: i32,
        pub bottom: i32,
    }
    #[repr(C)]
    pub struct OsVersionInfo {
        pub size: u32,
        pub major: u32,
        pub minor: u32,
        pub build: u32,
        pub platform: u32,
        pub service_pack: [u16; 128],
    }
    #[repr(C)]
    pub struct HighContrast {
        pub size: u32,
        pub flags: u32,
        pub scheme: *mut u16,
    }

    #[link(name = "dwmapi")]
    extern "system" {
        pub fn DwmSetWindowAttribute(hwnd: *mut c_void, attribute: u32, value: *const c_void, size: u32) -> i32;
        pub fn DwmGetWindowAttribute(hwnd: *mut c_void, attribute: u32, value: *mut c_void, size: u32) -> i32;
        pub fn DwmExtendFrameIntoClientArea(hwnd: *mut c_void, margins: *const Margins) -> i32;
        pub fn DwmIsCompositionEnabled(enabled: *mut i32) -> i32;
    }
    #[link(name = "advapi32")]
    extern "system" {
        pub fn RegGetValueW(key: isize, sub_key: *const u16, value: *const u16, flags: u32, kind: *mut u32,
                            data: *mut c_void, size: *mut u32) -> i32;
    }
    #[link(name = "ntdll")]
    extern "system" {
        pub fn RtlGetVersion(info: *mut OsVersionInfo) -> i32;
    }
    #[link(name = "user32")]
    extern "system" {
        pub fn SystemParametersInfoW(action: u32, param: u32, value: *mut c_void, update: u32) -> i32;
    }
}

#[cfg(windows)]
fn wide(text: &str) -> Vec<u16> {
    text.encode_utf16().chain(std::iter::once(0)).collect()
}

/// Reads the current system state. Cheap; call it whenever a window asks.
#[cfg(windows)]
pub fn support() -> Support {
    use std::ffi::c_void;
    const HKEY_CURRENT_USER: isize = 0x8000_0001u32 as i32 as isize;
    const RRF_RT_REG_DWORD: u32 = 0x10;
    const SPI_GETHIGHCONTRAST: u32 = 0x42;
    const HCF_HIGHCONTRASTON: u32 = 1;
    let mut version = sys::OsVersionInfo { size: std::mem::size_of::<sys::OsVersionInfo>() as u32, major: 0, minor: 0, build: 0, platform: 0, service_pack: [0; 128] };
    let build = if unsafe { sys::RtlGetVersion(&mut version) } == 0 { version.build } else { 0 };
    let key = wide(r"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize");
    let name = wide("EnableTransparency");
    let (mut value, mut size) = (0u32, 4u32);
    let read = unsafe {
        sys::RegGetValueW(HKEY_CURRENT_USER, key.as_ptr(), name.as_ptr(), RRF_RT_REG_DWORD, std::ptr::null_mut(),
                          &mut value as *mut u32 as *mut c_void, &mut size)
    };
    let transparency = (read == 0).then_some(value != 0);
    let key = wide(r"Software\Microsoft\Windows\DWM");
    let name = wide("AccentColor");
    let (mut abgr, mut size) = (0u32, 4u32);
    let read = unsafe {
        sys::RegGetValueW(HKEY_CURRENT_USER, key.as_ptr(), name.as_ptr(), RRF_RT_REG_DWORD, std::ptr::null_mut(),
                          &mut abgr as *mut u32 as *mut c_void, &mut size)
    };
    let accent = (read == 0).then_some(abgr);
    let mut contrast = sys::HighContrast { size: std::mem::size_of::<sys::HighContrast>() as u32, flags: 0, scheme: std::ptr::null_mut() };
    let high_contrast = unsafe {
        sys::SystemParametersInfoW(SPI_GETHIGHCONTRAST, contrast.size, &mut contrast as *mut _ as *mut c_void, 0)
    } != 0 && contrast.flags & HCF_HIGHCONTRASTON != 0;
    let mut enabled = 0i32;
    let composition = unsafe { sys::DwmIsCompositionEnabled(&mut enabled) } == 0 && enabled != 0;
    Support { build, transparency, high_contrast, composition, accent }
}

#[cfg(not(windows))]
pub fn support() -> Support {
    Support { build: 0, transparency: None, high_contrast: false, composition: false, accent: None }
}

const DWMWA_USE_IMMERSIVE_DARK_MODE: u32 = 20;
const DWMWA_WINDOW_CORNER_PREFERENCE: u32 = 33;
const DWMWA_SYSTEMBACKDROP_TYPE: u32 = 38;
const DWMWCP_DONOTROUND: u32 = 1;
const DWMWCP_ROUND: u32 = 2;
const DWMSBT_NONE: u32 = 1;
const DWMSBT_TRANSIENTWINDOW: u32 = 3;

/// Applies (or removes) the native material and reads it back. `want` is the user's choice; the material is
/// applied only when `support` has no blocker. `force` bypasses the transparency check for isolated pipeline
/// tests (it never touches the system setting; with transparency off DWM paints its opaque fallback).
#[cfg(windows)]
pub fn apply(hwnd: *mut std::ffi::c_void, want: bool, support: Support, force: bool) -> Value {
    use std::ffi::c_void;
    let allowed = support.blocker().is_none() || (force && matches!(support.blocker(), Some("transparency-off")));
    let on = want && allowed;
    let set = |attribute: u32, value: u32| unsafe {
        sys::DwmSetWindowAttribute(hwnd, attribute, &value as *const u32 as *const c_void, 4)
    };
    let get = |attribute: u32| {
        let mut value = 0u32;
        let hr = unsafe { sys::DwmGetWindowAttribute(hwnd, attribute, &mut value as *mut u32 as *mut c_void, 4) };
        (hr == 0).then_some(value)
    };
    let mut errors = Vec::new();
    let mut check = |what: &str, hr: i32| if hr != 0 { errors.push(format!("{what}:0x{:08x}", hr as u32)) };
    if on {
        check("dark", set(DWMWA_USE_IMMERSIVE_DARK_MODE, 1));
        check("corner", set(DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_ROUND));
        // A zero frame also clears any extension left by an earlier build (see the module note).
        let margins = sys::Margins { left: 0, right: 0, top: 0, bottom: 0 };
        check("frame", unsafe { sys::DwmExtendFrameIntoClientArea(hwnd, &margins) });
        check("backdrop", set(DWMWA_SYSTEMBACKDROP_TYPE, DWMSBT_TRANSIENTWINDOW));
    } else if support.build >= MIN_BUILD {
        check("backdrop", set(DWMWA_SYSTEMBACKDROP_TYPE, DWMSBT_NONE));
        let margins = sys::Margins { left: 0, right: 0, top: 0, bottom: 0 };
        check("frame", unsafe { sys::DwmExtendFrameIntoClientArea(hwnd, &margins) });
        check("corner", set(DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_DONOTROUND));
    }
    let backdrop = get(DWMWA_SYSTEMBACKDROP_TYPE);
    let active = on && errors.is_empty() && backdrop == Some(DWMSBT_TRANSIENTWINDOW);
    json!({
        "requested": want,
        "active": active,
        "forced": on && support.blocker().is_some(),
        "backdrop": backdrop,
        "corner": get(DWMWA_WINDOW_CORNER_PREFERENCE),
        "errors": errors,
        "support": support.to_json(),
    })
}

#[cfg(not(windows))]
pub fn apply(_hwnd: *mut std::ffi::c_void, want: bool, support: Support, _force: bool) -> Value {
    json!({ "requested": want, "active": false, "support": support.to_json() })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn s(build: u32, transparency: Option<bool>, high_contrast: bool) -> Support {
        Support { build, transparency, high_contrast, composition: true, accent: None }
    }

    #[test]
    fn native_needs_every_condition() {
        assert_eq!(s(26100, Some(true), false).blocker(), None);
        assert_eq!(s(22000, Some(true), false).blocker(), Some("os-build"));
        assert_eq!(s(26100, Some(false), false).blocker(), Some("transparency-off"));
        assert_eq!(s(26100, None, false).blocker(), Some("transparency-off"), "an unreadable setting never enables glass");
        assert_eq!(s(26100, Some(true), true).blocker(), Some("high-contrast"));
        let off = Support { composition: false, ..s(26100, Some(true), false) };
        assert_eq!(off.blocker(), Some("composition-off"));
    }

    #[test]
    fn report_names_the_reason() {
        let v = s(26100, Some(false), false).to_json();
        assert_eq!(v["native"], false);
        assert_eq!(v["reason"], "transparency-off");
    }

    #[test]
    fn only_windows_without_room_around_the_glass_take_native() {
        assert!(takes_native("group_default_abc"));
        assert!(takes_native("organize"));
        for label in ["dock", "dockpanel", "player", "menu", "arrange", "widget-clock", "widget-note"] {
            assert!(!takes_native(label), "{label} keeps Cristal");
        }
    }

    #[test]
    fn accent_is_converted_from_dwm_byte_order() {
        assert_eq!(accent_hex(0xff_d7_78_00), "#0078d7");
        let v = Support { accent: Some(0x00_33_66_99), ..s(26100, Some(true), false) }.to_json();
        assert_eq!(v["accent"], "#996633");
        assert!(s(26100, Some(true), false).to_json()["accent"].is_null());
    }

    #[test]
    fn detection_reads_the_running_system_without_failing() {
        let current = support();
        assert!(current.build > 0 || !cfg!(windows));
    }
}
