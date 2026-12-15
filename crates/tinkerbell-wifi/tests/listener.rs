use std::{
    io::{Read, Write},
    net::TcpStream,
    sync::{
        Arc,
        atomic::{AtomicUsize, Ordering},
    },
    time::Duration,
};
use tinkerbell_core::wifi;
use tinkerbell_wifi::Host;
fn request(port: u16, method: &str, path: &str, body: &str) -> String {
    let mut s = TcpStream::connect(("127.0.0.1", port)).unwrap();
    s.set_read_timeout(Some(Duration::from_secs(3))).unwrap();
    write!(s,"{method} {path} HTTP/1.1\r\nHost: localhost\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",body.len()).unwrap();
    let mut out = String::new();
    s.read_to_string(&mut out).unwrap();
    out
}
#[test]
fn endpoint_rejects_plaintext_bad_methods_and_unknown_paths_and_closes_on_drop() {
    let calls = Arc::new(AtomicUsize::new(0));
    let count = calls.clone();
    let host = Host::start(
        "host-test",
        "Test PC",
        || true,
        move |f| {
            count.fetch_add(1, Ordering::SeqCst);
            Ok(f.clone())
        },
    )
    .unwrap();
    let port = host.port;
    assert!(request(port, "GET", "/wifi", "").starts_with("HTTP/1.1 400"));
    assert!(request(port, "POST", "/other", "{}").starts_with("HTTP/1.1 400"));
    assert!(request(port, "POST", "/wifi", "{\"text\":\"secret\"}").starts_with("HTTP/1.1 403"));
    assert_eq!(calls.load(Ordering::SeqCst), 0);
    let frame = wifi::seal(
        &"ab".repeat(32),
        "phone-test",
        "host-test",
        1,
        &serde_json::json!({"op":"ping"}),
    )
    .unwrap();
    let out = request(
        port,
        "POST",
        "/wifi",
        &serde_json::to_string(&frame).unwrap(),
    );
    assert!(out.starts_with("HTTP/1.1 200"));
    assert!(!out.contains("Access-Control-Allow-Origin"));
    assert_eq!(calls.load(Ordering::SeqCst), 1);
    drop(host);
    // Dropping wakes the receive loop; avoid a timing assertion about OS close scheduling.
    for _ in 0..50 {
        if TcpStream::connect_timeout(&([127, 0, 0, 1], port).into(), Duration::from_millis(20))
            .is_err()
        {
            return;
        }
        std::thread::sleep(Duration::from_millis(10));
    }
    panic!("listener still open after shutdown");
}
