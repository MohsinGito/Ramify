//! Rewriting the current branch's recent commits (squash, reorder) with `git rebase -i`. The todo
//! list and message are written by Ramify and handed to git through its editor variables, so the
//! user's hooks and signing still apply.

use super::{cli, repo::open};
use crate::error::{AppError, Res};
use git2::Oid;
use std::path::{Path, PathBuf};

/// The current branch's commits, oldest first, back to (and including) the oldest of `wanted`.
fn commits_back_to(path: &str, wanted: &[Oid]) -> Res<Vec<Oid>> {
    let repo = open(path)?;
    let mut commit = repo.head()?.peel_to_commit()?;
    let mut list = Vec::new();
    loop {
        if commit.parent_count() > 1 {
            return Err(AppError::new(
                "A merge commit is in the way, so these commits can't be rewritten.",
            ));
        }
        list.push(commit.id());
        if wanted.iter().all(|w| list.contains(w)) {
            break;
        }
        commit = match commit.parent(0) {
            Ok(p) => p,
            Err(_) => {
                return Err(AppError::new(
                    "Those commits aren't all on the current branch.",
                ))
            }
        };
    }
    list.reverse();
    Ok(list)
}

fn temp_file(name: &str, content: &str) -> Res<PathBuf> {
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let file = std::env::temp_dir().join(format!("ramify-{name}-{}-{nanos}", std::process::id()));
    std::fs::write(&file, content)?;
    Ok(file)
}

/// A shell command that copies `file` over whatever git asks to edit.
fn copy_over(file: &Path) -> String {
    format!("cp '{}'", file.to_string_lossy().replace('\\', "/"))
}

/// Run `git rebase -i` with this todo list. Stopping on conflicts is Ok("conflicts").
fn run(
    path: &str,
    list: &[Oid],
    todo: &[(&str, Oid)],
    message: Option<&str>,
    autostash: bool,
) -> Res<String> {
    let repo = open(path)?;
    let oldest = repo.find_commit(list[0])?;
    let base = oldest.parent_id(0).ok().map(|o| o.to_string());
    let text: String = todo
        .iter()
        .map(|(action, oid)| format!("{action} {oid}\n"))
        .collect();
    let todo_file = temp_file("todo", &text)?;
    let msg_file = message.map(|m| temp_file("msg", m)).transpose()?;
    let sequence = copy_over(&todo_file);
    let editor = msg_file
        .as_deref()
        .map(copy_over)
        .unwrap_or_else(|| "true".to_string());
    let mut args = vec!["rebase", "-i"];
    if autostash {
        args.push("--autostash");
    }
    match &base {
        Some(b) => args.push(b),
        None => args.push("--root"),
    }
    let result = cli::git_env(
        path,
        &args,
        &[("GIT_SEQUENCE_EDITOR", &sequence), ("GIT_EDITOR", &editor)],
    );
    let _ = std::fs::remove_file(&todo_file);
    if let Some(f) = msg_file {
        let _ = std::fs::remove_file(f);
    }
    cli::allow_conflicts(path, result)
}

fn oid(s: &str) -> Res<Oid> {
    Ok(Oid::from_str(s)?)
}

/// Fold `shas` into `target`: one commit with `message`, where `target` was.
pub fn squash(
    path: &str,
    shas: &[String],
    target: &str,
    message: &str,
    autostash: bool,
) -> Res<String> {
    let target = oid(target)?;
    let folded: Vec<Oid> = shas
        .iter()
        .map(|s| oid(s))
        .collect::<Res<Vec<_>>>()?
        .into_iter()
        .filter(|o| *o != target)
        .collect();
    if folded.is_empty() {
        return Err(AppError::new("Pick at least two commits to squash."));
    }
    let mut wanted = folded.clone();
    wanted.push(target);
    let list = commits_back_to(path, &wanted)?;
    let mut todo = Vec::new();
    for c in &list {
        if *c == target {
            todo.push(("pick", *c));
            todo.extend(
                list.iter()
                    .filter(|o| folded.contains(o))
                    .map(|o| ("squash", *o)),
            );
        } else if !folded.contains(c) {
            todo.push(("pick", *c));
        }
    }
    run(path, &list, &todo, Some(message), autostash)
}

/// Move `sha` so it comes right after `after` (its new parent).
pub fn reorder(path: &str, sha: &str, after: &str, autostash: bool) -> Res<String> {
    let (moved, after) = (oid(sha)?, oid(after)?);
    if moved == after {
        return Err(AppError::new("That commit is already there."));
    }
    let list = commits_back_to(path, &[moved, after])?;
    let mut order: Vec<Oid> = list.iter().copied().filter(|o| *o != moved).collect();
    let at = order
        .iter()
        .position(|o| *o == after)
        .map(|i| i + 1)
        .unwrap_or(0);
    order.insert(at, moved);
    if order == list {
        return Err(AppError::new("That commit is already there."));
    }
    let todo: Vec<(&str, Oid)> = order.iter().map(|o| ("pick", *o)).collect();
    run(path, &list, &todo, None, autostash)
}
