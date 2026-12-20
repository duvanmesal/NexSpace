//! ADR-033 · Organizadores por secciones. Un organizador es un contenedor que reúne lo de una actividad: pestañas, y en
//! cada una secciones (Abrir todo, Accesos, Carpeta en vivo, Pendientes, Enlaces o un widget). Aquí se guarda solo esa
//! disposición (`organizers.json`, en la carpeta de datos de NexSpace): identificadores de los elementos del contenedor,
//! nunca rutas; los pendientes y las direcciones de los enlaces, que no salen del equipo. La carpeta en vivo es también
//! un elemento del contenedor (una referencia), y quien la lee es NexCore.
//! Cada widget está en un solo sitio: en el escritorio, dentro de un organizador o sin colocar.
//!
//! v1 (ADR-032) era una cuadrícula de celdas: se convierte al leerla en una pestaña con sus accesos y sus widgets.

use crate::{desk, floating, logs};
use serde_json::{json, Map, Value};
use std::{
    path::{Path, PathBuf},
    sync::{Mutex, OnceLock},
};
use tauri::{AppHandle, Manager, WebviewWindow};

static FILE: OnceLock<PathBuf> = OnceLock::new();
static STATE: Mutex<Option<Value>> = Mutex::new(None);
/// Widgets que pueden vivir dentro de un organizador (Accesos no: el organizador ya muestra sus accesos).
pub const INSIDE: [&str; 4] = ["clock", "timer", "stats", "note"];
const ICONS: [&str; 5] = ["work", "study", "play", "download", "grid"];
const MAX_TABS: usize = 8;
const MAX_SECTIONS: usize = 24;
const MAX_ITEMS: usize = 400;
const MAX_TODOS: usize = 100;
const MAX_LINKS: usize = 60;

fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

pub fn open(root: &Path) {
    let _ = FILE.set(root.join("organizers.json"));
}

fn empty() -> Value {
    json!({ "v": 2, "org": {} })
}
fn valid_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 64 && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
}
fn text(v: &Value, max: usize) -> String {
    let clean: String = v.as_str().unwrap_or_default().chars().map(|c| if c.is_control() { ' ' } else { c }).collect();
    clean.trim().chars().take(max).collect()
}
/// Solo páginas web: ni archivos, ni programas, ni otros protocolos.
pub fn web_address(raw: &str) -> Option<String> {
    let raw = raw.trim();
    if raw.len() > 2000 || raw.chars().any(|c| c.is_control() || c.is_whitespace() || c == '"') {
        return None;
    }
    let url = tauri::Url::parse(raw).ok()?;
    (matches!(url.scheme(), "http" | "https") && url.host_str().is_some_and(|h| !h.is_empty()) && url.username().is_empty() && url.password().is_none())
        .then(|| url.to_string())
}
fn list(v: &Value) -> &[Value] {
    v.as_array().map(Vec::as_slice).unwrap_or(&[])
}
fn ids_of(v: &Value) -> Vec<String> {
    let mut out: Vec<String> = vec![];
    for id in list(v).iter().filter_map(Value::as_str).filter(|i| valid_id(i)) {
        if out.len() < MAX_ITEMS && !out.iter().any(|x| x == id) {
            out.push(id.to_owned());
        }
    }
    out
}

/// Lo que ya se vio al validar: un widget en un solo organizador, un acceso en una sola sección de accesos.
#[derive(Default)]
struct Seen {
    widgets: Vec<String>,
    items: Vec<String>,
}
fn section(v: &Value, seen: &mut Seen) -> Option<Value> {
    let id = v["id"].as_str().filter(|i| valid_id(i))?;
    let kind = v["type"].as_str()?;
    let mut out = json!({ "id": id, "type": kind, "name": text(&v["name"], 60), "half": v["half"] == true });
    match kind {
        "open" => out["items"] = json!(ids_of(&v["items"])),
        "apps" => {
            let items: Vec<String> = ids_of(&v["items"]).into_iter().filter(|i| !seen.items.contains(i)).collect();
            seen.items.extend(items.iter().cloned());
            out["items"] = json!(items);
            out["rows"] = json!(v["rows"] == true);
        }
        "folder" => {
            out["item"] = json!(v["item"].as_str().filter(|i| valid_id(i)));
            out["show"] = json!(v["show"].as_u64().unwrap_or(5).clamp(3, 20));
            out["seen"] = json!(v["seen"].as_u64().unwrap_or(0));
        }
        "todo" => {
            out["todos"] = list(&v["todos"])
                .iter()
                .take(MAX_TODOS)
                .filter_map(|t| {
                    let words = text(&t["text"], 200);
                    let id = t["id"].as_str().filter(|i| valid_id(i))?;
                    (!words.is_empty()).then(|| json!({ "id": id, "text": words, "done": t["done"] == true }))
                })
                .collect()
        }
        "links" => {
            out["links"] = list(&v["links"])
                .iter()
                .take(MAX_LINKS)
                .filter_map(|l| {
                    let id = l["id"].as_str().filter(|i| valid_id(i))?;
                    let url = web_address(l["url"].as_str()?)?;
                    Some(json!({ "id": id, "name": text(&l["name"], 60), "url": url }))
                })
                .collect()
        }
        "widget" => {
            let widget = INSIDE.iter().copied().find(|k| v["kind"] == *k)?;
            if seen.widgets.iter().any(|w| w == widget) {
                return None;
            }
            seen.widgets.push(widget.to_owned());
            let side = |i: usize, or: u64| v["size"][i].as_u64().filter(|n| (1..=12).contains(n)).unwrap_or(or);
            out["kind"] = json!(widget);
            out["size"] = json!([side(0, 4), side(1, 1)]);
        }
        _ => return None,
    }
    Some(out)
}

/// La cuadrícula de ADR-032 → una pestaña: los accesos en orden de lectura y, debajo, sus widgets.
fn from_cells(o: &Value) -> Value {
    let mut cells: Vec<(&str, [u64; 4])> = list(&o["cells"])
        .iter()
        .filter_map(|c| {
            let a: Vec<u64> = list(&c["at"]).iter().filter_map(Value::as_u64).collect();
            Some((c["id"].as_str()?, <[u64; 4]>::try_from(a).ok()?))
        })
        .collect();
    cells.sort_by_key(|(_, a)| (a[1], a[0]));
    let items: Vec<&str> = cells.iter().map(|c| c.0).filter(|i| !i.starts_with("w:")).collect();
    let mut sections = vec![json!({ "id": "accesos", "type": "apps", "name": "Accesos", "items": items })];
    for (id, at) in &cells {
        if let Some(kind) = id.strip_prefix("w:") {
            sections.push(json!({ "id": format!("w-{kind}"), "type": "widget", "kind": kind, "name": "", "half": at[2] <= 2, "size": [at[2], at[3]] }));
        }
    }
    json!({ "tab": "principal", "tabs": [{ "id": "principal", "name": "", "icon": "grid", "sections": sections }] })
}

fn one(o: &Value, seen_widgets: &mut Vec<String>) -> Value {
    let converted;
    let o = if o["cells"].is_array() && !o["tabs"].is_array() {
        converted = from_cells(o);
        &converted
    } else {
        o
    };
    let mut seen = Seen { widgets: std::mem::take(seen_widgets), items: vec![] };
    let mut tabs: Vec<Value> = vec![];
    for t in list(&o["tabs"]).iter().take(MAX_TABS) {
        let Some(id) = t["id"].as_str().filter(|i| valid_id(i) && !tabs.iter().any(|x| x["id"] == *i)) else { continue };
        let mut sections: Vec<Value> = vec![];
        for s in list(&t["sections"]).iter().take(MAX_SECTIONS) {
            if let Some(s) = section(s, &mut seen).filter(|s| !sections.iter().any(|x| x["id"] == s["id"])) {
                sections.push(s);
            }
        }
        let icon = ICONS.iter().copied().find(|i| t["icon"] == *i).unwrap_or("grid");
        tabs.push(json!({ "id": id, "name": text(&t["name"], 40), "icon": icon, "sections": sections }));
    }
    if tabs.is_empty() {
        tabs.push(json!({ "id": "principal", "name": "", "icon": "grid", "sections": [{ "id": "accesos", "type": "apps", "name": "Accesos", "half": false, "items": [], "rows": false }] }));
    }
    let tab = o["tab"].as_str().filter(|t| tabs.iter().any(|x| x["id"] == *t)).map(str::to_owned);
    let mut uses = Map::new();
    for (id, n) in o["uses"].as_object().into_iter().flatten().filter(|(id, _)| valid_id(id)).take(MAX_ITEMS) {
        if let Some(n) = n.as_u64() {
            uses.insert(id.clone(), json!(n.min(1_000_000)));
        }
    }
    *seen_widgets = seen.widgets;
    json!({ "tab": tab.unwrap_or_else(|| tabs[0]["id"].as_str().unwrap_or_default().to_owned()), "tabs": tabs, "uses": uses })
}
pub fn normalize(raw: &Value) -> Value {
    let mut out = empty();
    let mut seen: Vec<String> = vec![];
    if let Some(org) = raw["org"].as_object() {
        for (id, o) in org.iter().take(200).filter(|(id, _)| valid_id(id)) {
            out["org"][id.as_str()] = one(o, &mut seen);
        }
    }
    out
}

fn load() -> Value {
    let Ok(mut cache) = STATE.lock() else { return empty() };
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
        std::fs::write(&tmp, serde_json::to_vec_pretty(&next).map_err(err)?).map_err(|_| "organizers-write".to_owned())?;
        std::fs::rename(&tmp, file).map_err(|_| "organizers-write".to_owned())?;
    }
    *STATE.lock().map_err(err)? = Some(next);
    Ok(())
}

pub fn ids() -> Vec<String> {
    load()["org"].as_object().map(|o| o.keys().cloned().collect()).unwrap_or_default()
}
fn sections(o: &Value) -> impl Iterator<Item = &Value> {
    list(&o["tabs"]).iter().flat_map(|t| list(&t["sections"]))
}
/// En qué organizador está cada widget (los que están dentro de alguno).
pub fn widget_homes() -> Value {
    let mut out = Map::new();
    if let Some(org) = load()["org"].as_object() {
        for (id, o) in org {
            for kind in sections(o).filter(|s| s["type"] == "widget").filter_map(|s| s["kind"].as_str()) {
                out.insert(kind.into(), json!(id));
            }
        }
    }
    Value::Object(out)
}
pub fn holds(group: &str, kind: &str) -> bool {
    widget_homes()[kind] == group
}
/// Saca un widget de cualquier organizador (pasa al escritorio o a «sin colocar»).
pub fn forget_widget(kind: &str) -> Result<(), String> {
    let mut v = load();
    let mut changed = false;
    for o in v["org"].as_object_mut().into_iter().flat_map(|m| m.values_mut()) {
        for t in o["tabs"].as_array_mut().into_iter().flatten() {
            if let Some(list) = t["sections"].as_array_mut() {
                let before = list.len();
                list.retain(|s| s["type"] != "widget" || s["kind"] != kind);
                changed |= list.len() != before;
            }
        }
    }
    if changed {
        store(v)?;
    }
    Ok(())
}

/// `group_<perfil>_<id>` → `id`.
fn group_of(label: &str) -> Option<&str> {
    let rest = label.strip_prefix("group_")?;
    rest.split_once('_').map(|(_, id)| id).filter(|id| valid_id(id))
}
fn profile_of(label: &str) -> Option<&str> {
    label.strip_prefix("group_")?.split_once('_').map(|(p, _)| p)
}
pub fn embedded_kind(label: &str, kind: Option<&str>) -> Option<&'static str> {
    let group = group_of(label)?;
    let kind = INSIDE.iter().copied().find(|k| Some(*k) == kind)?;
    holds(group, kind).then_some(kind)
}

fn tell(app: &AppHandle) {
    for (label, w) in app.webview_windows() {
        if label.starts_with("group_") || label == "organize" || label == "arrange" {
            let _ = w.eval("window.dispatchEvent(new Event('nx-organizers'))");
        }
    }
}

/// Guarda la disposición de un organizador. Un widget que entra deja el escritorio y cualquier otro organizador; lo
/// que se abre más (`uses`) lo lleva el host y no lo cambia una disposición.
fn put(app: &AppHandle, id: &str, data: &Value) -> Result<(), String> {
    let mut next = one(data, &mut vec![]);
    let homes = widget_homes();
    let kinds: Vec<String> = sections(&next).filter_map(|s| s["kind"].as_str()).map(str::to_owned).collect();
    for kind in &kinds {
        if homes[kind.as_str()].as_str().is_some_and(|h| h != id) {
            forget_widget(kind)?;
        }
        if desk::is_on(kind) {
            desk::disable(app, kind)?;
        }
    }
    let mut v = load();
    next["uses"] = v["org"][id]["uses"].clone();
    v["org"][id] = next;
    store(v)
}

#[tauri::command]
pub async fn organizer(window: WebviewWindow, op: String, target: Option<String>, data: Option<Value>) -> Result<Value, String> {
    let app = window.app_handle();
    let label = window.label().to_owned();
    let own = group_of(&label).map(str::to_owned);
    match op.as_str() {
        "list" => Ok(json!({ "ids": ids(), "widgets": widget_homes() })),
        // El panel de un organizador lee lo suyo.
        "read" => {
            let id = own.ok_or("invalid-window")?;
            Ok(load()["org"][id.as_str()].clone())
        }
        // «Convertir en organizador» / «Volver a contenedor». Los accesos no cambian nunca; al volver, sus widgets
        // quedan sin colocar. `tabs` es el punto de partida de una plantilla.
        "set" => {
            // From its own panel, or from the Espacio de trabajo («Crear… › Organizador») naming it.
            let id = own.or_else(|| (label == "organize").then(|| target.filter(|t| valid_id(t))).flatten()).ok_or("invalid-window")?;
            let data = data.ok_or("invalid-request")?;
            let on = data["on"].as_bool().ok_or("invalid-request")?;
            if on {
                if load()["org"].get(&id).is_none() {
                    put(app, &id, &data)?;
                }
            } else {
                let mut v = load();
                if let Some(org) = v["org"].as_object_mut() {
                    org.remove(&id);
                }
                store(v)?;
            }
            logs::info("host", if on { "organizer.on" } else { "organizer.off" }, "Organizador cambiado", json!({}));
            tell(app);
            Ok(Value::Null)
        }
        "save" => {
            let id = own.ok_or("invalid-window")?;
            let d = data.filter(Value::is_object).ok_or("invalid-request")?;
            if load()["org"].get(&id).is_none() {
                return Err("not-organizer".into());
            }
            put(app, &id, &d)?;
            tell(app);
            Ok(Value::Null)
        }
        // Un acceso abierto desde aquí cuenta para «Por uso». Se guarda sin avisar: nada cambia en pantalla.
        "used" => {
            let id = own.ok_or("invalid-window")?;
            let item = target.filter(|t| valid_id(t)).ok_or("invalid-request")?;
            let mut v = load();
            if v["org"].get(&id).is_some() {
                let n = v["org"][id.as_str()]["uses"][item.as_str()].as_u64().unwrap_or(0);
                v["org"][id.as_str()]["uses"][item.as_str()] = json!(n + 1);
                store(v)?;
            }
            Ok(Value::Null)
        }
        // Un clic en un enlace guardado: se abre en el navegador de Windows. La dirección sale de lo guardado aquí.
        "link" => {
            let id = own.ok_or("invalid-window")?;
            let link = target.ok_or("invalid-request")?;
            let v = load();
            let url = sections(&v["org"][id.as_str()])
                .filter(|s| s["type"] == "links")
                .flat_map(|s| list(&s["links"]))
                .find(|l| l["id"] == link.as_str())
                .and_then(|l| web_address(l["url"].as_str()?))
                .ok_or("unknown-reference")?;
            open::that_detached(url).map_err(|_| "open-failed".to_owned())?;
            Ok(Value::Null)
        }
        // «Elegir carpeta…» de una carpeta en vivo: queda como una referencia más del contenedor (sin ofrecer copia).
        "folder" => {
            let id = own.ok_or("invalid-window")?;
            let profile = profile_of(&label).ok_or("invalid-window")?.to_owned();
            let owner = window.clone();
            let picked = tauri::async_runtime::spawn_blocking(move || rfd::FileDialog::new().set_parent(&owner).set_title("Carpeta en vivo").pick_folder())
                .await
                .map_err(err)?;
            let Some(path) = picked.filter(|p| p.is_absolute()) else { return Ok(Value::Null) };
            let added = floating::ipc(app, json!({ "op": "add", "profile": profile, "target": id, "category": false, "path": path, "source": "picker" })).await?;
            floating::refresh(app);
            Ok(json!({ "item": added["item"], "name": added["name"] }))
        }
        // «Llevar a un organizador», desde el menú de un widget: al final de la pestaña que está abierta.
        "take" => {
            let kind = desk::kind_of(&label).filter(|k| INSIDE.contains(k)).ok_or("invalid-window")?;
            let id = target.filter(|t| valid_id(t)).ok_or("invalid-request")?;
            let size = desk::current_size(kind);
            let mut o = load()["org"].get(&id).cloned().ok_or("not-organizer")?;
            let tab = o["tab"].clone();
            let list = o["tabs"].as_array_mut().into_iter().flatten().find(|t| t["id"] == tab).and_then(|t| t["sections"].as_array_mut()).ok_or("not-organizer")?;
            if list.len() >= MAX_SECTIONS {
                return Err("no-room".into());
            }
            list.push(json!({ "id": format!("w-{kind}"), "type": "widget", "kind": kind, "name": "", "half": size.0 <= 2, "size": [size.0, size.1] }));
            put(app, &id, &o)?;
            tell(app);
            Ok(Value::Null)
        }
        // «Devolver al escritorio», desde el organizador.
        "release" => {
            let id = own.ok_or("invalid-window")?;
            let kind = data.as_ref().and_then(|d| d["kind"].as_str()).and_then(|k| INSIDE.iter().copied().find(|x| *x == k)).ok_or("invalid-request")?;
            if !holds(&id, kind) {
                return Err("invalid-request".into());
            }
            forget_widget(kind)?;
            desk::enable_from_organizer(app, kind).await?;
            tell(app);
            Ok(Value::Null)
        }
        _ => Err("unsupported-operation".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_only_what_it_knows_and_one_home_per_widget() {
        let raw = json!({ "org": {
            "a1": { "tab": "nope", "uses": { "item-1": 3, "C:\\x": 9 }, "tabs": [
                { "id": "t1", "name": " Trabajo\n", "icon": "work", "sections": [
                    { "id": "s1", "type": "apps", "name": "Apps", "items": ["item-1", "item-1", "C:\\\\Users\\\\x"] },
                    { "id": "s2", "type": "apps", "name": "Otra", "items": ["item-1", "item-2"] },
                    { "id": "s3", "type": "widget", "kind": "clock" },
                    { "id": "s4", "type": "widget", "kind": "links" },
                    { "id": "s5", "type": "exe", "name": "no" },
                    { "id": "s6", "type": "open", "items": ["item-1"] },
                    { "id": "s1", "type": "todo", "todos": [] }
                ] },
                { "id": "t1", "name": "repetida" }
            ] },
            "b2": { "tabs": [{ "id": "t", "sections": [{ "id": "s", "type": "widget", "kind": "clock" }] }] },
            "../bad": { "tabs": [] }
        }});
        let n = normalize(&raw);
        let a = &n["org"]["a1"];
        assert_eq!(a["tabs"].as_array().unwrap().len(), 1);
        assert_eq!(a["tab"], "t1");
        assert_eq!(a["tabs"][0]["name"], "Trabajo");
        assert_eq!(a["uses"], json!({ "item-1": 3 }));
        let s = a["tabs"][0]["sections"].as_array().unwrap();
        assert_eq!(s.iter().map(|x| x["id"].as_str().unwrap()).collect::<Vec<_>>(), ["s1", "s2", "s3", "s6"]);
        assert_eq!(s[0]["items"], json!(["item-1"]), "duplicates and paths are dropped");
        assert_eq!(s[1]["items"], json!(["item-2"]), "an access lives in one section");
        assert_eq!(s[3]["items"], json!(["item-1"]), "but «Abrir todo» may name it too");
        assert_eq!(n["org"]["b2"]["tabs"][0]["sections"], json!([]), "the clock already lives in a1");
        assert!(n["org"].get("../bad").is_none());
        assert_eq!(normalize(&n), n, "stable");
    }

    #[test]
    fn links_are_web_pages_only() {
        assert_eq!(web_address("https://example.com/a?b=1").as_deref(), Some("https://example.com/a?b=1"));
        for bad in ["file:///C:/x.exe", "C:\\x.exe", "javascript:alert(1)", "ms-settings:", "https://", "https://a b", "https://u:p@example.com", "example.com", ""] {
            assert_eq!(web_address(bad), None, "{bad}");
        }
        let n = normalize(&json!({ "org": { "a": { "tabs": [{ "id": "t", "sections": [
            { "id": "l", "type": "links", "links": [{ "id": "1", "name": "Bien", "url": "https://example.com" }, { "id": "2", "name": "Mal", "url": "calc.exe" }] },
            { "id": "p", "type": "todo", "todos": [{ "id": "1", "text": "  Uno ", "done": true }, { "id": "2", "text": " " }] }
        ] }] } } }));
        let s = &n["org"]["a"]["tabs"][0]["sections"];
        assert_eq!(s[0]["links"].as_array().unwrap().len(), 1);
        assert_eq!(s[1]["todos"], json!([{ "id": "1", "text": "Uno", "done": true }]));
    }

    #[test]
    fn the_old_grid_becomes_a_tab_with_everything_it_had() {
        let n = normalize(&json!({ "v": 1, "org": { "a1": { "cols": 5, "rows": 6, "cells": [
            { "id": "item-2", "at": [1, 0, 1, 1] }, { "id": "w:clock", "at": [0, 1, 4, 1] }, { "id": "item-1", "at": [0, 0, 1, 1] }, { "id": "w:note", "at": [0, 2, 2, 2] }
        ] }, "b2": { "cells": [] } } }));
        let s = &n["org"]["a1"]["tabs"][0]["sections"];
        assert_eq!(s[0]["items"], json!(["item-1", "item-2"]));
        assert_eq!((&s[1]["kind"], &s[2]["kind"], &s[2]["half"], &s[2]["size"]), (&json!("clock"), &json!("note"), &json!(true), &json!([2, 2])));
        assert_eq!(n["org"]["b2"]["tabs"][0]["sections"][0]["type"], "apps");
    }

    #[test]
    fn reads_the_group_from_its_window() {
        assert_eq!(group_of("group_p-1_abc-2"), Some("abc-2"));
        assert_eq!(profile_of("group_p-1_abc-2"), Some("p-1"));
        assert_eq!(group_of("category_p_abc"), None);
        assert_eq!(group_of("group_p"), None);
    }
}
