//! GitHub REST API client and OAuth device flow.

use crate::args::{get, opt};
use crate::error::{AppError, Res};
use reqwest::{Client, Method};
use serde_json::{json, Value};
use std::sync::OnceLock;

const API: &str = "https://api.github.com";

fn client() -> &'static Client {
    static C: OnceLock<Client> = OnceLock::new();
    C.get_or_init(|| {
        Client::builder()
            .user_agent(concat!("Ramify/", env!("CARGO_PKG_VERSION")))
            .build()
            .expect("http client")
    })
}

async fn api(token: &str, method: Method, path: &str, body: Option<Value>) -> Res<Value> {
    let mut req = client()
        .request(method, format!("{API}{path}"))
        .bearer_auth(token)
        .header("Accept", "application/vnd.github+json")
        .header("X-GitHub-Api-Version", "2022-11-28");
    if let Some(b) = body {
        req = req.json(&b);
    }
    let res = req.send().await?;
    let status = res.status();
    let wait = rate_limit_wait(res.headers());
    let text = res.text().await?;
    let value: Value = if text.is_empty() {
        Value::Null
    } else {
        serde_json::from_str(&text).unwrap_or(Value::String(text))
    };
    if !status.is_success() {
        let msg = value
            .get("message")
            .and_then(Value::as_str)
            .unwrap_or("request failed");
        let detail = value
            .get("errors")
            .and_then(Value::as_array)
            .and_then(|e| e.first())
            .and_then(|e| e.get("message").and_then(Value::as_str))
            .map(|m| format!(" ({m})"))
            .unwrap_or_default();
        return Err(AppError(match (status.as_u16(), wait) {
            (401, _) => "GitHub rejected your token. Sign in again.".into(),
            (403 | 429, Some(secs)) => {
                let mins = secs.div_ceil(60).max(1);
                format!(
                    "GitHub is getting too many requests from you. Try again in {mins} minute{}.",
                    if mins == 1 { "" } else { "s" }
                )
            }
            _ => format!("GitHub: {msg}{detail}"),
        }));
    }
    Ok(value)
}

/// Seconds until GitHub takes requests again, when its request limit is used up.
fn rate_limit_wait(headers: &reqwest::header::HeaderMap) -> Option<u64> {
    let num = |name: &str| headers.get(name)?.to_str().ok()?.parse::<u64>().ok();
    if let Some(secs) = num("retry-after") {
        return Some(secs);
    }
    if num("x-ratelimit-remaining")? > 0 {
        return None;
    }
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .ok()?
        .as_secs();
    Some(num("x-ratelimit-reset")?.saturating_sub(now))
}

async fn get_api(token: &str, path: &str) -> Res<Value> {
    api(token, Method::GET, path, None).await
}

/// Fetch up to `pages` pages of a list endpoint.
async fn paged(token: &str, path: &str, pages: usize) -> Res<Value> {
    let sep = if path.contains('?') { '&' } else { '?' };
    let mut all = Vec::new();
    for page in 1..=pages {
        let v = get_api(token, &format!("{path}{sep}per_page=100&page={page}")).await?;
        let items = v.as_array().cloned().unwrap_or_default();
        let n = items.len();
        all.extend(items);
        if n < 100 {
            break;
        }
    }
    Ok(Value::Array(all))
}

async fn oauth_post(url: &str, form: &[(&str, &str)]) -> Res<Value> {
    let res = client()
        .post(url)
        .header("Accept", "application/json")
        .form(form)
        .send()
        .await?;
    Ok(res.json().await?)
}

fn enc(s: &str) -> String {
    s.chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || "-_.".contains(c) {
                c.to_string()
            } else {
                format!("%{:02X}", c as u32)
            }
        })
        .collect()
}

pub async fn dispatch(cmd: &str, a: Value) -> Res<Value> {
    let token = || get::<String>(&a, "token");
    let slug = || -> Res<String> {
        Ok(format!(
            "{}/{}",
            enc(&get::<String>(&a, "owner")?),
            enc(&get::<String>(&a, "repo")?)
        ))
    };
    match cmd {
        "github.deviceStart" => {
            let client_id: String = get(&a, "clientId")?;
            let v = oauth_post(
                "https://github.com/login/device/code",
                &[
                    ("client_id", &client_id),
                    ("scope", "repo read:org workflow"),
                ],
            )
            .await?;
            if let Some(err) = v.get("error_description").and_then(Value::as_str) {
                return Err(AppError(format!("GitHub: {err}")));
            }
            Ok(v)
        }
        "github.devicePoll" => {
            let client_id: String = get(&a, "clientId")?;
            let device_code: String = get(&a, "deviceCode")?;
            let v = oauth_post(
                "https://github.com/login/oauth/access_token",
                &[
                    ("client_id", &client_id),
                    ("device_code", &device_code),
                    ("grant_type", "urn:ietf:params:oauth:grant-type:device_code"),
                ],
            )
            .await?;
            if let Some(t) = v.get("access_token").and_then(Value::as_str) {
                return Ok(json!({ "status": "ok", "token": t }));
            }
            let err = v
                .get("error")
                .and_then(Value::as_str)
                .unwrap_or("unknown_error");
            Ok(match err {
                "authorization_pending" => json!({ "status": "pending" }),
                "slow_down" => json!({ "status": "slow_down", "interval": v.get("interval") }),
                _ => {
                    json!({ "status": "error", "error": v.get("error_description").and_then(Value::as_str).unwrap_or(err) })
                }
            })
        }
        "github.user" => get_api(&token()?, "/user").await,
        "github.repos" => {
            paged(
                &token()?,
                "/user/repos?sort=updated&affiliation=owner,collaborator,organization_member",
                5,
            )
            .await
        }
        "github.repo" => get_api(&token()?, &format!("/repos/{}", slug()?)).await,
        "github.pulls" => {
            let state: String = opt(&a, "state")?.unwrap_or_else(|| "open".into());
            // `head` ("owner:branch") narrows the list to one branch's pull requests.
            let head = opt::<String>(&a, "head")?
                .map(|h| format!("&head={}", enc(&h)))
                .unwrap_or_default();
            paged(
                &token()?,
                &format!("/repos/{}/pulls?state={}{head}", slug()?, enc(&state)),
                opt(&a, "pages")?.unwrap_or(2),
            )
            .await
        }
        "github.reviews" => {
            get_api(
                &token()?,
                &format!(
                    "/repos/{}/pulls/{}/reviews?per_page=100",
                    slug()?,
                    get::<u64>(&a, "number")?
                ),
            )
            .await
        }
        "github.contributors" => {
            get_api(
                &token()?,
                &format!("/repos/{}/contributors?per_page=100", slug()?),
            )
            .await
        }
        "github.userByLogin" => {
            get_api(
                &token()?,
                &format!("/users/{}", enc(&get::<String>(&a, "login")?)),
            )
            .await
        }
        "github.branch" => {
            get_api(
                &token()?,
                &format!(
                    "/repos/{}/branches/{}",
                    slug()?,
                    enc(&get::<String>(&a, "branch")?)
                ),
            )
            .await
        }
        "github.runs" => {
            get_api(
                &token()?,
                &format!(
                    "/repos/{}/actions/runs?per_page=100&head_sha={}",
                    slug()?,
                    enc(&get::<String>(&a, "sha")?)
                ),
            )
            .await
        }
        "github.job" => {
            get_api(
                &token()?,
                &format!("/repos/{}/actions/jobs/{}", slug()?, get::<u64>(&a, "id")?),
            )
            .await
        }
        "github.rerunFailed" => {
            api(
                &token()?,
                Method::POST,
                &format!(
                    "/repos/{}/actions/runs/{}/rerun-failed-jobs",
                    slug()?,
                    get::<u64>(&a, "runId")?
                ),
                None,
            )
            .await
        }
        "github.rerunJob" => {
            api(
                &token()?,
                Method::POST,
                &format!(
                    "/repos/{}/actions/jobs/{}/rerun",
                    slug()?,
                    get::<u64>(&a, "jobId")?
                ),
                None,
            )
            .await
        }
        "github.fork" => {
            api(
                &token()?,
                Method::POST,
                &format!("/repos/{}/forks", slug()?),
                None,
            )
            .await
        }
        "github.orgs" => paged(&token()?, "/user/orgs", 2).await,
        "github.gitignoreTemplates" => get_api(&token()?, "/gitignore/templates").await,
        "github.gitignore" => {
            get_api(
                &token()?,
                &format!("/gitignore/templates/{}", enc(&get::<String>(&a, "name")?)),
            )
            .await
        }
        "github.licenses" => get_api(&token()?, "/licenses").await,
        "github.license" => {
            get_api(
                &token()?,
                &format!("/licenses/{}", enc(&get::<String>(&a, "key")?)),
            )
            .await
        }
        "github.pull" => {
            get_api(
                &token()?,
                &format!("/repos/{}/pulls/{}", slug()?, get::<u64>(&a, "number")?),
            )
            .await
        }
        "github.checks" => {
            let r: String = get(&a, "ref")?;
            get_api(
                &token()?,
                &format!(
                    "/repos/{}/commits/{}/check-runs?per_page=100",
                    slug()?,
                    enc(&r)
                ),
            )
            .await
        }
        "github.issues" => {
            // Search, because the plain issues list also counts pull requests.
            let state: String = opt(&a, "state")?.unwrap_or_else(|| "open".into());
            let mut q = format!(
                "repo:{}/{} is:issue",
                get::<String>(&a, "owner")?,
                get::<String>(&a, "repo")?
            );
            if state != "all" {
                q.push_str(&format!(" state:{state}"));
            }
            let token = token()?;
            let mut all = Vec::new();
            // GitHub's search stops at 1000 results.
            for page in 1..=opt(&a, "pages")?.unwrap_or(2).min(10) {
                let v = get_api(
                    &token,
                    &format!(
                        "/search/issues?q={}&sort=created&order=desc&per_page=100&page={page}",
                        enc(&q)
                    ),
                )
                .await?;
                let items = v
                    .get("items")
                    .and_then(Value::as_array)
                    .cloned()
                    .unwrap_or_default();
                let n = items.len();
                all.extend(items);
                if n < 100 {
                    break;
                }
            }
            Ok(Value::Array(all))
        }
        "github.createPull" => {
            let body = json!({
                "title": get::<String>(&a, "title")?,
                "body": opt::<String>(&a, "body")?.unwrap_or_default(),
                "head": get::<String>(&a, "head")?,
                "base": get::<String>(&a, "base")?,
                "draft": opt::<bool>(&a, "draft")?.unwrap_or(false),
            });
            api(
                &token()?,
                Method::POST,
                &format!("/repos/{}/pulls", slug()?),
                Some(body),
            )
            .await
        }
        "github.createIssue" => {
            let body = json!({
                "title": get::<String>(&a, "title")?,
                "body": opt::<String>(&a, "body")?.unwrap_or_default(),
            });
            api(
                &token()?,
                Method::POST,
                &format!("/repos/{}/issues", slug()?),
                Some(body),
            )
            .await
        }
        "github.createRepo" => {
            let body = json!({
                "name": get::<String>(&a, "name")?,
                "description": opt::<String>(&a, "description")?.unwrap_or_default(),
                "private": opt::<bool>(&a, "private")?.unwrap_or(true),
            });
            let url = match opt::<String>(&a, "org")?.filter(|o| !o.is_empty()) {
                Some(org) => format!("/orgs/{}/repos", enc(&org)),
                None => "/user/repos".into(),
            };
            api(&token()?, Method::POST, &url, Some(body)).await
        }
        _ => Err(AppError(format!("unknown command `{cmd}`"))),
    }
}
