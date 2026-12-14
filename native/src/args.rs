use crate::error::{AppError, Res};
use serde::de::DeserializeOwned;
use serde_json::Value;

/// Read a required argument from the JSON args object.
pub fn get<T: DeserializeOwned>(args: &Value, key: &str) -> Res<T> {
    match args.get(key) {
        Some(v) if !v.is_null() => serde_json::from_value(v.clone())
            .map_err(|e| AppError(format!("argument `{key}`: {e}"))),
        _ => Err(AppError(format!("missing argument `{key}`"))),
    }
}

/// Read an optional argument; null or missing gives None.
pub fn opt<T: DeserializeOwned>(args: &Value, key: &str) -> Res<Option<T>> {
    match args.get(key) {
        Some(v) if !v.is_null() => serde_json::from_value(v.clone())
            .map(Some)
            .map_err(|e| AppError(format!("argument `{key}`: {e}"))),
        _ => Ok(None),
    }
}

pub fn json<T: serde::Serialize>(v: T) -> Res<Value> {
    Ok(serde_json::to_value(v)?)
}
