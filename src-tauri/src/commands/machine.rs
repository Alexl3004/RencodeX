// machine.rs — relevé de la carte « Machine » de « Lot en cours » (services/machine_sensors.rs) et matériel de la
// machine pour Paramètres › Matériel (services/hardware_info.rs).

use crate::services::hardware_info::{self, HardwareInfo};
use crate::services::machine_sensors::{self, MachineSample};

/// Températures, charges et mémoires de la machine. Une valeur illisible vaut `null`, jamais une erreur.
/// La session des pilotes se ferme seule quand l'interface cesse de demander.
#[tauri::command]
pub async fn read_machine_sensors() -> Result<MachineSample, String> {
    let sample = tokio::task::spawn_blocking(machine_sensors::read).await.map_err(|e| e.to_string())?;
    let seen = machine_sensors::last_read();
    tokio::spawn(async move {
        tokio::time::sleep(machine_sensors::IDLE_RELEASE).await;
        let _ = tokio::task::spawn_blocking(move || machine_sensors::release_if_idle(seen)).await;
    });
    Ok(sample)
}

/// Processeur, cartes graphiques, mémoire, disques et système. Une valeur illisible vaut `null`, jamais une erreur.
#[tauri::command]
pub async fn read_hardware_info() -> Result<HardwareInfo, String> {
    tokio::task::spawn_blocking(hardware_info::read).await.map_err(|e| e.to_string())
}
