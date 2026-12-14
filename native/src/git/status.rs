use super::repo::{open, workdir};
use crate::error::Res;
use git2::{build::CheckoutBuilder, Status, StatusOptions};
use serde::Serialize;
use std::path::Path;

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct FileStatus {
    pub path: String,
    pub old_path: Option<String>,
    /// Change between HEAD and the index (what's staged).
    pub staged: Option<&'static str>,
    /// Change between the index and the working tree (what's not staged).
    pub unstaged: Option<&'static str>,
    pub conflicted: bool,
}

pub fn status(path: &str) -> Res<Vec<FileStatus>> {
    let repo = open(path)?;
    let mut opts = StatusOptions::new();
    opts.include_untracked(true)
        .recurse_untracked_dirs(true)
        .include_ignored(false)
        .renames_head_to_index(true)
        .renames_index_to_workdir(true);
    let statuses = repo.statuses(Some(&mut opts))?;

    let mut out = Vec::with_capacity(statuses.len());
    for e in statuses.iter() {
        let s = e.status();
        let staged = if s.contains(Status::INDEX_NEW) {
            Some("added")
        } else if s.contains(Status::INDEX_RENAMED) {
            Some("renamed")
        } else if s.contains(Status::INDEX_DELETED) {
            Some("deleted")
        } else if s.contains(Status::INDEX_TYPECHANGE) {
            Some("typechange")
        } else if s.contains(Status::INDEX_MODIFIED) {
            Some("modified")
        } else {
            None
        };
        let unstaged = if s.contains(Status::WT_NEW) {
            Some("untracked")
        } else if s.contains(Status::WT_RENAMED) {
            Some("renamed")
        } else if s.contains(Status::WT_DELETED) {
            Some("deleted")
        } else if s.contains(Status::WT_TYPECHANGE) {
            Some("typechange")
        } else if s.contains(Status::WT_MODIFIED) {
            Some("modified")
        } else {
            None
        };
        let conflicted = s.contains(Status::CONFLICTED);
        if staged.is_none() && unstaged.is_none() && !conflicted {
            continue;
        }
        let file_path = e
            .index_to_workdir()
            .and_then(|d| d.new_file().path())
            .or_else(|| e.head_to_index().and_then(|d| d.new_file().path()))
            .map(|p| p.to_string_lossy().to_string())
            .or_else(|| e.path().ok().map(String::from))
            .unwrap_or_default();
        let old_path = e
            .head_to_index()
            .filter(|_| s.contains(Status::INDEX_RENAMED))
            .and_then(|d| d.old_file().path())
            .or_else(|| {
                e.index_to_workdir()
                    .filter(|_| s.contains(Status::WT_RENAMED))
                    .and_then(|d| d.old_file().path())
            })
            .map(|p| p.to_string_lossy().to_string());
        out.push(FileStatus {
            path: file_path,
            old_path,
            staged,
            unstaged,
            conflicted,
        });
    }
    out.sort_by(|a, b| a.path.cmp(&b.path));
    Ok(out)
}

pub fn stage(path: &str, files: &[String]) -> Res<()> {
    let repo = open(path)?;
    let wd = workdir(&repo)?.to_path_buf();
    let mut index = repo.index()?;
    for f in files {
        if wd.join(f).symlink_metadata().is_ok() {
            index.add_path(Path::new(f))?;
        } else {
            index.remove_path(Path::new(f))?;
        }
    }
    index.write()?;
    Ok(())
}

pub fn unstage(path: &str, files: &[String]) -> Res<()> {
    if files.is_empty() {
        return Ok(());
    }
    let repo = open(path)?;
    match repo.head().and_then(|h| h.peel_to_commit()) {
        Ok(commit) => {
            repo.reset_default(Some(commit.as_object()), files.iter().map(String::as_str))?
        }
        Err(_) => {
            // No commits yet: unstaging means removing from the index.
            let mut index = repo.index()?;
            for f in files {
                index.remove_path(Path::new(f))?;
            }
            index.write()?;
        }
    }
    Ok(())
}

pub fn stage_all(path: &str) -> Res<()> {
    let repo = open(path)?;
    let mut index = repo.index()?;
    index.add_all(["*"], git2::IndexAddOption::DEFAULT, None)?;
    index.update_all(["*"], None)?;
    index.write()?;
    Ok(())
}

pub fn unstage_all(path: &str) -> Res<()> {
    let staged: Vec<String> = status(path)?
        .into_iter()
        .filter(|f| f.staged.is_some())
        .flat_map(|f| std::iter::once(f.path).chain(f.old_path))
        .collect();
    unstage(path, &staged)
}

/// Throw away every change to the given files, staged or not.
pub fn discard(path: &str, files: &[String]) -> Res<()> {
    let repo = open(path)?;
    let wd = workdir(&repo)?.to_path_buf();
    let head_tree = repo.head().and_then(|h| h.peel_to_tree()).ok();

    let (mut tracked, mut new_files) = (Vec::new(), Vec::new());
    for f in files {
        let in_head = head_tree
            .as_ref()
            .map(|t| t.get_path(Path::new(f)).is_ok())
            .unwrap_or(false);
        if in_head {
            tracked.push(f.clone())
        } else {
            new_files.push(f.clone())
        }
    }

    if !new_files.is_empty() {
        let mut index = repo.index()?;
        for f in &new_files {
            let _ = index.remove_path(Path::new(f));
            let full = wd.join(f);
            if full.is_dir() {
                std::fs::remove_dir_all(&full)?;
            } else if full.symlink_metadata().is_ok() {
                std::fs::remove_file(&full)?;
            }
        }
        index.write()?;
    }

    if !tracked.is_empty() {
        unstage(path, &tracked)?;
        let mut co = CheckoutBuilder::new();
        co.force().update_index(true);
        for f in &tracked {
            co.path(f.as_str());
        }
        repo.checkout_head(Some(&mut co))?;
    }
    Ok(())
}

/// Append a pattern to the repository's .gitignore.
pub fn ignore(path: &str, pattern: &str) -> Res<()> {
    let repo = open(path)?;
    let file = workdir(&repo)?.join(".gitignore");
    let mut text = std::fs::read_to_string(&file).unwrap_or_default();
    if text.lines().any(|l| l.trim() == pattern) {
        return Ok(());
    }
    if !text.is_empty() && !text.ends_with('\n') {
        text.push('\n');
    }
    text.push_str(pattern);
    text.push('\n');
    std::fs::write(file, text)?;
    Ok(())
}
