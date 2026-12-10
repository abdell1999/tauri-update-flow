//! Install kind and release URL, with the same version rule as the TS side
//! (`isStrictSemver`): `X.Y.Z` or `X.Y.Z-pre`, leading zeros accepted.

/// `"self"` when the plugin can install updates on this OS (it is in
/// `self_update`); `"manual"` elsewhere, where the app only offers the release page.
pub(crate) fn install_kind(os: &str, self_update: &[String]) -> &'static str {
    if self_update.iter().any(|o| o == os) {
        "self"
    } else {
        "manual"
    }
}

fn is_strict_semver(version: &str) -> bool {
    let (core, pre) = match version.split_once('-') {
        Some((core, pre)) => (core, Some(pre)),
        None => (version, None),
    };
    let parts: Vec<&str> = core.split('.').collect();
    if parts.len() != 3 || parts.iter().any(|p| p.is_empty() || !p.bytes().all(|b| b.is_ascii_digit())) {
        return false;
    }
    pre.map_or(true, |pre| {
        pre.split('.').all(|p| !p.is_empty() && p.bytes().all(|b| b.is_ascii_alphanumeric()))
    })
}

/// The release page of `version` (every `{version}` in `template` replaced), or
/// None without a template (an empty one counts as none) or unless the version is strict semver. The URL goes
/// to the system opener, so nothing else may reach it.
pub(crate) fn release_url(template: Option<&str>, version: &str) -> Option<String> {
    let template = template.filter(|t| !t.is_empty())?;
    is_strict_semver(version).then(|| template.replace("{version}", version))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn list(items: &[&str]) -> Vec<String> {
        items.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn windows_and_linux_install_themselves() {
        let os = list(&["windows", "linux"]);
        assert_eq!(install_kind("windows", &os), "self");
        assert_eq!(install_kind("linux", &os), "self");
    }

    #[test]
    fn other_os_is_manual() {
        assert_eq!(install_kind("macos", &list(&["windows", "linux"])), "manual");
    }

    #[test]
    fn the_list_decides_which_os_installs_itself() {
        assert_eq!(install_kind("macos", &list(&["macos"])), "self");
        assert_eq!(install_kind("windows", &list(&["macos"])), "manual");
        assert_eq!(install_kind("linux", &[]), "manual");
    }

    const TEMPLATE: &str = "https://example.com/releases/tag/v{version}";

    #[test]
    fn release_url_for_plain_and_prerelease_versions() {
        assert_eq!(
            release_url(Some(TEMPLATE), "1.10.0").as_deref(),
            Some("https://example.com/releases/tag/v1.10.0")
        );
        assert!(release_url(Some(TEMPLATE), "2.0.0-rc.1").is_some());
    }

    #[test]
    fn release_url_without_template_is_none() {
        assert_eq!(release_url(None, "1.2.3"), None);
        // Like the TS side, where an empty template is falsy.
        assert_eq!(release_url(Some(""), "1.2.3"), None);
    }

    #[test]
    fn release_url_rejects_anything_else() {
        for bad in [
            "", "1.2", "1.2.3.4", "v1.2.3", "1.2.x", "1.2.3-", "1.2.3-a..b", "1.2.3 & calc",
            "1.2.3-rc/../x", "1.2.3?x=1", "1.2.3+build.5",
        ] {
            assert_eq!(release_url(Some(TEMPLATE), bad), None, "{bad:?}");
        }
    }

    #[test]
    fn release_url_accepts_leading_zeros_like_the_ts_side() {
        assert_eq!(
            release_url(Some(TEMPLATE), "01.2.3").as_deref(),
            Some("https://example.com/releases/tag/v01.2.3")
        );
    }

    #[test]
    fn release_url_replaces_every_placeholder() {
        assert_eq!(
            release_url(Some("https://x.dev/{version}/notes-{version}"), "1.2.3").as_deref(),
            Some("https://x.dev/1.2.3/notes-1.2.3")
        );
    }
}
