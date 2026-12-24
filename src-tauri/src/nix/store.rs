use nix::sys::statvfs::statvfs;
use serde::Serialize;
use std::collections::BTreeMap;
use std::path::{Component, Path};
use std::{fs, process::Command, time::Duration};

use super::process::{self, Limits, NixError};

const READ_LIMITS: Limits = Limits::data(Duration::from_secs(10 * 60));
const PREVIEW_LIMITS: Limits = Limits::log(Duration::from_secs(30 * 60));
// Large stores legitimately need hours, and stopping early only wastes the scan.
const MAINTENANCE_LIMITS: Limits = Limits::log(Duration::from_secs(12 * 60 * 60));

pub async fn nix_store_gc(dry_run: bool) -> Result<String, NixError> {
    let operation = "nix store gc";
    let mut command = Command::new("nix");
    command.args(["store", "gc"]);
    let limits = if dry_run {
        command.arg("--dry-run");
        PREVIEW_LIMITS
    } else {
        MAINTENANCE_LIMITS
    };
    let output = process::run(command, operation, limits).await?;
    Ok(process::combined_output(output, operation)?)
}

pub async fn nix_store_optimise() -> Result<String, NixError> {
    let operation = "nix store optimise";
    let mut command = Command::new("nix");
    command.args(["store", "optimise"]);
    let output = process::run(command, operation, MAINTENANCE_LIMITS).await?;
    Ok(process::combined_output(output, operation)?)
}

pub async fn nix_store_info() -> Result<String, NixError> {
    let operation = "du";
    let mut command = Command::new("du");
    command.args(["-sh", "/nix/store"]);
    let output = process::run(command, operation, READ_LIMITS).await?;
    Ok(process::stdout_text(output, operation)?)
}

fn filesystem_used_bytes(blocks: u64, free_blocks: u64, fragment_size: u64) -> Result<u64, String> {
    blocks
        .checked_sub(free_blocks)
        .and_then(|used_blocks| used_blocks.checked_mul(fragment_size))
        .ok_or_else(|| "The store filesystem reported invalid block counts.".to_owned())
}

fn nix_store_stats_sync() -> Result<String, NixError> {
    let store_path = Path::new("/nix/store");
    let stat = statvfs(store_path)
        .map_err(|e| NixError::Command(format!("Failed to get filesystem stats: {e}")))?;
    let used_bytes = filesystem_used_bytes(
        stat.blocks(),
        stat.blocks_free(),
        stat.fragment_size() as u64,
    )?;

    let entries = fs::read_dir(store_path)
        .and_then(|mut entries| entries.try_fold(0usize, |count, entry| entry.map(|_| count + 1)))
        .map_err(|e| NixError::Command(format!("Failed to read /nix/store: {e}")))?;

    Ok(serde_json::json!({
        "usedBytes": used_bytes,
        "storePathCount": entries,
    })
    .to_string())
}

pub async fn nix_store_stats() -> Result<String, NixError> {
    process::run_blocking(nix_store_stats_sync).await
}

const STORE_HASH: &[u8] = b"0123456789abcdfghijklmnpqrsvwxyz";

pub(crate) fn valid_store_path(path: &str) -> bool {
    let Some((hash, name)) = path
        .strip_prefix("/nix/store/")
        .and_then(|entry| entry.split_once('-'))
    else {
        return false;
    };
    hash.len() == 32
        && hash.bytes().all(|byte| STORE_HASH.contains(&byte))
        && !name.is_empty()
        && name.len() <= 211
        && !matches!(name, "." | "..")
        && name.bytes().all(|byte| {
            byte.is_ascii_alphanumeric() || matches!(byte, b'+' | b'-' | b'.' | b'_' | b'?' | b'=')
        })
}

fn home_relative_path(root_path: &Path) -> Option<&Path> {
    if let Ok(rel) = root_path.strip_prefix("/root") {
        return Some(rel);
    }
    for prefix in ["/home", "/Users"] {
        if let Ok(after) = root_path.strip_prefix(prefix) {
            let mut components = after.components();
            if matches!(components.next(), Some(Component::Normal(_))) {
                return Some(components.as_path());
            }
        }
    }
    None
}

fn classify_home_path(rel: &Path) -> &'static str {
    let parts: Vec<&str> = rel
        .components()
        .filter_map(|component| match component {
            Component::Normal(value) => value.to_str(),
            _ => None,
        })
        .collect();
    let dir_parts = &parts[..parts.len().saturating_sub(1)];

    if parts
        .iter()
        .any(|part| *part == "home-manager" || part.starts_with("home-manager-"))
    {
        "Home Manager"
    } else if rel
        .strip_prefix(".local/state/nix/profiles")
        .is_ok_and(|rest| rest.components().next().is_some())
    {
        "User profiles"
    } else if dir_parts.contains(&".cache") {
        "Cache directories"
    } else if dir_parts.contains(&"dev") {
        "Development directories"
    } else {
        "Home directory"
    }
}

pub(crate) fn root_category(root: &str) -> &'static str {
    let root_path = Path::new(root);
    if root_path.starts_with("/nix/var/nix/profiles") {
        "System profiles"
    } else if root_path.starts_with("/nix/var/nix/gcroots") {
        "GC roots"
    } else if root_path.starts_with("/proc") {
        "Running processes"
    } else if root.starts_with("{temp:") {
        "Temporary roots"
    } else if root_path.starts_with("/run")
        || root_path.starts_with("/var/run")
        || root_path.starts_with("/private/var/run")
    {
        "Runtime state"
    } else if let Some(rel) = home_relative_path(root_path) {
        classify_home_path(rel)
    } else {
        "Other"
    }
}

#[derive(Debug, Default, Serialize)]
pub(crate) struct RootsCategory<'a> {
    pub(crate) count: usize,
    pub(crate) items: Vec<&'a str>,
}

#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct RootsSummary<'a> {
    pub(crate) total: usize,
    pub(crate) categories: BTreeMap<&'static str, RootsCategory<'a>>,
    #[serde(skip_serializing_if = "is_zero")]
    pub(crate) ignored_lines: usize,
}

fn is_zero(value: &usize) -> bool {
    *value == 0
}

pub(crate) fn parse_gc_roots(stdout: &str) -> RootsSummary<'_> {
    let mut summary = RootsSummary::default();
    for line in stdout.lines().filter(|line| !line.trim().is_empty()) {
        // A user-controlled root filename can contain the arrow delimiter.
        let entry = line.rsplit_once(" -> ");
        let Some((root, _)) = entry.filter(|(root, path)| {
            !root.trim().is_empty() && !root.chars().any(char::is_control) && valid_store_path(path)
        }) else {
            summary.ignored_lines += 1;
            continue;
        };
        let category = summary.categories.entry(root_category(root)).or_default();
        category.items.push(line);
        category.count += 1;
        summary.total += 1;
    }
    summary
}

pub async fn nix_store_gc_roots() -> Result<String, NixError> {
    let operation = "nix-store --gc --print-roots";
    let mut command = Command::new("nix-store");
    command.args(["--gc", "--print-roots"]);
    let output = process::run(command, operation, READ_LIMITS).await?;
    let stdout = process::stdout_text(output, operation)?;
    serde_json::to_string(&parse_gc_roots(&stdout))
        .map_err(|error| NixError::Command(format!("Could not encode GC roots: {error}")))
}

#[cfg(test)]
mod tests {
    use super::*;
    use proptest::prelude::*;

    const HASH: &str = "0123456789abcdfghijklmnpqrsvwxyz";

    #[test]
    fn validates_canonical_store_paths_only() {
        assert!(valid_store_path(&format!(
            "/nix/store/{HASH}-hello-2.0.drv"
        )));
        for entry in [
            format!("/nix/store/{HASH}-"),
            format!("/nix/store/{HASH}-../../elsewhere"),
            format!("/nix/store/{HASH}-hello/bin/hello"),
            format!("/nix/store/{HASH}-name with spaces"),
            format!("/nix/store/{HASH}e-package"),
            format!("/nix/store/{HASH}-{}", "x".repeat(212)),
            format!("/elsewhere/{HASH}-hello"),
        ] {
            assert!(!valid_store_path(&entry), "{entry}");
        }
    }

    #[test]
    fn gc_roots_skip_blanks_and_report_unparsed_lines() {
        let path = format!("/nix/store/{HASH}-hello");
        let output = format!(
            "/home/sample/dev/build -> output -> {path}\r\n\r\nnot a record\n\
             {{temp:12}} -> {path}\n\
             /nix/var/nix/profiles-old/test -> {path}\n\
             /Users/sample/.local/state/nix/profiles/home-manager-1-link -> {path}\n\
             /home/sample/not-a-store-target -> /tmp/hello\n\
                -> {path}\n\
             /home/sample/bad\rroot -> {path}\n\
             /home/sample/bad\0root -> {path}\n"
        );
        let summary = parse_gc_roots(&output);
        assert_eq!(summary.total, 4);
        assert_eq!(summary.ignored_lines, 5);
        assert_eq!(summary.categories["Other"].count, 1);
        assert_eq!(summary.categories["Temporary roots"].count, 1);
        assert_eq!(summary.categories["Home Manager"].count, 1);
        assert_eq!(
            summary.categories["Development directories"].items,
            [format!("/home/sample/dev/build -> output -> {path}")]
        );
        let serialized = serde_json::to_value(summary).unwrap();
        assert_eq!(serialized["ignoredLines"], 5);
        assert_eq!(serialized["categories"]["Other"]["count"], 1);
        assert_eq!(
            serde_json::to_value(parse_gc_roots("")).unwrap(),
            serde_json::json!({ "total": 0, "categories": {} })
        );
    }

    #[test]
    fn classifies_home_prefixes_without_username_false_positives() {
        assert_eq!(root_category("/Users/dev/.config/app"), "Home directory");
        assert_eq!(root_category("/home/dev/.config/app"), "Home directory");
        assert_eq!(root_category("/home/dev/device/link"), "Home directory");
        assert_eq!(
            root_category("/Users/dev/dev/repo/.direnv/flake-profile"),
            "Development directories"
        );
        assert_eq!(
            root_category("/root/.local/state/nix/profiles/profile"),
            "User profiles"
        );
        assert_eq!(
            root_category("/root/.local/state/home-manager/gcroots/current-home"),
            "Home Manager"
        );
        assert_eq!(
            root_category("/root/.cache/nix/eval-cache"),
            "Cache directories"
        );
        assert_eq!(
            root_category("/root/dev/project/result"),
            "Development directories"
        );
        assert_eq!(root_category("/root/.config/app"), "Home directory");
        assert_eq!(
            root_category("/private/var/run/current-system"),
            "Runtime state"
        );
        assert_eq!(root_category("/var/run/service"), "Runtime state");
        assert_eq!(root_category("/home"), "Other");
    }

    #[test]
    fn used_bytes_validates_filesystem_counters() {
        assert_eq!(filesystem_used_bytes(24, 8, 4096), Ok(65536));
        assert!(filesystem_used_bytes(8, 24, 4096).is_err());
        assert!(filesystem_used_bytes(u64::MAX, 0, 4096).is_err());
    }

    fn valid_store_path_strategy() -> impl Strategy<Value = String> {
        let hash = "[0123456789abcdfghijklmnpqrsvwxyz]{32}";
        let name = "[a-zA-Z0-9][a-zA-Z0-9+_.-]{0,40}";
        (hash, name).prop_map(|(h, n)| format!("/nix/store/{h}-{n}"))
    }

    fn valid_root_with_optional_arrows_strategy() -> impl Strategy<Value = String> {
        prop::collection::vec("[a-zA-Z0-9_./:-]{1,16}", 1..5)
            .prop_map(|parts| format!("/home/example/{}", parts.join(" -> ")))
    }

    proptest! {
        #[test]
        fn gc_roots_counts_always_partition_non_empty_lines(raw in "(?s).{0,400}") {
            let non_empty_lines = raw.lines().filter(|line| !line.trim().is_empty()).count();
            let summary = parse_gc_roots(&raw);

            prop_assert_eq!(summary.total + summary.ignored_lines, non_empty_lines);

            let sum_counts: usize = summary.categories.values().map(|cat| cat.count).sum();
            let sum_items: usize = summary.categories.values().map(|cat| cat.items.len()).sum();
            prop_assert_eq!(sum_counts, summary.total);
            prop_assert_eq!(sum_items, summary.total);
        }

        #[test]
        fn gc_roots_roundtrips_valid_entries_with_embedded_arrows(
            entries in prop::collection::vec(
                (valid_root_with_optional_arrows_strategy(), valid_store_path_strategy()),
                1..12
            )
        ) {
            let lines: Vec<String> = entries
                .iter()
                .map(|(root, target)| format!("{root} -> {target}"))
                .collect();
            let joined = lines.join("\n");

            let summary = parse_gc_roots(&joined);
            prop_assert_eq!(summary.ignored_lines, 0);
            prop_assert_eq!(summary.total, entries.len());

            for ((root, target), expected_line) in entries.iter().zip(lines.iter()) {
                let category_name = root_category(root);
                let category = summary
                    .categories
                    .get(category_name)
                    .expect("expected category to exist");
                prop_assert!(category.items.contains(&expected_line.as_str()));
                let parsed = expected_line.rsplit_once(" -> ").unwrap();
                prop_assert_eq!(parsed.0, root.as_str());
                prop_assert_eq!(parsed.1, target.as_str());
            }
        }
    }
}
