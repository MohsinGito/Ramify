use super::diff::staged_sets;
use super::repo::{open, workdir};
use crate::error::{AppError, Res};
use git2::{
    build::CheckoutBuilder, DiffOptions, IndexEntry, IndexTime, Oid, Repository, Status,
    StatusOptions,
};
use serde::Serialize;
use std::collections::HashSet;
use std::path::{Path, PathBuf};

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
    /// For a conflicted file: how many conflict blocks are left in it.
    pub conflicts: usize,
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
        let conflicts = if conflicted {
            count_markers(&repo, &file_path)
        } else {
            0
        };
        out.push(FileStatus {
            conflicts,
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

/// The folders a file watcher needs, as whole paths: the work tree's folders Git doesn't ignore (or
/// that hold tracked files), and the parts of Git's own folder that change on a commit, branch switch
/// or fetch. Never `objects`, `logs`, `hooks` and the like.
pub fn watch_folders(path: &str) -> Res<Vec<String>> {
    let repo = open(path)?;
    // Every folder that holds a tracked file, even deep down.
    let mut tracked = HashSet::new();
    for e in repo.index()?.iter() {
        let file = String::from_utf8_lossy(&e.path).into_owned();
        let mut p = file.as_str();
        while let Some(i) = p.rfind('/') {
            p = &p[..i];
            if !tracked.insert(p.to_string()) {
                break;
            }
        }
    }
    let mut out = folders(workdir(&repo)?, |rel| {
        tracked.contains(rel) || !repo.is_path_ignored(rel).unwrap_or(false)
    });
    // Git's folder for this work tree, and the one all work trees share (they differ in a worktree).
    let (git, common) = (repo.path(), repo.commondir());
    out.push(git.to_path_buf());
    if common != git {
        out.push(common.to_path_buf());
    }
    if common.join("info").is_dir() {
        out.push(common.join("info"));
    }
    out.extend(folders(&common.join("refs"), |_| true));
    Ok(out
        .iter()
        .map(|d| {
            d.components()
                .collect::<PathBuf>()
                .to_string_lossy()
                .into_owned()
        })
        .collect())
}

/// `top` and every folder under it that `keep` (given the path from `top`, `/` between names) allows.
/// Links to folders aren't followed, `.git` folders are skipped, and so is the inside of a folder that
/// can't be read.
fn folders(top: &Path, keep: impl Fn(&str) -> bool) -> Vec<PathBuf> {
    let mut out = vec![];
    let mut todo = vec![(top.to_path_buf(), String::new())];
    while let Some((dir, rel)) = todo.pop() {
        for e in std::fs::read_dir(&dir).into_iter().flatten().flatten() {
            let name = e.file_name().to_string_lossy().into_owned();
            let rel = if rel.is_empty() {
                name.clone()
            } else {
                format!("{rel}/{name}")
            };
            if name != ".git" && e.file_type().is_ok_and(|t| t.is_dir()) && keep(&rel) {
                todo.push((e.path(), rel));
            }
        }
        out.push(dir);
    }
    out
}

fn count_markers(repo: &Repository, file: &str) -> usize {
    let Ok(wd) = workdir(repo) else { return 0 };
    std::fs::read(wd.join(file))
        .map(|b| {
            b.split(|c| *c == b'\n')
                .filter(|l| l.starts_with(b"<<<<<<< "))
                .count()
        })
        .unwrap_or(0)
}

/// One changed line of a file (HEAD → working tree), keyed `-<old line>` or `+<new line>`.
struct Change {
    old_no: Option<u32>,
    new_no: Option<u32>,
    content: Vec<u8>,
}

impl Change {
    fn key(&self) -> String {
        match (self.old_no, self.new_no) {
            (Some(o), _) => format!("-{o}"),
            (_, Some(n)) => format!("+{n}"),
            _ => String::new(),
        }
    }
}

struct Block {
    old_start: u32,
    old_lines: u32,
    changes: Vec<Change>,
}

/// The file in HEAD (empty if new) and every change from there to the working tree.
fn changes(repo: &Repository, file: &str) -> Res<(Vec<u8>, Vec<Block>)> {
    let head = repo.head().and_then(|h| h.peel_to_tree()).ok();
    let old = head
        .as_ref()
        .and_then(|t| t.get_path(Path::new(file)).ok())
        .and_then(|e| e.to_object(repo).ok()?.peel_to_blob().ok())
        .map(|b| b.content().to_vec())
        .unwrap_or_default();
    let mut o = DiffOptions::new();
    o.pathspec(file)
        .disable_pathspec_match(true)
        .context_lines(0)
        .include_untracked(true)
        .show_untracked_content(true);
    let diff = repo.diff_tree_to_workdir_with_index(head.as_ref(), Some(&mut o))?;
    let mut blocks = Vec::new();
    if let Some(patch) = git2::Patch::from_diff(&diff, 0)? {
        if patch.delta().flags().is_binary() {
            return Err(AppError::new("Lines can't be picked in a binary file"));
        }
        for h in 0..patch.num_hunks() {
            let (hunk, n) = patch.hunk(h)?;
            let mut changes = Vec::with_capacity(n);
            for l in 0..n {
                let line = patch.line_in_hunk(h, l)?;
                match line.origin() {
                    '-' => changes.push(Change {
                        old_no: line.old_lineno(),
                        new_no: None,
                        content: line.content().to_vec(),
                    }),
                    '+' => changes.push(Change {
                        old_no: None,
                        new_no: line.new_lineno(),
                        content: line.content().to_vec(),
                    }),
                    _ => {}
                }
            }
            blocks.push(Block {
                old_start: hunk.old_start(),
                old_lines: hunk.old_lines(),
                changes,
            });
        }
    }
    Ok((old, blocks))
}

/// The file as HEAD plus only the changes `apply` picks.
fn build(old: &[u8], blocks: &[Block], apply: impl Fn(&Change) -> bool) -> Vec<u8> {
    let lines: Vec<&[u8]> = old.split_inclusive(|b| *b == b'\n').collect();
    let mut out: Vec<u8> = Vec::with_capacity(old.len());
    let push = |out: &mut Vec<u8>, bytes: &[u8]| {
        if out.last().is_some_and(|b| *b != b'\n') {
            out.push(b'\n');
        }
        out.extend_from_slice(bytes);
    };
    let mut cursor = 0usize;
    for b in blocks {
        let before = if b.old_lines == 0 {
            b.old_start
        } else {
            b.old_start.saturating_sub(1)
        } as usize;
        while cursor < before.min(lines.len()) {
            push(&mut out, lines[cursor]);
            cursor += 1;
        }
        for c in &b.changes {
            match c.old_no {
                Some(n) => {
                    if !apply(c) {
                        push(&mut out, &c.content);
                    }
                    cursor = n as usize;
                }
                None => {
                    if apply(c) {
                        push(&mut out, &c.content);
                    }
                }
            }
        }
    }
    while cursor < lines.len() {
        push(&mut out, lines[cursor]);
        cursor += 1;
    }
    out
}

/// Put `content` in the index for `file`, or take the file out of the index.
fn write_index(repo: &Repository, file: &str, content: Option<&[u8]>) -> Res<()> {
    let mut index = repo.index()?;
    match content {
        None => {
            let _ = index.remove_path(Path::new(file));
        }
        Some(bytes) => {
            let head_mode = repo
                .head()
                .and_then(|h| h.peel_to_tree())
                .ok()
                .and_then(|t| t.get_path(Path::new(file)).ok())
                .map(|e| e.filemode() as u32);
            let mode = index
                .get_path(Path::new(file), 0)
                .map(|e| e.mode)
                .or(head_mode)
                .unwrap_or(0o100644);
            let entry = IndexEntry {
                ctime: IndexTime::new(0, 0),
                mtime: IndexTime::new(0, 0),
                dev: 0,
                ino: 0,
                mode,
                uid: 0,
                gid: 0,
                file_size: bytes.len() as u32,
                id: Oid::ZERO_SHA1,
                flags: 0,
                flags_extended: 0,
                path: file.as_bytes().to_vec(),
            };
            index.add_frombuffer(&entry, bytes)?;
        }
    }
    index.write()?;
    Ok(())
}

/// Make exactly these changed lines (keys from the working diff) the ones in the next commit.
pub fn set_lines(path: &str, file: &str, staged: &[String]) -> Res<()> {
    let repo = open(path)?;
    let (old, blocks) = changes(&repo, file)?;
    let picked = |c: &Change| staged.contains(&c.key());
    let all = blocks.iter().flat_map(|b| &b.changes).all(picked);
    let none = !blocks.iter().flat_map(|b| &b.changes).any(picked);
    let in_workdir = workdir(&repo)?.join(file).symlink_metadata().is_ok();
    let in_head = repo
        .head()
        .and_then(|h| h.peel_to_tree())
        .ok()
        .is_some_and(|t| t.get_path(Path::new(file)).is_ok());
    if (all && !in_workdir) || (none && !in_head) {
        return write_index(&repo, file, None);
    }
    write_index(&repo, file, Some(&build(&old, &blocks, picked)))
}

/// Throw away these changed lines from the working file (and from the next commit).
pub fn discard_lines(path: &str, file: &str, lines: &[String]) -> Res<()> {
    let repo = open(path)?;
    let (old, blocks) = changes(&repo, file)?;
    let sets = staged_sets(&repo, file)?;
    let dropped = |c: &Change| lines.contains(&c.key());
    let touches_index = blocks
        .iter()
        .flat_map(|b| &b.changes)
        .any(|c| dropped(c) && sets.is_staged(c.old_no, c.new_no));
    let full = workdir(&repo)?.join(file);
    if let Some(dir) = full.parent() {
        std::fs::create_dir_all(dir)?;
    }
    std::fs::write(&full, build(&old, &blocks, |c| !dropped(c)))?;
    if touches_index {
        let content = build(&old, &blocks, |c| {
            !dropped(c) && sets.is_staged(c.old_no, c.new_no)
        });
        write_index(&repo, file, Some(&content))?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{build, Block, Change};

    fn del(n: u32, t: &str) -> Change {
        Change {
            old_no: Some(n),
            new_no: None,
            content: t.as_bytes().to_vec(),
        }
    }
    fn add(n: u32, t: &str) -> Change {
        Change {
            old_no: None,
            new_no: Some(n),
            content: t.as_bytes().to_vec(),
        }
    }

    #[test]
    fn builds_only_the_picked_changes() {
        let old = b"a\nb\nc\nd\n";
        // b → B, and a new line after d.
        let blocks = vec![
            Block {
                old_start: 2,
                old_lines: 1,
                changes: vec![del(2, "b\n"), add(2, "B\n")],
            },
            Block {
                old_start: 4,
                old_lines: 0,
                changes: vec![add(5, "e\n")],
            },
        ];
        assert_eq!(build(old, &blocks, |_| true), b"a\nB\nc\nd\ne\n");
        assert_eq!(build(old, &blocks, |_| false), old);
        assert_eq!(
            build(old, &blocks, |c| c.new_no == Some(5)),
            b"a\nb\nc\nd\ne\n"
        );
        assert_eq!(build(old, &blocks, |c| c.old_no == Some(2)), b"a\nc\nd\n");
    }

    #[test]
    fn builds_additions_at_the_top() {
        let blocks = vec![Block {
            old_start: 0,
            old_lines: 0,
            changes: vec![add(1, "x\n")],
        }];
        assert_eq!(build(b"a\n", &blocks, |_| true), b"x\na\n");
    }
}
