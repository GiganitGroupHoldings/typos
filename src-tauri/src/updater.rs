#[cfg(any(windows, target_os = "macos"))]
use {
  serde::Serialize,
  std::time::{Duration, Instant},
  tauri::{Manager, async_runtime::Mutex, ipc::Channel},
  tauri_plugin_updater::UpdaterExt,
};

#[cfg(any(windows, target_os = "macos"))]
fn enabled(config: &tauri::Config) -> bool {
  !cfg!(debug_assertions) && config.plugins.0.contains_key("updater")
}

#[cfg(any(windows, target_os = "macos", test))]
fn is_newer_stable(current: &semver::Version, offered: &semver::Version) -> bool {
  offered.pre.is_empty() && offered.cmp_precedence(current).is_gt()
}

pub fn configure(builder: tauri::Builder<tauri::Wry>, _config: &tauri::Config) -> tauri::Builder<tauri::Wry> {
  #[cfg(any(windows, target_os = "macos"))]
  if enabled(_config) {
    return builder
      .plugin(tauri_plugin_single_instance::init(|app, _, _| {
        if let Some(window) = app.get_webview_window("main") {
          let _ = window.unminimize();
          let _ = window.set_focus();
        }
      }))
      .plugin(
        tauri_plugin_updater::Builder::new()
          .default_version_comparator(|current, release| is_newer_stable(&current, &release.version))
          .build(),
      );
  }
  builder
}

#[cfg(any(windows, target_os = "macos"))]
#[derive(Serialize)]
#[serde(tag = "phase", rename_all = "camelCase")]
pub enum Progress {
  Downloading { version: String, percent: Option<u8> },
  Installing { version: String },
}

#[cfg(any(windows, target_os = "macos"))]
#[tauri::command]
pub async fn desktop_update(window: tauri::WebviewWindow, progress: Channel<Progress>) -> Result<(), String> {
  static CHECK_STARTED: Mutex<bool> = Mutex::const_new(false);
  if window.label() != "main" || !enabled(window.config()) {
    return Ok(());
  }
  // При перезагрузке окна редактор ждёт завершения уже запущенной проверки.
  let mut started = CHECK_STARTED.lock().await;
  if *started {
    return Ok(());
  }
  *started = true;

  let updater = window
    .updater_builder()
    .timeout(Duration::from_secs(3))
    .configure_client(|client| client.https_only(true))
    .build()
    .map_err(|error| error.to_string())?;
  let Some(mut update) = updater.check().await.map_err(|error| error.to_string())? else {
    return Ok(());
  };
  let version = update.version.clone();
  progress
    .send(Progress::Downloading {
      version: version.clone(),
      percent: None,
    })
    .map_err(|error| error.to_string())?;
  update.timeout = Some(Duration::from_secs(120));
  let mut downloaded = 0u64;
  let mut last_report = Instant::now();
  let bytes = update
    .download(
      |chunk, total| {
        downloaded += chunk as u64;
        if last_report.elapsed() >= Duration::from_millis(100) {
          last_report = Instant::now();
          let percent = total.filter(|size| *size > 0).map(|size| (downloaded * 100 / size).min(100) as u8);
          let _ = progress.send(Progress::Downloading {
            version: version.clone(),
            percent,
          });
        }
      },
      || {},
    )
    .await
    .map_err(|error| error.to_string())?;
  progress.send(Progress::Installing { version }).map_err(|error| error.to_string())?;
  update.install(bytes).map_err(|error| error.to_string())?;

  // В Windows установщик завершает процесс и сам открывает новую версию.
  #[cfg(target_os = "macos")]
  window.app_handle().restart();
  #[cfg(windows)]
  Ok(())
}

#[cfg(not(any(windows, target_os = "macos")))]
#[tauri::command]
pub fn desktop_update() {}

#[cfg(test)]
#[test]
fn принимает_только_более_новый_стабильный_выпуск() {
  let current = semver::Version::new(1, 2, 3);
  for rejected in ["1.2.2", "1.2.3", "1.2.3+rebuild", "1.3.0-beta.1"] {
    assert!(!is_newer_stable(&current, &rejected.parse().unwrap()));
  }
  assert!(is_newer_stable(&current, &semver::Version::new(1, 2, 4)));
}
