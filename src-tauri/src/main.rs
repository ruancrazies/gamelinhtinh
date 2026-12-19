// Hide the extra console window on Windows release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    // On dual-GPU Windows laptops, ask WebView2 (Chromium) to use the discrete GPU.
    // Skipped if the user already set their own WebView2 arguments.
    #[cfg(target_os = "windows")]
    if std::env::var_os("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS").is_none() {
        std::env::set_var(
            "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS",
            "--force_high_performance_gpu",
        );
    }

    tauri::Builder::default()
        .run(tauri::generate_context!())
        .expect("error while running Hub City");
}
