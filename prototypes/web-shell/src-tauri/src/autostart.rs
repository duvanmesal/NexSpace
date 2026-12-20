//! ADR-033 · Abrir NexSpace al iniciar Windows (docs/phase-4/PLAN_INICIO_CON_WINDOWS.md, opción A).
//!
//! Un solo valor, `NexSpace`, en `HKCU\Software\Microsoft\Windows\CurrentVersion\Run`: la ruta del programa instalado y
//! `--autostart`. Apagado de fábrica; solo se escribe cuando la persona lo enciende en Ajustes y lo confirma, y al
//! apagarlo se borra ese valor y nada más. Si se desactivó en el Administrador de tareas, se dice: NexSpace no toca esa
//! marca de Windows. Un valor «NexSpace» que apunta a otro programa no se sobrescribe ni se borra.
//!
//! El piloto, el banco y las pruebas nunca escriben en el registro: usan un registro en memoria.

use crate::{beta, logs};
use serde_json::{json, Value};
use std::{
    path::{Path, PathBuf},
    sync::{Mutex, OnceLock},
    time::{Duration, Instant},
};
use tauri::{AppHandle, Manager, WebviewWindow};

const ARG: &str = "--autostart";
const NAME: &str = "NexSpace";
/// Se escribe si el arranque automático falló; se lee y se borra en Ajustes.
static FAILED: OnceLock<PathBuf> = OnceLock::new();

/// NexSpace lo abrió Windows al iniciar sesión (no la persona).
pub fn launched() -> bool {
    std::env::args().any(|a| a == ARG) || (!beta::ENABLED && std::env::var_os("NEXSPACE_PILOT_AUTOSTART").is_some())
}

// ───────── Registro ─────────

pub trait RunKey: Send {
    /// El valor `NexSpace` de `Run`.
    fn read(&self) -> Result<Option<String>, String>;
    /// `true` si se desactivó en Windows (`StartupApproved\Run`, solo lectura).
    fn blocked(&self) -> bool;
    fn write(&mut self, command: &str) -> Result<(), String>;
    fn remove(&mut self) -> Result<(), String>;
}

struct Windows;
const RUN: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";
const APPROVED: &str = r"Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run";

impl RunKey for Windows {
    fn read(&self) -> Result<Option<String>, String> {
        use windows::core::HSTRING;
        use windows::Win32::Foundation::{ERROR_FILE_NOT_FOUND, ERROR_SUCCESS};
        use windows::Win32::System::Registry::{RegGetValueW, HKEY_CURRENT_USER, RRF_RT_REG_SZ};
        let mut buffer = [0u16; 1024];
        let mut bytes = std::mem::size_of_val(&buffer) as u32;
        let code = unsafe {
            RegGetValueW(HKEY_CURRENT_USER, &HSTRING::from(RUN), &HSTRING::from(NAME), RRF_RT_REG_SZ, None, Some(buffer.as_mut_ptr().cast()), Some(&mut bytes))
        };
        match code {
            ERROR_SUCCESS => Ok(Some(String::from_utf16_lossy(&buffer[..(bytes as usize / 2).saturating_sub(1)]))),
            ERROR_FILE_NOT_FOUND => Ok(None),
            _ => Err("autostart-read".into()),
        }
    }
    fn blocked(&self) -> bool {
        use windows::core::HSTRING;
        use windows::Win32::Foundation::ERROR_SUCCESS;
        use windows::Win32::System::Registry::{RegGetValueW, HKEY_CURRENT_USER, RRF_RT_REG_BINARY};
        let mut buffer = [0u8; 64];
        let mut bytes = buffer.len() as u32;
        let code = unsafe {
            RegGetValueW(HKEY_CURRENT_USER, &HSTRING::from(APPROVED), &HSTRING::from(NAME), RRF_RT_REG_BINARY, None, Some(buffer.as_mut_ptr().cast()), Some(&mut bytes))
        };
        code == ERROR_SUCCESS && bytes > 0 && disabled(buffer[0])
    }
    fn write(&mut self, command: &str) -> Result<(), String> {
        use windows::core::HSTRING;
        use windows::Win32::Foundation::ERROR_SUCCESS;
        use windows::Win32::System::Registry::{RegSetKeyValueW, HKEY_CURRENT_USER, REG_SZ};
        let wide: Vec<u16> = command.encode_utf16().chain(Some(0)).collect();
        let code = unsafe {
            RegSetKeyValueW(HKEY_CURRENT_USER, &HSTRING::from(RUN), &HSTRING::from(NAME), REG_SZ.0, Some(wide.as_ptr().cast()), (wide.len() * 2) as u32)
        };
        (code == ERROR_SUCCESS).then_some(()).ok_or_else(|| "autostart-write".into())
    }
    fn remove(&mut self) -> Result<(), String> {
        use windows::core::HSTRING;
        use windows::Win32::Foundation::{ERROR_FILE_NOT_FOUND, ERROR_SUCCESS};
        use windows::Win32::System::Registry::{RegDeleteKeyValueW, HKEY_CURRENT_USER};
        let code = unsafe { RegDeleteKeyValueW(HKEY_CURRENT_USER, &HSTRING::from(RUN), &HSTRING::from(NAME)) };
        matches!(code, ERROR_SUCCESS | ERROR_FILE_NOT_FOUND).then_some(()).ok_or_else(|| "autostart-write".into())
    }
}

/// Windows marca una entrada de arranque desactivada con un primer byte impar (3) y una activa con uno par (2 o 6).
fn disabled(first: u8) -> bool {
    first & 1 == 1
}

#[derive(Default)]
struct Memory {
    value: Option<String>,
    blocked: bool,
}
impl RunKey for Memory {
    fn read(&self) -> Result<Option<String>, String> {
        Ok(self.value.clone())
    }
    fn blocked(&self) -> bool {
        self.blocked
    }
    fn write(&mut self, command: &str) -> Result<(), String> {
        self.value = Some(command.to_owned());
        Ok(())
    }
    fn remove(&mut self) -> Result<(), String> {
        self.value = None;
        Ok(())
    }
}

// ───────── Estado ─────────

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum State {
    Off,
    On,
    /// Registrado, pero desactivado en el Administrador de tareas o en Configuración.
    Blocked,
    /// El valor es de otro programa.
    Foreign,
}
impl State {
    fn word(self) -> &'static str {
        match self {
            State::Off => "off",
            State::On => "on",
            State::Blocked => "blocked",
            State::Foreign => "foreign",
        }
    }
}

fn command(exe: &Path) -> Result<String, String> {
    let path = exe.to_str().filter(|p| exe.is_absolute() && !p.contains('"')).ok_or("autostart-path")?;
    Ok(format!("\"{path}\" {ARG}"))
}
pub fn state(key: &dyn RunKey, exe: &Path) -> Result<State, String> {
    let wanted = command(exe)?;
    Ok(match key.read()? {
        None => State::Off,
        Some(v) if !v.trim().eq_ignore_ascii_case(&wanted) => State::Foreign,
        Some(_) if key.blocked() => State::Blocked,
        Some(_) => State::On,
    })
}
pub fn set(key: &mut dyn RunKey, exe: &Path, on: bool) -> Result<State, String> {
    match (state(key, exe)?, on) {
        (State::Foreign, _) => return Err("autostart-foreign".into()),
        (State::Off, true) => key.write(&command(exe)?)?,
        (State::On | State::Blocked, false) => key.remove()?,
        _ => {}
    }
    state(key, exe)
}

static PILOT: Mutex<Memory> = Mutex::new(Memory { value: None, blocked: false });
fn with_key<T>(real: bool, f: impl FnOnce(&mut dyn RunKey) -> Result<T, String>) -> Result<T, String> {
    if real {
        f(&mut Windows)
    } else {
        f(&mut *PILOT.lock().map_err(|e| e.to_string())?)
    }
}

/// Solo la aplicación instalada usa el registro de verdad (ni el piloto ni `--beta-smoke`).
fn real(app: &AppHandle) -> bool {
    beta::ENABLED && app.try_state::<beta::BetaPaths>().is_some_and(|p| !p.smoke)
}

#[tauri::command]
pub async fn autostart(window: WebviewWindow, op: String, on: Option<bool>) -> Result<Value, String> {
    if window.label() != "organize" {
        return Err("invalid-window".into());
    }
    let real = real(window.app_handle());
    let exe = std::env::current_exe().map_err(|_| "autostart-path".to_owned())?;
    let now = match op.as_str() {
        "state" => with_key(real, |k| state(k, &exe))?,
        "set" => {
            let on = on.ok_or("invalid-request")?;
            let now = with_key(real, |k| set(k, &exe, on))?;
            logs::info("host", if on { "autostart.on" } else { "autostart.off" }, "Inicio con Windows cambiado", json!({ "state": now.word(), "registry": real }));
            now
        }
        // «Aplicaciones de arranque» de Windows, donde se desactivó.
        "settings" => {
            open::that_detached("ms-settings:startupapps").map_err(|_| "open-failed".to_owned())?;
            with_key(real, |k| state(k, &exe))?
        }
        _ => return Err("unsupported-operation".into()),
    };
    let failed = FAILED.get().is_some_and(|f| f.is_file() && std::fs::remove_file(f).is_ok());
    Ok(json!({ "state": now.word(), "pilot": !real, "failed": failed }))
}

// ───────── Arranque ─────────

pub fn open(root: &Path) {
    let _ = FAILED.set(root.join("autostart-error.txt"));
}
/// El arranque automático no pudo completarse: nada se muestra ahora; Ajustes lo dirá la próxima vez.
pub fn failed(code: &str) {
    if let (true, Some(file)) = (launched(), FAILED.get()) {
        let _ = std::fs::write(file, code);
    }
}

fn wait_until(limit: Duration, step: Duration, mut ready: impl FnMut() -> bool) -> bool {
    let until = Instant::now() + limit;
    while !ready() {
        if Instant::now() >= until {
            return false;
        }
        std::thread::sleep(step);
    }
    true
}
/// Al iniciar sesión, antes de crear nada: espera a la barra de tareas de Explorer (30 s como mucho) y deja pasar un
/// momento para no competir con el resto del arranque.
pub fn settle() {
    if !launched() {
        return;
    }
    #[link(name = "user32")]
    extern "system" {
        fn FindWindowW(class: *const u16, name: *const u16) -> isize;
    }
    let class: Vec<u16> = "Shell_TrayWnd\0".encode_utf16().collect();
    wait_until(Duration::from_secs(30), Duration::from_millis(250), || unsafe { FindWindowW(class.as_ptr(), std::ptr::null()) != 0 });
    std::thread::sleep(Duration::from_secs(3));
}

#[cfg(test)]
mod tests {
    use super::*;

    fn exe() -> PathBuf {
        PathBuf::from(r"C:\Users\demo\AppData\Local\NexSpace\NexSpace.exe")
    }

    #[test]
    fn it_is_off_until_turned_on_and_leaves_nothing_behind() {
        let mut key = Memory::default();
        assert_eq!(state(&key, &exe()), Ok(State::Off));
        assert_eq!(set(&mut key, &exe(), true), Ok(State::On));
        assert_eq!(key.value.as_deref(), Some(r#""C:\Users\demo\AppData\Local\NexSpace\NexSpace.exe" --autostart"#));
        assert_eq!(set(&mut key, &exe(), false), Ok(State::Off));
        assert_eq!(key.value, None);
    }

    #[test]
    fn it_says_when_windows_has_it_disabled() {
        let mut key = Memory { value: Some(command(&exe()).unwrap()), blocked: true };
        assert_eq!(state(&key, &exe()), Ok(State::Blocked));
        // Encenderlo otra vez no salta la decisión tomada en Windows.
        assert_eq!(set(&mut key, &exe(), true), Ok(State::Blocked));
        assert!(disabled(3) && !disabled(2) && !disabled(6));
    }

    #[test]
    fn it_never_touches_another_program() {
        let other = r#""C:\Otro\NexSpace.UI.exe""#.to_owned();
        let mut key = Memory { value: Some(other.clone()), blocked: false };
        assert_eq!(state(&key, &exe()), Ok(State::Foreign));
        assert!(set(&mut key, &exe(), true).is_err());
        assert!(set(&mut key, &exe(), false).is_err());
        assert_eq!(key.value, Some(other));
    }

    #[test]
    fn it_waits_for_explorer_but_not_forever() {
        let mut tries = 0;
        assert!(wait_until(Duration::from_secs(1), Duration::from_millis(1), || { tries += 1; tries == 3 }));
        assert!(!wait_until(Duration::from_millis(5), Duration::from_millis(1), || false));
    }
}
