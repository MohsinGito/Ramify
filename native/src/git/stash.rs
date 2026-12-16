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
    /// The branch it was made on, from git's "On <branch>: …" message.
    pub branch: Option<String>,
}

fn branch_of(message: &str) -> Option<String> {
    let rest = message
        .strip_prefix("WIP on ")
        .or_else(|| message.strip_prefix("On "))?;
    let (branch, _) = rest.split_once(": ")?;
    (branch != "(no branch)").then(|| branch.to_string())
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
            branch: branch_of(&message),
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

#[cfg(test)]
mod tests {
    #[test]
    fn reads_the_branch_from_the_message() {
        assert_eq!(super::branch_of("On main: hi").as_deref(), Some("main"));
        assert_eq!(
            super::branch_of("WIP on feat/x: abc123 msg").as_deref(),
            Some("feat/x")
        );
        assert_eq!(super::branch_of("random"), None);
    }
}
