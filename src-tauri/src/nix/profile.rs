use std::{
    process::{Command, Output},
    time::Duration,
};

use super::process::{self, Limits, NixError};

const PROFILE_LIST: &str = "nix profile list";
const PROFILE_REMOVE: &str = "nix profile remove";
const PROFILE_UPGRADE: &str = "nix profile upgrade";
const PROFILE_HISTORY: &str = "nix profile history";
const PROFILE_ROLLBACK: &str = "nix profile rollback";

const READ_LIMITS: Limits = Limits::data(Duration::from_secs(60));
const EDIT_LIMITS: Limits = Limits::log(Duration::from_secs(10 * 60));
// Upgrades may download or build every package in the profile.
const UPGRADE_LIMITS: Limits = Limits::log(Duration::from_secs(2 * 60 * 60));

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum UpgradeTarget {
    Element(String),
    All,
}

fn valid_element(element: &str) -> Result<&str, NixError> {
    if element.trim().is_empty() || element.len() > 1024 || element.chars().any(char::is_control) {
        return Err(NixError::invalid_argument(
            "Enter a profile element name between 1 and 1024 bytes without control characters.",
        ));
    }
    Ok(element)
}

pub(crate) fn profile_list_command() -> Command {
    let mut command = Command::new("nix");
    command.args(["profile", "list", "--json"]);
    command
}

pub(crate) fn profile_remove_command(element: &str) -> Result<Command, NixError> {
    let mut command = Command::new("nix");
    command.args(["profile", "remove", "--", valid_element(element)?]);
    Ok(command)
}

pub(crate) fn profile_upgrade_command(target: &UpgradeTarget) -> Result<Command, NixError> {
    let mut command = Command::new("nix");
    command.args(["profile", "upgrade"]);
    match target {
        UpgradeTarget::Element(element) => command.args(["--", valid_element(element)?]),
        UpgradeTarget::All => command.arg("--all"),
    };
    Ok(command)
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

pub async fn nix_profile_list() -> Result<String, NixError> {
    parse_profile_list_output(
        process::run(profile_list_command(), PROFILE_LIST, READ_LIMITS).await?,
    )
}

pub async fn nix_profile_remove(element: &str) -> Result<String, NixError> {
    let command = profile_remove_command(element)?;
    let output = process::run(command, PROFILE_REMOVE, EDIT_LIMITS).await?;
    Ok(process::combined_output(output, PROFILE_REMOVE)?)
}

pub async fn nix_profile_upgrade(target: &UpgradeTarget) -> Result<String, NixError> {
    let command = profile_upgrade_command(target)?;
    let output = process::run(command, PROFILE_UPGRADE, UPGRADE_LIMITS).await?;
    Ok(process::combined_output(output, PROFILE_UPGRADE)?)
}

pub async fn nix_profile_history() -> Result<String, NixError> {
    let output = process::run(profile_history_command(), PROFILE_HISTORY, READ_LIMITS).await?;
    Ok(process::stdout_text(output, PROFILE_HISTORY)?)
}

pub async fn nix_profile_rollback() -> Result<String, NixError> {
    let output = process::run(profile_rollback_command(), PROFILE_ROLLBACK, EDIT_LIMITS).await?;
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

        for element in ["hello", "-git", "--all"] {
            let remove_cmd = profile_remove_command(element).unwrap();
            assert_eq!(remove_cmd.get_program(), "nix");
            assert_eq!(args_of(&remove_cmd), ["profile", "remove", "--", element]);

            let target = UpgradeTarget::Element(element.to_owned());
            let upgrade_one = profile_upgrade_command(&target).unwrap();
            assert_eq!(args_of(&upgrade_one), ["profile", "upgrade", "--", element]);
        }

        let upgrade_all = profile_upgrade_command(&UpgradeTarget::All).unwrap();
        assert_eq!(args_of(&upgrade_all), ["profile", "upgrade", "--all"]);

        let history_cmd = profile_history_command();
        assert_eq!(args_of(&history_cmd), ["profile", "history"]);

        let rollback_cmd = profile_rollback_command();
        assert_eq!(args_of(&rollback_cmd), ["profile", "rollback"]);
    }

    #[test]
    fn rejects_unusable_element_names() {
        for element in ["", "  ", "hello\nworld", "hello\0", &"x".repeat(1025)] {
            assert!(matches!(
                profile_remove_command(element),
                Err(NixError::InvalidArgument(_))
            ));
            assert!(matches!(
                profile_upgrade_command(&UpgradeTarget::Element(element.to_owned())),
                Err(NixError::InvalidArgument(_))
            ));
        }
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
