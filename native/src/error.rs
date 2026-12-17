use std::fmt;

/// Single error type for the core. Every error ends up as a readable string in the UI.
#[derive(Debug)]
pub struct AppError(pub String);

pub type Res<T> = std::result::Result<T, AppError>;

impl AppError {
    pub fn new(msg: impl Into<String>) -> Self {
        AppError(msg.into())
    }
}

impl fmt::Display for AppError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

impl From<git2::Error> for AppError {
    fn from(e: git2::Error) -> Self {
        AppError(e.message().to_string())
    }
}

impl From<std::io::Error> for AppError {
    fn from(e: std::io::Error) -> Self {
        AppError(e.to_string())
    }
}

impl From<serde_json::Error> for AppError {
    fn from(e: serde_json::Error) -> Self {
        AppError(format!("invalid data: {e}"))
    }
}

impl From<reqwest::Error> for AppError {
    fn from(e: reqwest::Error) -> Self {
        // Every request Ramify makes goes to GitHub.
        if e.is_connect() || e.is_timeout() || e.is_request() {
            AppError::new("Can't reach GitHub. Check your internet connection.")
        } else {
            AppError(format!("GitHub sent an answer Ramify couldn't read: {e}"))
        }
    }
}

impl From<AppError> for napi::Error {
    fn from(e: AppError) -> Self {
        napi::Error::from_reason(e.0)
    }
}
