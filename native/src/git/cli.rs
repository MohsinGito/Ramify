//! Operations that go through the system `git` binary. We use it for anything
//! that should honour the user's own setup: hooks, commit signing, SSH keys,
//! credential helpers and merge/rebase machinery.

use crate::error::{AppError, Res};
use std::io::{BufReader, Read, Write};
use std::process::{Child, Command, ExitStatus, Stdio};
use std::sync::Mutex;

/// The latest progress line of the running fetch, pull, push or clone.
static PROGRESS: Mutex<String> = Mutex::new(String::new());

pub fn progress() -> String {
    PROGRESS.lock().map(|p| p.clone()).unwrap_or_default()
}

fn set_progress(text: &str) {
    if let Ok(mut p) = PROGRESS.lock() {
        *p = text.to_string();
    }
}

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

fn spawn(mut cmd: Command) -> Res<Child> {
    cmd.spawn().map_err(|e| {
        if e.kind() == std::io::ErrorKind::NotFound {
            AppError::new("git was not found on your PATH. Install git and restart Ramify.")
        } else {
            AppError::from(e)
        }
    })
}

fn finish(status: ExitStatus, stdout: &str, stderr: &str) -> Res<String> {
    let (stdout, stderr) = (stdout.trim().to_string(), stderr.trim().to_string());
    if status.success() {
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

fn run(mut cmd: Command, input: Option<&str>) -> Res<String> {
    cmd.stdout(Stdio::piped()).stderr(Stdio::piped());
    if input.is_some() {
        cmd.stdin(Stdio::piped());
    }
    let mut child = spawn(cmd)?;
    if let Some(text) = input {
        if let Some(mut stdin) = child.stdin.take() {
            stdin.write_all(text.as_bytes())?;
        }
    }
    let out = child.wait_with_output()?;
    finish(
        out.status,
        &String::from_utf8_lossy(&out.stdout),
        &String::from_utf8_lossy(&out.stderr),
    )
}

/// Run a network command with `--progress`, publishing each progress line as it
/// arrives and keeping only the other messages for the result.
fn run_progress(mut cmd: Command) -> Res<String> {
    cmd.stdout(Stdio::piped()).stderr(Stdio::piped());
    set_progress("");
    let mut child = spawn(cmd)?;
    let stdout = child.stdout.take();
    let reader = std::thread::spawn(move || {
        let mut text = String::new();
        if let Some(mut out) = stdout {
            let _ = out.read_to_string(&mut text);
        }
        text
    });
    let mut messages = String::new();
    if let Some(stderr) = child.stderr.take() {
        let mut line = Vec::new();
        for byte in BufReader::new(stderr).bytes().chain([Ok(b'\n')]) {
            let byte = byte?;
            if byte != b'\r' && byte != b'\n' {
                line.push(byte);
                continue;
            }
            let text = String::from_utf8_lossy(&line).trim().to_string();
            line.clear();
            if text.is_empty() {
                continue;
            }
            if byte == b'\r' || text.contains("% (") || text.ends_with("done.") {
                set_progress(&text);
            } else {
                messages.push_str(&text);
                messages.push('\n');
            }
        }
    }
    let status = child.wait();
    set_progress("");
    let stdout = reader.join().unwrap_or_default();
    finish(status?, &stdout, &messages)
}

pub fn git(path: &str, args: &[&str]) -> Res<String> {
    git_env(path, args, &[])
}

/// `git` with extra environment variables (e.g. the editors a scripted rebase uses).
pub fn git_env(path: &str, args: &[&str], env: &[(&str, &str)]) -> Res<String> {
    let mut cmd = base(Some(path), None);
    cmd.args(args).envs(env.iter().copied());
    run(cmd, None)
}

/// `git` where the exit code itself is the answer: returns it with stdout.
pub fn git_raw(path: &str, args: &[&str]) -> Res<(i32, String)> {
    let mut cmd = base(Some(path), None);
    cmd.args(args).stdout(Stdio::piped()).stderr(Stdio::piped());
    let out = spawn(cmd)?.wait_with_output()?;
    Ok((
        out.status.code().unwrap_or(-1),
        String::from_utf8_lossy(&out.stdout).to_string(),
    ))
}

/// A merge, rebase or cherry-pick that stopped on conflicts isn't a failure: the person resolves
/// them next. Turn that case into Ok("conflicts").
pub fn allow_conflicts(path: &str, result: Res<String>) -> Res<String> {
    let err = match result {
        Ok(out) => return Ok(out),
        Err(e) => e,
    };
    let stopped = git2::Repository::open(path)
        .map(|r| {
            r.state() != git2::RepositoryState::Clean
                || r.index().map(|i| i.has_conflicts()).unwrap_or(false)
        })
        .unwrap_or(false);
    if stopped {
        Ok("conflicts".into())
    } else {
        Err(err)
    }
}

/// A command that talks to the remote: shows progress while it runs.
fn git_auth(path: &str, args: &[&str], token: Option<&str>) -> Res<String> {
    let mut cmd = base(Some(path), token);
    cmd.arg(args[0]).arg("--progress").args(&args[1..]);
    run_progress(cmd)
}

pub fn clone(url: &str, dest: &str, token: Option<&str>) -> Res<String> {
    let mut cmd = base(None, token);
    cmd.args(["clone", "--progress", "--", url, dest]);
    run_progress(cmd)
}

pub fn commit(path: &str, message: &str, amend: bool, no_verify: bool) -> Res<String> {
    if message.trim().is_empty() && !amend {
        return Err(AppError::new("Commit message can't be empty"));
    }
    let mut cmd = base(Some(path), None);
    cmd.args(["commit", "--cleanup=strip", "-F", "-"]);
    if amend {
        cmd.arg("--amend");
    }
    if no_verify {
        cmd.arg("--no-verify");
    }
    run(cmd, Some(message))?;
    git(path, &["rev-parse", "HEAD"])
}

/// Whether this repository runs its own checks on a commit, so skipping them could let one through.
pub fn has_commit_hooks(path: &str) -> Res<bool> {
    let dir = std::path::Path::new(path).join(git(path, &["rev-parse", "--git-path", "hooks"])?);
    Ok(["pre-commit", "prepare-commit-msg", "commit-msg"]
        .iter()
        .any(|hook| dir.join(hook).is_file()))
}

pub fn fetch(path: &str, token: Option<&str>) -> Res<String> {
    git_auth(path, &["fetch", "--all", "--prune", "--tags"], token)
}

pub fn pull(path: &str, token: Option<&str>) -> Res<String> {
    // Git refuses to pull branches that have split apart until it's told how. Merge, unless the
    // user has set their own preference.
    let config = git2::Repository::open(path)?.config()?;
    let chosen = ["pull.rebase", "pull.ff"]
        .iter()
        .any(|k| config.get_entry(k).is_ok());
    if chosen {
        git_auth(path, &["pull", "--no-edit"], token)
    } else {
        git_auth(path, &["pull", "--no-edit", "--no-rebase"], token)
    }
}

/// Push the current branch (setting its upstream the first time), then any new tags.
pub fn push(path: &str, force: bool, token: Option<&str>, tags: &[String]) -> Res<String> {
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
    let upstream_remote = repo
        .branch_upstream_remote(&format!("refs/heads/{branch}"))
        .ok()
        .and_then(|r| r.as_str().ok().map(String::from));
    let has_upstream = upstream_remote.is_some();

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
    let out = git_auth(path, &refs, token)?;
    if tags.is_empty() {
        return Ok(out);
    }
    let remote = upstream_remote
        .or_else(|| super::repo::main_remote(&repo))
        .ok_or_else(|| AppError::new("This repository has no remote to push tags to."))?;
    let specs: Vec<String> = tags.iter().map(|t| format!("refs/tags/{t}")).collect();
    let mut args = vec!["push", remote.as_str()];
    args.extend(specs.iter().map(String::as_str));
    git_auth(path, &args, token)
}

/// Delete a branch on the remote.
pub fn delete_remote_branch(
    path: &str,
    remote: &str,
    name: &str,
    token: Option<&str>,
) -> Res<String> {
    git_auth(path, &["push", remote, "--delete", name], token)
}

/// Settle a conflicted file by taking one side whole ("ours" or "theirs"), then mark it resolved.
/// If that side deleted the file, the file is removed.
pub fn resolve(path: &str, file: &str, side: &str) -> Res<String> {
    if side != "ours" && side != "theirs" {
        return Err(AppError::new("side must be ours or theirs"));
    }
    match git(path, &["checkout", &format!("--{side}"), "--", file]) {
        Ok(_) => git(path, &["add", "--", file]),
        Err(e) if e.0.contains("does not have") => git(path, &["rm", "--quiet", "--", file]),
        Err(e) => Err(e),
    }
}

/// Switch to `branch` and copy the given commits (oldest first) onto it.
pub fn cherry_pick_to(path: &str, branch: &str, shas: &[String]) -> Res<String> {
    git(path, &["switch", branch])?;
    let mut args = vec!["cherry-pick"];
    args.extend(shas.iter().map(String::as_str));
    allow_conflicts(path, git(path, &args))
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
