fn main() {
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos") {
        cc::Build::new().file("native/scroll_monitor.m").file("native/thumbnail.m").flag("-fobjc-arc").compile("scroll_monitor");
        println!("cargo:rustc-link-lib=framework=Cocoa");
        println!("cargo:rustc-link-lib=framework=ImageIO");
        println!("cargo:rerun-if-changed=native/thumbnail.m");
        println!("cargo:rerun-if-changed=native/scroll_monitor.m");
    }
    tauri_build::build();
}
