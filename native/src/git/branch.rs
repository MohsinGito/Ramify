use super::{cli, repo::open};
use crate::error::Res;
use git2::BranchType;
use git2::Repository;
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

/// What merging `theirs` into `ours` would do, worked out without changing anything.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MergeCheck {
    /// Files that would conflict; None when git couldn't tell (git older than 2.38).
    pub conflicts: Option<Vec<String>>,
    /// Commits `theirs` has that `ours` doesn't.
    pub commits: usize,
}

fn commit_of(repo: &Repository, rev: &str) -> Res<git2::Oid> {
    Ok(repo.revparse_single(rev)?.peel_to_commit()?.id())
}

pub fn merge_check(path: &str, ours: &str, theirs: &str) -> Res<MergeCheck> {
    let repo = open(path)?;
    let (o, t) = (commit_of(&repo, ours)?, commit_of(&repo, theirs)?);
    let (commits, _) = repo.graph_ahead_behind(t, o)?;
    let conflicts = cli::git_raw(
        path,
        &[
            "merge-tree",
            "--write-tree",
            "--name-only",
            "--no-messages",
            ours,
            theirs,
        ],
    )
    .ok()
    .and_then(|(code, out)| match code {
        0 => Some(vec![]),
        1 => Some(
            out.lines()
                .skip(1)
                .take_while(|l| !l.is_empty())
                .map(String::from)
                .collect(),
        ),
        _ => None,
    });
    Ok(MergeCheck { conflicts, commits })
}

/// Bring every change from `name` in as one new commit, with git's ready-made message.
pub fn squash_merge(path: &str, name: &str) -> Res<String> {
    let merged = cli::allow_conflicts(path, cli::git(path, &["merge", "--squash", name]))?;
    if merged == "conflicts" {
        return Ok(merged);
    }
    cli::git(path, &["-c", "core.editor=true", "commit", "--no-edit"])
}
