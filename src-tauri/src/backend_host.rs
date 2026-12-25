//! Which hostname the desktop window uses to reach the bundled backend.
//!
//! macOS 26 resolves every `*.localhost` name, but older versions only do so
//! when `/etc/hosts` lists it, and WKWebView then shows a blank window (#292).
//! Those Macs use plain `localhost` instead. Other platforms always keep the
//! default: their webviews resolve `*.localhost` without the system resolver.
//!
//! The webview stores progress per origin, so the first choice is remembered:
//! a macOS upgrade that starts resolving the default name must not switch the
//! origin and hide the user's data.

#[cfg(target_os = "macos")]
use std::{fs, sync::mpsc, thread, time::Duration};
use std::{
    net::{IpAddr, Ipv4Addr},
    path::Path,
};

pub const DEFAULT_HOST: &str = "cojudge.localhost";
pub const FALLBACK_HOST: &str = "localhost";

/// How long to wait for the system resolver before treating the name as
/// unresolvable (it may ask a slow or unreachable DNS server).
#[cfg(target_os = "macos")]
const RESOLVE_TIMEOUT: Duration = Duration::from_secs(3);

/// The backend listens on 127.0.0.1 only, and the window URL carries its
/// token, so every address must be loopback.
fn reaches_backend(addresses: &[IpAddr]) -> bool {
    addresses.contains(&IpAddr::V4(Ipv4Addr::LOCALHOST))
        && addresses.iter().all(IpAddr::is_loopback)
}

/// Returns the host for this run, and whether to remember it.
fn choose(saved: Option<&str>, default_resolves: impl FnOnce() -> bool) -> (&'static str, bool) {
    if saved == Some(FALLBACK_HOST) {
        return (FALLBACK_HOST, false);
    }
    let host = if default_resolves() {
        DEFAULT_HOST
    } else {
        FALLBACK_HOST
    };
    // With the default already saved, a failed lookup only affects this run:
    // the data lives under the default name and returns once it resolves.
    (host, saved != Some(DEFAULT_HOST))
}

#[cfg(target_os = "macos")]
fn default_resolves(port: u16) -> bool {
    use std::net::ToSocketAddrs;

    let (sender, receiver) = mpsc::channel();
    thread::spawn(move || {
        let addresses = (DEFAULT_HOST, port)
            .to_socket_addrs()
            .map(|addresses| addresses.map(|address| address.ip()).collect::<Vec<_>>())
            .unwrap_or_default();
        let _ = sender.send(reaches_backend(&addresses));
    });
    receiver.recv_timeout(RESOLVE_TIMEOUT).unwrap_or(false)
}

#[cfg(target_os = "macos")]
pub fn select(config_dir: Option<&Path>, port: u16) -> &'static str {
    let path = config_dir.map(|directory| directory.join("backend-host"));
    let saved = path.as_ref().and_then(|path| fs::read_to_string(path).ok());
    let (host, remember) = choose(saved.as_deref().map(str::trim), || default_resolves(port));
    if remember {
        if let Some(path) = path {
            let written = path
                .parent()
                .map_or(Ok(()), fs::create_dir_all)
                .and_then(|()| fs::write(&path, host));
            if let Err(error) = written {
                eprintln!("failed to remember the backend host: {error}");
            }
        }
    }
    host
}

#[cfg(not(target_os = "macos"))]
pub fn select(_config_dir: Option<&Path>, _port: u16) -> &'static str {
    DEFAULT_HOST
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn first_run_picks_a_working_host_and_remembers_it() {
        assert_eq!(choose(None, || true), (DEFAULT_HOST, true));
        assert_eq!(choose(None, || false), (FALLBACK_HOST, true));
        assert_eq!(choose(Some("garbage"), || true), (DEFAULT_HOST, true));
    }

    #[test]
    fn saved_host_keeps_the_origin_stable() {
        // Upgrading to a macOS that resolves the default must not switch.
        assert_eq!(
            choose(Some(FALLBACK_HOST), || panic!("no lookup needed")),
            (FALLBACK_HOST, false)
        );
        assert_eq!(choose(Some(DEFAULT_HOST), || true), (DEFAULT_HOST, false));
        // Still opens when the default stops resolving, but only for this run.
        assert_eq!(choose(Some(DEFAULT_HOST), || false), (FALLBACK_HOST, false));
    }

    #[test]
    fn only_loopback_answers_are_trusted() {
        let ips = |list: &[&str]| {
            list.iter()
                .map(|ip| ip.parse().unwrap())
                .collect::<Vec<_>>()
        };
        assert!(reaches_backend(&ips(&["127.0.0.1"])));
        assert!(reaches_backend(&ips(&["::1", "127.0.0.1"])));
        assert!(!reaches_backend(&[]));
        assert!(!reaches_backend(&ips(&["::1"])));
        assert!(!reaches_backend(&ips(&["127.0.0.1", "203.0.113.7"])));
    }
}
