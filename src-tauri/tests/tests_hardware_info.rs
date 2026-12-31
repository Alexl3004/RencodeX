//! Tests — Paramètres › Matériel : noms affichés, cartes graphiques, et lecture réelle qui ne doit jamais échouer.

use rencodex::services::hardware_info::{clean_cpu_name, driver_version, merge_nvidia, os_name, read, GpuInfo};
use rencodex::services::machine_sensors::NvidiaInfo;

fn gpu(name: &str, nvidia: bool, vram_mb: Option<u64>, driver: &str) -> GpuInfo {
    GpuInfo { name: name.into(), nvidia, vram_mb, driver: Some(driver.into()) }
}

#[test]
fn cpu_name_keeps_only_the_model() {
    let c = |s: &str| clean_cpu_name(s);
    assert_eq!(c("AMD Ryzen 5 4600H with Radeon Graphics         ").as_deref(), Some("AMD Ryzen 5 4600H"));
    assert_eq!(c("Intel(R) Core(TM) i7-9700K CPU @ 3.60GHz").as_deref(), Some("Intel Core i7-9700K"));
    assert_eq!(c("AMD Ryzen 7 5800X 8-Core Processor             ").as_deref(), Some("AMD Ryzen 7 5800X"));
    assert_eq!(c("Intel(R) Core(TM) Ultra 7 265K").as_deref(), Some("Intel Core Ultra 7 265K"));
    assert_eq!(c("   "), None);
}

#[test]
fn os_name_is_the_one_windows_shows() {
    assert_eq!(os_name("Windows 10 Home", 26300), "Windows 11 Famille");
    assert_eq!(os_name("Windows 10 Pro", 19045), "Windows 10 Professionnel");
    assert_eq!(os_name("Windows 10 Pro for Workstations", 22631), "Windows 11 Pro for Workstations");
    assert_eq!(os_name("Windows Server 2022 Standard", 20348), "Windows Server 2022 Standard");
}

#[test]
fn driver_version_has_four_parts() {
    assert_eq!(driver_version((32 << 48) | (16 << 16) | 1692).as_deref(), Some("32.0.16.1692"));
    assert_eq!(driver_version(0), None);
}

#[test]
fn nvidia_driver_values_win_and_nvidia_comes_first() {
    let amd = gpu("AMD Radeon Graphics", false, Some(485), "31.0.21924.61");
    let nv = gpu("NVIDIA GeForce GTX 1650 Ti", true, Some(3935), "32.0.16.1692");
    let info = NvidiaInfo { driver: Some("616.92".into()), cards: vec![("NVIDIA GeForce GTX 1650 Ti".into(), Some(4096))], measured: None };
    assert_eq!(
        merge_nvidia(vec![amd.clone(), nv.clone()], Some(info.clone())),
        vec![gpu("NVIDIA GeForce GTX 1650 Ti", true, Some(4096), "616.92"), amd.clone()],
    );
    // Sans NVML : les valeurs de Windows restent.
    assert_eq!(merge_nvidia(vec![amd, nv.clone()], None)[0], nv);
    // Carte que Windows n'a pas listée : elle apparaît quand même.
    assert_eq!(merge_nvidia(vec![], Some(info)), vec![gpu("NVIDIA GeForce GTX 1650 Ti", true, Some(4096), "616.92")]);
    assert!(merge_nvidia(vec![], None).is_empty());
}

/// Sur toute machine : Windows donne toujours processeur, mémoire, système et disque du système.
#[test]
fn real_read_is_consistent() {
    let h = read();
    println!("{h:#?}");
    assert!(h.cpu_name.is_some());
    assert!(h.cpu_cores.is_some_and(|c| c > 0 && h.cpu_threads.is_some_and(|t| t >= c)));
    assert!(h.ram_usable_mb.is_some_and(|m| m > 0));
    assert!(h.os_name.is_some_and(|n| n.contains("Windows")) && h.os_build.is_some());
    assert!(h.volumes.iter().any(|v| v.total_bytes.is_some()));
    for v in &h.volumes {
        assert!(v.free_bytes.unwrap_or(0) <= v.total_bytes.unwrap_or(0));
    }
}
