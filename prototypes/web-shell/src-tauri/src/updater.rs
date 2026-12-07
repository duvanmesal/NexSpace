//! Release Ready 0.3.0: in-app updates with the official Tauri 2 updater plugin.
//!
//! - Channels: `beta` receives prereleases and later stables; `stable` never receives a prerelease.
//!   Comparison is semver precedence (`0.3.0-beta.2 < 0.3.0-beta.10 < 0.3.0`), never lexicographic.
//! - Nothing is downloaded or installed without an explicit action: the automatic check (off by
//!   default) only looks for a release and reports it in Configuración › Actualizaciones.
//! - The package signature (minisign, public key in the app config) is verified by the plugin when
//!   downloading and again right before installing.
//! - Before installing, NexCore writes a consistent SQLite backup (online backup API) in the data
//!   directory, outside the installation folder. If the backup fails, nothing is installed.
use crate::{beta::BetaPaths, core::Core, taskbar};
use semver::Version;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    path::PathBuf,
    sync::Mutex,
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tauri::{AppHandle, Manager, WebviewWindow};
use tauri_plugin_updater::{Error as UpdateError, Update, UpdaterExt};

/// Channel manifests (`latest.json`, Tauri static format). Overridable at build time for the
/// isolated release-test builds only; the defaults are the GitHub Releases of the project.
pub const ENDPOINT_BETA: &str = match option_env!("NEXSPACE_UPDATE_ENDPOINT_BETA") {
    Some(v) => v,
    None => "https://github.com/duvanmesal/NexSpace/releases/download/updater-beta/latest.json",
};
pub const ENDPOINT_STABLE: &str = match option_env!("NEXSPACE_UPDATE_ENDPOINT_STABLE") {
    Some(v) => v,
    None => "https://github.com/duvanmesal/NexSpace/releases/download/updater-stable/latest.json",
};
/// `production`, `test` (disposable local key, never valid for publication) or unset.
const KEY_KIND: Option<&str> = option_env!("NEXSPACE_UPDATE_KEY_KIND");
const AUTO_INTERVAL_MS: u64 = 24 * 60 * 60 * 1000;
const POSTPONE_MS: u64 = 24 * 60 * 60 * 1000;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Channel {
    Beta,
    Stable,
}

/// Channel rule: only a strictly newer version (semver precedence, build metadata ignored);
/// the stable channel never offers a prerelease.
pub fn offered(current: &Version, remote: &Version, channel: Channel) -> bool {
    remote.cmp_precedence(current).is_gt() && (channel == Channel::Beta || remote.pre.is_empty())
}

pub fn default_channel(current: &Version) -> Channel {
    if current.pre.is_empty() {
        Channel::Stable
    } else {
        Channel::Beta
    }
}

#[derive(Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct Prefs {
    channel: Option<Channel>,
    auto_check: bool,
    last_check: Option<u64>,
    last_result: Option<String>,
    postponed: Option<String>,
    postponed_until: Option<u64>,
}

#[derive(Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
struct Status {
    /// idle | checking | none | available | downloading | ready | installing | postponed | error
    state: String,
    update: Option<Value>,
    downloaded: u64,
    total: Option<u64>,
    error: Option<Value>,
    backup: Option<String>,
}

#[derive(Default)]
pub struct Updates {
    status: Mutex<Status>,
    prefs: Mutex<Prefs>,
    pending: Mutex<Option<Update>>,
    bytes: Mutex<Option<Vec<u8>>>,
    busy: tokio::sync::Mutex<()>,
}

fn now() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}
fn err<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}
fn data_root(app: &AppHandle) -> Option<PathBuf> {
    app.try_state::<BetaPaths>().map(|p| p.data.clone())
}
fn prefs_file(app: &AppHandle) -> Option<PathBuf> {
    data_root(app).map(|d| d.join("updater.json"))
}
fn pubkey(app: &AppHandle) -> String {
    app.config().plugins.0.get("updater").and_then(|u| u["pubkey"].as_str()).unwrap_or_default().trim().to_owned()
}
/// The updater runs only in the installable beta with a configured public key.
fn ready_reason(app: &AppHandle) -> Option<&'static str> {
    if !crate::beta::ENABLED || data_root(app).is_none() {
        Some("lab")
    } else if pubkey(app).is_empty() {
        // Production package without the owner's public key: the updater stays off; manual installs still work.
        Some("no-key")
    } else if app.try_state::<BetaPaths>().is_some_and(|p| p.smoke) {
        Some("smoke")
    } else {
        None
    }
}

/// Maps plugin errors to stable codes the UI explains; never includes secrets or local paths.
pub fn classify(e: &UpdateError) -> (&'static str, &'static str) {
    classify_in(e, false)
}

/// While checking, a body that cannot be decoded is an invalid manifest; while downloading, a cut transfer.
pub fn classify_in(e: &UpdateError, checking: bool) -> (&'static str, &'static str) {
    match e {
        UpdateError::Reqwest(r) if checking && (r.is_decode() || r.is_body()) => {
            ("invalid", "La respuesta del servidor de actualizaciones no es válida.")
        }
        UpdateError::Reqwest(r) if r.is_timeout() => ("timeout", "El servidor de actualizaciones no respondió a tiempo."),
        UpdateError::Reqwest(r) if r.is_decode() || r.is_body() => ("interrupted", "La descarga se interrumpió. No se instaló nada."),
        UpdateError::Reqwest(_) | UpdateError::Network(_) => ("offline", "No se pudo conectar con el servidor de actualizaciones."),
        UpdateError::Serialization(_) | UpdateError::ReleaseNotFound | UpdateError::Semver(_) | UpdateError::UrlParse(_) => {
            ("invalid", "La respuesta del servidor de actualizaciones no es válida.")
        }
        UpdateError::TargetNotFound(_) | UpdateError::TargetsNotFound(_) | UpdateError::UnsupportedArch | UpdateError::UnsupportedOs => {
            ("platform", "Esta versión no incluye un paquete para Windows x64.")
        }
        UpdateError::Minisign(_) | UpdateError::SignedVersionMismatch { .. } | UpdateError::MissingSignedVersion => {
            ("signature", "La firma del paquete no es válida. No se instaló nada.")
        }
        UpdateError::InsecureTransportProtocol | UpdateError::EmptyEndpoints => ("config", "El canal de actualizaciones no está configurado correctamente."),
        UpdateError::Io(_) => ("io", "No se pudo preparar el paquete en el disco."),
        _ => ("failed", "La actualización falló. NexSpace sigue en la versión actual."),
    }
}

impl Updates {
    pub fn load(app: &AppHandle) {
        let Some(file) = prefs_file(app) else { return };
        let prefs = std::fs::read(&file).ok().and_then(|b| serde_json::from_slice::<Prefs>(&b).ok()).unwrap_or_default();
        let state = app.state::<Updates>();
        if let Ok(mut p) = state.prefs.lock() {
            *p = prefs;
        }
        if let Ok(mut s) = state.status.lock() {
            s.state = "idle".into();
        };
    }
    fn save(&self, app: &AppHandle) {
        let (Some(file), Ok(p)) = (prefs_file(app), self.prefs.lock()) else { return };
        let pending = file.with_extension("json.tmp");
        if std::fs::write(&pending, serde_json::to_vec_pretty(&*p).unwrap_or_default()).is_ok() {
            let _ = std::fs::rename(pending, file);
        }
    }
    fn channel(&self, app: &AppHandle) -> Channel {
        self.prefs.lock().ok().and_then(|p| p.channel).unwrap_or_else(|| default_channel(&app.package_info().version))
    }
    fn set(&self, app: &AppHandle, f: impl FnOnce(&mut Status)) {
        if let Ok(mut s) = self.status.lock() {
            f(&mut s);
        }
        notify(app);
    }
    fn fail(&self, app: &AppHandle, code: &str, message: &str) {
        self.set(app, |s| {
            s.state = "error".into();
            s.error = Some(json!({"code":code,"message":message}));
        });
    }
}

pub fn snapshot(app: &AppHandle) -> Value {
    let state = app.state::<Updates>();
    let status = state.status.lock().map(|s| s.clone()).unwrap_or_default();
    let prefs = state.prefs.lock().map(|p| p.clone()).unwrap_or_default();
    let channel = state.channel(app);
    json!({
        "version": app.package_info().version.to_string(),
        "unavailable": ready_reason(app),
        "channel": channel,
        "endpoint": match channel { Channel::Beta => ENDPOINT_BETA, Channel::Stable => ENDPOINT_STABLE },
        "keyKind": if pubkey(app).is_empty() { "missing" } else { KEY_KIND.unwrap_or("production") },
        "autoCheck": prefs.auto_check,
        "lastCheck": prefs.last_check,
        "lastResult": prefs.last_result,
        "status": status,
    })
}

/// The organizer listens to a DOM event (no event permission is granted to the windows).
fn notify(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("organize") {
        let _ = w.eval(&format!("window.dispatchEvent(new CustomEvent('nx-updater',{{detail:{}}}))", snapshot(app)));
    }
}

pub async fn check(app: &AppHandle, manual: bool) -> Result<(), String> {
    if let Some(reason) = ready_reason(app) {
        return Err(reason.into());
    }
    let state = app.state::<Updates>();
    let Ok(_guard) = state.busy.try_lock() else { return Err("busy".into()) };
    let channel = state.channel(app);
    let url = match channel { Channel::Beta => ENDPOINT_BETA, Channel::Stable => ENDPOINT_STABLE }.parse().map_err(err)?;
    state.set(app, |s| {
        s.state = "checking".into();
        s.error = None;
    });
    let result = async {
        app.updater_builder()
            .endpoints(vec![url])?
            .timeout(Duration::from_secs(20))
            .version_comparator(move |current, release| offered(&current, &release.version, channel))
            .build()?
            .check()
            .await
    }
    .await;
    let stamp = now();
    let outcome = match result {
        Ok(Some(update)) => {
            let postponed = state.prefs.lock().map(|p| {
                !manual && p.postponed.as_deref() == Some(update.version.as_str()) && p.postponed_until.is_some_and(|t| t > stamp)
            });
            let info = json!({
                "version": update.version,
                "notes": update.body.as_deref().unwrap_or("").chars().take(4000).collect::<String>(),
                "date": update.date.map(|d| d.unix_timestamp() * 1000),
                "prerelease": Version::parse(&update.version).map(|v| !v.pre.is_empty()).unwrap_or(true),
            });
            let mut keep_bytes = false;
            if let Ok(mut p) = state.pending.lock() {
                keep_bytes = p.as_ref().is_some_and(|old| old.version == update.version && old.download_url == update.download_url);
                *p = Some(update);
            }
            if !keep_bytes {
                *state.bytes.lock().map_err(err)? = None;
            }
            let ready = keep_bytes && state.bytes.lock().map(|b| b.is_some()).unwrap_or(false);
            state.set(app, |s| {
                s.state = if postponed.unwrap_or(false) { "postponed" } else if ready { "ready" } else { "available" }.into();
                s.update = Some(info);
                s.downloaded = 0;
                s.total = None;
            });
            "available"
        }
        Ok(None) => {
            *state.pending.lock().map_err(err)? = None;
            *state.bytes.lock().map_err(err)? = None;
            state.set(app, |s| {
                s.state = "none".into();
                s.update = None;
            });
            "none"
        }
        Err(e) => {
            let (code, message) = classify_in(&e, true);
            state.fail(app, code, message);
            code
        }
    };
    if let Ok(mut p) = state.prefs.lock() {
        p.last_check = Some(stamp);
        p.last_result = Some(outcome.into());
    }
    state.save(app);
    notify(app);
    Ok(())
}

async fn download(app: AppHandle) {
    let state = app.state::<Updates>();
    let Ok(_guard) = state.busy.try_lock() else { return };
    let Some(update) = state.pending.lock().ok().and_then(|p| p.clone()) else {
        state.fail(&app, "missing", "Busca actualizaciones de nuevo antes de descargar.");
        return;
    };
    state.set(&app, |s| {
        s.state = "downloading".into();
        s.error = None;
        s.downloaded = 0;
        s.total = None;
    });
    let mut got = 0u64;
    let mut shown = 0u64;
    let progress = |chunk: usize, total: Option<u64>| {
        got += chunk as u64;
        // ~1 % steps: the organizer does not need every chunk.
        if got - shown >= total.map_or(1 << 20, |t| (t / 100).max(1 << 16)) || total == Some(got) {
            shown = got;
            state.set(&app, |s| {
                s.downloaded = got;
                s.total = total;
            });
        }
    };
    // `download` verifies the minisign signature against the configured public key.
    match update.download(progress, || {}).await {
        Ok(bytes) => {
            if let Ok(mut b) = state.bytes.lock() {
                *b = Some(bytes);
            }
            state.set(&app, |s| s.state = "ready".into());
        }
        Err(e) => {
            let (code, message) = classify(&e);
            state.fail(&app, code, message);
        }
    }
}

/// Consistent SQLite backup through NexCore (online backup API), outside the installation folder.
async fn backup(app: &AppHandle, to: &str) -> Result<String, String> {
    let data = data_root(app).ok_or("lab")?;
    let exe = std::env::current_exe().map_err(err)?;
    let core = exe.parent().ok_or("core-path")?.join("core/NexSpace.CorePilot.exe");
    let from = app.package_info().version.to_string();
    let out = tokio::time::timeout(
        Duration::from_secs(120),
        tokio::process::Command::new(core)
            .arg("--backup-beta")
            .arg(&data)
            .arg(&from)
            .arg(to)
            .arg("pre-update")
            .creation_flags(0x08000000)
            .kill_on_drop(true)
            .output(),
    )
    .await
    .map_err(|_| "backup-timeout")?
    .map_err(err)?;
    if !out.status.success() {
        return Err("backup-failed".into());
    }
    let report: Value = serde_json::from_slice(&out.stdout).map_err(|_| "backup-report")?;
    if report["quickCheck"] != "ok" && report["skipped"].is_null() {
        return Err("backup-integrity".into());
    }
    Ok(report["folder"].as_str().or(report["skipped"].as_str()).unwrap_or_default().to_owned())
}

async fn install(app: &AppHandle) -> Result<(), String> {
    let state = app.state::<Updates>();
    let _guard = state.busy.try_lock().map_err(|_| "busy")?;
    let update = state.pending.lock().ok().and_then(|p| p.clone()).ok_or("missing")?;
    let bytes = state.bytes.lock().ok().and_then(|b| b.clone()).ok_or("missing")?;
    if let Err(e) = update.verify(&bytes) {
        *state.bytes.lock().map_err(err)? = None;
        let (code, message) = classify(&e);
        state.fail(app, code, message);
        return Err(code.into());
    }
    state.set(app, |s| s.state = "installing".into());
    let folder = match backup(app, &update.version).await {
        Ok(folder) => folder,
        Err(code) => {
            state.fail(app, "backup", "No se pudo crear la copia de seguridad de la biblioteca. No se instaló nada.");
            return Err(code);
        }
    };
    state.set(app, |s| s.backup = Some(folder));
    // Close NexCore and the taskbar agent cleanly; both restart on demand if the installer cannot start.
    taskbar::stop(app).await;
    app.state::<Core>().shutdown().await;
    // On Windows `install` launches the NSIS installer (passive, /UPDATE) and exits this process.
    if let Err(e) = update.install(&bytes) {
        let (code, message) = classify(&e);
        state.fail(app, code, message);
        crate::floating::refresh(app);
        return Err(code.into());
    }
    Ok(())
}

/// Automatic check: off by default; at most once a day; never downloads or installs.
pub fn start(app: &AppHandle) {
    Updates::load(app);
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_secs(20)).await;
        loop {
            let due = {
                let state = app.state::<Updates>();
                let p = state.prefs.lock().map(|p| p.clone()).unwrap_or_default();
                let idle = state.status.lock().map(|s| matches!(s.state.as_str(), "idle" | "none" | "error" | "postponed")).unwrap_or(false);
                p.auto_check && idle && p.last_check.map_or(true, |t| now().saturating_sub(t) >= AUTO_INTERVAL_MS)
            };
            if due && ready_reason(&app).is_none() {
                let _ = check(&app, false).await;
            }
            tokio::time::sleep(Duration::from_secs(60 * 60)).await;
        }
    });
}

#[tauri::command]
pub async fn updates(window: WebviewWindow, op: String, channel: Option<Channel>, auto: Option<bool>) -> Result<Value, String> {
    if window.label() != "organize" {
        return Err("invalid-window".into());
    }
    let app = window.app_handle().clone();
    let state = app.state::<Updates>();
    match op.as_str() {
        "state" => (),
        "settings" => {
            if let Ok(mut p) = state.prefs.lock() {
                if let Some(c) = channel {
                    p.channel = Some(c);
                }
                if let Some(a) = auto {
                    p.auto_check = a;
                }
            }
            if channel.is_some() {
                // A different channel may answer differently: forget the previous result.
                *state.pending.lock().map_err(err)? = None;
                *state.bytes.lock().map_err(err)? = None;
                state.set(&app, |s| *s = Status { state: "idle".into(), ..Status::default() });
            }
            state.save(&app);
        }
        "check" => check(&app, true).await?,
        "download" => {
            if ready_reason(&app).is_some() {
                return Err("unavailable".into());
            }
            tauri::async_runtime::spawn(download(app.clone()));
        }
        "install" => install(&app).await?,
        "postpone" => {
            let version = state.status.lock().ok().and_then(|s| s.update.as_ref()?["version"].as_str().map(str::to_owned));
            if let Ok(mut p) = state.prefs.lock() {
                p.postponed = version;
                p.postponed_until = Some(now() + POSTPONE_MS);
            }
            *state.bytes.lock().map_err(err)? = None;
            state.set(&app, |s| {
                s.state = "postponed".into();
                s.downloaded = 0;
                s.total = None;
            });
            state.save(&app);
        }
        _ => return Err("unsupported-operation".into()),
    }
    Ok(snapshot(&app))
}

#[cfg(test)]
mod tests {
    use super::*;
    fn v(s: &str) -> Version {
        Version::parse(s).unwrap()
    }

    #[test]
    fn beta_receives_prereleases_and_later_stables() {
        assert!(offered(&v("0.3.0-beta.1"), &v("0.3.0-beta.2"), Channel::Beta));
        assert!(offered(&v("0.3.0-beta.1"), &v("0.3.0"), Channel::Beta));
        assert!(offered(&v("0.3.0-beta.9"), &v("0.3.0-beta.10"), Channel::Beta), "numeric, not lexicographic");
        assert!(offered(&v("0.2.0-beta.1"), &v("0.3.0-beta.1"), Channel::Beta));
    }

    #[test]
    fn stable_never_receives_a_prerelease() {
        assert!(!offered(&v("0.3.0-beta.1"), &v("0.3.0-beta.2"), Channel::Stable));
        assert!(!offered(&v("0.3.0"), &v("0.4.0-beta.1"), Channel::Stable));
        assert!(offered(&v("0.3.0-beta.1"), &v("0.3.0"), Channel::Stable));
        assert!(offered(&v("0.3.0"), &v("0.3.1"), Channel::Stable));
    }

    #[test]
    fn no_downgrades_or_same_version() {
        for c in [Channel::Beta, Channel::Stable] {
            assert!(!offered(&v("0.3.0-beta.2"), &v("0.3.0-beta.1"), c));
            assert!(!offered(&v("0.3.0"), &v("0.3.0"), c));
            assert!(!offered(&v("0.3.0"), &v("0.3.0-rc.1"), c), "a prerelease precedes its release");
            assert!(!offered(&v("0.3.0-beta.1"), &v("0.3.0-beta.1+build.7"), c), "build metadata is ignored");
        }
    }

    #[test]
    fn default_channel_follows_the_installed_version() {
        assert_eq!(default_channel(&v("0.3.0-beta.1")), Channel::Beta);
        assert_eq!(default_channel(&v("0.3.0")), Channel::Stable);
    }

    #[test]
    fn app_version_is_synchronized() {
        let conf: Value = serde_json::from_str(include_str!("../tauri.beta.conf.json")).unwrap();
        let package: Value = serde_json::from_str(include_str!("../../package.json")).unwrap();
        assert_eq!(conf["version"], env!("CARGO_PKG_VERSION"));
        assert_eq!(package["version"], env!("CARGO_PKG_VERSION"));
        assert_eq!(conf["identifier"], "com.duvanmesal.nexspace", "the stable identifier must not change");
    }

    #[test]
    fn production_endpoints_use_https() {
        if option_env!("NEXSPACE_UPDATE_ENDPOINT_BETA").is_none() {
            assert!(ENDPOINT_BETA.starts_with("https://") && ENDPOINT_STABLE.starts_with("https://"));
        }
    }
}
