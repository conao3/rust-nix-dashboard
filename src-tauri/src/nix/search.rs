use std::process::Command;

pub fn nix_search_sync(query: &str, system: &str) -> Result<String, String> {
    let output = Command::new("nix")
        .args(["search", "nixpkgs", query, "--json", "--system", system])
        .output()
        .map_err(|e| format!("Failed to execute nix search: {}", e))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!("nix search failed: {}", stderr));
    }

    String::from_utf8(output.stdout).map_err(|e| format!("Failed to parse output: {}", e))
}

fn package_attr_path(package_key: &str) -> Result<&str, String> {
    if package_key.starts_with("legacyPackages.") {
        package_key
            .splitn(3, '.')
            .nth(2)
            .ok_or_else(|| format!("Invalid package key format: {}", package_key))
    } else {
        Ok(package_key)
    }
}

pub fn nix_package_detail_sync(package_key: &str) -> Result<String, String> {
    let attr_path = package_attr_path(package_key)?;

    let flake_ref = format!("nixpkgs#{}.meta", attr_path);

    let output = Command::new("nix")
        .args(["eval", &flake_ref, "--json"])
        .output()
        .map_err(|e| format!("Failed to execute nix eval: {}", e))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!("nix eval failed: {}", stderr));
    }

    String::from_utf8(output.stdout).map_err(|e| format!("Failed to parse output: {}", e))
}

pub fn nix_package_dependencies_sync(package_key: &str) -> Result<String, String> {
    let attr_path = package_attr_path(package_key)?;

    let flake_ref = format!("nixpkgs#{}", attr_path);

    let output = Command::new("nix")
        .args(["derivation", "show", &flake_ref])
        .output()
        .map_err(|e| format!("Failed to execute nix derivation show: {}", e))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!("nix derivation show failed: {}", stderr));
    }

    String::from_utf8(output.stdout).map_err(|e| format!("Failed to parse output: {}", e))
}

#[cfg(test)]
mod tests {
    use super::package_attr_path;

    #[test]
    fn top_level_package() {
        assert_eq!(
            package_attr_path("legacyPackages.x86_64-linux.hello"),
            Ok("hello")
        );
    }

    #[test]
    fn nested_package() {
        assert_eq!(
            package_attr_path("legacyPackages.x86_64-linux.haskellPackages.mello"),
            Ok("haskellPackages.mello")
        );
        assert_eq!(
            package_attr_path(
                "legacyPackages.x86_64-linux.androidenv.androidPkgs.all.addons.v10.google_apis"
            ),
            Ok("androidenv.androidPkgs.all.addons.v10.google_apis")
        );
    }

    #[test]
    fn attr_path_without_prefix() {
        assert_eq!(package_attr_path("hello"), Ok("hello"));
        assert_eq!(
            package_attr_path("haskellPackages.mello"),
            Ok("haskellPackages.mello")
        );
    }

    #[test]
    fn key_without_package() {
        assert!(package_attr_path("legacyPackages.x86_64-linux").is_err());
    }
}
