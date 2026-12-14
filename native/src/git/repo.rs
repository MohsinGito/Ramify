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

    let remote_url = repo
        .find_remote("origin")
        .ok()
        .or_else(|| {
            let names = repo.remotes().ok()?;
            let first = names
                .iter()
                .filter_map(|r| r.ok().flatten())
                .next()?
                .to_string();
            repo.find_remote(&first).ok()
        })
        .and_then(|r| r.url().ok().map(String::from));
    let github = remote_url.as_deref().and_then(parse_github);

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
    })
}

pub fn init(path: &str) -> Res<RepoInfo> {
    std::fs::create_dir_all(path)?;
    let mut opts = git2::RepositoryInitOptions::new();
    opts.initial_head("main");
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
}

pub fn identity(path: &str) -> Res<Identity> {
    let cfg = match open(path) {
        Ok(r) => r.config()?,
        Err(_) => git2::Config::open_default()?,
    };
    Ok(Identity {
        name: cfg.get_string("user.name").ok(),
        email: cfg.get_string("user.email").ok(),
    })
}

pub fn set_identity(path: &str, name: &str, email: &str) -> Res<Identity> {
    let mut cfg = git2::Config::open_default()?.open_level(git2::ConfigLevel::Global)?;
    cfg.set_str("user.name", name)?;
    cfg.set_str("user.email", email)?;
    identity(path)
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
