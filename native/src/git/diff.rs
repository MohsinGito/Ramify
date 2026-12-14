use super::repo::open;
use crate::error::{AppError, Res};
use git2::{Delta, Diff, DiffFindOptions, DiffOptions, Patch};
use serde::Serialize;

/// Above this many lines per file we stop collecting and flag the diff as too large.
const MAX_LINES: usize = 10_000;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiffLine {
    pub kind: &'static str,
    pub old_no: Option<u32>,
    pub new_no: Option<u32>,
    pub text: String,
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

/// Diff of one file in the working tree: staged (HEAD↔index) or unstaged (index↔workdir).
pub fn file_diff(path: &str, file: &str, staged: bool) -> Res<Option<FileDiff>> {
    let repo = open(path)?;
    let mut opts = DiffOptions::new();
    opts.pathspec(file)
        .disable_pathspec_match(true)
        .context_lines(3)
        .ignore_submodules(true);
    let mut diff = if staged {
        let head = repo.head().and_then(|h| h.peel_to_tree()).ok();
        repo.diff_tree_to_index(head.as_ref(), None, Some(&mut opts))?
    } else {
        opts.include_untracked(true)
            .recurse_untracked_dirs(true)
            .show_untracked_content(true);
        repo.diff_index_to_workdir(None, Some(&mut opts))?
    };
    find_renames(&mut diff)?;
    Ok(collect(&diff)?.into_iter().next())
}

/// All file changes introduced by a commit (compared to its first parent).
pub fn commit_diff(path: &str, sha: &str) -> Res<Vec<FileDiff>> {
    let repo = open(path)?;
    let commit = repo.find_commit(git2::Oid::from_str(sha)?)?;
    let tree = commit.tree()?;
    let parent = commit.parents().next().map(|p| p.tree()).transpose()?;
    let mut opts = DiffOptions::new();
    opts.context_lines(3).ignore_submodules(true);
    let mut diff = repo.diff_tree_to_tree(parent.as_ref(), Some(&tree), Some(&mut opts))?;
    find_renames(&mut diff)?;
    collect(&diff)
}
