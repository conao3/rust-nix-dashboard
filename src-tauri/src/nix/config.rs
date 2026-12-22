use serde::{Deserialize, Serialize};
use std::ffi::OsStr;
use std::fs;
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

use super::process::NixError;

pub const MAX_CONFIG_BYTES: usize = 64 * 1024;
const CONFIG_FILE_NAME: &str = "config.toml";
static TEMP_COUNTER: AtomicU64 = AtomicU64::new(0);

#[derive(Debug, Serialize, Deserialize, Default, PartialEq, Eq)]
#[serde(rename_all = "camelCase", default, deny_unknown_fields)]
pub struct NixDashboardConfig {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub system_architecture: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub nixos_rebuild: Option<NixosRebuildConfig>,
}

#[derive(Debug, Serialize, Deserialize, Default, PartialEq, Eq)]
#[serde(rename_all = "camelCase", default, deny_unknown_fields)]
pub struct NixosRebuildConfig {
    pub flake_path: String,
    pub hostname: String,
    pub pre_commands: Vec<String>,
    pub rebuild_options: Vec<String>,
    pub use_sudo: bool,
    pub use_nom: bool,
}

fn contains_control_chars(value: &str) -> bool {
    value.chars().any(char::is_control)
}

fn validate_config(config: &NixDashboardConfig) -> Result<(), NixError> {
    if let Some(arch) = &config.system_architecture {
        if contains_control_chars(arch) {
            return Err(NixError::invalid_argument(
                "systemArchitecture must not contain control characters.",
            ));
        }
    }
    if let Some(rebuild) = &config.nixos_rebuild {
        if contains_control_chars(&rebuild.flake_path)
            || contains_control_chars(&rebuild.hostname)
            || rebuild
                .pre_commands
                .iter()
                .any(|item| contains_control_chars(item))
            || rebuild
                .rebuild_options
                .iter()
                .any(|item| contains_control_chars(item))
        {
            return Err(NixError::invalid_argument(
                "NixOS rebuild settings must not contain control characters.",
            ));
        }
    }
    Ok(())
}

pub(crate) fn resolve_config_dir(
    xdg_config_home: Option<&OsStr>,
    home: Option<&OsStr>,
) -> Result<PathBuf, NixError> {
    if let Some(xdg) = xdg_config_home.filter(|value| !value.is_empty()) {
        let xdg_path = Path::new(xdg);
        if xdg_path.is_absolute() {
            return Ok(xdg_path.join("nix-dashboard"));
        }
    }
    if let Some(home_dir) = home.filter(|value| !value.is_empty()) {
        return Ok(Path::new(home_dir).join(".config").join("nix-dashboard"));
    }
    Err(NixError::Command(
        "HOME environment variable not set".to_owned(),
    ))
}

fn config_dir() -> Result<PathBuf, NixError> {
    resolve_config_dir(
        std::env::var_os("XDG_CONFIG_HOME").as_deref(),
        std::env::var_os("HOME").as_deref(),
    )
}

pub(crate) fn load_config_from(config_dir: &Path) -> Result<String, NixError> {
    let config_path = config_dir.join(CONFIG_FILE_NAME);
    let file = match fs::File::open(&config_path) {
        Ok(file) => file,
        Err(error) if error.kind() == io::ErrorKind::NotFound => {
            return Ok("{}".to_owned());
        }
        Err(error) => {
            return Err(NixError::Command(format!(
                "Failed to read config file: {error}"
            )));
        }
    };

    let mut bytes = Vec::new();
    file.take((MAX_CONFIG_BYTES + 1) as u64)
        .read_to_end(&mut bytes)
        .map_err(|error| NixError::Command(format!("Failed to read config file: {error}")))?;
    if bytes.len() > MAX_CONFIG_BYTES {
        return Err(NixError::Command(
            "Config file exceeds the 64 KiB limit.".to_owned(),
        ));
    }

    let toml_content = String::from_utf8(bytes)
        .map_err(|error| NixError::Command(format!("Config file is not valid UTF-8: {error}")))?;

    let config: NixDashboardConfig = toml::from_str(&toml_content)
        .map_err(|error| NixError::Command(format!("Failed to parse TOML: {error}")))?;
    validate_config(&config).map_err(|error| NixError::Command(error.to_string()))?;

    serde_json::to_string(&config)
        .map_err(|error| NixError::Command(format!("Failed to serialize to JSON: {error}")))
}

pub(crate) fn save_config_to(config_dir: &Path, config_json: &str) -> Result<String, NixError> {
    if config_json.len() > MAX_CONFIG_BYTES {
        return Err(NixError::invalid_argument(
            "Configuration JSON exceeds the 64 KiB limit.",
        ));
    }

    let config: NixDashboardConfig = serde_json::from_str(config_json)
        .map_err(|error| NixError::invalid_argument(format!("Invalid JSON: {error}")))?;
    validate_config(&config)?;

    let toml_content = toml::to_string_pretty(&config)
        .map_err(|error| NixError::Command(format!("Failed to serialize to TOML: {error}")))?;
    if toml_content.len() > MAX_CONFIG_BYTES {
        return Err(NixError::invalid_argument(
            "Serialized configuration exceeds the 64 KiB limit.",
        ));
    }

    let dir_existed = config_dir.exists();
    #[cfg(unix)]
    {
        use std::os::unix::fs::{DirBuilderExt, PermissionsExt};

        let mut builder = fs::DirBuilder::new();
        builder.recursive(true).mode(0o700);
        builder.create(config_dir).map_err(|error| {
            NixError::Command(format!("Failed to create config directory: {error}"))
        })?;
        if !dir_existed {
            fs::set_permissions(config_dir, fs::Permissions::from_mode(0o700)).map_err(
                |error| {
                    NixError::Command(format!(
                        "Failed to set config directory permissions: {error}"
                    ))
                },
            )?;
        }
    }
    #[cfg(not(unix))]
    {
        let _ = dir_existed;
        fs::create_dir_all(config_dir).map_err(|error| {
            NixError::Command(format!("Failed to create config directory: {error}"))
        })?;
    }

    let sequence = TEMP_COUNTER.fetch_add(1, Ordering::Relaxed);
    let temp_path = config_dir.join(format!(
        ".{CONFIG_FILE_NAME}.tmp.{}.{sequence}",
        std::process::id()
    ));

    let mut options = fs::OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }

    let mut temp_file = options.open(&temp_path).map_err(|error| {
        NixError::Command(format!("Failed to create temporary config file: {error}"))
    })?;

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        if let Err(error) = temp_file.set_permissions(fs::Permissions::from_mode(0o600)) {
            drop(temp_file);
            let _ = fs::remove_file(&temp_path);
            return Err(NixError::Command(format!(
                "Failed to set config file permissions: {error}"
            )));
        }
    }

    if let Err(error) = temp_file
        .write_all(toml_content.as_bytes())
        .and_then(|()| temp_file.sync_all())
    {
        drop(temp_file);
        let _ = fs::remove_file(&temp_path);
        return Err(NixError::Command(format!(
            "Failed to write config file: {error}"
        )));
    }
    drop(temp_file);

    let config_path = config_dir.join(CONFIG_FILE_NAME);
    if let Err(error) = fs::rename(&temp_path, &config_path) {
        let _ = fs::remove_file(&temp_path);
        return Err(NixError::Command(format!(
            "Failed to replace config file: {error}"
        )));
    }

    Ok("Config saved successfully".to_owned())
}

pub fn load_config_sync() -> Result<String, NixError> {
    let dir = config_dir()?;
    load_config_from(&dir)
}

pub fn save_config_sync(config_json: &str) -> Result<String, NixError> {
    let dir = config_dir()?;
    save_config_to(&dir, config_json)
}
