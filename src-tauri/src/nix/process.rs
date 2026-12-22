use std::{
    fmt,
    process::{Command, Output},
};

#[derive(Debug, PartialEq, Eq)]
pub enum NixError {
    InvalidArgument(String),
    Command(String),
}

impl NixError {
    pub fn invalid_argument(message: impl Into<String>) -> Self {
        Self::InvalidArgument(message.into())
    }
}

impl From<String> for NixError {
    fn from(value: String) -> Self {
        Self::Command(value)
    }
}

impl fmt::Display for NixError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::InvalidArgument(message) | Self::Command(message) => formatter.write_str(message),
        }
    }
}

impl std::error::Error for NixError {}

pub fn run(command: &mut Command, operation: &str) -> Result<Output, String> {
    command
        .env("NO_COLOR", "1")
        .output()
        .map_err(|error| format!("Could not run {operation}: {error}"))
}

pub fn check_status(output: &Output, operation: &str) -> Result<(), String> {
    if output.status.success() {
        return Ok(());
    }
    let stderr = String::from_utf8_lossy(&output.stderr);
    let diagnostic = stderr.trim();
    if diagnostic.is_empty() {
        Err(format!("{operation} failed ({})", output.status))
    } else {
        Err(format!(
            "{operation} failed ({}): {diagnostic}",
            output.status
        ))
    }
}

pub fn stdout_text(output: Output, operation: &str) -> Result<String, String> {
    check_status(&output, operation)?;
    String::from_utf8(output.stdout)
        .map_err(|error| format!("{operation} returned invalid UTF-8: {error}"))
}

pub fn stdout_object(output: Output, operation: &str) -> Result<String, String> {
    let text = stdout_text(output, operation)?;
    serde_json::from_str::<serde_json::Map<String, serde_json::Value>>(&text)
        .map_err(|error| format!("{operation} returned an invalid JSON object: {error}"))?;
    Ok(text)
}

pub fn combined_output(output: Output, operation: &str) -> Result<String, String> {
    check_status(&output, operation)?;
    let stdout = String::from_utf8_lossy(&output.stdout);
    let stderr = String::from_utf8_lossy(&output.stderr);
    let separator = if !stdout.is_empty() && !stderr.is_empty() && !stdout.ends_with('\n') {
        "\n"
    } else {
        ""
    };
    Ok(format!("{stdout}{separator}{stderr}"))
}

#[cfg(test)]
pub(super) mod tests {
    use super::*;

    #[cfg(unix)]
    pub fn output(code: i32, stdout: &[u8], stderr: &[u8]) -> Output {
        use std::os::unix::process::ExitStatusExt;

        Output {
            status: std::process::ExitStatus::from_raw(code << 8),
            stdout: stdout.to_vec(),
            stderr: stderr.to_vec(),
        }
    }

    #[test]
    fn nix_error_displays_message_and_converts_command_strings() {
        let invalid = NixError::invalid_argument("bad input");
        assert_eq!(invalid.to_string(), "bad input");
        let command_err = NixError::from("command failed".to_owned());
        assert_eq!(command_err, NixError::Command("command failed".to_owned()));
        assert_eq!(command_err.to_string(), "command failed");
    }

    #[cfg(unix)]
    #[test]
    fn json_reply_requires_successful_utf8_object() {
        let operation = "test read";
        assert_eq!(
            stdout_object(output(0, br#"{"item":1}"#, b"warning"), operation),
            Ok(r#"{"item":1}"#.to_string())
        );
        for body in [b"[]".as_slice(), b"plain text", b"{", b"\xff"] {
            assert!(stdout_object(output(0, body, b""), operation).is_err());
        }
        let error = stdout_object(output(1, b"{}", b"bad value\n"), operation).unwrap_err();
        assert!(error.starts_with("test read failed"));
        assert!(error.ends_with("bad value"));
        assert!(check_status(&output(2, b"", b""), operation)
            .unwrap_err()
            .contains("2"));
    }

    #[cfg(unix)]
    #[test]
    fn human_readable_output_preserves_both_streams() {
        assert_eq!(
            combined_output(output(0, b"Done", b"warning: \xff"), "test read"),
            Ok("Done\nwarning: \u{fffd}".to_string())
        );
    }
}
