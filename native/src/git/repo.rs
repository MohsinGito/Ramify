use super::cli;
use crate::error::{AppError, Res};
use git2::{BranchType, ErrorCode, Repository, RepositoryState};
use serde::Serialize;
use std::path::Path;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GithubSlug {
    pub owner: String,
    pub repo: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RepoInfo {
    pub path: String,
    pub name: String,
    pub branch: Option<String>,
    pub detached: bool,
    pub head_sha: Option<String>,
    pub unborn: bool,
    pub upstream: Option<String>,
    pub ahead: usize,
    pub behind: usize,
    pub state: String,
    pub remote_url: Option<String>,
    pub github: Option<GithubSlug>,
    /// The remote Ramify syncs with (the branch's own, else origin, else the first).
    pub remote: Option<String>,
    /// The GitHub repository of a remote named "upstream" (the original of a fork).
    pub upstream_github: Option<GithubSlug>,
    pub default_branch: Option<String>,
    /// When the remote was last checked (seconds), if ever.
    pub last_fetched: Option<i64>,
    /// Changes whenever a branch, tag or stash does, so the UI knows when to reload them.
    pub refs: String,
}

pub fn open(path: &str) -> Res<Repository> {
    Repository::open(path).map_err(|e| {
        if e.code() == ErrorCode::NotFound {
            AppError(format!("{path} is not a Git repository"))
        } else {
            e.into()
        }
    })
}

pub fn workdir(repo: &Repository) -> Res<&Path> {
    repo.workdir()
        .ok_or_else(|| AppError::new("Bare repositories aren't supported"))
}

fn state_name(s: RepositoryState) -> &'static str {
    match s {
        RepositoryState::Clean => "clean",
        RepositoryState::Merge => "merge",
        RepositoryState::Revert | RepositoryState::RevertSequence => "revert",
        RepositoryState::CherryPick | RepositoryState::CherryPickSequence => "cherry-pick",
        RepositoryState::Bisect => "bisect",
        RepositoryState::Rebase
        | RepositoryState::RebaseInteractive
        | RepositoryState::RebaseMerge => "rebase",
        RepositoryState::ApplyMailbox | RepositoryState::ApplyMailboxOrRebase => "am",
    }
}

/// Parse `owner/repo` out of the common GitHub remote URL shapes.
pub fn parse_github(url: &str) -> Option<GithubSlug> {
    let url = url.trim();
    let rest = url
        .strip_prefix("git@github.com:")
        .or_else(|| url.strip_prefix("ssh://git@github.com/"))
        .or_else(|| url.strip_prefix("https://github.com/"))
        .or_else(|| url.strip_prefix("http://github.com/"))
        .or_else(|| url.strip_prefix("git://github.com/"))
        .or_else(|| {
            // https://user@github.com/owner/repo
            let i = url.find("@github.com/")?;
            url.starts_with("https://")
                .then(|| &url[i + "@github.com/".len()..])
        })?;
    let rest = rest.trim_end_matches('/').trim_end_matches(".git");
    let mut parts = rest.splitn(2, '/');
    let owner = parts.next()?.to_string();
    let repo = parts.next()?.to_string();
    (!owner.is_empty() && !repo.is_empty() && !repo.contains('/'))
        .then_some(GithubSlug { owner, repo })
}

pub fn info(path: &str) -> Res<RepoInfo> {
    let repo = Repository::discover(path)
        .map_err(|_| AppError(format!("{path} is not inside a Git repository")))?;
    let wd = workdir(&repo)?.to_path_buf();
    let wd_str = wd
        .to_string_lossy()
        .trim_end_matches(['/', '\\'])
        .to_string();
    let name = wd
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| wd_str.clone());

    let (mut branch, mut detached, mut head_sha, mut unborn) = (None, false, None, false);
    match repo.head() {
        Ok(head) => {
            head_sha = head.target().map(|o| o.to_string());
            if head.is_branch() {
                branch = head.shorthand().ok().map(String::from);
            } else {
                detached = true;
            }
        }
        Err(e) if e.code() == ErrorCode::UnbornBranch => {
            unborn = true;
            branch = repo.find_reference("HEAD").ok().and_then(|r| {
                r.symbolic_target()
                    .ok()
                    .flatten()
                    .map(|t| t.trim_start_matches("refs/heads/").to_string())
            });
        }
        Err(e) => return Err(e.into()),
    }

    let (mut upstream, mut ahead, mut behind) = (None, 0, 0);
    if let Some(name) = branch.as_deref().filter(|_| !unborn) {
        if let Ok(local) = repo.find_branch(name, BranchType::Local) {
            if let Ok(up) = local.upstream() {
                upstream = up.name().ok().flatten().map(String::from);
                if let (Some(l), Some(u)) = (local.get().target(), up.get().target()) {
                    if let Ok((a, b)) = repo.graph_ahead_behind(l, u) {
                        ahead = a;
                        behind = b;
                    }
                }
            }
        }
    }

    let remote = upstream
        .as_deref()
        .and_then(|u| u.split_once('/').map(|(r, _)| r.to_string()))
        .filter(|r| repo.find_remote(r).is_ok())
        .or_else(|| main_remote(&repo));
    let remote_url = remote
        .as_deref()
        .and_then(|r| repo.find_remote(r).ok())
        .and_then(|r| r.url().ok().map(String::from));
    let github = remote_url.as_deref().and_then(parse_github);
    let upstream_github = repo
        .find_remote("upstream")
        .ok()
        .and_then(|r| r.url().ok().and_then(parse_github));
    let default_branch = default_branch(&repo, remote.as_deref());
    let last_fetched = std::fs::metadata(repo.path().join("FETCH_HEAD"))
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_secs() as i64);

    Ok(RepoInfo {
        path: wd_str,
        name,
        branch,
        detached,
        head_sha,
        unborn,
        upstream,
        ahead,
        behind,
        state: state_name(repo.state()).into(),
        remote_url,
        github,
        remote,
        upstream_github,
        default_branch,
        last_fetched,
        refs: refs_fingerprint(&repo),
    })
}

/// A fingerprint of every branch, tag and stash.
fn refs_fingerprint(repo: &Repository) -> String {
    use std::hash::{Hash, Hasher};
    // One "name target" line per ref.
    let mut all: Vec<Vec<u8>> = repo
        .references()
        .map(|refs| {
            refs.flatten()
                .map(|r| {
                    let target = match r.target() {
                        Some(oid) => oid.to_string().into_bytes(),
                        None => r.symbolic_target_bytes().unwrap_or_default().to_vec(),
                    };
                    [r.name_bytes(), b" ", &target].concat()
                })
                .collect()
        })
        .unwrap_or_default();
    all.sort();
    let mut h = std::collections::hash_map::DefaultHasher::new();
    all.hash(&mut h);
    // Only the newest stash is a ref; the rest are in its log.
    if let Ok(log) = repo.reflog("refs/stash") {
        for entry in log.iter() {
            entry.id_new().hash(&mut h);
        }
    }
    format!("{:016x}", h.finish())
}

/// origin if there is one, else the first remote.
pub fn main_remote(repo: &Repository) -> Option<String> {
    let names = repo.remotes().ok()?;
    let all: Vec<String> = names
        .iter()
        .filter_map(|r| r.ok().flatten().map(String::from))
        .collect();
    all.iter().find(|r| *r == "origin").or(all.first()).cloned()
}

/// The remote's default branch (from `<remote>/HEAD`), else a local main or master.
fn default_branch(repo: &Repository, remote: Option<&str>) -> Option<String> {
    if let Some(r) = remote {
        let head = repo
            .find_reference(&format!("refs/remotes/{r}/HEAD"))
            .ok()
            .and_then(|h| h.symbolic_target().ok().flatten().map(String::from));
        if let Some(name) = head.and_then(|t| {
            t.strip_prefix(&format!("refs/remotes/{r}/"))
                .map(String::from)
        }) {
            return Some(name);
        }
    }
    ["main", "master"]
        .into_iter()
        .find(|b| {
            repo.find_branch(b, BranchType::Local).is_ok()
                || remote.is_some_and(|r| {
                    repo.find_branch(&format!("{r}/{b}"), BranchType::Remote)
                        .is_ok()
                })
        })
        .map(String::from)
}

pub fn init(path: &str) -> Res<RepoInfo> {
    std::fs::create_dir_all(path)?;
    let branch = git2::Config::open_default()
        .and_then(|c| c.get_string("init.defaultBranch"))
        .unwrap_or_else(|_| "main".into());
    let mut opts = git2::RepositoryInitOptions::new();
    opts.initial_head(&branch);
    Repository::init_opts(path, &opts)?;
    info(path)
}

pub fn abort(path: &str) -> Res<String> {
    let repo = open(path)?;
    match state_name(repo.state()) {
        "merge" => cli::git(path, &["merge", "--abort"]),
        "rebase" => cli::git(path, &["rebase", "--abort"]),
        "cherry-pick" => cli::git(path, &["cherry-pick", "--abort"]),
        "revert" => cli::git(path, &["revert", "--abort"]),
        "am" => cli::git(path, &["am", "--abort"]),
        other => Err(AppError(format!(
            "Nothing to abort (repository state: {other})"
        ))),
    }
}

pub fn continue_op(path: &str) -> Res<String> {
    let repo = open(path)?;
    let op = state_name(repo.state());
    match op {
        "rebase" | "cherry-pick" | "revert" => {
            cli::git(path, &["-c", "core.editor=true", op, "--continue"])
        }
        "merge" => cli::git(path, &["-c", "core.editor=true", "commit", "--no-edit"]),
        other => Err(AppError(format!(
            "Nothing to continue (repository state: {other})"
        ))),
    }
}

#[derive(Serialize)]
pub struct Remote {
    name: String,
    url: Option<String>,
}

pub fn remotes(path: &str) -> Res<Vec<Remote>> {
    let repo = open(path)?;
    let names = repo.remotes()?;
    Ok(names
        .iter()
        .filter_map(|n| n.ok().flatten())
        .map(|n| Remote {
            name: n.to_string(),
            url: repo
                .find_remote(n)
                .ok()
                .and_then(|r| r.url().ok().map(String::from)),
        })
        .collect())
}

#[derive(Serialize)]
pub struct Identity {
    name: Option<String>,
    email: Option<String>,
    /// True when this repository has its own name or email, set just for it.
    local: bool,
}

pub fn identity(path: &str) -> Res<Identity> {
    let repo = open(path).ok();
    let cfg = match &repo {
        Some(r) => r.config()?,
        None => git2::Config::open_default()?,
    };
    let local = repo
        .and_then(|r| r.config().ok()?.open_level(git2::ConfigLevel::Local).ok())
        .is_some_and(|c| c.get_string("user.name").is_ok() || c.get_string("user.email").is_ok());
    Ok(Identity {
        name: cfg.get_string("user.name").ok(),
        email: cfg.get_string("user.email").ok(),
        local,
    })
}

/// Set the name and email for every repository, or (with `local`) just this one.
pub fn set_identity(path: &str, name: &str, email: &str, local: bool) -> Res<Identity> {
    let mut cfg = if local {
        open(path)?.config()?.open_level(git2::ConfigLevel::Local)?
    } else {
        git2::Config::open_default()?.open_level(git2::ConfigLevel::Global)?
    };
    cfg.set_str("user.name", name)?;
    cfg.set_str("user.email", email)?;
    identity(path)
}

/// Stop using a name and email just for this repository: the global ones apply again.
pub fn use_global_identity(path: &str) -> Res<Identity> {
    let mut cfg = open(path)?.config()?.open_level(git2::ConfigLevel::Local)?;
    let _ = cfg.remove("user.name");
    let _ = cfg.remove("user.email");
    identity(path)
}

/// The global settings Ramify may read and change.
const GLOBAL_KEYS: [&str; 1] = ["init.defaultBranch"];

pub fn global_config(key: &str) -> Res<Option<String>> {
    if !GLOBAL_KEYS.contains(&key) {
        return Err(AppError(format!("{key} can't be read here")));
    }
    Ok(git2::Config::open_default()?.get_string(key).ok())
}

pub fn set_global_config(key: &str, value: &str) -> Res<()> {
    if !GLOBAL_KEYS.contains(&key) {
        return Err(AppError(format!("{key} can't be changed here")));
    }
    let mut cfg = git2::Config::open_default()?.open_level(git2::ConfigLevel::Global)?;
    if value.trim().is_empty() {
        let _ = cfg.remove(key);
    } else {
        cfg.set_str(key, value.trim())?;
    }
    Ok(())
}

/// A file inside the repository, refusing paths that leave it.
pub fn inside(path: &str, file: &str) -> Res<std::path::PathBuf> {
    let rel = Path::new(file);
    if rel.is_absolute()
        || rel
            .components()
            .any(|c| matches!(c, std::path::Component::ParentDir))
    {
        return Err(AppError::new(
            "file must be a relative path inside the repository",
        ));
    }
    Ok(Path::new(path).join(rel))
}

/// What an unfinished merge, rebase or cherry-pick is doing, in names a person knows.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Operation {
    pub kind: String,
    /// The side Git calls "ours" (the file as it is on this branch, or the branch being rebased onto).
    pub ours: Option<String>,
    /// The side Git calls "theirs" (the branch or commit coming in).
    pub theirs: Option<String>,
    /// A rebase that rewrites commits on one branch (squash, reorder) rather than moving it.
    pub interactive: bool,
}

fn read(repo: &Repository, file: &str) -> Option<String> {
    std::fs::read_to_string(repo.path().join(file))
        .ok()
        .map(|s| s.trim().to_string())
}

fn name_for(repo: &Repository, sha: &str) -> String {
    let short = sha.chars().take(7).collect::<String>();
    let Ok(oid) = git2::Oid::from_str(sha) else {
        return short;
    };
    let mut remote = None;
    if let Ok(branches) = repo.branches(None) {
        for (b, kind) in branches.flatten() {
            if b.get().target() == Some(oid) {
                if let Some(n) = b.name().ok().flatten() {
                    if kind == BranchType::Local {
                        return n.to_string();
                    }
                    remote.get_or_insert(n.to_string());
                }
            }
        }
    }
    remote.unwrap_or(short)
}

pub fn operation(path: &str) -> Res<Operation> {
    let repo = open(path)?;
    let kind = state_name(repo.state()).to_string();
    let current = repo
        .head()
        .ok()
        .filter(|h| h.is_branch())
        .and_then(|h| h.shorthand().ok().map(String::from));
    let (mut ours, mut theirs, mut interactive) = (current.clone(), None, false);
    match kind.as_str() {
        "merge" => {
            theirs = read(&repo, "MERGE_MSG").and_then(|m| {
                let first = m.lines().next()?.to_string();
                let start = first.find('\'')? + 1;
                let end = start + first[start..].find('\'')?;
                Some(first[start..end].to_string())
            });
        }
        "rebase" => {
            let dir = if repo.path().join("rebase-merge").exists() {
                "rebase-merge"
            } else {
                "rebase-apply"
            };
            interactive = repo.path().join(dir).join("interactive").exists();
            theirs = read(&repo, &format!("{dir}/head-name"))
                .map(|h| h.trim_start_matches("refs/heads/").to_string());
            ours = read(&repo, &format!("{dir}/onto")).map(|sha| name_for(&repo, &sha));
        }
        "cherry-pick" | "revert" => {
            let file = if kind == "revert" {
                "REVERT_HEAD"
            } else {
                "CHERRY_PICK_HEAD"
            };
            theirs = read(&repo, file).map(|sha| {
                let summary = git2::Oid::from_str(&sha)
                    .ok()
                    .and_then(|o| repo.find_commit(o).ok())
                    .and_then(|c| c.summary().ok().flatten().map(String::from))
                    .unwrap_or_default();
                format!("{} {summary}", &sha[..7.min(sha.len())])
                    .trim()
                    .to_string()
            });
        }
        _ => {}
    }
    Ok(Operation {
        kind,
        ours,
        theirs,
        interactive,
    })
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RepoSummary {
    pub path: String,
    pub github: Option<GithubSlug>,
}

/// The GitHub owner and name of each repository in the list (for grouping), without opening it fully.
pub fn summaries(paths: &[String]) -> Vec<RepoSummary> {
    paths
        .iter()
        .map(|p| RepoSummary {
            path: p.clone(),
            github: Repository::open(p)
                .ok()
                .and_then(|r| {
                    let remote = main_remote(&r)?;
                    let url = r.find_remote(&remote).ok()?.url().ok()?.to_string();
                    Some(url)
                })
                .and_then(|u| parse_github(&u)),
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::parse_github;

    #[test]
    fn parses_github_urls() {
        for url in [
            "git@github.com:MohsinGito/Ramify.git",
            "https://github.com/MohsinGito/Ramify",
            "https://github.com/MohsinGito/Ramify.git/",
            "ssh://git@github.com/MohsinGito/Ramify.git",
            "https://token@github.com/MohsinGito/Ramify.git",
        ] {
            let s = parse_github(url).unwrap_or_else(|| panic!("failed: {url}"));
            assert_eq!(
                (s.owner.as_str(), s.repo.as_str()),
                ("MohsinGito", "Ramify"),
                "{url}"
            );
        }
        assert!(parse_github("https://gitlab.com/a/b").is_none());
    }
}
