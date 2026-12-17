# What's new

What changed in each version of Ramify, newest first. Downloads are on the
[Releases page](https://github.com/MohsinGito/Ramify/releases).

## Unreleased

- On Linux, big projects (games, or ones with a big `node_modules`) keep the Changes list updating live: Ramify now only watches the folders Git cares about. If watching ever can't work, Ramify notes it in its log and checks for changes every few seconds instead.
- Edits to files like `Cargo.lock` or `yarn.lock` now show up right away.
- Fetch, pull, push and clone now fill the sync button smoothly from start to finish, instead of restarting the bar at every step.
- No more flashing: screens only reload when something really changed. The pull request badge, diffs, lists and open windows stay put while Ramify checks in the background, and what you typed in them is no longer wiped.
- Ticking works like GitHub Desktop now: the ticks stay inside Ramify, and Git only hears about them when you press Commit. A new file is no longer added to Git the moment it appears, and what you unticked stays unticked when you switch repositories. Ticking is instant, too.
- Windows no longer close when you click outside them, and a keyboard shortcut no longer swaps an open window for another, so what you typed isn't lost.
- Commit box: Undo brings back the whole message (summary, description and co-authors). Ticking "Amend" keeps what you were typing and gives it back. A double press on Commit commits once, and "Commit anyway" only shows when a commit hook stopped the commit.
- Picking lines no longer flickers back, and the diff always shows the file as it is now. Lines you left out stay left out while you keep editing the file.
- The sync button only spins for fetch, pull, push and switching branch. It says "Checking…" during a background check, tells you when a check failed, and "Last fetched" keeps counting.
- Only one git job runs at a time, so no more "index.lock" errors from pressing two things at once.
- History keeps your place: the selected commit, scroll, search and compare stay when you switch tabs or show more lines. Arrow keys move through the commits. The compare list closes when you click away.
- Branches screen: click a branch to select it, move with the arrow keys, press Enter to switch.
- Pull requests and issues: the lists stay on screen while they refresh, have "Load more", and update after you create one. Busy repositories no longer show only a few issues.
- Clearer GitHub messages: Ramify says when it can't reach GitHub or you've made too many requests. The pull request badge no longer vanishes on a network hiccup.
- If a push fails, Create pull request and Publish stop and say so, instead of carrying on.
- Signing out now sticks. Starting Ramify offline no longer shows you as signed out.
- Switching repositories shows a loading sign, and two quick clicks can't mix up repositories.
- Deleting the branch you're on leaves you on it if it turns out to have unmerged work.
- Saving repository settings no longer creates an empty `.gitignore`.
- Clone shows its progress in the window.
- A repository folder that was deleted or moved now shows "Can't open this repository".
- "Check for updates" says when it couldn't check, instead of "newest version". The "ready to restart" popup no longer comes back after Later.
- The command palette and branch list scroll to keep the highlighted row in view.

## 0.3.0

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
