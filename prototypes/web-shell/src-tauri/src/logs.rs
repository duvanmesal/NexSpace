//! Registro común de NexSpace (plan R1, docs/phase-4/PLAN_REGISTROS_Y_REPORTES.md).
//!
//! One JSON line per event, written only by the host to `nexspace-YYYYMMDD[-n].jsonl` in the logs folder (the beta's
//! `logs`, or the pilot's `evidence`). NexCore and the taskbar agent keep writing to stderr; the host reads those lines,
//! keeps the old files they fed (tests read them) and adds a structured copy here. The web UI reports its own errors
//! through the `log` command. Nothing leaves the computer.
//!
//! Privacy: messages are short texts written by NexSpace. Every string goes through `scrub`, which replaces file paths
//! and e-mail addresses, and is cut to a fixed size, so a stray path or a long payload never reaches the file.

use serde_json::{json, Map, Value};
use std::{
    collections::HashMap,
    fs,
    io::Write,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicU64, Ordering},
        mpsc::{sync_channel, Receiver, SyncSender, TrySendError},
        Mutex, OnceLock,
    },
    time::{SystemTime, UNIX_EPOCH},
};

const MAX_FILE: u64 = 5 * 1024 * 1024;
const MAX_TOTAL: u64 = 50 * 1024 * 1024;
const KEEP_DAYS: u64 = 7;
const QUEUE: usize = 4096;
const MAX_MSG: usize = 300;
const MAX_DATA: usize = 2048;

#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Debug)]
pub enum Level {
    Error,
    Warn,
    Info,
    Debug,
}
impl Level {
    pub fn name(self) -> &'static str {
        match self {
            Level::Error => "error",
            Level::Warn => "warn",
            Level::Info => "info",
            Level::Debug => "debug",
        }
    }
    pub fn parse(text: &str) -> Option<Self> {
        Some(match text {
            "error" => Level::Error,
            "warn" => Level::Warn,
            "info" => Level::Info,
            "debug" => Level::Debug,
            _ => return None,
        })
    }
}

enum Msg {
    Line(String),
    Open(PathBuf),
    Flush(SyncSender<()>),
}

struct Log {
    tx: SyncSender<Msg>,
    session: String,
    dropped: AtomicU64,
}

static LOG: OnceLock<Log> = OnceLock::new();
/// Until this moment (ms since 1970) `debug` lines are written too: «Registro detallado» (R2), or NEXSPACE_LOG=debug.
static VERBOSE_UNTIL: AtomicU64 = AtomicU64::new(0);
/// Number of the last line of this run (each line carries it as `n`; with `session` it identifies the line).
static SEQ: AtomicU64 = AtomicU64::new(0);
/// The last lines of this run, for the «Registros» tab while it is open (R2). The file has the rest.
static RING: OnceLock<Mutex<std::collections::VecDeque<(u64, String)>>> = OnceLock::new();
static DIR: Mutex<Option<PathBuf>> = Mutex::new(None);
const RING_SIZE: usize = 5000;

fn ring() -> &'static Mutex<std::collections::VecDeque<(u64, String)>> {
    RING.get_or_init(|| Mutex::new(std::collections::VecDeque::with_capacity(RING_SIZE)))
}

pub fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

fn state() -> &'static Log {
    LOG.get_or_init(|| {
        let (tx, rx) = sync_channel(QUEUE);
        let _ = std::thread::Builder::new().name("nexspace-log".into()).spawn(move || writer(rx));
        if std::env::var("NEXSPACE_LOG").is_ok_and(|v| v.eq_ignore_ascii_case("debug")) {
            VERBOSE_UNTIL.store(u64::MAX, Ordering::Relaxed);
        }
        Log { tx, session: format!("{:x}{:x}", now_ms(), std::process::id()), dropped: AtomicU64::new(0) }
    })
}

/// Starts writing into `dir`. Lines emitted before this are kept in memory (up to 512) and written then.
pub fn open(dir: &Path) {
    if let Ok(mut d) = DIR.lock() {
        *d = Some(dir.to_path_buf());
    }
    let _ = state().tx.send(Msg::Open(dir.to_path_buf()));
}

/// Waits (at most `limit`) until every queued line is on disk: used when NexSpace closes.
pub fn flush(limit: std::time::Duration) {
    let (done, wait) = sync_channel(1);
    if state().tx.send(Msg::Flush(done)).is_ok() {
        let _ = wait.recv_timeout(limit);
    }
}

/// Turns on the `debug` lines for a while (0 turns them off).
#[allow(dead_code)]
pub fn verbose_for(minutes: u64) {
    VERBOSE_UNTIL.store(if minutes == 0 { 0 } else { now_ms() + minutes * 60_000 }, Ordering::Relaxed);
}

pub fn enabled(level: Level) -> bool {
    level != Level::Debug || now_ms() < VERBOSE_UNTIL.load(Ordering::Relaxed)
}

/// Writes one event. Never blocks: when the queue is full the line is dropped and counted (the next line says how
/// many were lost).
pub fn emit(level: Level, src: &str, ev: &str, msg: &str, data: Value) {
    if !enabled(level) {
        return;
    }
    let log = state();
    let mut line = entry(now_ms(), level, src, ev, msg, data, &log.session);
    let lost = log.dropped.swap(0, Ordering::Relaxed);
    if lost > 0 {
        line["lost"] = json!(lost);
    }
    let n = SEQ.fetch_add(1, Ordering::Relaxed) + 1;
    line["n"] = json!(n);
    let text = line.to_string();
    if let Ok(mut ring) = ring().lock() {
        if ring.len() >= RING_SIZE {
            ring.pop_front();
        }
        ring.push_back((n, text.clone()));
    }
    match log.tx.try_send(Msg::Line(text)) {
        Ok(()) => {}
        Err(TrySendError::Full(_)) | Err(TrySendError::Disconnected(_)) => {
            log.dropped.fetch_add(1 + lost, Ordering::Relaxed);
        }
    }
}

pub fn error(src: &str, ev: &str, msg: &str, data: Value) {
    emit(Level::Error, src, ev, msg, data)
}
pub fn warn(src: &str, ev: &str, msg: &str, data: Value) {
    emit(Level::Warn, src, ev, msg, data)
}
pub fn info(src: &str, ev: &str, msg: &str, data: Value) {
    emit(Level::Info, src, ev, msg, data)
}

/// The line as it is written: hour in UTC, level, part, event, short text, allowed fields and the run it belongs to.
pub fn entry(ms: u64, level: Level, src: &str, ev: &str, msg: &str, data: Value, session: &str) -> Value {
    let mut data = scrub_value(data, 0);
    if data.to_string().len() > MAX_DATA {
        data = json!({"truncated": true});
    }
    let mut line = json!({
        "t": utc(ms), "lvl": level.name(), "src": clip(src, 40), "ev": clip(ev, 60),
        "msg": clip(&scrub(msg), MAX_MSG), "session": session
    });
    if !data.is_null() && data != json!({}) {
        line["data"] = data;
    }
    line
}

fn clip(text: &str, max: usize) -> String {
    if text.chars().count() <= max {
        return text.to_owned();
    }
    let mut out: String = text.chars().take(max.saturating_sub(1)).collect();
    out.push('…');
    out
}

pub fn scrub_value(value: Value, depth: u8) -> Value {
    match value {
        Value::String(s) => Value::String(clip(&scrub(&s), MAX_MSG)),
        Value::Array(items) if depth < 4 => Value::Array(items.into_iter().take(32).map(|v| scrub_value(v, depth + 1)).collect()),
        Value::Object(map) if depth < 4 => Value::Object(
            map.into_iter().take(32).map(|(k, v)| (clip(&k, 40), scrub_value(v, depth + 1))).collect::<Map<_, _>>(),
        ),
        Value::Array(_) | Value::Object(_) => json!("…"),
        other => other,
    }
}

/// Replaces file paths (`C:\…`, `\\server\…`, `file:///…`) and e-mail addresses. A path ends at a quote, a bracket or
/// the end of the text: spaces inside a path are part of it, so the rest of a sentence after a path is lost too, which
/// is the safe side.
pub fn scrub(text: &str) -> String {
    let chars: Vec<char> = text.chars().collect();
    let mut out = String::with_capacity(text.len());
    let mut i = 0;
    let path_end = |from: usize| {
        let mut j = from;
        while j < chars.len() && !matches!(chars[j], '"' | '\'' | '<' | '>' | '|' | '\n' | '\r' | '\t' | ')' | ']' | '}' | ',') {
            j += 1;
        }
        j
    };
    while i < chars.len() {
        let c = chars[i];
        let drive = c.is_ascii_alphabetic()
            && (i == 0 || !chars[i - 1].is_ascii_alphanumeric())
            && chars.get(i + 1) == Some(&':')
            && matches!(chars.get(i + 2), Some('\\') | Some('/'));
        let unc = c == '\\' && chars.get(i + 1) == Some(&'\\') && chars.get(i + 2).is_some_and(|c| c.is_alphanumeric());
        let file_url = chars[i..].iter().take(8).collect::<String>().eq_ignore_ascii_case("file:///");
        if drive || unc || file_url {
            out.push_str("<ruta>");
            i = path_end(i);
            continue;
        }
        if c == '@' && i > 0 && chars[i - 1].is_alphanumeric() {
            // e-mail: drop the name already copied and the domain after the @
            let mut start = out.len();
            for (pos, ch) in out.char_indices().rev() {
                if ch.is_alphanumeric() || matches!(ch, '.' | '_' | '-' | '+') {
                    start = pos;
                } else {
                    break;
                }
            }
            let mut j = i + 1;
            while j < chars.len() && (chars[j].is_alphanumeric() || matches!(chars[j], '.' | '-')) {
                j += 1;
            }
            if chars[i + 1..j].contains(&'.') {
                out.truncate(start);
                out.push_str("<correo>");
                i = j;
                continue;
            }
        }
        out.push(c);
        i += 1;
    }
    out
}

/// `2026-12-16T09:05:03.042Z`
pub fn utc(ms: u64) -> String {
    let secs = ms / 1000;
    let (y, m, d) = civil(secs / 86_400);
    let rem = secs % 86_400;
    format!("{y:04}-{m:02}-{d:02}T{:02}:{:02}:{:02}.{:03}Z", rem / 3600, rem % 3600 / 60, rem % 60, ms % 1000)
}

pub fn civil(days: u64) -> (i64, u32, u32) {
    // Howard Hinnant's days → civil date, for dates after 1970.
    let z = days as i64 + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = (doy - (153 * mp + 2) / 5 + 1) as u32;
    let m = if mp < 10 { mp + 3 } else { mp - 9 } as u32;
    (yoe + era * 400 + i64::from(m <= 2), m, d)
}

fn day(ms: u64) -> String {
    let (y, m, d) = civil(ms / 86_400_000);
    format!("{y:04}{m:02}{d:02}")
}

// ───────── Writer ─────────

/// The file being written and the rules for the next one.
pub struct Files {
    dir: PathBuf,
    day: String,
    part: u32,
    size: u64,
    max_file: u64,
    max_total: u64,
    keep_ms: u64,
}

impl Files {
    pub fn new(dir: &Path, max_file: u64, max_total: u64, keep_days: u64) -> Self {
        Files { dir: dir.to_path_buf(), day: String::new(), part: 0, size: 0, max_file, max_total, keep_ms: keep_days * 86_400_000 }
    }

    fn name(&self) -> String {
        if self.part == 0 {
            format!("nexspace-{}.jsonl", self.day)
        } else {
            format!("nexspace-{}-{}.jsonl", self.day, self.part)
        }
    }

    /// Appends one line, starting a new file on a new day or past the size limit.
    pub fn write(&mut self, ms: u64, line: &str) -> std::io::Result<()> {
        let today = day(ms);
        if today != self.day {
            self.day = today;
            self.part = 0;
            while self.dir.join(self.name()).metadata().is_ok_and(|m| m.len() >= self.max_file) {
                self.part += 1;
            }
            self.size = self.dir.join(self.name()).metadata().map(|m| m.len()).unwrap_or(0);
            self.prune(ms);
        } else if self.size + line.len() as u64 + 2 > self.max_file && self.size > 0 {
            self.part += 1;
            self.size = 0;
            self.prune(ms);
        }
        fs::create_dir_all(&self.dir)?;
        let mut file = fs::OpenOptions::new().create(true).append(true).open(self.dir.join(self.name()))?;
        file.write_all(line.as_bytes())?;
        file.write_all(b"\r\n")?;
        self.size += line.len() as u64 + 2;
        Ok(())
    }

    /// Deletes NexSpace's own old log files (only `nexspace-*.jsonl` in this folder): older than the limit in days,
    /// then the oldest ones while the folder is over the total size. The file being written is never deleted.
    pub fn prune(&self, ms: u64) {
        let Ok(read) = fs::read_dir(&self.dir) else { return };
        let current = self.name();
        let mut files: Vec<(String, u64, u64)> = read
            .flatten()
            .filter_map(|e| {
                let name = e.file_name().to_string_lossy().into_owned();
                let ours = name.starts_with("nexspace-") && name.ends_with(".jsonl") && name[9..].starts_with(|c: char| c.is_ascii_digit());
                let meta = e.metadata().ok()?;
                let modified = meta.modified().ok()?.duration_since(UNIX_EPOCH).ok()?.as_millis() as u64;
                (ours && meta.is_file()).then_some((name, modified, meta.len()))
            })
            .collect();
        files.sort_by(|a, b| a.0.cmp(&b.0));
        let mut total: u64 = files.iter().map(|f| f.2).sum();
        for (name, modified, size) in &files {
            if *name == current {
                continue;
            }
            if ms.saturating_sub(*modified) > self.keep_ms || total > self.max_total {
                if fs::remove_file(self.dir.join(name)).is_ok() {
                    total -= size;
                }
            }
        }
    }
}

fn writer(rx: Receiver<Msg>) {
    let mut files: Option<Files> = None;
    let mut early: Vec<String> = Vec::new();
    while let Ok(msg) = rx.recv() {
        match msg {
            Msg::Open(dir) => {
                let mut f = Files::new(&dir, MAX_FILE, MAX_TOTAL, KEEP_DAYS);
                for line in early.drain(..) {
                    let _ = f.write(now_ms(), &line);
                }
                files = Some(f);
            }
            Msg::Line(line) => match files.as_mut() {
                Some(f) => {
                    let _ = f.write(now_ms(), &line);
                }
                None if early.len() < 512 => early.push(line),
                None => {}
            },
            Msg::Flush(done) => {
                let _ = done.try_send(());
            }
        }
    }
}

// ───────── Lines from NexCore and the taskbar agent ─────────

/// Reads a child's stderr: every line goes on to the old file (if any) and a structured copy to the common log.
pub fn follow<R>(src: &'static str, stream: R, legacy: Option<fs::File>)
where
    R: tokio::io::AsyncRead + Unpin + Send + 'static,
{
    use tokio::io::{AsyncBufReadExt, BufReader};
    tauri::async_runtime::spawn(async move {
        let mut legacy = legacy;
        let mut lines = BufReader::new(stream).lines();
        while let Ok(Some(line)) = lines.next_line().await {
            if let Some(file) = legacy.as_mut() {
                let _ = writeln!(file, "{line}");
            }
            let (level, ev, msg, data) = if src == "taskbar" { taskbar_line(&line) } else { core_line(&line) };
            emit(level, src, &ev, &msg, data);
        }
    });
}

/// Removes the ISO hour that NexCore and the agent put first.
fn strip_stamp(line: &str) -> &str {
    let first = line.split(' ').next().unwrap_or("");
    if first.len() >= 20 && first.as_bytes().get(4) == Some(&b'-') && first.contains('T') {
        line[first.len()..].trim_start()
    } else {
        line.trim()
    }
}

fn looks_like_failure(text: &str) -> bool {
    let low = text.to_ascii_lowercase();
    ["error", "exception", "fail", "unhandled"].iter().any(|w| low.contains(w))
}

pub fn core_line(line: &str) -> (Level, String, String, Value) {
    let rest = strip_stamp(line);
    if rest.starts_with('{') {
        // Pilot audit of additions: ids and the outcome only.
        let value: Value = serde_json::from_str(rest).unwrap_or(Value::Null);
        let ok = value.get("ok").and_then(Value::as_bool).unwrap_or(true);
        return (if ok { Level::Info } else { Level::Warn }, "core.add".into(), "Alta de referencia".into(), value);
    }
    let words: Vec<&str> = rest.split_whitespace().collect();
    match words.as_slice() {
        ["beta-storage", kind, ..] => (Level::Error, "core.storage".into(), "No se pudo abrir el almacenamiento".into(), json!({"type": kind})),
        ["beta-backup", kind, ..] => (Level::Warn, "core.backup".into(), "No se pudo crear la copia de seguridad".into(), json!({"type": kind})),
        [id, code] if id.parse::<u64>().is_ok() => (Level::Error, "core.request".into(), code.to_string(), json!({"id": id.parse::<u64>().unwrap_or(0)})),
        [req, code] if req.starts_with("request=") && code.starts_with("error=") => {
            (Level::Error, "core.request".into(), code[6..].to_string(), json!({"id": req[8..].parse::<u64>().unwrap_or(0)}))
        }
        ["at", ..] => (Level::Error, "core.stack".into(), rest.to_string(), Value::Null),
        _ => (if looks_like_failure(rest) { Level::Error } else { Level::Info }, "core.stderr".into(), rest.to_string(), Value::Null),
    }
}

pub fn taskbar_line(line: &str) -> (Level, String, String, Value) {
    let rest = strip_stamp(line);
    let words: Vec<&str> = rest.splitn(2, ' ').collect();
    match words.as_slice() {
        [dir @ ("out" | "in"), payload] => {
            let value: Value = serde_json::from_str(payload).unwrap_or_else(|_| json!(payload));
            let kind = value.get("t").or_else(|| value.get("op")).and_then(Value::as_str).unwrap_or("message").to_owned();
            (Level::Debug, format!("taskbar.{dir}.{kind}"), String::new(), value)
        }
        ["taskbar", more] => {
            let parts: Vec<&str> = more.split_whitespace().collect();
            let (place, kind, code) = (parts.first().copied().unwrap_or(""), parts.get(1).copied().unwrap_or(""), parts.get(2).copied().unwrap_or(""));
            (Level::Error, "taskbar.fail".into(), place.to_owned(), json!({"type": kind, "hresult": code}))
        }
        ["levels", more] => (Level::Info, "taskbar.levels".into(), more.to_string(), Value::Null),
        _ => (if looks_like_failure(rest) { Level::Error } else { Level::Info }, "taskbar.stderr".into(), rest.to_string(), Value::Null),
    }
}

// ───────── Errors of the interface ─────────

static UI_RATE: OnceLock<Mutex<HashMap<String, (u64, u32)>>> = OnceLock::new();

/// Part name of a window: its kind only, never a container's id or name.
pub fn ui_source(label: &str) -> String {
    let kind: String = label.split(['_', '-', ':']).next().unwrap_or("").chars().filter(|c| c.is_ascii_alphanumeric()).take(20).collect();
    format!("ui:{}", if kind.is_empty() { "window" } else { &kind })
}

/// Checks a line from a window: allowed level and event name, and at most 20 lines every 10 s per window.
pub fn ui_allowed(label: &str, level: &str, ev: &str, ms: u64) -> Result<Level, &'static str> {
    let level = Level::parse(level).filter(|l| *l != Level::Debug).ok_or("invalid-level")?;
    let name_ok = ev.starts_with("ui.") && ev.len() <= 48 && ev[3..].chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || matches!(c, '.' | '-'));
    if !name_ok {
        return Err("invalid-event");
    }
    let rate = UI_RATE.get_or_init(Default::default);
    let mut rate = rate.lock().map_err(|_| "busy")?;
    let slot = rate.entry(label.to_owned()).or_insert((ms, 0));
    if ms.saturating_sub(slot.0) > 10_000 {
        *slot = (ms, 0);
    }
    slot.1 += 1;
    if slot.1 > 20 {
        return Err("rate-limited");
    }
    Ok(level)
}

#[tauri::command]
pub fn log(window: tauri::WebviewWindow, lvl: String, ev: String, msg: String, data: Option<Value>) -> Result<(), String> {
    let level = ui_allowed(window.label(), &lvl, &ev, now_ms()).map_err(str::to_owned)?;
    emit(level, &ui_source(window.label()), &ev, &msg, data.unwrap_or(Value::Null));
    Ok(())
}

// ───────── «Registros» (R2) ─────────

/// Lines of this run after `after`. `gap` says some were already dropped from memory: the tab reads the file again.
pub fn ring_after(after: u64) -> (Vec<String>, bool) {
    let Ok(ring) = ring().lock() else { return (Vec::new(), true) };
    let gap = ring.front().is_some_and(|(first, _)| *first > after + 1);
    (ring.iter().filter(|(n, _)| *n > after).map(|(_, t)| t.clone()).collect(), gap)
}

/// Day and part of a file of ours (`nexspace-20261216-2.jsonl` → (20261216, 2)).
fn file_key(name: &str) -> Option<(u32, u32)> {
    let stem = name.strip_prefix("nexspace-")?.strip_suffix(".jsonl")?;
    let (day, part) = stem.split_once('-').unwrap_or((stem, "0"));
    Some((day.parse().ok()?, part.parse().ok()?))
}

/// The last `max` lines of the folder, oldest first, reading the newest files first.
pub fn read_tail(dir: &Path, max: usize) -> Vec<String> {
    let Ok(read) = fs::read_dir(dir) else { return Vec::new() };
    let mut files: Vec<((u32, u32), PathBuf)> = read
        .flatten()
        .filter_map(|e| Some((file_key(&e.file_name().to_string_lossy())?, e.path())))
        .collect();
    files.sort_by(|a, b| b.0.cmp(&a.0));
    let mut out: Vec<String> = Vec::new();
    for (_, path) in files {
        let Ok(text) = fs::read_to_string(&path) else { continue };
        let mut lines: Vec<String> = text.lines().filter(|l| l.starts_with('{')).map(str::to_owned).collect();
        let room = max - out.len();
        if lines.len() > room {
            lines.drain(..lines.len() - room);
        }
        lines.extend(out);
        out = lines;
        if out.len() >= max {
            break;
        }
    }
    out
}

fn organizer_only(window: &tauri::WebviewWindow) -> Result<(), String> {
    if window.label() == "organize" { Ok(()) } else { Err("invalid-window".into()) }
}

/// Reads the log for the «Registros» tab: without `after`, the end of the files; with it, the new lines of this run.
#[tauri::command]
pub async fn logs_read(window: tauri::WebviewWindow, after: Option<u64>) -> Result<Value, String> {
    organizer_only(&window)?;
    tauri::async_runtime::spawn_blocking(move || {
        // Taken before reading: a line written meanwhile comes again with the next read (the tab skips repeats).
        let seq = SEQ.load(Ordering::Relaxed);
        let (lines, gap) = match after {
            Some(after) => ring_after(after),
            None => {
                flush(std::time::Duration::from_millis(500));
                let dir = DIR.lock().ok().and_then(|d| d.clone());
                (dir.map(|d| read_tail(&d, 3000)).unwrap_or_default(), false)
            }
        };
        let last = after.unwrap_or(0).max(seq);
        let until = VERBOSE_UNTIL.load(Ordering::Relaxed);
        json!({
            "lines": lines, "last": last, "gap": gap, "now": now_ms(),
            "verboseUntil": if until == u64::MAX { json!("always") } else { json!(until) },
            "folder": DIR.lock().ok().is_some_and(|d| d.is_some())
        })
    })
    .await
    .map_err(|e| e.to_string())
}

/// «Registro detallado»: `debug` lines for up to 60 minutes (0 turns it off).
#[tauri::command]
pub fn logs_verbose(window: tauri::WebviewWindow, minutes: u64) -> Result<Value, String> {
    organizer_only(&window)?;
    if VERBOSE_UNTIL.load(Ordering::Relaxed) == u64::MAX {
        return Ok(json!("always"));
    }
    let minutes = minutes.min(60);
    verbose_for(minutes);
    info("host", "logs.verbose", if minutes == 0 { "Registro detallado desactivado" } else { "Registro detallado activado" }, json!({"minutes": minutes}));
    Ok(json!(VERBOSE_UNTIL.load(Ordering::Relaxed)))
}

/// Opens the folder of the log in the Explorer (an explicit action of the person).
#[tauri::command]
pub async fn logs_folder(window: tauri::WebviewWindow) -> Result<(), String> {
    organizer_only(&window)?;
    let dir = DIR.lock().ok().and_then(|d| d.clone()).ok_or("no-folder")?;
    tauri::async_runtime::spawn_blocking(move || open::that_detached(&dir).map_err(|_| "open-failed".to_string()))
        .await
        .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;

    fn temp(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("nexspace-logs-test-{name}-{}-{}", std::process::id(), now_ms()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn hour_and_day_are_utc() {
        assert_eq!(utc(0), "1970-01-01T00:00:00.000Z");
        // 2026-12-16T09:05:03.042Z
        assert_eq!(utc(1_797_411_903_042), "2026-12-16T09:05:03.042Z");
        assert_eq!(day(1_797_411_903_042), "20261216");
        assert_eq!(utc(951_782_400_000), "2000-02-29T00:00:00.000Z");
    }

    #[test]
    fn paths_and_emails_never_reach_the_file() {
        assert_eq!(scrub(r"no se abrió C:\Users\Ana\Música\canción.lrc"), "no se abrió <ruta>");
        assert_eq!(scrub(r#"open "D:/Juegos/x.exe" failed"#), r#"open "<ruta>" failed"#);
        assert_eq!(scrub(r"\\servidor\compartido\a.txt"), "<ruta>");
        assert_eq!(scrub("file:///C:/a/b.html"), "<ruta>");
        assert_eq!(scrub("escribe a ana.perez+x@correo.example.com hoy"), "escribe a <correo> hoy");
        assert_eq!(scrub("versión 0.3 · error 0x80070005 en a:b"), "versión 0.3 · error 0x80070005 en a:b");
        assert_eq!(scrub("@usuario sin dominio"), "@usuario sin dominio");
        let line = entry(0, Level::Error, "core", "core.stderr", r"falló C:\Users\Ana\x", json!({"p": r"C:\Users\Ana\y", "n": [r"E:\z"]}), "s");
        let text = line.to_string();
        assert!(!text.contains("Ana") && !text.contains(r"E:\\z"), "{text}");
    }

    #[test]
    fn long_texts_and_payloads_are_cut() {
        let line = entry(0, Level::Info, "host", "x", &"a".repeat(1000), json!({"big": "b".repeat(5000)}), "s");
        assert_eq!(line["msg"].as_str().unwrap().chars().count(), MAX_MSG);
        let many: Map<String, Value> = (0..200).map(|i| (format!("k{i}"), json!("v".repeat(100)))).collect();
        let line = entry(0, Level::Info, "host", "x", "m", Value::Object(many), "s");
        assert_eq!(line["data"], json!({"truncated": true}));
        assert!(entry(0, Level::Info, "host", "x", "m", Value::Null, "s").get("data").is_none());
    }

    #[test]
    fn a_new_file_each_day_and_past_the_size_limit() {
        let dir = temp("rotate");
        let mut files = Files::new(&dir, 200, 10_000, 7);
        let day1 = 1_797_411_903_042;
        for _ in 0..5 {
            files.write(day1, &"x".repeat(80)).unwrap();
        }
        files.write(day1 + 86_400_000, "mañana").unwrap();
        let mut names: Vec<String> = fs::read_dir(&dir).unwrap().flatten().map(|e| e.file_name().to_string_lossy().into_owned()).collect();
        names.sort();
        assert_eq!(names, ["nexspace-20261216-1.jsonl", "nexspace-20261216-2.jsonl", "nexspace-20261216.jsonl", "nexspace-20261217.jsonl"]);
        assert!(fs::read(dir.join("nexspace-20261216.jsonl")).unwrap().len() <= 200);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn old_and_excess_logs_are_deleted_but_nothing_else() {
        let dir = temp("prune");
        for name in ["nexspace-20261201.jsonl", "nexspace-20261202.jsonl", "nexspace-20261203.jsonl", "otro.jsonl", "nexspace-notas.txt"] {
            fs::write(dir.join(name), "y".repeat(400)).unwrap();
        }
        // Total limit 700 bytes: the two oldest of ours go; the other files stay.
        let mut files = Files::new(&dir, 10_000, 700, 3650);
        files.write(now_ms(), "hoy").unwrap();
        let mut names: Vec<String> = fs::read_dir(&dir).unwrap().flatten().map(|e| e.file_name().to_string_lossy().into_owned()).collect();
        names.sort();
        assert!(names.contains(&"otro.jsonl".to_owned()) && names.contains(&"nexspace-notas.txt".to_owned()), "{names:?}");
        assert!(!names.contains(&"nexspace-20261201.jsonl".to_owned()) && !names.contains(&"nexspace-20261202.jsonl".to_owned()), "{names:?}");
        assert!(names.contains(&"nexspace-20261203.jsonl".to_owned()), "{names:?}");
        // Age limit 0 days: every old file of ours goes, the current one stays.
        let mut current = Files::new(&dir, 10_000, u64::MAX, 0);
        current.write(now_ms(), "otra").unwrap();
        std::thread::sleep(Duration::from_millis(5));
        current.prune(now_ms());
        let left: Vec<String> = fs::read_dir(&dir).unwrap().flatten().map(|e| e.file_name().to_string_lossy().into_owned()).filter(|n| n.starts_with("nexspace-2")).collect();
        assert_eq!(left, [current.name()]);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn lines_of_nexcore_and_the_agent_get_a_level_and_an_event() {
        let (l, ev, msg, data) = core_line("2026-12-16T09:05:03.0420000+00:00 42 invalid-argument");
        assert_eq!((l, ev.as_str(), msg.as_str(), data), (Level::Error, "core.request", "invalid-argument", json!({"id": 42})));
        assert_eq!(core_line("2026-12-16T09:05:03Z request=7 error=missing").1, "core.request");
        assert_eq!(core_line("2026-12-16T09:05:03Z beta-backup IOException").0, Level::Warn);
        assert_eq!(core_line(r#"{"session":"s","id":3,"ok":false,"error":"x"}"#).0, Level::Warn);
        let (l, _, msg, _) = core_line(r"Unhandled exception. System.IO.IOException: C:\Users\Ana\a.db");
        assert_eq!(l, Level::Error);
        assert!(!scrub(&msg).contains("Ana"));
        let (l, ev, _, data) = taskbar_line(r#"2026-12-15T21:41:50.7424558+00:00 out {"t":"foreground","rect":[0,0,1920,1080]}"#);
        assert_eq!((l, ev.as_str()), (Level::Debug, "taskbar.out.foreground"));
        assert_eq!(data["rect"][2], 1920);
        assert_eq!(taskbar_line("2026-12-15T21:41:53Z in reveal-reset").1, "taskbar.in.message");
        let (l, ev, msg, data) = taskbar_line("2026-12-15T21:41:53Z taskbar media.attach COMException 0x80004005");
        assert_eq!((l, ev.as_str(), msg.as_str()), (Level::Error, "taskbar.fail", "media.attach"));
        assert_eq!(data, json!({"type": "COMException", "hresult": "0x80004005"}));
        assert_eq!(taskbar_line("2026-12-15T21:41:53Z levels device ").0, Level::Info);
        let (l, ev, msg, _) = core_line(r"   at NexSpace.Core.Open() in C:\src\a.cs:line 3");
        assert_eq!((l, ev.as_str()), (Level::Error, "core.stack"));
        assert!(!scrub(&msg).contains("src"), "{msg}");
    }

    #[test]
    fn windows_may_only_send_their_own_errors_and_not_too_many() {
        assert_eq!(ui_source("group_3f_9a1"), "ui:group");
        assert_eq!(ui_source("organize"), "ui:organize");
        assert_eq!(ui_allowed("w1", "debug", "ui.error", 0), Err("invalid-level"));
        assert_eq!(ui_allowed("w1", "error", "core.fake", 0), Err("invalid-event"));
        assert_eq!(ui_allowed("w1", "error", "ui.Error!", 0), Err("invalid-event"));
        for _ in 0..20 {
            assert_eq!(ui_allowed("w2", "error", "ui.error", 1000), Ok(Level::Error));
        }
        assert_eq!(ui_allowed("w2", "error", "ui.error", 2000), Err("rate-limited"));
        assert_eq!(ui_allowed("w2", "warn", "ui.module", 12_500), Ok(Level::Warn));
    }

    #[test]
    fn the_shared_writer_puts_early_lines_in_the_folder_once_it_is_known() {
        let dir = temp("writer");
        info("host", "host.test", "antes de abrir", json!({"ruta": r"C:\Users\Ana\x"}));
        open(&dir);
        error("ui:dock", "ui.error", r"TypeError en C:\Users\Ana\y.js", Value::Null);
        flush(std::time::Duration::from_secs(2));
        let text: String = fs::read_dir(&dir).unwrap().flatten().map(|e| fs::read_to_string(e.path()).unwrap()).collect();
        let lines: Vec<Value> = text.lines().map(|l| serde_json::from_str(l).unwrap()).collect();
        assert!(lines.iter().any(|l| l["ev"] == "host.test") && lines.iter().any(|l| l["ev"] == "ui.error" && l["lvl"] == "error"), "{text}");
        assert!(!text.contains("Ana"), "{text}");
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn the_tab_reads_the_newest_lines_in_order_and_new_ones_from_memory() {
        let dir = temp("tail");
        fs::write(dir.join("nexspace-20261215.jsonl"), "{\"a\":1}\r\n{\"a\":2}\r\n").unwrap();
        fs::write(dir.join("nexspace-20261216.jsonl"), "{\"a\":3}\r\n").unwrap();
        fs::write(dir.join("nexspace-20261216-1.jsonl"), "{\"a\":4}\r\nroto\r\n{\"a\":5}\r\n").unwrap();
        fs::write(dir.join("otro.jsonl"), "{\"a\":9}\r\n").unwrap();
        assert_eq!(read_tail(&dir, 10), ["{\"a\":1}", "{\"a\":2}", "{\"a\":3}", "{\"a\":4}", "{\"a\":5}"]);
        assert_eq!(read_tail(&dir, 3), ["{\"a\":3}", "{\"a\":4}", "{\"a\":5}"]);
        assert_eq!(file_key("nexspace-20261216-12.jsonl"), Some((20261216, 12)));
        assert_eq!(file_key("nexspace-notas.jsonl"), None);
        let _ = fs::remove_dir_all(&dir);
        let before = SEQ.load(Ordering::Relaxed);
        warn("host", "host.test", "uno", Value::Null);
        warn("host", "host.test", "dos", Value::Null);
        let (lines, gap) = ring_after(before);
        assert!(!gap);
        let texts: Vec<Value> = lines.iter().map(|l| serde_json::from_str(l).unwrap()).filter(|v: &Value| v["ev"] == "host.test").collect();
        assert!(texts.len() >= 2 && texts.iter().all(|v| v["n"].as_u64().unwrap() > before), "{lines:?}");
    }

    #[test]
    fn debug_lines_only_while_verbose() {
        verbose_for(0);
        if std::env::var("NEXSPACE_LOG").is_err() {
            assert!(!enabled(Level::Debug));
        }
        assert!(enabled(Level::Error));
        verbose_for(30);
        assert!(enabled(Level::Debug));
        verbose_for(0);
    }
}

/// Folder of the log, once known.
pub fn folder() -> Option<PathBuf> {
    DIR.lock().ok().and_then(|d| d.clone())
}
