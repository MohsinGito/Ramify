use super::repo::open;
use crate::error::{AppError, Res};
use git2::{Delta, Diff, DiffFindOptions, DiffOptions, Patch, Repository, Tree};
use serde::Serialize;
use std::collections::HashSet;

/// Above this many lines per file we stop collecting and flag the diff as too large.
const MAX_LINES: usize = 10_000;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiffLine {
    pub kind: &'static str,
    pub old_no: Option<u32>,
    pub new_no: Option<u32>,
    pub text: String,
    /// Working-tree diffs only: whether this changed line is in the next commit.
    pub staged: Option<bool>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Hunk {
    pub header: String,
    pub lines: Vec<DiffLine>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileDiff {
    pub path: String,
    pub old_path: Option<String>,
    pub status: &'static str,
    pub binary: bool,
    pub too_large: bool,
    pub additions: usize,
    pub deletions: usize,
    pub hunks: Vec<Hunk>,
}

/// How a diff is shown: whitespace changes hidden or not, and lines of context around changes.
#[derive(Clone, Copy)]
pub struct View {
    pub ignore_whitespace: bool,
    pub context: u32,
}

impl Default for View {
    fn default() -> Self {
        View {
            ignore_whitespace: false,
            context: 3,
        }
    }
}

fn options(view: View) -> DiffOptions {
    let mut o = DiffOptions::new();
    o.context_lines(view.context)
        .ignore_submodules(true)
        .ignore_whitespace(view.ignore_whitespace);
    o
}

fn delta_name(d: Delta) -> &'static str {
    match d {
        Delta::Added | Delta::Untracked => "added",
        Delta::Deleted => "deleted",
        Delta::Renamed => "renamed",
        Delta::Copied => "copied",
        Delta::Typechange => "typechange",
        _ => "modified",
    }
}

fn collect(diff: &Diff) -> Res<Vec<FileDiff>> {
    let mut files = Vec::new();
    for idx in 0..diff.deltas().len() {
        let delta = diff
            .get_delta(idx)
            .ok_or_else(|| AppError::new("diff delta missing"))?;
        let new_path = delta
            .new_file()
            .path()
            .map(|p| p.to_string_lossy().to_string());
        let old_path = delta
            .old_file()
            .path()
            .map(|p| p.to_string_lossy().to_string());
        let path = new_path
            .clone()
            .or_else(|| old_path.clone())
            .unwrap_or_default();
        let mut fd = FileDiff {
            old_path: old_path
                .filter(|o| delta.status() == Delta::Renamed && Some(o) != new_path.as_ref()),
            path,
            status: delta_name(delta.status()),
            binary: false,
            too_large: false,
            additions: 0,
            deletions: 0,
            hunks: Vec::new(),
        };

        let patch = Patch::from_diff(diff, idx)?;
        let Some(patch) = patch else {
            fd.binary = true;
            files.push(fd);
            continue;
        };
        if patch.delta().flags().is_binary() {
            fd.binary = true;
            files.push(fd);
            continue;
        }
        let (_, adds, dels) = patch.line_stats()?;
        fd.additions = adds;
        fd.deletions = dels;
        if adds + dels > MAX_LINES {
            fd.too_large = true;
            files.push(fd);
            continue;
        }
        for h in 0..patch.num_hunks() {
            let (hunk, n) = patch.hunk(h)?;
            let header = String::from_utf8_lossy(hunk.header())
                .trim_end()
                .to_string();
            let mut lines = Vec::with_capacity(n);
            for l in 0..n {
                let line = patch.line_in_hunk(h, l)?;
                let kind = match line.origin() {
                    '+' => "add",
                    '-' => "del",
                    ' ' => "ctx",
                    _ => "meta", // "\ No newline at end of file" and friends
                };
                let mut text = String::from_utf8_lossy(line.content()).to_string();
                if text.ends_with('\n') {
                    text.pop();
                    if text.ends_with('\r') {
                        text.pop();
                    }
                }
                lines.push(DiffLine {
                    kind,
                    old_no: line.old_lineno(),
                    new_no: line.new_lineno(),
                    text,
                    staged: None,
                });
            }
            fd.hunks.push(Hunk { header, lines });
        }
        files.push(fd);
    }
    Ok(files)
}

fn find_renames(diff: &mut Diff) -> Res<()> {
    let mut f = DiffFindOptions::new();
    f.renames(true);
    diff.find_similar(Some(&mut f))?;
    Ok(())
}

fn head_tree(repo: &Repository) -> Option<Tree<'_>> {
    repo.head().and_then(|h| h.peel_to_tree()).ok()
}

/// Line numbers of every line with `origin` ('+' or '-') in a diff.
fn numbers(diff: &Diff, origin: char) -> Res<HashSet<u32>> {
    let mut out = HashSet::new();
    for idx in 0..diff.deltas().len() {
        let Some(patch) = Patch::from_diff(diff, idx)? else {
            continue;
        };
        for h in 0..patch.num_hunks() {
            for l in 0..patch.num_lines_in_hunk(h)? {
                let line = patch.line_in_hunk(h, l)?;
                if line.origin() == origin {
                    if let Some(n) = if origin == '+' {
                        line.new_lineno()
                    } else {
                        line.old_lineno()
                    } {
                        out.insert(n);
                    }
                }
            }
        }
    }
    Ok(out)
}

/// What is already in the next commit for a file: the removed lines (by their old number) that
/// are staged, and the added lines (by their new number) that are not.
pub struct StagedSets {
    pub staged_dels: HashSet<u32>,
    pub unstaged_adds: HashSet<u32>,
}

impl StagedSets {
    pub fn is_staged(&self, old_no: Option<u32>, new_no: Option<u32>) -> bool {
        match (old_no, new_no) {
            (Some(o), None) => self.staged_dels.contains(&o),
            (None, Some(n)) => !self.unstaged_adds.contains(&n),
            _ => false,
        }
    }
}

pub fn staged_sets(repo: &Repository, file: &str) -> Res<StagedSets> {
    let head = head_tree(repo);
    let mut o = DiffOptions::new();
    o.pathspec(file)
        .disable_pathspec_match(true)
        .context_lines(0);
    let staged = repo.diff_tree_to_index(head.as_ref(), None, Some(&mut o))?;
    let mut o = DiffOptions::new();
    o.pathspec(file)
        .disable_pathspec_match(true)
        .context_lines(0)
        .include_untracked(true)
        .show_untracked_content(true);
    let unstaged = repo.diff_index_to_workdir(None, Some(&mut o))?;
    Ok(StagedSets {
        staged_dels: numbers(&staged, '-')?,
        unstaged_adds: numbers(&unstaged, '+')?,
    })
}

/// HEAD → working tree for one file, every changed line marked as in the next commit or not.
pub fn working_diff(path: &str, file: &str, view: View) -> Res<Option<FileDiff>> {
    let repo = open(path)?;
    let head = head_tree(&repo);
    let mut o = options(view);
    o.pathspec(file)
        .disable_pathspec_match(true)
        .include_untracked(true)
        .recurse_untracked_dirs(true)
        .show_untracked_content(true);
    // A conflicted file has no single staged version, so show the file as it is on disk, with
    // its conflict markers.
    let conflicted = repo.index()?.conflicts()?.flatten().any(|c| {
        [c.ancestor, c.our, c.their]
            .into_iter()
            .flatten()
            .any(|e| e.path == file.as_bytes())
    });
    let diff = if conflicted {
        repo.diff_tree_to_workdir(head.as_ref(), Some(&mut o))?
    } else {
        repo.diff_tree_to_workdir_with_index(head.as_ref(), Some(&mut o))?
    };
    let mut fd = collect(&diff)?.into_iter().next();
    if let Some(fd) = fd
        .as_mut()
        .filter(|_| !view.ignore_whitespace && !conflicted)
    {
        let sets = staged_sets(&repo, file)?;
        for line in fd.hunks.iter_mut().flat_map(|h| h.lines.iter_mut()) {
            if line.kind == "add" || line.kind == "del" {
                line.staged = Some(sets.is_staged(line.old_no, line.new_no));
            }
        }
    }
    Ok(fd)
}

fn tree_of<'r>(repo: &'r Repository, rev: &str) -> Option<Tree<'r>> {
    repo.revparse_single(rev).ok()?.peel_to_tree().ok()
}

fn trees(
    repo: &Repository,
    from: Option<&Tree>,
    to: Option<&Tree>,
    view: View,
) -> Res<Vec<FileDiff>> {
    let mut opts = options(view);
    let mut diff = repo.diff_tree_to_tree(from, to, Some(&mut opts))?;
    find_renames(&mut diff)?;
    collect(&diff)
}

/// All file changes introduced by a commit, compared to `from` (by default its first parent).
/// With `from`, this is the combined change of a run of commits.
pub fn commit_diff(path: &str, sha: &str, from: Option<&str>, view: View) -> Res<Vec<FileDiff>> {
    let repo = open(path)?;
    let commit = repo.find_commit(git2::Oid::from_str(sha)?)?;
    let tree = commit.tree()?;
    let parent = match from {
        Some(rev) => tree_of(&repo, rev),
        None => commit.parents().next().map(|p| p.tree()).transpose()?,
    };
    trees(&repo, parent.as_ref(), Some(&tree), view)
}

/// What `head` would bring into `base`: the diff from their common ancestor to `head`.
pub fn compare(path: &str, base: &str, head: &str, view: View) -> Res<Vec<FileDiff>> {
    let repo = open(path)?;
    let b = repo.revparse_single(base)?.peel_to_commit()?.id();
    let h = repo.revparse_single(head)?.peel_to_commit()?;
    let fork = repo.merge_base(b, h.id())?;
    let from = repo.find_commit(fork)?.tree()?;
    let to = h.tree()?;
    let files = trees(&repo, Some(&from), Some(&to), view)?;
    Ok(files)
}

/// The files in a stash: tracked changes, plus the new files it saved.
pub fn stash_diff(path: &str, index: usize, view: View) -> Res<Vec<FileDiff>> {
    let repo = open(path)?;
    let stash = repo
        .revparse_single(&format!("stash@{{{index}}}"))?
        .peel_to_commit()?;
    let base = stash.parent(0)?.tree()?;
    let mut files = trees(&repo, Some(&base), Some(&stash.tree()?), view)?;
    if let Ok(untracked) = stash.parent(2) {
        files.extend(trees(&repo, None, Some(&untracked.tree()?), view)?);
    }
    files.sort_by(|a, b| a.path.cmp(&b.path));
    Ok(files)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImagePair {
    pub old: Option<String>,
    pub new: Option<String>,
}

fn blob_at(repo: &Repository, rev: &str, file: &str) -> Option<Vec<u8>> {
    let obj = repo.revparse_single(&format!("{rev}:{file}")).ok()?;
    Some(obj.peel_to_blob().ok()?.content().to_vec())
}

/// Both versions of a picture, base64-encoded. `new_rev` None means the working tree.
pub fn image(
    path: &str,
    file: &str,
    old_file: Option<&str>,
    old_rev: &str,
    new_rev: Option<&str>,
) -> Res<ImagePair> {
    let repo = open(path)?;
    let old = blob_at(&repo, old_rev, old_file.unwrap_or(file));
    let new = match new_rev {
        Some(rev) => blob_at(&repo, rev, file),
        None => super::repo::workdir(&repo)
            .ok()
            .and_then(|wd| std::fs::read(wd.join(file)).ok()),
    };
    Ok(ImagePair {
        old: old.map(|b| base64(&b)),
        new: new.map(|b| base64(&b)),
    })
}

fn base64(bytes: &[u8]) -> String {
    const T: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for c in bytes.chunks(3) {
        let n = (c[0] as u32) << 16
            | (*c.get(1).unwrap_or(&0) as u32) << 8
            | *c.get(2).unwrap_or(&0) as u32;
        for i in 0..4 {
            if i <= c.len() {
                out.push(T[(n >> (18 - 6 * i) & 63) as usize] as char);
            } else {
                out.push('=');
            }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    #[test]
    fn base64_matches_known_values() {
        assert_eq!(super::base64(b""), "");
        assert_eq!(super::base64(b"f"), "Zg==");
        assert_eq!(super::base64(b"fo"), "Zm8=");
        assert_eq!(super::base64(b"foo"), "Zm9v");
        assert_eq!(super::base64(b"foobar"), "Zm9vYmFy");
    }
}
