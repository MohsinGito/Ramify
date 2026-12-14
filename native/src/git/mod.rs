pub mod branch;
pub mod cli;
pub mod diff;
pub mod log;
pub mod repo;
pub mod stash;
pub mod status;

use crate::args::{get, json, opt};
use crate::error::{AppError, Res};
use serde_json::Value;

pub fn dispatch(cmd: &str, a: Value) -> Res<Value> {
    let path = || get::<String>(&a, "path");
    match cmd {
        // repository
        "repo.open" => json(repo::info(&path()?)?),
        "repo.init" => json(repo::init(&path()?)?),
        "repo.clone" => {
            cli::clone(
                &get::<String>(&a, "url")?,
                &path()?,
                opt::<String>(&a, "token")?.as_deref(),
            )?;
            json(repo::info(&path()?)?)
        }
        "repo.abort" => json(repo::abort(&path()?)?),
        "repo.continue" => json(repo::continue_op(&path()?)?),
        "repo.writeFile" => {
            let file: String = get(&a, "file")?;
            let rel = std::path::Path::new(&file);
            if rel.is_absolute()
                || rel
                    .components()
                    .any(|c| matches!(c, std::path::Component::ParentDir))
            {
                return Err(AppError::new(
                    "file must be a relative path inside the repository",
                ));
            }
            std::fs::write(
                std::path::Path::new(&path()?).join(rel),
                get::<String>(&a, "content")?,
            )?;
            json(())
        }
        "repo.remotes" => json(repo::remotes(&path()?)?),
        "repo.addRemote" => json(cli::git(
            &path()?,
            &[
                "remote",
                "add",
                &get::<String>(&a, "name")?,
                &get::<String>(&a, "url")?,
            ],
        )?),
        "config.identity" => json(repo::identity(&path()?)?),
        "config.setIdentity" => json(repo::set_identity(
            &path()?,
            &get::<String>(&a, "name")?,
            &get::<String>(&a, "email")?,
        )?),

        // working tree
        "status" => json(status::status(&path()?)?),
        "index.stage" => json(status::stage(&path()?, &get::<Vec<String>>(&a, "files")?)?),
        "index.unstage" => json(status::unstage(
            &path()?,
            &get::<Vec<String>>(&a, "files")?,
        )?),
        "index.stageAll" => json(status::stage_all(&path()?)?),
        "index.unstageAll" => json(status::unstage_all(&path()?)?),
        "index.discard" => json(status::discard(
            &path()?,
            &get::<Vec<String>>(&a, "files")?,
        )?),
        "index.ignore" => json(status::ignore(&path()?, &get::<String>(&a, "pattern")?)?),

        // diffs
        "diff.file" => json(diff::file_diff(
            &path()?,
            &get::<String>(&a, "file")?,
            get(&a, "staged")?,
        )?),
        "diff.commit" => json(diff::commit_diff(&path()?, &get::<String>(&a, "sha")?)?),

        // commits
        "commit.create" => json(cli::commit(
            &path()?,
            &get::<String>(&a, "message")?,
            opt(&a, "amend")?.unwrap_or(false),
        )?),
        "commit.lastMessage" => json(log::last_message(&path()?)?),
        "commit.undo" => json(cli::git(&path()?, &["reset", "--soft", "HEAD~1"])?),
        "commit.revert" => json(cli::git(
            &path()?,
            &["revert", "--no-edit", &get::<String>(&a, "sha")?],
        )?),
        "commit.cherryPick" => json(cli::git(
            &path()?,
            &["cherry-pick", &get::<String>(&a, "sha")?],
        )?),
        "commit.reset" => {
            let mode: String = get(&a, "mode")?;
            if !["soft", "mixed", "hard"].contains(&mode.as_str()) {
                return Err(AppError::new("reset mode must be soft, mixed or hard"));
            }
            json(cli::git(
                &path()?,
                &["reset", &format!("--{mode}"), &get::<String>(&a, "sha")?],
            )?)
        }
        "log" => json(log::log(
            &path()?,
            opt(&a, "limit")?.unwrap_or(300),
            opt(&a, "allBranches")?.unwrap_or(false),
        )?),

        // branches
        "branch.list" => json(branch::list(&path()?)?),
        "branch.checkout" => json(branch::checkout(
            &path()?,
            &get::<String>(&a, "name")?,
            opt(&a, "remote")?.unwrap_or(false),
        )?),
        "branch.create" => json(branch::create(
            &path()?,
            &get::<String>(&a, "name")?,
            opt::<String>(&a, "from")?.as_deref(),
            opt(&a, "checkout")?.unwrap_or(true),
        )?),
        "branch.delete" => json(branch::delete(
            &path()?,
            &get::<String>(&a, "name")?,
            opt(&a, "force")?.unwrap_or(false),
        )?),
        "branch.rename" => json(cli::git(
            &path()?,
            &[
                "branch",
                "-m",
                &get::<String>(&a, "from")?,
                &get::<String>(&a, "to")?,
            ],
        )?),
        "branch.merge" => json(cli::git(
            &path()?,
            &["merge", "--no-edit", &get::<String>(&a, "name")?],
        )?),
        "branch.rebase" => json(cli::git(
            &path()?,
            &["rebase", &get::<String>(&a, "name")?],
        )?),

        // remotes
        "remote.fetch" => json(cli::fetch(
            &path()?,
            opt::<String>(&a, "token")?.as_deref(),
        )?),
        "remote.pull" => json(cli::pull(&path()?, opt::<String>(&a, "token")?.as_deref())?),
        "remote.push" => json(cli::push(
            &path()?,
            opt(&a, "force")?.unwrap_or(false),
            opt::<String>(&a, "token")?.as_deref(),
        )?),

        "remote.checkoutPr" => json(cli::checkout_pr(
            &path()?,
            get(&a, "number")?,
            opt::<String>(&a, "token")?.as_deref(),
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
