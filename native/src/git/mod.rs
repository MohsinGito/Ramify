pub mod branch;
pub mod cli;
pub mod diff;
pub mod log;
pub mod repo;
pub mod rewrite;
pub mod stash;
pub mod status;

use crate::args::{get, json, opt};
use crate::error::{AppError, Res};
use serde_json::Value;

fn view(a: &Value) -> Res<diff::View> {
    Ok(diff::View {
        ignore_whitespace: opt(a, "ignoreWhitespace")?.unwrap_or(false),
        context: opt(a, "context")?.unwrap_or(3),
    })
}

pub fn dispatch(cmd: &str, a: Value) -> Res<Value> {
    let path = || get::<String>(&a, "path");
    let s = |key: &str| get::<String>(&a, key);
    let token = || opt::<String>(&a, "token");
    match cmd {
        // repository
        "repo.open" => json(repo::info(&path()?)?),
        "repo.init" => json(repo::init(&path()?)?),
        "repo.clone" => {
            cli::clone(&s("url")?, &path()?, token()?.as_deref())?;
            json(repo::info(&path()?)?)
        }
        "repo.abort" => json(repo::abort(&path()?)?),
        "repo.continue" => json(cli::allow_conflicts(&path()?, repo::continue_op(&path()?))?),
        "repo.operation" => json(repo::operation(&path()?)?),
        "repo.summaries" => json(repo::summaries(&get::<Vec<String>>(&a, "paths")?)),
        "repo.readFile" => {
            json(std::fs::read_to_string(repo::inside(&path()?, &s("file")?)?).unwrap_or_default())
        }
        "repo.writeFile" => {
            std::fs::write(repo::inside(&path()?, &s("file")?)?, s("content")?)?;
            json(())
        }
        "repo.remotes" => json(repo::remotes(&path()?)?),
        "repo.addRemote" => json(cli::git(
            &path()?,
            &["remote", "add", &s("name")?, &s("url")?],
        )?),
        "repo.setRemoteUrl" => json(cli::git(
            &path()?,
            &["remote", "set-url", &s("name")?, &s("url")?],
        )?),
        "repo.renameRemote" => json(cli::git(
            &path()?,
            &["remote", "rename", &s("from")?, &s("to")?],
        )?),
        "config.identity" => json(repo::identity(&path()?)?),
        "config.setIdentity" => json(repo::set_identity(
            &path()?,
            &s("name")?,
            &s("email")?,
            opt(&a, "local")?.unwrap_or(false),
        )?),
        "config.useGlobalIdentity" => json(repo::use_global_identity(&path()?)?),
        "config.getGlobal" => json(repo::global_config(&s("key")?)?),
        "config.setGlobal" => json(repo::set_global_config(&s("key")?, &s("value")?)?),

        // working tree
        "status" => json(status::status(&path()?)?),
        "index.stage" => json(status::stage(&path()?, &get::<Vec<String>>(&a, "files")?)?),
        "index.unstage" => json(status::unstage(
            &path()?,
            &get::<Vec<String>>(&a, "files")?,
        )?),
        "index.stageAll" => json(status::stage_all(&path()?)?),
        "index.unstageAll" => json(status::unstage_all(&path()?)?),
        "index.setLines" => json(status::set_lines(
            &path()?,
            &s("file")?,
            &get::<Vec<String>>(&a, "lines")?,
        )?),
        "index.discard" => json(status::discard(
            &path()?,
            &get::<Vec<String>>(&a, "files")?,
        )?),
        "index.discardLines" => json(status::discard_lines(
            &path()?,
            &s("file")?,
            &get::<Vec<String>>(&a, "lines")?,
        )?),
        "index.ignore" => json(status::ignore(&path()?, &s("pattern")?)?),
        "conflict.resolve" => json(cli::resolve(&path()?, &s("file")?, &s("side")?)?),

        // diffs
        "diff.file" => json(diff::working_diff(&path()?, &s("file")?, view(&a)?)?),
        "diff.commit" => json(diff::commit_diff(
            &path()?,
            &s("sha")?,
            opt::<String>(&a, "from")?.as_deref(),
            view(&a)?,
        )?),
        "diff.compare" => json(diff::compare(
            &path()?,
            &s("base")?,
            &s("head")?,
            view(&a)?,
        )?),
        "diff.stash" => json(diff::stash_diff(&path()?, get(&a, "index")?, view(&a)?)?),
        "diff.image" => json(diff::image(
            &path()?,
            &s("file")?,
            opt::<String>(&a, "oldFile")?.as_deref(),
            &opt::<String>(&a, "oldRev")?.unwrap_or_else(|| "HEAD".into()),
            opt::<String>(&a, "newRev")?.as_deref(),
        )?),

        // commits
        "commit.create" => json(cli::commit(
            &path()?,
            &s("message")?,
            opt(&a, "amend")?.unwrap_or(false),
            opt(&a, "noVerify")?.unwrap_or(false),
        )?),
        "commit.lastMessage" => json(log::last_message(&path()?)?),
        "commit.undo" => json(cli::git(&path()?, &["reset", "--soft", "HEAD~1"])?),
        "commit.revert" => json(cli::allow_conflicts(
            &path()?,
            cli::git(&path()?, &["revert", "--no-edit", &s("sha")?]),
        )?),
        "commit.cherryPick" => {
            let shas: Vec<String> = get(&a, "shas")?;
            match opt::<String>(&a, "branch")? {
                Some(b) => json(cli::cherry_pick_to(&path()?, &b, &shas)?),
                None => {
                    let mut args = vec!["cherry-pick"];
                    args.extend(shas.iter().map(String::as_str));
                    json(cli::allow_conflicts(&path()?, cli::git(&path()?, &args))?)
                }
            }
        }
        "commit.reset" => {
            let mode: String = get(&a, "mode")?;
            if !["soft", "mixed", "hard"].contains(&mode.as_str()) {
                return Err(AppError::new("reset mode must be soft, mixed or hard"));
            }
            json(cli::git(
                &path()?,
                &["reset", &format!("--{mode}"), &s("sha")?],
            )?)
        }
        "commit.squash" => json(rewrite::squash(
            &path()?,
            &get::<Vec<String>>(&a, "shas")?,
            &s("target")?,
            &s("message")?,
            opt(&a, "autostash")?.unwrap_or(false),
        )?),
        "commit.reorder" => json(rewrite::reorder(
            &path()?,
            &s("sha")?,
            &s("after")?,
            opt(&a, "autostash")?.unwrap_or(false),
        )?),
        "log" => json(log::log(
            &path()?,
            opt(&a, "limit")?.unwrap_or(300),
            opt(&a, "allBranches")?.unwrap_or(false),
            opt::<String>(&a, "range")?.as_deref(),
        )?),

        // tags
        "tag.create" => {
            let name = s("name")?;
            json(cli::git(
                &path()?,
                &["tag", "-a", &name, "-m", &name, &s("sha")?],
            )?)
        }
        "tag.delete" => json(cli::git(&path()?, &["tag", "-d", &s("name")?])?),

        // branches
        "branch.list" => json(branch::list(&path()?)?),
        "branch.checkout" => json(branch::checkout(
            &path()?,
            &s("name")?,
            opt(&a, "remote")?.unwrap_or(false),
        )?),
        "branch.checkoutCommit" => json(cli::git(&path()?, &["switch", "--detach", &s("sha")?])?),
        "branch.create" => json(branch::create(
            &path()?,
            &s("name")?,
            opt::<String>(&a, "from")?.as_deref(),
            opt(&a, "checkout")?.unwrap_or(true),
        )?),
        "branch.delete" => json(branch::delete(
            &path()?,
            &s("name")?,
            opt(&a, "force")?.unwrap_or(false),
        )?),
        "branch.unsetUpstream" => json(cli::git(&path()?, &["branch", "--unset-upstream"])?),
        "branch.rename" => json(cli::git(
            &path()?,
            &["branch", "-m", &s("from")?, &s("to")?],
        )?),
        "branch.merge" => json(cli::allow_conflicts(
            &path()?,
            cli::git(&path()?, &["merge", "--no-edit", &s("name")?]),
        )?),
        "branch.squashMerge" => json(branch::squash_merge(&path()?, &s("name")?)?),
        "branch.rebase" => json(cli::allow_conflicts(
            &path()?,
            cli::git(&path()?, &["rebase", &s("name")?]),
        )?),
        "branch.mergeCheck" => json(branch::merge_check(
            &path()?,
            &opt::<String>(&a, "ours")?.unwrap_or_else(|| "HEAD".into()),
            &s("theirs")?,
        )?),

        // remotes
        "remote.fetch" => json(cli::fetch(&path()?, token()?.as_deref())?),
        "remote.pull" => json(cli::allow_conflicts(
            &path()?,
            cli::pull(&path()?, token()?.as_deref()),
        )?),
        "remote.push" => json(cli::push(
            &path()?,
            opt(&a, "force")?.unwrap_or(false),
            token()?.as_deref(),
            &opt::<Vec<String>>(&a, "tags")?.unwrap_or_default(),
        )?),
        "remote.deleteBranch" => json(cli::delete_remote_branch(
            &path()?,
            &s("remote")?,
            &s("name")?,
            token()?.as_deref(),
        )?),
        "remote.checkoutPr" => json(cli::checkout_pr(
            &path()?,
            get(&a, "number")?,
            token()?.as_deref(),
        )?),

        // stashes
        "stash.list" => json(stash::list(&path()?)?),
        "stash.save" => json(stash::save(
            &path()?,
            opt::<String>(&a, "message")?.as_deref(),
        )?),
        "stash.apply" => json(stash::run(&path()?, "apply", get(&a, "index")?)?),
        "stash.pop" => json(stash::run(&path()?, "pop", get(&a, "index")?)?),
        "stash.drop" => json(stash::run(&path()?, "drop", get(&a, "index")?)?),

        _ => Err(AppError(format!("unknown command `{cmd}`"))),
    }
}

#[cfg(test)]
mod tests {
    use std::path::Path;

    /// A throwaway repository with `a.txt` committed.
    fn repo(name: &str) -> String {
        let dir = std::env::temp_dir().join(format!("ramify-test-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let p = dir.to_string_lossy().to_string();
        for args in [
            vec!["init", "-q", "-b", "main"],
            vec!["config", "user.name", "T"],
            vec!["config", "user.email", "t@example.com"],
            vec!["config", "commit.gpgsign", "false"],
        ] {
            super::cli::git(&p, &args).unwrap();
        }
        commit(&p, "a.txt", "1\n2\n3\n4\n", "first");
        p
    }

    fn commit(p: &str, file: &str, content: &str, msg: &str) {
        std::fs::write(Path::new(p).join(file), content).unwrap();
        super::cli::git(p, &["add", "."]).unwrap();
        super::cli::git(p, &["commit", "-q", "-m", msg]).unwrap();
    }

    fn staged(p: &str) -> String {
        super::cli::git(p, &["show", ":a.txt"]).unwrap()
    }

    #[test]
    fn picks_single_lines_for_the_next_commit() {
        let p = repo("lines");
        std::fs::write(Path::new(&p).join("a.txt"), "1\nTWO\n3\n4\nfive\n").unwrap();
        let diff = super::diff::working_diff(&p, "a.txt", Default::default())
            .unwrap()
            .unwrap();
        let changed: Vec<_> = diff
            .hunks
            .iter()
            .flat_map(|h| &h.lines)
            .filter(|l| l.staged.is_some())
            .collect();
        assert_eq!(changed.len(), 3);
        assert!(changed.iter().all(|l| l.staged == Some(false)));

        // Only the new last line goes in.
        super::status::set_lines(&p, "a.txt", &["+5".into()]).unwrap();
        assert_eq!(staged(&p), "1\n2\n3\n4\nfive");
        let diff = super::diff::working_diff(&p, "a.txt", Default::default())
            .unwrap()
            .unwrap();
        let picked: Vec<_> = diff
            .hunks
            .iter()
            .flat_map(|h| &h.lines)
            .filter(|l| l.staged == Some(true))
            .map(|l| l.text.as_str())
            .collect();
        assert_eq!(picked, ["five"]);

        // Throw away the change to line 2: the file keeps "five" and is otherwise as committed.
        super::status::discard_lines(&p, "a.txt", &["-2".into(), "+2".into()]).unwrap();
        assert_eq!(
            std::fs::read_to_string(Path::new(&p).join("a.txt")).unwrap(),
            "1\n2\n3\n4\nfive\n"
        );
        assert_eq!(staged(&p), "1\n2\n3\n4\nfive");
        let _ = std::fs::remove_dir_all(&p);
    }

    #[test]
    fn squashes_and_reorders_commits() {
        let p = repo("squash");
        commit(&p, "b.txt", "b\n", "second");
        commit(&p, "c.txt", "c\n", "third");
        let log = |p: &str| super::cli::git(p, &["log", "--format=%s"]).unwrap();
        let sha = |rev: &str| super::cli::git(&p, &["rev-parse", rev]).unwrap();

        super::rewrite::reorder(&p, &sha("HEAD"), &sha("HEAD~2"), false).unwrap();
        assert_eq!(log(&p), "second\nthird\nfirst");

        super::rewrite::squash(&p, &[sha("HEAD")], &sha("HEAD~1"), "both", false).unwrap();
        assert_eq!(log(&p), "both\nfirst");
        assert!(Path::new(&p).join("b.txt").exists() && Path::new(&p).join("c.txt").exists());
        let _ = std::fs::remove_dir_all(&p);
    }
}
