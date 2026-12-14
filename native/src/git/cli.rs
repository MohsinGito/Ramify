//! Operations that go through the system `git` binary. We use it for anything
//! that should honour the user's own setup: hooks, commit signing, SSH keys,
//! credential helpers and merge/rebase machinery.

use crate::error::{AppError, Res};
use std::io::Write;
use std::process::{Command, Stdio};

fn base(path: Option<&str>, token: Option<&str>) -> Command {
    let mut cmd = Command::new("git");
    if let Some(p) = path {
        cmd.arg("-C").arg(p);
    }
    // Never block waiting on a terminal prompt we can't show.
    cmd.env("GIT_TERMINAL_PROMPT", "0")
        .env("LC_ALL", "C")
        .stdin(Stdio::null());
    if let Some(t) = token.filter(|t| !t.is_empty()) {
        // Fallback helper: only consulted for github.com and only if the
        // user's own helpers don't already answer. The token stays in an env var.
        cmd.env("RAMIFY_GH_TOKEN", t).args([
            "-c",
            "credential.https://github.com.helper=!f() { test \"$1\" = get && echo username=x-access-token && echo \"password=$RAMIFY_GH_TOKEN\"; }; f",
        ]);
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    cmd
}

fn run(mut cmd: Command, input: Option<&str>) -> Res<String> {
    cmd.stdout(Stdio::piped()).stderr(Stdio::piped());
    if input.is_some() {
        cmd.stdin(Stdio::piped());
    }
    let mut child = cmd.spawn().map_err(|e| {
        if e.kind() == std::io::ErrorKind::NotFound {
            AppError::new("git was not found on your PATH. Install git and restart Ramify.")
        } else {
            AppError::from(e)
        }
    })?;
    if let Some(text) = input {
        if let Some(mut stdin) = child.stdin.take() {
            stdin.write_all(text.as_bytes())?;
        }
    }
    let out = child.wait_with_output()?;
    let stdout = String::from_utf8_lossy(&out.stdout).trim().to_string();
    let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
    if out.status.success() {
        Ok(if stdout.is_empty() { stderr } else { stdout })
    } else {
        let msg = [stderr, stdout]
            .into_iter()
            .filter(|s| !s.is_empty())
            .collect::<Vec<_>>()
            .join("\n");
        Err(AppError(if msg.is_empty() {
            "git command failed".into()
        } else {
            msg
        }))
    }
}

pub fn git(path: &str, args: &[&str]) -> Res<String> {
    let mut cmd = base(Some(path), None);
    cmd.args(args);
    run(cmd, None)
}

fn git_auth(path: &str, args: &[&str], token: Option<&str>) -> Res<String> {
    let mut cmd = base(Some(path), token);
    cmd.args(args);
    run(cmd, None)
}

pub fn clone(url: &str, dest: &str, token: Option<&str>) -> Res<String> {
    let mut cmd = base(None, token);
    cmd.args(["clone", "--", url, dest]);
    run(cmd, None)
}

pub fn commit(path: &str, message: &str, amend: bool) -> Res<String> {
    if message.trim().is_empty() && !amend {
        return Err(AppError::new("Commit message can't be empty"));
    }
    let mut cmd = base(Some(path), None);
    cmd.args(["commit", "--cleanup=strip", "-F", "-"]);
    if amend {
        cmd.arg("--amend");
    }
    run(cmd, Some(message))?;
    git(path, &["rev-parse", "HEAD"])
}

pub fn fetch(path: &str, token: Option<&str>) -> Res<String> {
    git_auth(path, &["fetch", "--all", "--prune", "--tags"], token)
}

pub fn pull(path: &str, token: Option<&str>) -> Res<String> {
    git_auth(path, &["pull", "--no-edit"], token)
}

pub fn push(path: &str, force: bool, token: Option<&str>) -> Res<String> {
    let repo = git2::Repository::open(path)?;
    let head = repo.head()?;
    let branch = head
        .shorthand()
        .ok()
        .filter(|_| head.is_branch())
        .ok_or_else(|| {
            AppError::new("You're not on a branch (detached HEAD), so there's nothing to push.")
        })?
        .to_string();
    let has_upstream = repo
        .find_branch(&branch, git2::BranchType::Local)
        .and_then(|b| b.upstream().map(|_| ()))
        .is_ok();

    let mut args: Vec<String> = vec!["push".into()];
    if force {
        args.push("--force-with-lease".into());
    }
    if !has_upstream {
        let remotes = repo.remotes()?;
        let remote = if remotes
            .iter()
            .filter_map(|r| r.ok().flatten())
            .any(|r| r == "origin")
        {
            "origin".to_string()
        } else {
            remotes
                .iter()
                .filter_map(|r| r.ok().flatten())
                .next()
                .ok_or_else(|| {
                    AppError::new("This repository has no remote to push to. Publish it first.")
                })?
                .to_string()
        };
        args.extend(["--set-upstream".into(), remote, branch]);
    }
    let refs: Vec<&str> = args.iter().map(String::as_str).collect();
    git_auth(path, &refs, token)
}

/// Check out a GitHub pull request as a local `pr/<number>` branch.
pub fn checkout_pr(path: &str, number: u64, token: Option<&str>) -> Res<String> {
    let branch = format!("pr/{number}");
    let current = git(path, &["branch", "--show-current"]).unwrap_or_default();
    let source = format!("pull/{number}/head");
    if current == branch {
        git_auth(path, &["fetch", "origin", &source], token)?;
        return git(path, &["merge", "--ff-only", "FETCH_HEAD"]);
    }
    git_auth(
        path,
        &["fetch", "origin", &format!("+{source}:{branch}")],
        token,
    )?;
    git(path, &["switch", &branch])
}
