use std::{
    fmt, io,
    process::{Command, Output, Stdio},
    time::Duration,
};

use tokio::io::{AsyncRead, AsyncReadExt};

const MIB: usize = 1024 * 1024;
const MAX_DATA_BYTES: usize = 64 * MIB;
const MAX_LOG_BYTES: usize = MIB;
const TRUNCATION_NOTICE: &str = "[earlier output omitted]\n";

#[derive(Debug, PartialEq, Eq)]
pub enum NixError {
    InvalidArgument(String),
    Command(String),
    Timeout(String),
    OutputLimit(String),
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
            Self::InvalidArgument(message)
            | Self::Command(message)
            | Self::Timeout(message)
            | Self::OutputLimit(message) => formatter.write_str(message),
        }
    }
}

impl std::error::Error for NixError {}

/// How much standard output one operation may produce.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum StdoutLimit {
    /// The whole output is needed, so exceeding the limit stops the command.
    Complete(usize),
    /// Only the end is kept, so a long log never interrupts the operation.
    Tail(usize),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Limits {
    timeout: Duration,
    stdout: StdoutLimit,
}

impl Limits {
    /// Limits for a command whose complete output is parsed or displayed.
    pub const fn data(timeout: Duration) -> Self {
        Self {
            timeout,
            stdout: StdoutLimit::Complete(MAX_DATA_BYTES),
        }
    }

    /// Limits for a state-changing command whose output is a progress log.
    pub const fn log(timeout: Duration) -> Self {
        Self {
            timeout,
            stdout: StdoutLimit::Tail(MAX_LOG_BYTES),
        }
    }
}

/// Reads to the end, or returns `None` once more than `limit` bytes arrive.
async fn read_complete(
    reader: impl AsyncRead + Unpin,
    limit: usize,
) -> io::Result<Option<Vec<u8>>> {
    let mut bytes = Vec::new();
    reader
        .take(limit as u64 + 1)
        .read_to_end(&mut bytes)
        .await?;
    Ok((bytes.len() <= limit).then_some(bytes))
}

/// Reads to the end and keeps the last whole lines that fit in `limit` bytes.
async fn read_tail(mut reader: impl AsyncRead + Unpin, limit: usize) -> io::Result<Vec<u8>> {
    let mut bytes = Vec::new();
    let mut last_dropped = None;
    let mut chunk = [0; 8192];
    loop {
        let count = reader.read(&mut chunk).await?;
        if count == 0 {
            break;
        }
        bytes.extend_from_slice(&chunk[..count]);
        if bytes.len() > limit.saturating_mul(2) {
            last_dropped = bytes.drain(..bytes.len() - limit).next_back();
        }
    }
    if bytes.len() > limit {
        last_dropped = bytes.drain(..bytes.len() - limit).next_back();
    }
    if let Some(last_dropped) = last_dropped {
        // A cut right after a newline leaves only whole lines.
        if last_dropped != b'\n' {
            if let Some(newline) = bytes.iter().position(|byte| *byte == b'\n') {
                bytes.drain(..=newline);
            }
        }
        bytes.splice(..0, TRUNCATION_NOTICE.bytes());
    }
    Ok(bytes)
}

/// Runs a command without standard input. Dropping the returned future, such as
/// when a gRPC client disconnects, kills the command.
pub async fn run(command: Command, operation: &str, limits: Limits) -> Result<Output, NixError> {
    let failed =
        |error: io::Error| NixError::Command(format!("Could not run {operation}: {error}"));
    let mut child = tokio::process::Command::from(command)
        .env("NO_COLOR", "1")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true)
        .spawn()
        .map_err(failed)?;
    let stdout = child.stdout.take().expect("stdout is piped");
    let stderr = child.stderr.take().expect("stderr is piped");

    let result = tokio::time::timeout(limits.timeout, async {
        let read_stdout = async {
            match limits.stdout {
                StdoutLimit::Tail(limit) => read_tail(stdout, limit).await.map_err(failed),
                StdoutLimit::Complete(limit) => read_complete(stdout, limit)
                    .await
                    .map_err(failed)?
                    .ok_or_else(|| {
                        NixError::OutputLimit(format!(
                            "{operation} produced more than {limit} bytes of output."
                        ))
                    }),
            }
        };
        let read_stderr = async { read_tail(stderr, MAX_LOG_BYTES).await.map_err(failed) };
        let (stdout, stderr) = tokio::try_join!(read_stdout, read_stderr)?;
        let status = child.wait().await.map_err(failed)?;
        Ok(Output {
            status,
            stdout,
            stderr,
        })
    })
    .await
    .unwrap_or_else(|_| {
        Err(NixError::Timeout(format!(
            "{operation} did not finish within {} seconds.",
            limits.timeout.as_secs()
        )))
    });
    if result.is_err() {
        // Reap the command before reporting the failure.
        let _ = child.kill().await;
    }
    result
}

/// Runs filesystem work outside the async worker threads.
pub async fn run_blocking<F, T>(task: F) -> Result<T, NixError>
where
    F: FnOnce() -> Result<T, NixError> + Send + 'static,
    T: Send + 'static,
{
    tokio::task::spawn_blocking(task)
        .await
        .map_err(|error| NixError::Command(format!("Task join error: {error}")))?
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

    #[cfg(unix)]
    fn shell(script: &str) -> Command {
        let mut command = Command::new("sh");
        command.args(["-c", script]);
        command
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn run_captures_both_streams_without_stdin_or_color() {
        let limits = Limits::data(Duration::from_secs(30));
        let result = run(
            shell("cat; printf \"$NO_COLOR\"; printf warning >&2; exit 3"),
            "test run",
            limits,
        )
        .await
        .unwrap();
        assert_eq!(result.status.code(), Some(3));
        assert_eq!(result.stdout, b"1");
        assert_eq!(result.stderr, b"warning");

        let missing = run(Command::new("nix-dashboard-missing"), "test run", limits).await;
        assert!(matches!(missing, Err(NixError::Command(_))));
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn run_stops_commands_that_exceed_their_limits() {
        let slow = run(
            shell("exec sleep 60"),
            "test run",
            Limits::data(Duration::from_millis(100)),
        )
        .await;
        assert!(matches!(slow, Err(NixError::Timeout(_))));

        let endless = run(
            shell("exec yes"),
            "test run",
            Limits {
                timeout: Duration::from_secs(30),
                stdout: StdoutLimit::Complete(1024),
            },
        )
        .await;
        assert!(matches!(endless, Err(NixError::OutputLimit(_))));
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn dropping_a_run_kills_the_command() {
        let pid_file =
            std::env::temp_dir().join(format!("nix-dashboard-process-test-{}", std::process::id()));
        let mut command = shell("echo $$ > \"$PID_FILE\"; exec sleep 60");
        command.env("PID_FILE", &pid_file);
        let task = tokio::spawn(run(
            command,
            "test run",
            Limits::data(Duration::from_secs(60)),
        ));
        let mut started = None;
        for _ in 0..500 {
            let text = std::fs::read_to_string(&pid_file).unwrap_or_default();
            started = text.trim().parse::<u32>().ok();
            if started.is_some() || task.is_finished() {
                break;
            }
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
        let pid = started.expect("the command writes its process ID");
        task.abort();
        assert!(task.await.unwrap_err().is_cancelled());
        std::fs::remove_file(&pid_file).unwrap();

        let alive = || {
            Command::new("sh")
                .args(["-c", &format!("kill -0 {pid} 2>/dev/null")])
                .status()
                .unwrap()
                .success()
        };
        for _ in 0..500 {
            if !alive() {
                return;
            }
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
        panic!("command {pid} is still running");
    }

    #[tokio::test]
    async fn read_limits_keep_complete_output_or_the_last_lines() {
        assert_eq!(
            read_complete(&b"abcd"[..], 4).await.unwrap(),
            Some(b"abcd".to_vec())
        );
        assert_eq!(read_complete(&b"abcde"[..], 4).await.unwrap(), None);

        assert_eq!(read_tail(&b"a\nb\n"[..], 4).await.unwrap(), b"a\nb\n");
        // A cut on a line boundary keeps the whole line that follows, both at
        // the end and while reading more than twice the limit.
        for body in ["a\nb\n", "a\na\na\nb\n"] {
            let tail = read_tail(body.as_bytes(), 2).await.unwrap();
            assert_eq!(
                String::from_utf8(tail).unwrap(),
                format!("{TRUNCATION_NOTICE}b\n")
            );
        }
        let expected = format!("{TRUNCATION_NOTICE}last\n");
        for body in [
            "long line\nlast\n".to_owned(),
            "x\n".repeat(9000) + "last\n",
        ] {
            let tail = read_tail(body.as_bytes(), 6).await.unwrap();
            assert_eq!(String::from_utf8(tail).unwrap(), expected);
        }
    }
}
