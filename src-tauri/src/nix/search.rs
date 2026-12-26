use std::{
    process::{Command, Output},
    time::Duration,
};

use super::process::{self, Limits, NixError};

const SEARCH: &str = "nix search";
const NO_RESULTS: &str = "error: no results for the given search term(s)!";
const EVAL_LIMITS: Limits = Limits::data(Duration::from_secs(5 * 60));

fn valid_system(system: &str) -> bool {
    system.len() <= 80
        && system.contains('-')
        && system.split('-').all(|part| {
            !part.is_empty()
                && part
                    .bytes()
                    .all(|byte| byte.is_ascii_alphanumeric() || byte == b'_')
        })
}

fn search_command(query: &str, system: &str) -> Result<Command, NixError> {
    let query = query.trim();
    if query.is_empty() || query.len() > 1024 || query.chars().any(char::is_control) {
        return Err(NixError::invalid_argument(
            "Enter a search pattern between 1 and 1024 bytes without control characters.",
        ));
    }
    if !valid_system(system) {
        return Err(NixError::invalid_argument(
            "Use a system name such as x86_64-linux or aarch64-darwin.",
        ));
    }

    let mut command = Command::new("nix");
    // Keep user-entered patterns (including those beginning with '-') positional.
    command.args([
        "search", "--json", "--system", system, "--", "nixpkgs", query,
    ]);
    Ok(command)
}

fn search_result(output: Output) -> Result<String, NixError> {
    // Releases differ on whether an empty search is a successful empty JSON object.
    if output.status.code() == Some(1)
        && output.stdout.iter().all(|byte| byte.is_ascii_whitespace())
        && String::from_utf8_lossy(&output.stderr)
            .trim_end()
            .lines()
            .last()
            == Some(NO_RESULTS)
    {
        return Ok("{}".to_owned());
    }
    Ok(process::stdout_object(output, SEARCH)?)
}

pub async fn nix_search(query: &str, system: &str) -> Result<String, NixError> {
    search_result(process::run(search_command(query, system)?, SEARCH, EVAL_LIMITS).await?)
}

fn valid_attr_segment(segment: &str) -> bool {
    !segment.is_empty()
        && segment
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'_' | b'-' | b'\''))
}

fn package_ref(package_key: &str) -> Result<String, NixError> {
    let invalid = || NixError::invalid_argument("Expected a dotted nixpkgs package attribute.");
    if package_key.len() > 1024 {
        return Err(invalid());
    }
    if package_key.starts_with("legacyPackages.") || package_key.starts_with("packages.") {
        let mut parts = package_key.splitn(3, '.');
        if !parts.nth(1).is_some_and(valid_system) || parts.next().is_none() {
            return Err(invalid());
        }
    }
    if !package_key.split('.').all(valid_attr_segment) {
        return Err(invalid());
    }
    // Preserve the explicit output and system from search results, rather than
    // falling back to the native machine's nixpkgs.
    Ok(format!("nixpkgs#{package_key}"))
}

pub async fn nix_package_detail(package_key: &str) -> Result<String, NixError> {
    let flake_ref = format!("{}.meta", package_ref(package_key)?);
    let operation = "nix eval";
    let mut command = Command::new("nix");
    command.args(["eval", "--json", "--", &flake_ref]);
    let output = process::run(command, operation, EVAL_LIMITS).await?;
    Ok(process::stdout_object(output, operation)?)
}

pub async fn nix_package_dependencies(package_key: &str) -> Result<String, NixError> {
    let flake_ref = package_ref(package_key)?;
    let operation = "nix derivation show";
    let mut command = Command::new("nix");
    command.args(["derivation", "show", "--", &flake_ref]);
    let output = process::run(command, operation, EVAL_LIMITS).await?;
    Ok(process::stdout_object(output, operation)?)
}

#[cfg(test)]
mod tests {
    use super::*;
    use proptest::prelude::*;

    #[test]
    fn package_refs_preserve_system_and_nested_attributes() {
        for key in [
            "hello",
            "haskellPackages.mello",
            "legacyPackages.x86_64-linux.hello",
            "legacyPackages.aarch64-darwin.haskellPackages.mello",
            "packages.aarch64-linux.hello",
            "legacyPackages.x86_64-linux.test_1-old'",
            "0ad",
            "python3Packages.2to3",
        ] {
            assert_eq!(package_ref(key), Ok(format!("nixpkgs#{key}")));
        }
        for key in [
            "",
            ".hello",
            "hello..git",
            "hello^bin",
            "hello/meta",
            "legacyPackages.x86_64-linux",
            "packages.x86_64-linux",
            "packages.unknown.hello",
            "legacyPackages.-linux.hello",
        ] {
            assert!(
                matches!(package_ref(key), Err(NixError::InvalidArgument(_))),
                "expected InvalidArgument for {key:?}"
            );
        }
        assert!(package_ref(&"a".repeat(1024)).is_ok());
        assert!(matches!(
            package_ref(&"a".repeat(1025)),
            Err(NixError::InvalidArgument(_))
        ));
    }

    #[test]
    fn search_keeps_patterns_positional_and_rejects_bad_parameters() {
        let command = search_command(" -git ", "aarch64-darwin").unwrap();
        assert_eq!(
            command.get_args().collect::<Vec<_>>(),
            [
                "search",
                "--json",
                "--system",
                "aarch64-darwin",
                "--",
                "nixpkgs",
                "-git"
            ]
        );
        for (query, system) in [
            ("  ", "x86_64-linux"),
            ("hello\nworld", "x86_64-linux"),
            ("hello", ""),
            ("hello", "-linux"),
            ("hello", "x86_64 linux"),
        ] {
            assert!(matches!(
                search_command(query, system),
                Err(NixError::InvalidArgument(_))
            ));
        }
        assert!(search_command(&"x".repeat(1025), "x86_64-linux").is_err());
    }

    #[cfg(unix)]
    #[test]
    fn only_the_no_results_diagnostic_becomes_an_empty_result() {
        use super::super::process::tests::output;

        let message = format!("warning: fixture\n{NO_RESULTS}\n");
        assert_eq!(
            search_result(output(1, b"", message.as_bytes())),
            Ok("{}".to_owned())
        );
        assert_eq!(search_result(output(0, b"{}", b"")), Ok("{}".to_owned()));
        assert!(search_result(output(1, b"", b"error: invalid regular expression")).is_err());
        assert!(search_result(output(2, b"", message.as_bytes())).is_err());
    }

    proptest! {
        #[test]
        fn package_ref_never_accepts_disallowed_characters(candidate in ".{0,120}") {
            if let Ok(reference) = package_ref(&candidate) {
                prop_assert!(reference.starts_with("nixpkgs#"));
                let key = &reference["nixpkgs#".len()..];
                prop_assert!(!key.is_empty());
                prop_assert!(key.split('.').all(valid_attr_segment));
            }
        }
    }
}
