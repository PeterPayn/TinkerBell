// Capture shortcuts can arrive before the WebView returns to the foreground.
// Coalesce repeated taps and leave the field's draft and selection untouched.
export function captureFocus(field, keyboard, doc = document, frame = requestAnimationFrame) {
  let pending = false;
  const ready = () => {
    if (doc.hidden) return;
    doc.removeEventListener("visibilitychange", ready);
    frame(() => {
      if (doc.hidden) { doc.addEventListener("visibilitychange", ready); return; }
      pending = false;
      if (field.disabled || field.closest("[inert]")) return;
      field.focus({ preventScroll: true });
      if (doc.activeElement === field) {
        // Android does not always raise its IME for programmatic WebView focus.
        // iOS/browser focus works without the Android-only Keyboard.show method.
        Promise.resolve().then(() => {
          if (!doc.hidden && doc.activeElement === field) return keyboard?.show();
        }).catch(() => {});
      }
    });
  };
  return () => {
    if (pending) return;
    pending = true;
    if (doc.hidden) doc.addEventListener("visibilitychange", ready);
    else ready();
  };
}
