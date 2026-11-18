//! Remember the window that was in front before Spark took focus, and give
//! focus back to it later. Windows only; other platforms do nothing.

#[cfg(windows)]
mod imp {
    use std::sync::atomic::{AtomicIsize, Ordering};

    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::WindowsAndMessaging::{
        GetForegroundWindow, GetWindowThreadProcessId, IsWindow, SetForegroundWindow,
    };

    static PREVIOUS: AtomicIsize = AtomicIsize::new(0);

    /// Call right before Spark takes focus. Ignores our own windows, so a second
    /// hotkey press never overwrites the real previous window.
    pub fn remember() {
        // SAFETY: plain Win32 queries; the handle is only stored as a number.
        unsafe {
            let hwnd = GetForegroundWindow();
            if hwnd.0.is_null() {
                return;
            }
            let mut pid = 0u32;
            GetWindowThreadProcessId(hwnd, Some(&mut pid));
            if pid != std::process::id() {
                PREVIOUS.store(hwnd.0 as isize, Ordering::SeqCst);
            }
        }
    }

    /// Give focus back to the remembered window, if it still exists.
    pub fn restore() {
        let previous = PREVIOUS.swap(0, Ordering::SeqCst);
        if previous == 0 {
            return;
        }
        let hwnd = HWND(previous as *mut _);
        // SAFETY: IsWindow checks the handle is still valid before we use it.
        unsafe {
            if IsWindow(Some(hwnd)).as_bool() {
                let _ = SetForegroundWindow(hwnd);
            }
        }
    }
}

#[cfg(not(windows))]
mod imp {
    pub fn remember() {}
    pub fn restore() {}
}

pub use imp::{remember, restore};
