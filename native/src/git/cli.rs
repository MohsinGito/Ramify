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
    let mut cmd = base(Some(path), None);
    cmd.args(args);
    run(cmd, None)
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
