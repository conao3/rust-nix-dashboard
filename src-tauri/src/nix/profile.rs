use std::process::Command;

use super::process::{self, NixError};

pub(crate) fn profile_list_command() -> Command {
    let mut command = Command::new("nix");
    command.args(["profile", "list", "--json"]);
    command
}

pub(crate) fn profile_remove_command(index: u32) -> Command {
    let mut command = Command::new("nix");
    command.args(["profile", "remove", &index.to_string()]);
    command
}

pub(crate) fn profile_upgrade_command(index: Option<u32>) -> Command {
    let mut command = Command::new("nix");
    command.args(["profile", "upgrade"]);
    if let Some(idx) = index {
        command.arg(idx.to_string());
    }
    command
}

pub(crate) fn profile_history_command() -> Command {
    let mut command = Command::new("nix");
    command.args(["profile", "history"]);
    command
}

pub(crate) fn profile_rollback_command() -> Command {
    let mut command = Command::new("nix");
    command.args(["profile", "rollback"]);
    command
}

pub fn nix_profile_list_sync() -> Result<String, NixError> {
    let operation = "nix profile list";
    let output = process::run(&mut profile_list_command(), operation)?;
    Ok(process::stdout_object(output, operation)?)
}

pub fn nix_profile_remove_sync(index: u32) -> Result<String, NixError> {
    let operation = "nix profile remove";
    let output = process::run(&mut profile_remove_command(index), operation)?;
    Ok(process::combined_output(output, operation)?)
}

pub fn nix_profile_upgrade_sync(index: Option<u32>) -> Result<String, NixError> {
    let operation = "nix profile upgrade";
    let output = process::run(&mut profile_upgrade_command(index), operation)?;
    Ok(process::combined_output(output, operation)?)
}

pub fn nix_profile_history_sync() -> Result<String, NixError> {
    let operation = "nix profile history";
    let output = process::run(&mut profile_history_command(), operation)?;
    Ok(process::stdout_text(output, operation)?)
}

pub fn nix_profile_rollback_sync() -> Result<String, NixError> {
    let operation = "nix profile rollback";
    let output = process::run(&mut profile_rollback_command(), operation)?;
    Ok(process::combined_output(output, operation)?)
}
