//! Local transport lifecycle, independent of GTK/Tauri. Only sealed frames reach the handler.
use std::{
    io::Read,
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
    },
    time::Duration,
};
use tinkerbell_core::wifi::{Frame, MAX_FRAME, SERVICE};

pub struct Host {
    stop: Arc<AtomicBool>,
    server: Arc<tiny_http::Server>,
    mdns: Option<mdns_sd::ServiceDaemon>,
    pub port: u16,
    pub addresses: Vec<String>,
}
impl Drop for Host {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::SeqCst);
        self.server.unblock();
        if let Some(mdns) = &self.mdns {
            let _ = mdns.shutdown();
        }
    }
}
impl Host {
    pub fn start(
        device: &str,
        name: &str,
        active: impl Fn() -> bool + Send + 'static,
        handle: impl Fn(&Frame) -> Result<Frame, String> + Send + 'static,
    ) -> Result<Self, String> {
        let server = Arc::new(
            tiny_http::Server::http("0.0.0.0:0")
                .map_err(|_| "Wi-Fi could not listen. Use QR.".to_string())?,
        );
        let port = server
            .server_addr()
            .to_ip()
            .ok_or("No local listener.")?
            .port();
        let addresses = if_addrs::get_if_addrs()
            .unwrap_or_default()
            .iter()
            .filter_map(|i| match i.ip() {
                std::net::IpAddr::V4(ip) if ip.is_private() && !ip.is_loopback() => {
                    Some(format!("http://{ip}:{port}"))
                }
                _ => None,
            })
            .collect::<Vec<_>>();
        let mdns = mdns_sd::ServiceDaemon::new().ok();
        let short = &device[..device.len().min(12)];
        let info = mdns_sd::ServiceInfo::new(
            SERVICE,
            &format!("TinkerBell-{short}"),
            &format!("tinkerbell-{short}.local."),
            "",
            port,
            [("device", device), ("name", name)].as_slice(),
        )
        .map_err(|e| e.to_string())?
        .enable_addr_auto();
        let mdns = mdns.and_then(|m| {
            if m.register(info).is_ok() {
                Some(m)
            } else {
                let _ = m.shutdown();
                None
            }
        });
        let stop = Arc::new(AtomicBool::new(false));
        let flag = stop.clone();
        let srv = server.clone();
        std::thread::spawn(move || {
            while !flag.load(Ordering::SeqCst) && active() {
                let Ok(Some(mut req)) = srv.recv_timeout(Duration::from_millis(250)) else {
                    continue;
                };
                // No CORS, cookies, plaintext task endpoints or redirects. Only native local clients.
                if req.method() != &tiny_http::Method::Post
                    || req.url() != "/wifi"
                    || req.body_length().is_none_or(|n| n > MAX_FRAME)
                {
                    let _ = req.respond(tiny_http::Response::empty(400));
                    continue;
                }
                let mut raw = Vec::new();
                if req
                    .as_reader()
                    .take(MAX_FRAME as u64 + 1)
                    .read_to_end(&mut raw)
                    .is_err()
                    || raw.len() > MAX_FRAME
                {
                    let _ = req.respond(tiny_http::Response::empty(400));
                    continue;
                }
                if flag.load(Ordering::SeqCst) || !active() {
                    let _ = req.respond(tiny_http::Response::empty(403));
                    break;
                }
                let result = serde_json::from_slice::<Frame>(&raw)
                    .map_err(|e| e.to_string())
                    .and_then(|f| handle(&f))
                    .and_then(|f| serde_json::to_string(&f).map_err(|e| e.to_string()));
                match result {
                    Ok(body) => {
                        let response = tiny_http::Response::from_string(body).with_header(
                            tiny_http::Header::from_bytes("Content-Type", "application/json")
                                .expect("static header"),
                        );
                        let _ = req.respond(response);
                    }
                    Err(_) => {
                        let _ = req.respond(tiny_http::Response::empty(403));
                    }
                }
            }
            flag.store(true, Ordering::SeqCst);
        });
        Ok(Self {
            stop,
            server,
            mdns,
            port,
            addresses,
        })
    }
}
