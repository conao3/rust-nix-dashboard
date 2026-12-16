use nix::sys::statvfs::statvfs;
use serde::Serialize;
use std::collections::BTreeMap;
use std::{fs, path::Path, process::Command};

use super::process;

pub fn nix_store_gc_sync(dry_run: bool) -> Result<String, String> {
    let operation = "nix store gc";
    let mut command = Command::new("nix");
    command.args(["store", "gc"]);
    if dry_run {
        command.arg("--dry-run");
    }
    process::combined_output(process::run(&mut command, operation)?, operation)
}

pub fn nix_store_optimise_sync() -> Result<String, String> {
    let operation = "nix store optimise";
    let output = process::run(Command::new("nix").args(["store", "optimise"]), operation)?;
    process::combined_output(output, operation)
}

pub fn nix_store_info_sync() -> Result<String, String> {
    let operation = "du";
    let output = process::run(Command::new("du").args(["-sh", "/nix/store"]), operation)?;
    process::stdout_text(output, operation)
}

fn filesystem_used_bytes(blocks: u64, free_blocks: u64, fragment_size: u64) -> Result<u64, String> {
    blocks
        .checked_sub(free_blocks)
        .and_then(|used_blocks| used_blocks.checked_mul(fragment_size))
        .ok_or_else(|| "The store filesystem reported invalid block counts.".to_owned())
}

pub fn nix_store_stats_sync() -> Result<String, String> {
    let store_path = Path::new("/nix/store");
    let stat = statvfs(store_path).map_err(|e| format!("Failed to get filesystem stats: {e}"))?;
    let used_bytes = filesystem_used_bytes(
        stat.blocks(),
        stat.blocks_free(),
        stat.fragment_size() as u64,
    )?;

    let entries = fs::read_dir(store_path)
        .and_then(|mut entries| entries.try_fold(0usize, |count, entry| entry.map(|_| count + 1)))
        .map_err(|e| format!("Failed to read /nix/store: {e}"))?;

    Ok(serde_json::json!({
        "usedBytes": used_bytes,
        "storePathCount": entries,
    })
    .to_string())
}

const STORE_HASH: &[u8] = b"0123456789abcdfghijklmnpqrsvwxyz";

fn valid_store_path(path: &str) -> bool {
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

fn root_category(root: &str) -> &'static str {
    let root_path = Path::new(root);
    if root_path.starts_with("/nix/var/nix/profiles") {
        "System profiles"
    } else if root_path.starts_with("/nix/var/nix/gcroots") {
        "GC roots"
    } else if root_path.starts_with("/proc") {
        "Running processes"
    } else if root.starts_with("{temp:") {
        "Temporary roots"
    } else if root_path.starts_with("/run") {
        "Runtime state"
    } else if root_path.starts_with("/home") || root_path.starts_with("/Users") {
        if root.contains("/home-manager/") || root.contains("/home-manager-") {
            "Home Manager"
        } else if root.contains("/.local/state/nix/profiles/") {
            "User profiles"
        } else if root.contains("/.cache/") {
            "Cache directories"
        } else if root.contains("/dev/") {
            "Development directories"
        } else {
            "Home directory"
        }
    } else {
        "Other"
    }
}

#[derive(Debug, Default, Serialize)]
struct RootsCategory<'a> {
    count: usize,
    items: Vec<&'a str>,
}

#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
struct RootsSummary<'a> {
    total: usize,
    categories: BTreeMap<&'static str, RootsCategory<'a>>,
    #[serde(skip_serializing_if = "is_zero")]
    ignored_lines: usize,
}

fn is_zero(value: &usize) -> bool {
    *value == 0
}

fn parse_gc_roots(stdout: &str) -> RootsSummary<'_> {
    let mut summary = RootsSummary::default();
    for line in stdout.lines().filter(|line| !line.trim().is_empty()) {
        // A user-controlled root filename can contain the arrow delimiter.
        let entry = line.rsplit_once(" -> ");
        let Some((root, _)) =
            entry.filter(|(root, path)| !root.trim().is_empty() && valid_store_path(path))
        else {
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

pub fn nix_store_gc_roots_sync() -> Result<String, String> {
    let operation = "nix-store --gc --print-roots";
    let output = process::run(
        Command::new("nix-store").args(["--gc", "--print-roots"]),
        operation,
    )?;
    let stdout = process::stdout_text(output, operation)?;
    serde_json::to_string(&parse_gc_roots(&stdout))
        .map_err(|error| format!("Could not encode GC roots: {error}"))
}

#[cfg(test)]
mod tests {
    use super::*;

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
             /home/sample/not-a-store-target -> /tmp/hello\n"
        );
        let summary = parse_gc_roots(&output);
        assert_eq!(summary.total, 4);
        assert_eq!(summary.ignored_lines, 2);
        assert_eq!(summary.categories["Other"].count, 1);
        assert_eq!(summary.categories["Temporary roots"].count, 1);
        assert_eq!(summary.categories["Home Manager"].count, 1);
        assert_eq!(
            summary.categories["Development directories"].items,
            [format!("/home/sample/dev/build -> output -> {path}")]
        );
        let serialized = serde_json::to_value(summary).unwrap();
        assert_eq!(serialized["ignoredLines"], 2);
        assert_eq!(serialized["categories"]["Other"]["count"], 1);
        assert_eq!(
            serde_json::to_value(parse_gc_roots("")).unwrap(),
            serde_json::json!({ "total": 0, "categories": {} })
        );
    }

    #[test]
    fn used_bytes_validates_filesystem_counters() {
        assert_eq!(filesystem_used_bytes(24, 8, 4096), Ok(65536));
        assert!(filesystem_used_bytes(8, 24, 4096).is_err());
        assert!(filesystem_used_bytes(u64::MAX, 0, 4096).is_err());
    }
}
