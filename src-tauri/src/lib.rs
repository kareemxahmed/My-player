use std::fs;
use std::path::PathBuf;
use minisign_verify::{PublicKey, Signature};
use sha2::{Digest, Sha256};

// Windows creation flag that prevents a console window from appearing when a
// helper process (reg.exe, curl.exe, powershell.exe, cmd.exe) is spawned.
#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x08000000;

// Build a Command with the Windows CREATE_NO_WINDOW flag applied, so helper
// processes run silently. On non-Windows platforms this is just Command::new.
fn new_command(program: &str) -> std::process::Command {
    let mut cmd = std::process::Command::new(program);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd
}

const PUBLIC_KEY: &str = "untrusted comment: minisign public key: FA8D39B39260C5CC\nRWTMxWCSszmN+gIeAd2KmnDJlkuczslM7VZqRz4deUzltPKuWoaIc9u+";

#[tauri::command]
fn list_videos_in_folder(folder: String) -> Vec<String> {
    let mut out = Vec::new();
    if let Ok(entries) = std::fs::read_dir(&folder) {
        for entry in entries.flatten() {
            let path = entry.path();
            if !path.is_file() { continue; }
            let ext = path.extension().and_then(|e| e.to_str()).unwrap_or("").to_lowercase();
            if matches!(ext.as_str(), "mp4" | "mkv" | "avi" | "webm" | "mov" | "m4v" | "ts" | "flv" | "wmv") {
                out.push(path.to_string_lossy().to_string());
            }
        }
    }
    out.sort();
    out
}

#[tauri::command]
fn close_app(window: tauri::Window) {
    let _ = window.close();
}

#[tauri::command]
fn get_opened_file() -> Option<String> {
    let args: Vec<String> = std::env::args().collect();
    args.into_iter()
        .skip(1)
        .find(|a| !a.starts_with('-') && !a.trim().is_empty())
}

#[cfg(windows)]
fn short_path(path: &str) -> Option<String> {
    use std::os::windows::ffi::{OsStrExt, OsStringExt};

    extern "system" {
        fn GetShortPathNameW(long_path: *const u16, short_path: *mut u16, buffer: u32) -> u32;
    }

    let wide: Vec<u16> = std::ffi::OsStr::new(path)
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();
    let mut buf = vec![0u16; 1024];
    let len = unsafe { GetShortPathNameW(wide.as_ptr(), buf.as_mut_ptr(), buf.len() as u32) };
    if len == 0 || len as usize >= buf.len() {
        return None;
    }
    buf.truncate(len as usize);
    Some(std::ffi::OsString::from_wide(&buf).to_string_lossy().to_string())
}

#[cfg(not(windows))]
fn short_path(_path: &str) -> Option<String> {
    None
}

// mpv reads UTF-8 paths itself, so a non-ASCII name is handed over unchanged.
// This used to copy the whole file into %TEMP%, which duplicated gigabytes,
// never cleaned up, and played a stale copy after the original changed.
#[tauri::command]
fn ensure_playable_path(path: String) -> Result<String, String> {
    if path.is_ascii() {
        return Ok(path);
    }
    if let Some(short) = short_path(&path) {
        if short.is_ascii() {
            return Ok(short);
        }
    }
    Ok(path)
}

fn app_data_dir() -> PathBuf {
    if let Ok(v) = std::env::var("APPDATA") {
        PathBuf::from(v).join("my-player")
    } else {
        std::env::temp_dir().join("myplayer")
    }
}

fn resume_file_path() -> PathBuf {
    app_data_dir().join("resume.json")
}

// Write through a temp file and rename, so a crash or power cut mid-write
// leaves the previous file intact instead of a truncated one.
fn write_atomic(path: &std::path::Path, contents: &str) -> std::io::Result<()> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let tmp = path.with_extension("tmp");
    fs::write(&tmp, contents)?;
    fs::rename(&tmp, path)
}

fn read_resume_map() -> serde_json::Value {
    let path = resume_file_path();
    if let Ok(data) = fs::read_to_string(&path) {
        serde_json::from_str(&data).unwrap_or_else(|_| serde_json::json!({}))
    } else {
        serde_json::json!({})
    }
}

fn write_resume_map(map: &serde_json::Value) {
    let _ = write_atomic(&resume_file_path(), &map.to_string());
}

#[tauri::command]
fn get_resume_position(path: String) -> Option<f64> {
    let map = read_resume_map();
    map.get(&path).and_then(|v| v.as_f64())
}

#[tauri::command]
fn set_resume_position(path: String, position: f64, duration: f64) {
    let mut map = read_resume_map();
    if !map.is_object() {
        map = serde_json::json!({});
    }
    let obj = map.as_object_mut().unwrap();
    if position < 30.0 || (duration > 0.0 && position / duration >= 0.95) {
        obj.remove(&path);
    } else {
        obj.insert(path, serde_json::json!(position.floor()));
    }
    write_resume_map(&map);
}

fn settings_file_path() -> PathBuf {
    app_data_dir().join("settings.json")
}

#[tauri::command]
fn get_settings() -> Option<String> {
    fs::read_to_string(settings_file_path()).ok()
}

#[tauri::command]
fn set_settings(json: String) -> Result<(), String> {
    write_atomic(&settings_file_path(), &json).map_err(|e| e.to_string())
}

fn playlist_file_path() -> PathBuf {
    app_data_dir().join("playlist.json")
}

#[tauri::command]
fn get_playlist() -> Option<String> {
    fs::read_to_string(playlist_file_path()).ok()
}

#[tauri::command]
fn set_playlist(json: String) -> Result<(), String> {
    write_atomic(&playlist_file_path(), &json).map_err(|e| e.to_string())
}

#[tauri::command]
fn get_install_dir() -> String {
    std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(|d| d.to_string_lossy().to_string()))
        .unwrap_or_default()
}

#[tauri::command]
fn get_staging_dir() -> String {
    std::env::temp_dir().join("myplayer").join("update-staging").to_string_lossy().to_string()
}

#[tauri::command]
fn download_update(url: String) -> Result<String, String> {
    let dir = std::env::temp_dir().join("myplayer");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let dest = dir.join("update.zip");
    let status = new_command("curl.exe")
        .args(["-L", "-s", "-o", dest.to_string_lossy().as_ref(), &url])
        .status()
        .map_err(|e| e.to_string())?;
    if !status.success() {
        return Err("download failed".to_string());
    }
    Ok(dest.to_string_lossy().to_string())
}

#[tauri::command]
fn fetch_verified_manifest(manifest_url: String, sig_url: String) -> Result<String, String> {
    let dir = std::env::temp_dir().join("myplayer");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let mpath = dir.join("latest.json");
    let spath = dir.join("latest.json.minisig");

    // download manifest
    let st = new_command("curl.exe")
        .args(["-L", "-s", "-o", mpath.to_string_lossy().as_ref(), &manifest_url])
        .status().map_err(|e| e.to_string())?;
    if !st.success() { return Err("manifest download failed".to_string()); }
    // download signature
    let st = new_command("curl.exe")
        .args(["-L", "-s", "-o", spath.to_string_lossy().as_ref(), &sig_url])
        .status().map_err(|e| e.to_string())?;
    if !st.success() { return Err("signature download failed".to_string()); }

    let manifest = fs::read_to_string(&mpath).map_err(|e| e.to_string())?;
    let signature = fs::read_to_string(&spath).map_err(|e| e.to_string())?;

    let pk = PublicKey::decode(PUBLIC_KEY).map_err(|e| e.to_string())?;
    let sig = Signature::decode(&signature).map_err(|e| e.to_string())?;
    pk.verify(manifest.as_bytes(), &sig, false).map_err(|e| e.to_string())?;

    Ok(manifest)
}

#[tauri::command]
fn sha256_file(path: String) -> Result<String, String> {
    use std::io::Read;
    let mut file = fs::File::open(&path).map_err(|e| e.to_string())?;
    let mut hasher = Sha256::new();
    let mut buf = [0u8; 65536];
    loop {
        let n = file.read(&mut buf).map_err(|e| e.to_string())?;
        if n == 0 { break; }
        hasher.update(&buf[..n]);
    }
    Ok(format!("{:x}", hasher.finalize()))
}

#[tauri::command]
fn extract_update(zip_path: String, dest: String) -> Result<(), String> {
    let dest_path = std::path::Path::new(&dest);
    if dest_path.exists() {
        let _ = fs::remove_dir_all(dest_path);
    }
    fs::create_dir_all(dest_path).map_err(|e| e.to_string())?;
    let status = new_command("powershell.exe")
        .args([
            "-NoProfile",
            "-ExecutionPolicy",
            "Bypass",
            "-Command",
            &format!(
                "Expand-Archive -LiteralPath '{}' -DestinationPath '{}' -Force",
                zip_path.replace('\'', "''"),
                dest.replace('\'', "''")
            ),
        ])
        .status()
        .map_err(|e| e.to_string())?;
    if !status.success() {
        return Err("extract failed".to_string());
    }
    Ok(())
}

#[tauri::command]
fn launch_update(staging: String, install: String) -> Result<(), String> {
    let script = std::env::temp_dir().join("myplayer").join("apply-update.bat");
    if let Some(parent) = script.parent() {
        let _ = fs::create_dir_all(parent);
    }
    let content = format!(
        "@echo off\r\n:wait\r\ntimeout /t 1 /nobreak >nul\r\ntasklist /FI \"IMAGENAME eq my-player.exe\" 2>nul | find /I \"my-player.exe\" >nul && goto wait\r\nrobocopy \"{staging}\" \"{install}\" /E /IS /IT >nul\r\nstart \"\" \"{install}\\my-player.exe\"\r\ndel \"%~f0\"\r\n",
        staging = staging,
        install = install
    );
    fs::write(&script, content).map_err(|e| e.to_string())?;
    new_command("cmd")
        .args(["/C", "start", "", script.to_string_lossy().as_ref()])
        .spawn()
        .map(|_| ())
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn open_release_page(url: String) -> Result<(), String> {
    // The address comes from the GitHub API response, so only a GitHub page is
    // handed to the shell.
    if !url.starts_with("https://github.com/") {
        return Err("unexpected url".to_string());
    }
    new_command("cmd")
        .args(["/C", "start", "", &url])
        .spawn()
        .map(|_| ())
        .map_err(|e| e.to_string())
}

fn supported_extensions_list() -> Vec<&'static str> {
    vec![
        "mp4", "mkv", "avi", "mov", "webm", "wmv", "m4v", "ts", "flv", "mp3", "wav",
        "flac", "aac",
    ]
}

#[tauri::command]
fn supported_extensions() -> Vec<String> {
    supported_extensions_list()
        .into_iter()
        .map(String::from)
        .collect()
}

#[cfg(windows)]
fn reg_add(key: &str, value: Option<&str>, data: &str) -> Result<(), String> {
    let mut cmd = new_command("reg");
    cmd.args(["add", key, "/f"]);
    match value {
        Some(name) if !name.is_empty() => {
            cmd.args(["/v", name, "/d", data]);
        }
        _ => {
            cmd.args(["/ve", "/d", data]);
        }
    }
    let status = cmd.status().map_err(|e| e.to_string())?;
    if !status.success() {
        return Err(format!("reg add failed for {}", key));
    }
    Ok(())
}

#[cfg(windows)]
fn reg_delete_value(key: &str, value: &str) -> Result<(), String> {
    let status = new_command("reg")
        .args(["delete", key, "/v", value, "/f"])
        .status()
        .map_err(|e| e.to_string())?;
    // Ignore a missing value; reg.exe returns non-zero in that case.
    let _ = status;
    Ok(())
}

#[cfg(windows)]
fn reg_delete_key(key: &str) -> Result<(), String> {
    let status = new_command("reg")
        .args(["delete", key, "/f"])
        .status()
        .map_err(|e| e.to_string())?;
    let _ = status;
    Ok(())
}

#[cfg(windows)]
fn reg_key_has_values(key: &str) -> bool {
    let output = match new_command("reg")
        .args(["query", key])
        .output()
    {
        Ok(output) => output,
        Err(_) => return false,
    };
    if !output.status.success() {
        return false;
    }
    let text = String::from_utf8_lossy(&output.stdout);
    for line in text.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with("HKEY_") {
            continue;
        }
        if trimmed.starts_with("(Default)") {
            continue;
        }
        return true;
    }
    false
}

#[tauri::command]
fn register_file_associations() -> Result<(), String> {
    #[cfg(not(windows))]
    {
        return Ok(());
    }
    #[cfg(windows)]
    {
        let exe = std::env::current_exe().map_err(|e| e.to_string())?;
        let exe_str = exe.to_string_lossy().to_string();
        let exe_name = exe
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_else(|| "my-player.exe".to_string());
        let progid = "MyPlayer.Media";

        reg_add(
            &format!("HKCU\\Software\\Classes\\{}", progid),
            Some(""),
            "My Player media file",
        )?;
        reg_add(
            &format!("HKCU\\Software\\Classes\\{}\\DefaultIcon", progid),
            Some(""),
            &format!("\"{}\",0", exe_str),
        )?;
        reg_add(
            &format!("HKCU\\Software\\Classes\\{}\\shell\\open\\command", progid),
            Some(""),
            &format!("\"{}\" \"%1\"", exe_str),
        )?;

        // Remove the older Applications\<exe> registration. Keeping both that key and
        // the ProgID made Windows show My Player twice in Open With.
        let _ = reg_delete_key(&format!("HKCU\\Software\\Classes\\Applications\\{}", exe_name));

        for ext in supported_extensions_list() {
            let ext_dot = format!(".{}", ext);
            let open_with_key = format!("HKCU\\Software\\Classes\\{}\\OpenWithProgids", ext_dot);
            reg_add(&open_with_key, Some(progid), "")?;

            let file_assoc_key = "HKCU\\Software\\MyPlayer\\Capabilities\\FileAssociations";
            reg_add(file_assoc_key, Some(&ext_dot), progid)?;
        }

        reg_add(
            "HKCU\\Software\\MyPlayer\\Capabilities",
            Some("ApplicationName"),
            "My Player",
        )?;
        reg_add(
            "HKCU\\Software\\MyPlayer\\Capabilities",
            Some("ApplicationDescription"),
            "My Player media player",
        )?;
        reg_add(
            "HKCU\\Software\\RegisteredApplications",
            Some("My Player"),
            "Software\\MyPlayer\\Capabilities",
        )?;

        Ok(())
    }
}

#[tauri::command]
fn unregister_file_associations() -> Result<(), String> {
    #[cfg(not(windows))]
    {
        return Ok(());
    }
    #[cfg(windows)]
    {
        let exe_name = std::env::current_exe()
            .ok()
            .and_then(|p| p.file_name().map(|n| n.to_string_lossy().to_string()))
            .unwrap_or_else(|| "my-player.exe".to_string());
        let progid = "MyPlayer.Media";

        let _ = reg_delete_key(&format!("HKCU\\Software\\Classes\\{}", progid));
        let _ = reg_delete_key(&format!("HKCU\\Software\\Classes\\Applications\\{}", exe_name));

        for ext in supported_extensions_list() {
            let ext_dot = format!(".{}", ext);
            let open_with_key = format!("HKCU\\Software\\Classes\\{}\\OpenWithProgids", ext_dot);
            let _ = reg_delete_value(&open_with_key, progid);
            // Remove the key only when no other application is registered for
            // this extension. Deleting it unconditionally would remove other
            // apps' OpenWithProgids entries.
            if !reg_key_has_values(&open_with_key) {
                let _ = reg_delete_key(&open_with_key);
            }
        }

        let _ = reg_delete_key("HKCU\\Software\\MyPlayer\\Capabilities\\FileAssociations");
        let _ = reg_delete_key("HKCU\\Software\\MyPlayer\\Capabilities");
        let _ = reg_delete_key("HKCU\\Software\\MyPlayer");
        let _ = reg_delete_value("HKCU\\Software\\RegisteredApplications", "My Player");
        Ok(())
    }
}

#[tauri::command]
fn open_default_apps_settings() -> Result<(), String> {
    #[cfg(not(windows))]
    {
        return Ok(());
    }
    #[cfg(windows)]
    {
        new_command("cmd")
            .args(["/C", "start", "", "ms-settings:defaultapps"])
            .spawn()
            .map_err(|e| e.to_string())?;
        Ok(())
    }
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_libmpv::init())
        .invoke_handler(tauri::generate_handler![
            get_opened_file,
            ensure_playable_path,
            get_resume_position,
            set_resume_position,
            close_app,
            list_videos_in_folder,
            get_settings,
            set_settings,
            get_playlist,
            set_playlist,
            get_install_dir,
            get_staging_dir,
            download_update,
            fetch_verified_manifest,
            sha256_file,
            extract_update,
            launch_update,
            open_release_page,
            supported_extensions,
            register_file_associations,
            unregister_file_associations,
            open_default_apps_settings
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
