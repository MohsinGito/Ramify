# What's new

What changed in each version of Ramify, newest first. Downloads are on the
[Releases page](https://github.com/MohsinGito/Ramify/releases).

## Unreleased

- Changes: one list with a tick box per file. Every changed file starts ticked: untick what you want to leave out, or click single lines in the diff to pick just those.
- Changes: select several files at once and right-click for discard, ignore, copy paths, open in editor and more.
- Discarded changes are copied to your Trash first, so you can get them back.
- Diffs: hide whitespace changes, show more lines around a change, see pictures side by side, and copy text.
- Commit box: add co-authors, skip commit hooks, see who you're committing as, and a warning on protected branches. The button says which branch you're committing to.
- When there's nothing to commit, Ramify suggests what to do next, like push, pull or open a pull request.
- Switching branch with changes asks whether to leave them behind (stashed) or bring them along.
- History: select several commits, then squash, reorder, revert or copy them to another branch by dragging. Amend, tag and check out any commit.
- Compare your branch with another one and merge it in.
- Merge, squash and merge, or rebase from one dialog, which tells you about conflicts before you start.
- A new dialog for conflicts: use your side or theirs, open the file in your editor, then continue or stop.
- The branch button groups branches into default, recent and other, and lists pull requests.
- The sync button knows when to publish, pull, push or force push, and shows when it last checked.
- Pull now works when you and the remote both have new commits. Before, it stopped with an error.
- Ramify checks for new commits in the background every few minutes.
- Pull requests: see checks with a progress ring, re-run failed ones, and preview the changes before opening one.
- If you can't push to a repository, Ramify offers to fork it for you.
- Publish a repository to one of your organizations. New repositories can start with a description, ignore file and license.
- A full menu bar with keyboard shortcuts, and a list of them all (Ctrl+/).
- Settings are split into sections, and each repository has its own settings for its remote, ignored files and name and email.
- The repository list is grouped by owner, shows private, public and fork icons, and has more right-click options. Drop a folder on the window to add it.
- Cloning accepts the short form owner/repo. Adding a folder that isn't a repository offers to make it one.
- Help menu: show logs, and an About window that checks for updates.

## 0.2.0

- If you're signed in with the GitHub CLI, Ramify signs you in to GitHub by itself when it starts.
- Fetch, pull, push and clone show their progress, so big downloads no longer look stuck.
- The repository list on the left starts folded into a slim bar. Click the green button at its top to open it.

## 0.1.0

The first release.

- Stage, unstage and discard changes with side-by-side or inline diffs, then commit, amend or undo.
- History with a branch graph, search, and per-commit diffs. Cherry-pick, revert, reset or branch
  from any commit.
- Switch, create, rename, merge, rebase and delete branches. Stash and restore changes.
- Fetch, pull and push with ahead/behind counts, and Abort/Continue for merges and rebases.
- Sign in to GitHub (including with your GitHub CLI login), clone your repos, check out and open pull
  requests, and browse or create issues.
- Command palette (Ctrl+K), keyboard shortcuts, dark and light themes.
- Downloads for Linux (AppImage, .deb, .rpm), Windows and macOS (Apple Silicon).
- The app finds new versions by itself: an Update button appears when one is out.
