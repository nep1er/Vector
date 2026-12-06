fn main() {
    println!("cargo:rerun-if-env-changed=VECTOR_DESKTOP_API_ORIGIN");
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&[
            "restore_session",
            "store_session",
            "clear_session",
            "read_snapshot",
            "write_snapshot",
            "purge_snapshots",
            "read_preferences",
            "write_preference",
            "save_download",
        ]),
    ))
    .expect("failed to configure Vector's Tauri commands");
}
