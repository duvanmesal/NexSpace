//! ADR-034 · «Seguir donde estabas»: cuándo se abrió por última vez cada acceso desde NexSpace.
//!
//! Solo el identificador interno del acceso y la hora (`recent.json`, junto al resto de datos): nunca su nombre ni su
//! ruta. Se anota únicamente mientras el widget Accesos está en el escritorio, porque es lo único que lo usa.

use crate::{desk, logs};
use serde_json::{json, Map, Value};
use std::{
    path::{Path, PathBuf},
    sync::{Mutex, OnceLock},
    time::{SystemTime, UNIX_EPOCH},
};
use tauri::{AppHandle, Manager};

/// Cuántos accesos se recuerdan; al pasar de ahí se olvidan los más antiguos.
const KEEP: usize = 200;
static FILE: OnceLock<PathBuf> = OnceLock::new();
static STATE: Mutex<Option<Map<String, Value>>> = Mutex::new(None);

pub fn open(root: &Path) {
    let _ = FILE.set(root.join("recent.json"));
}
fn valid(id: &str) -> bool {
    !id.is_empty() && id.len() <= 64 && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
}
/// Lo guardado, limpio: identificadores internos con una hora positiva, los `KEEP` más recientes.
fn clean(raw: &Value) -> Map<String, Value> {
    let mut list: Vec<(String, u64)> = raw
        .as_object()
        .into_iter()
        .flatten()
        .filter(|(id, _)| valid(id))
        .filter_map(|(id, at)| Some((id.clone(), at.as_u64().filter(|n| *n > 0)?)))
        .collect();
    list.sort_by(|a, b| b.1.cmp(&a.1));
    list.truncate(KEEP);
    list.into_iter().map(|(id, at)| (id, json!(at))).collect()
}
fn read() -> Map<String, Value> {
    FILE.get()
        .and_then(|f| std::fs::read_to_string(f).ok())
        .and_then(|t| serde_json::from_str::<Value>(&t).ok())
        .map(|v| clean(&v))
        .unwrap_or_default()
}
/// Identificador → última vez (ms de época).
pub fn all() -> Value {
    match STATE.lock() {
        Ok(mut s) => Value::Object(s.get_or_insert_with(read).clone()),
        Err(_) => json!({}),
    }
}
/// Un acceso se acaba de abrir. No poder anotarlo nunca impide abrirlo.
pub fn note(app: &AppHandle, id: &str) {
    if !valid(id) || !desk::is_on("links") {
        return;
    }
    let now = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0);
    let Ok(mut state) = STATE.lock() else { return };
    let mut next = state.get_or_insert_with(read).clone();
    next.insert(id.to_owned(), json!(now));
    let next = clean(&Value::Object(next));
    if let Some(file) = FILE.get() {
        let tmp = file.with_extension("json.tmp");
        let saved = serde_json::to_vec(&next).map_err(std::io::Error::other).and_then(|b| std::fs::write(&tmp, b)).and_then(|()| std::fs::rename(&tmp, file));
        if saved.is_err() {
            logs::warn("host", "recent.write", "No se pudo anotar el último acceso abierto", json!({}));
        }
    }
    *state = Some(next);
    drop(state);
    if let Some(view) = app.get_webview_window(&desk::label_of("links")) {
        let _ = view.eval("window.dispatchEvent(new Event('nx-recent'))");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_only_internal_ids_with_a_time() {
        let v = clean(&json!({ "0a1b-22": 10, "C:\\x\\y.docx": 20, "b": "no", "c": 0, "": 5 }));
        assert_eq!(Value::Object(v), json!({ "0a1b-22": 10 }));
    }

    #[test]
    fn forgets_the_oldest_beyond_the_limit() {
        let many: Map<String, Value> = (1..=KEEP as u64 + 5).map(|n| (format!("i{n}"), json!(n))).collect();
        let v = clean(&Value::Object(many));
        assert_eq!(v.len(), KEEP);
        assert!(!v.contains_key("i5") && v.contains_key("i6"));
    }
}
