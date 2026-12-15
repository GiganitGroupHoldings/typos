mod keys;
mod links;
mod paths;
mod updater;
mod vault;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  let context = tauri::generate_context!();
  updater::configure(tauri::Builder::default(), context.config())
    .plugin(tauri_plugin_dialog::init())
    .manage(vault::Granted::default())
    .invoke_handler(tauri::generate_handler![
      keys::ai_key_get,
      keys::ai_key_set,
      keys::ai_key_delete,
      links::open_web_link,
      updater::desktop_update,
      vault::vault_saved,
      vault::vault_pick,
      vault::vault_remember,
      vault::vault_forget,
      vault::vault_list,
      vault::vault_read,
      vault::vault_write_text,
      vault::vault_write_bytes,
      vault::vault_exists,
      vault::vault_remove,
      vault::vault_move,
    ])
    .run(context)
    .expect("error while running tauri application");
}
