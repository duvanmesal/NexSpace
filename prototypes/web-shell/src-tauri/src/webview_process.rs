//! ADR-036 · Las vistas de NexSpace comparten un proceso de renderizado de WebView2.
//!
//! Por defecto (B, «shared») todas las ventanas de NexSpace (mismo sitio, `tauri.localhost`) usan un solo proceso de
//! renderizado en lugar de uno por ventana: unos 270 MB menos de memoria privada, sin cambiar nada de lo que se ve.
//! Vía de escape: `NEXSPACE_WEBVIEW_PROCESS=separate` vuelve al comportamiento anterior (A, un proceso por ventana).
//!
//! Todas las ventanas usan el mismo entorno WebView2 (la misma carpeta de datos, floating.rs `build`): WebView2
//! exige que todas las vistas de una carpeta se creen con los mismos argumentos, por eso se deciden una sola vez
//! al arrancar y se aplican a todas por igual. Los argumentos por defecto de wry se repiten tal cual, porque
//! `additional_browser_args` los sustituye en vez de sumarse. Si `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS` está
//! definida, WebView2 la usa en lugar de estos (así trabajan las herramientas de medición).

/// Los que wry pone cuando nadie pide otros (wry 0.57 `webview2/mod.rs`, autoplay activado en Tauri).
pub const WRY_DEFAULT: &str =
    "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --autoplay-policy=no-user-gesture-required";
/// Todas las ventanas del mismo sitio en un proceso, y como mucho un proceso de renderizado.
pub const SHARED: &str = "--process-per-site --renderer-process-limit=1";

/// `Some(args)` = modo compartido (B, el de siempre desde ADR-036). `None` = un proceso por ventana (A), solo si se
/// pide expresamente con `separate`. Cualquier otro valor (o ninguno) deja el modo compartido.
pub fn browser_args(value: Option<&str>) -> Option<String> {
    match value.map(str::trim) {
        Some(v) if v.eq_ignore_ascii_case("separate") => None,
        _ => Some(format!("{WRY_DEFAULT} {SHARED}")),
    }
}

pub fn from_env() -> Option<String> {
    browser_args(std::env::var("NEXSPACE_WEBVIEW_PROCESS").ok().as_deref())
}

/// Nombre para el registro: «separate» (A) o «shared» (B).
pub fn mode(args: &Option<String>) -> &'static str {
    if args.is_some() { "shared" } else { "separate" }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn shared_is_the_default() {
        for value in [None, Some(""), Some("shared"), Some("1"), Some("otro")] {
            let args = browser_args(value).expect("shared by default");
            assert!(args.starts_with(WRY_DEFAULT), "keeps the wry defaults");
            assert!(args.contains("--process-per-site"));
            assert!(args.contains("--renderer-process-limit=1"));
            assert_eq!(mode(&Some(args)), "shared");
        }
    }

    #[test]
    fn separate_is_the_escape_hatch() {
        assert_eq!(browser_args(Some("separate")), None);
        assert_eq!(browser_args(Some(" Separate ")), None);
        assert_eq!(mode(&None), "separate");
    }
}
