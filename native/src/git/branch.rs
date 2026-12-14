use super::{cli, repo::open};
use crate::error::Res;
use git2::BranchType;
use serde::Serialize;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BranchInfo {
    pub name: String,
    pub remote: bool,
    pub head: bool,
    pub upstream: Option<String>,
    pub ahead: usize,
    pub behind: usize,
    pub sha: String,
    pub summary: String,
    pub time: i64,
}

pub fn list(path: &str) -> Res<Vec<BranchInfo>> {
    let repo = open(path)?;
    let mut out = Vec::new();
    for b in repo.branches(None)? {
        let (branch, kind) = b?;
        let Some(name) = branch.name().ok().flatten().map(String::from) else {
            continue;
        };
        if kind == BranchType::Remote && name.ends_with("/HEAD") {
            continue;
        }
        let Ok(commit) = branch.get().peel_to_commit() else {
            continue;
        };
        let (mut upstream, mut ahead, mut behind) = (None, 0, 0);
        if kind == BranchType::Local {
            if let Ok(up) = branch.upstream() {
                upstream = up.name().ok().flatten().map(String::from);
                if let Some(u) = up.get().target() {
                    if let Ok((a, b)) = repo.graph_ahead_behind(commit.id(), u) {
                        ahead = a;
                        behind = b;
                    }
                }
            }
        }
        out.push(BranchInfo {
            head: branch.is_head(),
            remote: kind == BranchType::Remote,
            name,
            upstream,
            ahead,
            behind,
            sha: commit.id().to_string(),
            summary: commit.summary().ok().flatten().unwrap_or("").to_string(),
            time: commit.time().seconds(),
        });
    }
    out.sort_by(|a, b| b.head.cmp(&a.head).then(b.time.cmp(&a.time)));
    Ok(out)
}

pub fn checkout(path: &str, name: &str, remote: bool) -> Res<String> {
    if remote {
        // "origin/feature/x" → local "feature/x" tracking it.
        let local = name.split_once('/').map(|(_, rest)| rest).unwrap_or(name);
        let repo = open(path)?;
        if repo.find_branch(local, BranchType::Local).is_ok() {
            return cli::git(path, &["switch", local]);
        }
        return cli::git(path, &["switch", "--track", "-c", local, name]);
    }
    cli::git(path, &["switch", name])
}

pub fn create(path: &str, name: &str, from: Option<&str>, checkout: bool) -> Res<String> {
    let mut args = if checkout {
        vec!["switch", "-c", name]
    } else {
        vec!["branch", name]
    };
    if let Some(f) = from.filter(|f| !f.is_empty()) {
        args.push(f);
    }
    cli::git(path, &args)
}

pub fn delete(path: &str, name: &str, force: bool) -> Res<String> {
    cli::git(path, &["branch", if force { "-D" } else { "-d" }, name])
}
