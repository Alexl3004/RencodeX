//! Tests — relevé de la machine (carte « Machine ») : calculs purs, et lecture réelle qui ne doit jamais échouer.

use rencodex::services::machine_sensors::{cpu_load, last_read, plausible_temp, read, release_if_idle, CpuTimes};

fn t(idle: u64, kernel: u64, user: u64) -> CpuTimes {
    CpuTimes { idle, kernel, user }
}

#[test]
fn cpu_load_counts_idle_inside_kernel() {
    // 100 écoulés (noyau 80 dont 60 inactifs, utilisateur 20) → 40 % occupés.
    assert_eq!(cpu_load(t(1000, 2000, 500), t(1060, 2080, 520)), Some(40));
    assert_eq!(cpu_load(t(0, 0, 0), t(100, 100, 0)), Some(0));
    assert_eq!(cpu_load(t(0, 0, 0), t(0, 30, 70)), Some(100));
}

#[test]
fn cpu_load_is_none_when_time_does_not_advance() {
    assert_eq!(cpu_load(t(5, 5, 5), t(5, 5, 5)), None);
    assert_eq!(cpu_load(t(5, 9, 5), t(5, 5, 5)), None);
}

#[test]
fn temperature_out_of_range_is_unavailable() {
    assert_eq!(plausible_temp(0), None);
    assert_eq!(plausible_temp(-40), None);
    assert_eq!(plausible_temp(255), None);
    assert_eq!(plausible_temp(62), Some(62));
}

/// Sur toute machine (sans carte NVIDIA ni AMD comprise) : la mémoire est lue, le reste vaut une valeur sensée ou `None`,
/// et la session se rouvre après avoir été rendue.
#[test]
fn real_read_never_fails_and_survives_release() {
    for _ in 0..2 {
        let s = read();
        assert!(s.ram_total_mb.is_some_and(|total| total > 0 && s.ram_used_mb.is_some_and(|used| used <= total)));
        assert!(s.cpu_load_pct.is_none_or(|v| v <= 100));
        assert!(s.encoder_load_pct.is_none_or(|v| v <= 100));
        println!("{s:?}");
        release_if_idle(last_read());
    }
}
