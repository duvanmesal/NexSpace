use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    path::{Path, PathBuf},
    process::Stdio,
    sync::atomic::{AtomicU64, Ordering},
    time::Duration,
};
use tauri::WebviewWindow;
use tokio::{
    io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader},
    process::{Child, ChildStdin, ChildStdout, Command},
    sync::{watch, Mutex},
    time::timeout,
};

#[derive(Serialize, Deserialize)]
#[serde(tag = "op", rename_all = "lowercase", deny_unknown_fields)]
pub enum Request {
    List,
    Load,
    Open {
        item: String,
    },
    Rename {
        item: String,
        name: String,
    },
    Reorder {
        item: String,
        offset: i8,
    },
    Placement {
        x: i32,
        y: i32,
        width: u32,
        height: u32,
    },
    Collapse {
        collapsed: bool,
    },
}
/// Time limit of every request to the core.
pub const REQUEST_LIMIT: Duration = Duration::from_secs(5);
/// ADR-036 · Time limit of the first request of a run (`startup`), which includes starting the core.
pub const STARTUP_LIMIT: Duration = Duration::from_secs(30);

/// ADR-036 · Failures of the channel itself (the core did not start, did not answer or answered nonsense). A second
/// attempt starts a fresh core, so it may succeed. An error the core reports about its data would only repeat.
pub fn retryable(code: &str) -> bool {
    matches!(
        code,
        "timeout" | "disconnected" | "core-start" | "core-busy" | "invalid-response" | "correlation-failed"
            | "core-unprepared"
    )
}

struct Pipe {
    child: Child,
    input: ChildStdin,
    output: BufReader<ChildStdout>,
}
impl Pipe {
    fn start(floating: bool, beta_data: Option<&Path>, version: &str) -> Result<Self, String> {
        let base = std::env::current_exe().map_err(|_| "core-path")?;
        let dir = base.parent().ok_or("core-path")?;
        let private_log = beta_data.map(|root| root.join("logs/core.log")).or_else(|| std::env::var_os("NEXSPACE_PILOT_SESSION_ID")
            .and_then(|_| std::env::var_os("NEXSPACE_FLOATING_TEST_DIR"))
            .map(|root| std::path::PathBuf::from(root).join("evidence/core.log")))
            .unwrap_or_else(|| dir.join("pilot-data/core.log"));
        let log = std::fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(private_log)
            .map_err(|_| "core-unprepared")?;
        let mut cmd = Command::new(dir.join("core/NexSpace.CorePilot.exe"));
        if let Some(data) = beta_data {
            cmd.arg("--floating-beta").arg(data).arg(version).current_dir(dir)
                .env_remove("NEXSPACE_PILOT_SESSION_ID").env_remove("NEXSPACE_FLOATING_TEST_DIR");
        } else if floating {
            cmd.arg("--floating");
        }
        let mut child = cmd
            .creation_flags(0x08000000)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .kill_on_drop(true)
            .spawn()
            .map_err(|_| "core-start")?;
        // core.log keeps its lines (pilot tools read it); the common log gets a structured copy.
        if let Some(stderr) = child.stderr.take() {
            crate::logs::follow("core", stderr, Some(log));
        }
        Ok(Self {
            input: child.stdin.take().ok_or("core-input")?,
            output: BufReader::new(child.stdout.take().ok_or("core-output")?),
            child,
        })
    }
    async fn exchange(&mut self, id: u64, mut msg: Value, version: u8) -> Result<Value, String> {
        msg["id"] = json!(id);
        msg["v"] = json!(version);
        let mut bytes = msg.to_string().into_bytes();
        if bytes.len() > 32768 {
            return Err("message-too-large".into());
        }
        bytes.push(b'\n');
        self.input
            .write_all(&bytes)
            .await
            .map_err(|_| "disconnected")?;
        let mut reply = Vec::new();
        (&mut self.output)
            .take(512 * 1024)
            .read_until(b'\n', &mut reply)
            .await
            .map_err(|_| "disconnected")?;
        if reply.last() != Some(&b'\n') {
            return Err("disconnected".into());
        }
        let body: Value = serde_json::from_slice(&reply).map_err(|_| "invalid-response")?;
        if body["v"] != version || body["id"] != id {
            return Err("correlation-failed".into());
        }
        Ok(body)
    }
}
pub struct Core {
    floating: bool,
    beta_data: Option<PathBuf>,
    /// Application version (tauri config) handed to NexCore for its version-change backup.
    version: String,
    pipe: Mutex<Option<Pipe>>,
    next: AtomicU64,
    cancel: watch::Sender<u64>,
}
impl Default for Core {
    fn default() -> Self {
        Self {
            floating: false,
            beta_data: None,
            version: env!("CARGO_PKG_VERSION").to_owned(),
            pipe: Mutex::new(None),
            next: AtomicU64::new(1),
            cancel: watch::channel(0).0,
        }
    }
}
impl Core {
    pub async fn call(&self, req: Request) -> Result<Value, String> {
        self.exchange(serde_json::to_value(req).map_err(|_| "invalid-request")?)
            .await
    }
    pub fn floating(beta_data: Option<PathBuf>, version: String) -> Self {
        Self {
            floating: true,
            beta_data,
            version,
            ..Self::default()
        }
    }
    pub async fn exchange(&self, req: Value) -> Result<Value, String> {
        self.exchange_within(req, REQUEST_LIMIT).await
    }
    /// ADR-036 · Like `exchange`, with its own time limit. Only the first request of a run uses a longer one
    /// (`STARTUP_LIMIT`): it waits for the .NET core to start, which after an update or at sign-in may take far
    /// longer than 5 s while Defender scans it.
    pub async fn exchange_within(&self, req: Value, limit: Duration) -> Result<Value, String> {
        let mut stop = self.cancel.subscribe();
        let mut pipe = timeout(Duration::from_secs(2), self.pipe.lock())
            .await
            .map_err(|_| "core-busy")?;
        if stop.has_changed().unwrap_or(true) {
            return Err("cancelled".into());
        }
        if pipe.is_none() {
            *pipe = Some(Pipe::start(self.floating, self.beta_data.as_deref(), &self.version)?);
        }
        let id = self.next.fetch_add(1, Ordering::Relaxed);
        let exchange = pipe
            .as_mut()
            .unwrap()
            .exchange(id, req, if self.floating { 2 } else { 1 });
        let result = tokio::select! {
            _=stop.changed()=> Err("cancelled".to_string()),
            r=timeout(limit,exchange)=>r.unwrap_or_else(|_|Err("timeout".into()))
        };
        match result {
            Ok(reply) => match reply["error"].as_str() {
                Some(code) => Err(code.into()),
                None => Ok(reply["data"].clone()),
            },
            Err(code) => {
                if let Some(mut old) = pipe.take() {
                    let _ = old.child.kill().await;
                }
                Err(code)
            }
        }
    }
    // Native-only acceptance exercise. React cannot request a process kill.
    pub async fn verify_disconnect(&self) -> Result<(), String> {
        let request = if self.floating {
            json!({"op":"manifest"})
        } else {
            serde_json::to_value(Request::Load).map_err(|_| "invalid-request")?
        };
        let version = if self.floating { 2 } else { 1 };
        let before = self.exchange(request.clone()).await?;
        {
            // Hold the channel across the fault probe. An automatic read from a
            // window may otherwise detect EOF and reconnect ahead of this probe.
            let mut owner = self.pipe.lock().await;
            let pipe = owner.as_mut().ok_or("missing-sidecar")?;
            pipe.child.kill().await.map_err(|_| "kill-failed")?;
            let id = self.next.fetch_add(1, Ordering::Relaxed);
            let result = timeout(
                Duration::from_secs(5),
                pipe.exchange(id, request.clone(), version),
            )
            .await;
            owner.take();
            if !matches!(result, Ok(Err(ref failure)) if failure == "disconnected") {
                return Err("expected-disconnection".into());
            }
        }
        let after = self.exchange(request).await?;
        if before != after {
            return Err("reconnect-data-mismatch".into());
        }
        Ok(())
    }
    pub fn cancel(&self) {
        self.cancel.send_modify(|v| *v = v.wrapping_add(1));
    }

    pub async fn shutdown(&self) {
        self.cancel();
        if let Some(Pipe { mut child, input, output }) = self.pipe.lock().await.take() {
            drop(input);
            drop(output);
            if !matches!(timeout(Duration::from_secs(2), child.wait()).await, Ok(Ok(_))) {
                let _ = child.kill().await;
            }
        }
    }
}
#[tauri::command]
pub async fn core_request(
    window: WebviewWindow,
    core: tauri::State<'_, Core>,
    request: Request,
) -> Result<Value, String> {
    let files = window.label() == "files";
    let popup = window.label() == "popup"
        && window
            .url()
            .map_err(|_| "invalid-window")?
            .query_pairs()
            .any(|(k, v)| k == "group" && v == "files");
    if !(files || popup && matches!(request, Request::Load | Request::Open { .. })) {
        return Err("invalid-window".into());
    }
    if matches!(request, Request::Placement { .. }) {
        return Err("host-placement-only".into());
    }
    core.call(request).await
}
#[tauri::command]
pub fn cancel_core(window: WebviewWindow, core: tauri::State<'_, Core>) -> Result<(), String> {
    if window.label() != "files" {
        return Err("invalid-window".into());
    }
    core.cancel();
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_first_request_gets_the_long_limit() {
        assert_eq!(REQUEST_LIMIT, Duration::from_secs(5));
        assert_eq!(STARTUP_LIMIT, Duration::from_secs(30));
    }

    #[test]
    fn channel_failures_are_retried_and_core_errors_are_not() {
        for code in ["timeout", "disconnected", "core-start", "core-busy", "invalid-response", "correlation-failed", "core-unprepared"] {
            assert!(retryable(code), "{code}");
        }
        for code in ["cancelled", "message-too-large", "invalid-request", "database-locked", "invalid-profile"] {
            assert!(!retryable(code), "{code}");
        }
    }
}