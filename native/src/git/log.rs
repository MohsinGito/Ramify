use super::repo::open;
use crate::error::Res;
use git2::{Oid, Sort};
use serde::Serialize;
use std::collections::HashMap;

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct RefLabel {
    pub name: String,
    /// "head" | "local" | "remote" | "tag"
    pub kind: &'static str,
}

/// One row of the commit graph. Edges are `[fromLane, toLane]` pairs:
/// `top` runs from the row's top edge to its middle, `bottom` from the middle down.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GraphRow {
    pub lane: usize,
    pub top: Vec<[usize; 2]>,
    pub bottom: Vec<[usize; 2]>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CommitInfo {
    pub sha: String,
    pub summary: String,
    pub body: String,
    pub author: String,
    pub email: String,
    pub time: i64,
    pub parents: Vec<String>,
    pub refs: Vec<RefLabel>,
    pub graph: GraphRow,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Log {
    pub commits: Vec<CommitInfo>,
    pub lanes: usize,
    pub has_more: bool,
}

fn ref_labels(repo: &git2::Repository) -> Res<HashMap<Oid, Vec<RefLabel>>> {
    let mut map: HashMap<Oid, Vec<RefLabel>> = HashMap::new();
    let head_name = repo
        .head()
        .ok()
        .filter(|h| h.is_branch())
        .and_then(|h| h.shorthand().ok().map(String::from));
    for r in repo.references()?.flatten() {
        let Some(name) = r.shorthand().ok().map(String::from) else {
            continue;
        };
        if name.ends_with("/HEAD") || r.is_note() {
            continue;
        }
        let kind = if r.is_tag() {
            "tag"
        } else if r.is_remote() {
            "remote"
        } else if r.is_branch() {
            if Some(&name) == head_name.as_ref() {
                "head"
            } else {
                "local"
            }
        } else {
            continue;
        };
        if let Ok(c) = r.peel_to_commit() {
            map.entry(c.id()).or_default().push(RefLabel { name, kind });
        }
    }
    for labels in map.values_mut() {
        labels.sort_by_key(|l| match l.kind {
            "head" => 0,
            "local" => 1,
            "remote" => 2,
            _ => 3,
        });
    }
    Ok(map)
}

fn free_slot(lanes: &mut Vec<Option<Oid>>) -> usize {
    match lanes.iter().position(Option::is_none) {
        Some(i) => i,
        None => {
            lanes.push(None);
            lanes.len() - 1
        }
    }
}

/// History from HEAD (and every branch with `all_branches`), or only the commits in `range` (`a..b`).
pub fn log(path: &str, limit: usize, all_branches: bool, range: Option<&str>) -> Res<Log> {
    let repo = open(path)?;
    if repo.head().is_err() {
        return Ok(Log {
            commits: vec![],
            lanes: 0,
            has_more: false,
        });
    }
    let mut walk = repo.revwalk()?;
    walk.set_sorting(Sort::TOPOLOGICAL | Sort::TIME)?;
    if let Some(r) = range {
        walk.push_range(r)?;
    } else {
        walk.push_head()?;
    }
    if all_branches && range.is_none() {
        for b in repo.branches(None)?.flatten() {
            if let Some(oid) = b.0.get().target() {
                let _ = walk.push(oid);
            }
        }
    }

    let labels = ref_labels(&repo)?;
    let mut lanes: Vec<Option<Oid>> = Vec::new();
    let mut max_lanes = 0;
    let mut commits = Vec::new();
    let mut has_more = false;

    for oid in walk {
        let oid = oid?;
        if commits.len() >= limit {
            has_more = true;
            break;
        }
        let c = repo.find_commit(oid)?;
        let parents: Vec<Oid> = c.parent_ids().collect();

        // Where does this commit live? Any lane already waiting for it, else a new one.
        let lane = match lanes.iter().position(|l| *l == Some(oid)) {
            Some(i) => i,
            None => free_slot(&mut lanes),
        };
        let mut top = Vec::new();
        for (i, l) in lanes.iter().enumerate() {
            match l {
                Some(x) if *x == oid => top.push([i, lane]),
                Some(_) => top.push([i, i]),
                None => {}
            }
        }
        // Lanes that converged into this commit are now free.
        let pass_through: Vec<usize> = lanes
            .iter()
            .enumerate()
            .filter(|(_, l)| l.is_some() && **l != Some(oid))
            .map(|(i, _)| i)
            .collect();
        for l in lanes.iter_mut() {
            if *l == Some(oid) {
                *l = None;
            }
        }

        let mut bottom: Vec<[usize; 2]> = pass_through.iter().map(|&i| [i, i]).collect();
        if let Some(first) = parents.first() {
            lanes[lane] = Some(*first);
            bottom.push([lane, lane]);
        }
        for p in parents.iter().skip(1) {
            let j = match lanes.iter().position(|l| *l == Some(*p)) {
                Some(j) => j,
                None => {
                    let j = free_slot(&mut lanes);
                    lanes[j] = Some(*p);
                    j
                }
            };
            bottom.push([lane, j]);
        }
        while lanes.last().is_some_and(Option::is_none) {
            lanes.pop();
        }
        max_lanes = max_lanes.max(lanes.len()).max(lane + 1);

        let author = c.author();
        let message = c.message().unwrap_or("").to_string();
        let mut parts = message.splitn(2, '\n');
        let summary = parts.next().unwrap_or("").trim().to_string();
        let body = parts.next().unwrap_or("").trim().to_string();
        commits.push(CommitInfo {
            sha: oid.to_string(),
            summary,
            body,
            author: author.name().unwrap_or("").to_string(),
            email: author.email().unwrap_or("").to_string(),
            time: c.time().seconds(),
            parents: parents.iter().map(Oid::to_string).collect(),
            refs: labels.get(&oid).cloned().unwrap_or_default(),
            graph: GraphRow { lane, top, bottom },
        });
    }
    Ok(Log {
        commits,
        lanes: max_lanes,
        has_more,
    })
}

pub fn last_message(path: &str) -> Res<Option<String>> {
    let repo = open(path)?;
    Ok(repo
        .head()
        .and_then(|h| h.peel_to_commit())
        .ok()
        .and_then(|c| c.message().ok().map(|m| m.trim().to_string())))
}
