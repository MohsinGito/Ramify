use super::{cli, repo::open};
use crate::error::Res;
use serde::Serialize;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Stash {
    pub index: usize,
    pub message: String,
    pub sha: String,
    pub time: i64,
}

pub fn list(path: &str) -> Res<Vec<Stash>> {
    let mut repo = open(path)?;
    let mut raw = Vec::new();
    repo.stash_foreach(|index, message, oid| {
        raw.push((index, message.to_string(), *oid));
        true
    })?;
    Ok(raw
        .into_iter()
        .map(|(index, message, oid)| Stash {
            index,
            message,
            sha: oid.to_string(),
            time: repo
                .find_commit(oid)
                .map(|c| c.time().seconds())
                .unwrap_or(0),
        })
        .collect())
}

pub fn save(path: &str, message: Option<&str>) -> Res<String> {
    let mut args = vec!["stash", "push", "--include-untracked"];
    if let Some(m) = message.filter(|m| !m.trim().is_empty()) {
        args.extend(["-m", m]);
    }
    cli::git(path, &args)
}

/// apply / pop / drop a stash by index (uses git so conflicts are reported properly).
pub fn run(path: &str, action: &str, index: usize) -> Res<String> {
    let reference = format!("stash@{{{index}}}");
    let mut args = vec!["stash", action];
    if action != "drop" {
        args.push("--index");
    }
    args.push(&reference);
    cli::git(path, &args).or_else(|e| {
        // --index fails when the stash's staged state can't be restored; fall back.
        if action != "drop" && e.0.contains("index") {
            cli::git(path, &["stash", action, &reference])
        } else {
            Err(e)
        }
    })
}
