//! Portable launch paths, independent of GTK so they can be checked without a desktop.
use std::io;
use std::path::{Path, PathBuf};

fn launch_path(exe: PathBuf, image: Option<&Path>) -> io::Result<PathBuf> {
    match image {
        Some(path) if path.is_absolute() && path.file_name().is_some() => Ok(path.to_path_buf()),
        Some(_) => Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "APPIMAGE must name an absolute file path; refusing temporary storage",
        )),
        None => Ok(exe),
    }
}

/// The AppImage launcher mounts the executable in a temporary, read-only directory.
/// Its APPIMAGE value points to the durable file instead. Never fall back on error.
pub fn executable() -> io::Result<PathBuf> {
    #[cfg(target_os = "linux")]
    let image = std::env::var_os("APPIMAGE").map(PathBuf::from);
    #[cfg(not(target_os = "linux"))]
    let image: Option<PathBuf> = None;
    launch_path(std::env::current_exe()?, image.as_deref())
}

/// Resolve an installed macOS bundle before any user data is written.
/// Translocated downloads are temporary; the startup write probe rejects read-only roots.
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
pub fn mac_data_root(exe: &Path) -> io::Result<PathBuf> {
    if exe
        .components()
        .any(|c| c.as_os_str() == "AppTranslocation")
    {
        return Err(io::Error::other(
            "Move TinkerBell.app into a writable folder (for example Applications), eject the disk image, then open the moved app. Data must stay beside the app.",
        ));
    }
    let binary_dir = exe
        .parent()
        .ok_or_else(|| io::Error::other("Missing executable folder"))?;
    if binary_dir.file_name().is_some_and(|s| s == "MacOS") {
        if let Some(contents) = binary_dir
            .parent()
            .filter(|p| p.file_name().is_some_and(|s| s == "Contents"))
        {
            if let Some(bundle) = contents
                .parent()
                .filter(|p| p.extension().is_some_and(|s| s == "app"))
            {
                return Ok(bundle
                    .parent()
                    .ok_or_else(|| io::Error::other("Missing app folder"))?
                    .join("TinkerBell Data"));
            }
        }
    }
    // Unbundled development executable.
    Ok(binary_dir.to_path_buf())
}

pub fn data_root() -> io::Result<PathBuf> {
    let exe = executable()?;
    #[cfg(target_os = "macos")]
    return mac_data_root(&exe);
    #[cfg(not(target_os = "macos"))]
    Ok(exe
        .parent()
        .ok_or_else(|| io::Error::other("Missing executable folder"))?
        .to_path_buf())
}

pub fn display_hotkey(hotkey: &str) -> String {
    hotkey.replace(
        "Super",
        if cfg!(target_os = "macos") {
            "Cmd"
        } else {
            "Win"
        },
    )
}

pub fn wants_spark(args: &[String]) -> bool {
    args.iter().skip(1).any(|arg| arg == "--spark")
}

/// Give the single-instance plugin a stable argv[0]. Separate AppImage launches
/// get different mount paths, which otherwise look like two different copies.
#[cfg(target_os = "linux")]
pub fn normalize_appimage_launch() -> io::Result<()> {
    use std::os::unix::process::CommandExt;
    let Some(image) = std::env::var_os("APPIMAGE") else {
        return Ok(());
    };
    let image = launch_path(std::env::current_exe()?, Some(Path::new(&image)))?;
    if std::env::args_os().next().as_deref() != Some(image.as_os_str()) {
        let error = std::process::Command::new(std::env::current_exe()?)
            .arg0(image)
            .args(std::env::args_os().skip(1))
            .exec();
        return Err(error);
    }
    Ok(())
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;

    #[test]
    #[cfg(target_os = "linux")]
    fn appimage_reexec_probe() {
        if std::env::var_os("TB_PL1_REEXEC_PROBE").is_none() {
            return;
        }
        normalize_appimage_launch().unwrap();
        let image = std::env::var_os("APPIMAGE").unwrap();
        assert_eq!(std::env::args_os().next().unwrap(), image);
        assert_eq!(executable().unwrap(), PathBuf::from(image));
    }

    #[test]
    #[cfg(target_os = "linux")]
    fn appimage_reexec_preserves_arguments_and_stable_identity() {
        let output = std::process::Command::new(std::env::current_exe().unwrap())
            .args(["--exact", "tests::appimage_reexec_probe", "--nocapture"])
            .env("APPIMAGE", "/portable/My Tasks/TinkerBell.AppImage")
            .env("TB_PL1_REEXEC_PROBE", "1")
            .output()
            .unwrap();
        assert!(
            output.status.success(),
            "{}",
            String::from_utf8_lossy(&output.stderr)
        );
        assert!(String::from_utf8_lossy(&output.stdout).contains("1 passed"));
    }

    #[test]
    fn mac_bundle_data_is_outside_the_app_and_independent_of_cwd() {
        for base in [
            "/Applications",
            "/Users/demo/My Apps",
            "/Volumes/External/My Apps",
        ] {
            let exe = PathBuf::from(base).join("TinkerBell.app/Contents/MacOS/tinkerbell");
            assert_eq!(
                mac_data_root(&exe).unwrap(),
                PathBuf::from(base).join("TinkerBell Data")
            );
        }
        assert_eq!(
            mac_data_root(Path::new("/build/release/tinkerbell")).unwrap(),
            Path::new("/build/release")
        );
    }

    #[test]
    fn translocation_never_creates_a_temporary_database() {
        assert!(mac_data_root(Path::new("/private/var/folders/abc/AppTranslocation/UUID/d/TinkerBell.app/Contents/MacOS/tinkerbell")).is_err());
        assert_eq!(
            mac_data_root(Path::new("/Apps/Other.app/nested/tinkerbell")).unwrap(),
            Path::new("/Apps/Other.app/nested")
        );
    }

    #[test]
    fn image_data_survives_mount_and_working_directory_changes() {
        for mounted in [
            "/tmp/.mount_one/usr/bin/tinkerbell",
            "/tmp/.mount_two/usr/bin/tinkerbell",
        ] {
            let path = launch_path(
                mounted.into(),
                Some(Path::new("/portable/My Tasks/TinkerBell.AppImage")),
            )
            .unwrap();
            assert_eq!(path.parent().unwrap(), Path::new("/portable/My Tasks"));
        }
    }

    #[test]
    fn plain_binary_uses_its_own_folder() {
        let path = launch_path("/portable/tinkerbell".into(), None).unwrap();
        assert_eq!(path.parent().unwrap(), Path::new("/portable"));
    }

    #[test]
    fn bad_image_never_falls_back_to_the_mount() {
        for invalid in ["", "relative.AppImage", "/"] {
            assert!(launch_path("/tmp/mount/tinkerbell".into(), Some(Path::new(invalid))).is_err());
        }
    }

    #[test]
    fn spark_flag_is_exact_and_is_not_the_executable_name() {
        let args = |items: &[&str]| items.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        assert!(wants_spark(&args(&[
            "/portable/My Tasks/TinkerBell.AppImage",
            "--spark"
        ])));
        assert!(!wants_spark(&args(&["--spark"])));
        assert!(!wants_spark(&args(&["tinkerbell", "--spark-other"])));
        assert!(!wants_spark(&args(&["tinkerbell"])));
    }
}
