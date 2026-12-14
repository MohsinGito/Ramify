//! Ramify core: all Git and GitHub work happens here, in Rust.
//! Electron's main process calls a single `invoke(cmd, args)` entry point.

#[macro_use]
extern crate napi_derive;

mod args;
mod error;
mod git;
mod github;

use error::AppError;
use serde_json::Value;

/// Run a core command. Git commands run on the blocking pool, GitHub
/// commands on the async runtime, so the Electron main thread never blocks.
#[napi]
pub async fn invoke(cmd: String, args: Value) -> napi::Result<Value> {
    let result = if cmd.starts_with("github.") {
        github::dispatch(&cmd, args).await
    } else {
        tokio::task::spawn_blocking(move || git::dispatch(&cmd, args))
            .await
            .map_err(|e| AppError(format!("task failed: {e}")))?
    };
    result.map_err(Into::into)
}

/// The latest progress line of a running fetch, pull, push or clone.
#[napi]
pub fn progress() -> String {
    git::cli::progress()
}

#[napi]
pub fn core_version() -> String {
    let (major, minor, rev) = git2::Version::get().libgit2_version();
    format!(
        "ramify-core {} (libgit2 {major}.{minor}.{rev})",
        env!("CARGO_PKG_VERSION")
    )
}
