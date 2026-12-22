use std::process::{Command, Output};

use super::process::{self, NixError};

const PROFILE_LIST: &str = "nix profile list";
const PROFILE_REMOVE: &str = "nix profile remove";
const PROFILE_UPGRADE: &str = "nix profile upgrade";
const PROFILE_HISTORY: &str = "nix profile history";
const PROFILE_ROLLBACK: &str = "nix profile rollback";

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

pub(crate) fn parse_profile_list_output(output: Output) -> Result<String, NixError> {
    Ok(process::stdout_object(output, PROFILE_LIST)?)
}

pub fn nix_profile_list_sync() -> Result<String, NixError> {
    parse_profile_list_output(process::run(&mut profile_list_command(), PROFILE_LIST)?)
}

pub fn nix_profile_remove_sync(index: u32) -> Result<String, NixError> {
    let output = process::run(&mut profile_remove_command(index), PROFILE_REMOVE)?;
    Ok(process::combined_output(output, PROFILE_REMOVE)?)
}

pub fn nix_profile_upgrade_sync(index: Option<u32>) -> Result<String, NixError> {
    let output = process::run(&mut profile_upgrade_command(index), PROFILE_UPGRADE)?;
    Ok(process::combined_output(output, PROFILE_UPGRADE)?)
}

pub fn nix_profile_history_sync() -> Result<String, NixError> {
    let output = process::run(&mut profile_history_command(), PROFILE_HISTORY)?;
    Ok(process::stdout_text(output, PROFILE_HISTORY)?)
}

pub fn nix_profile_rollback_sync() -> Result<String, NixError> {
    let output = process::run(&mut profile_rollback_command(), PROFILE_ROLLBACK)?;
    Ok(process::combined_output(output, PROFILE_ROLLBACK)?)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn args_of(command: &Command) -> Vec<String> {
        command
            .get_args()
            .map(|arg| arg.to_string_lossy().into_owned())
            .collect()
    }

    #[test]
    fn builds_expected_nix_profile_commands() {
        let list_cmd = profile_list_command();
        assert_eq!(list_cmd.get_program(), "nix");
        assert_eq!(args_of(&list_cmd), ["profile", "list", "--json"]);

        let remove_cmd = profile_remove_command(4);
        assert_eq!(remove_cmd.get_program(), "nix");
        assert_eq!(args_of(&remove_cmd), ["profile", "remove", "4"]);

        let upgrade_one = profile_upgrade_command(Some(2));
        assert_eq!(args_of(&upgrade_one), ["profile", "upgrade", "2"]);

        let upgrade_all = profile_upgrade_command(None);
        assert_eq!(args_of(&upgrade_all), ["profile", "upgrade"]);

        let history_cmd = profile_history_command();
        assert_eq!(args_of(&history_cmd), ["profile", "history"]);

        let rollback_cmd = profile_rollback_command();
        assert_eq!(args_of(&rollback_cmd), ["profile", "rollback"]);
    }

    #[cfg(unix)]
    #[test]
    fn profile_list_validates_json_object_and_reports_failures() {
        use super::super::process::tests::output;

        let manifest = br#"{"version":3,"elements":{"hello":{"active":true,"priority":5,"storePaths":["/nix/store/0123456789abcdfghijklmnpqrsvwxyz-hello-2.12.2"]}}}"#;
        let parsed = parse_profile_list_output(output(0, manifest, b"")).unwrap();
        let json: serde_json::Value = serde_json::from_str(&parsed).unwrap();
        assert_eq!(json["version"], 3);
        assert_eq!(json["elements"]["hello"]["active"], true);

        assert!(parse_profile_list_output(output(0, b"[]", b"")).is_err());
        assert!(parse_profile_list_output(output(0, b"not-json", b"")).is_err());

        let err = parse_profile_list_output(output(1, b"", b"profile locked\n")).unwrap_err();
        assert!(err.to_string().contains("nix profile list failed"));
        assert!(err.to_string().contains("profile locked"));
    }
}
