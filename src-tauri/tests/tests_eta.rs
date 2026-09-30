//! Tests de l'estimateur de temps restant (`services::eta`).
//!
//! Aucun état global, aucun ffmpeg : on simule la sortie `-progress` de ffmpeg
//! avec un temps mur fourni à la main, donc tout est déterministe.

use rencodex::services::eta::{
    compute_eta, RateEstimator, RATE_MIN_SPAN_SECS, STALL_GAP_SECS,
};

/// Simulateur d'encodage : démarrage fixe, puis vitesse donnée par `speed_at(wall)`.
/// Produit un bloc de progression par seconde mur, comme `-stats_period 1`.
struct Sim {
    startup: f64,
    media: f64,
    wall: f64,
}

impl Sim {
    fn new(startup: f64) -> Self {
        Self { startup, media: 0.0, wall: 0.0 }
    }
    /// Avance d'une seconde mur ; renvoie `(wall, media)` ou `None` pendant le démarrage.
    fn tick(&mut self, speed: f64) -> Option<(f64, f64)> {
        self.wall += 1.0;
        if self.wall <= self.startup {
            return None;
        }
        self.media += speed;
        Some((self.wall, self.media))
    }
    /// Ce que ffmpeg rapporte dans `speed=` : cumulatif depuis le lancement du process.
    fn ffmpeg_cumulative_speed(&self) -> f64 {
        self.media / self.wall
    }
}

fn rel_err(actual: f64, expected: f64) -> f64 {
    ((actual - expected) / expected).abs()
}

// ── Comportement de base ────────────────────────────────────────────────────

#[test]
fn no_rate_until_window_is_long_enough() {
    let mut e = RateEstimator::new(None);
    assert_eq!(e.rate(), None, "rien avant le moindre échantillon");
    e.push(2.0, 40.0);
    assert_eq!(e.rate(), None, "un seul échantillon ne suffit pas");
    e.push(3.0, 60.0);
    assert_eq!(e.rate(), None, "1 s de recul < RATE_MIN_SPAN_SECS");
    e.push(2.0 + RATE_MIN_SPAN_SECS, 80.0);
    assert!(e.rate().is_some(), "au seuil de durée, la mesure est disponible");
}

#[test]
fn unknown_rate_yields_no_eta_instead_of_a_fake_number() {
    assert_eq!(compute_eta(None, 1000.0, 0.0, 0.0), None);
    assert_eq!(compute_eta(Some(0.0), 1000.0, 0.0, 0.0), None);
    assert_eq!(compute_eta(Some(f64::NAN), 1000.0, 0.0, 0.0), None);
}

#[test]
fn first_valid_sample_is_the_baseline_not_a_rate() {
    // NVENC : le premier bloc contient déjà 60 s de média produites pendant
    // le démarrage. Ces 60 s ne doivent jamais être comptées comme du débit.
    let mut e = RateEstimator::new(None);
    e.push(2.0, 60.0);
    e.push(4.0, 100.0);
    let r = e.rate().unwrap();
    assert!(rel_err(r, 20.0) < 0.001, "rate={r}, attendu 20x (et non 100/4 = 25x)");
}

// ── Le bug signalé : NVENC, ETA trop grand puis qui descend ─────────────────

#[test]
fn nvenc_startup_does_not_inflate_the_estimate() {
    // 2 s de démarrage, puis 20x constant, fichier de 24 min.
    let duration = 1440.0;
    let mut sim = Sim::new(2.0);
    let mut e = RateEstimator::new(None);

    let mut first_eta_wall = None;
    for _ in 0..30 {
        if let Some((w, m)) = sim.tick(20.0) {
            e.push(w, m);
            if let Some((rf, _)) = compute_eta(e.rate(), duration, m, 0.0) {
                first_eta_wall.get_or_insert(w);
                let true_remaining = (duration - m) / 20.0;
                assert!(
                    rel_err(rf, true_remaining) < 0.02,
                    "wall={w}: ETA={rf:.1}s vs réel={true_remaining:.1}s"
                );
            }
        }
    }
    let w = first_eta_wall.expect("une ETA doit apparaître");
    assert!(w <= 5.0, "première ETA à wall={w}s, attendu ≤ 5 s");
}

#[test]
fn legacy_cumulative_speed_is_badly_wrong_at_startup() {
    // Documente le défaut de l'ancienne approche (vitesse cumulative ffmpeg) :
    // à t = 5 s elle rapporte 12x au lieu de 20x → ETA +67 %.
    let duration = 1440.0;
    let mut sim = Sim::new(2.0);
    let mut e = RateEstimator::new(None);
    let mut last = (0.0, 0.0);
    for _ in 0..5 {
        if let Some(s) = sim.tick(20.0) {
            e.push(s.0, s.1);
            last = s;
        }
    }
    let true_remaining = (duration - last.1) / 20.0;
    let legacy = (duration - last.1) / sim.ffmpeg_cumulative_speed();
    let (new, _) = compute_eta(e.rate(), duration, last.1, 0.0).unwrap();

    assert!(rel_err(legacy, true_remaining) > 0.5, "l'ancien calcul doit être très faux");
    assert!(rel_err(new, true_remaining) < 0.02, "le nouveau doit être juste");
}

#[test]
fn eta_error_stays_small_after_first_measurement() {
    // Plusieurs régimes (NVENC rapide, x265 lent, démarrage long).
    for &(startup, speed) in &[(0.5, 30.0), (2.0, 20.0), (4.0, 12.0), (1.0, 2.5), (3.0, 0.8)] {
        let duration = 3600.0;
        let mut sim = Sim::new(startup);
        let mut e = RateEstimator::new(None);
        for _ in 0..40 {
            if let Some((w, m)) = sim.tick(speed) {
                e.push(w, m);
                if let Some((rf, _)) = compute_eta(e.rate(), duration, m, 0.0) {
                    let truth = (duration - m) / speed;
                    assert!(
                        rel_err(rf, truth) < 0.02,
                        "startup={startup} speed={speed} wall={w}: {rf:.1} vs {truth:.1}"
                    );
                }
            }
        }
    }
}

// ── Fichiers suivants : prior ───────────────────────────────────────────────

#[test]
fn prior_gives_a_sane_estimate_from_the_first_emission() {
    let e = RateEstimator::new(Some(15.0));
    assert_eq!(e.rate(), Some(15.0));
    assert_eq!(e.measured_rate(), None);
    let (rf, _) = compute_eta(e.rate(), 900.0, 0.0, 0.0).unwrap();
    assert!(rel_err(rf, 60.0) < 1e-9);
}

#[test]
fn measurement_replaces_prior_once_available() {
    let mut e = RateEstimator::new(Some(15.0));
    e.push(1.0, 10.0);
    e.push(1.0 + RATE_MIN_SPAN_SECS, 10.0 + 2.0 * 30.0); // 30x réel
    let r = e.rate().unwrap();
    assert!(rel_err(r, 30.0) < 0.001, "rate={r}");
}

#[test]
fn absurd_prior_is_discarded() {
    assert_eq!(RateEstimator::new(Some(0.0)).rate(), None);
    assert_eq!(RateEstimator::new(Some(-3.0)).rate(), None);
    assert_eq!(RateEstimator::new(Some(1e9)).rate(), None);
    assert_eq!(RateEstimator::new(Some(f64::NAN)).rate(), None);
}

// ── Robustesse ──────────────────────────────────────────────────────────────

#[test]
fn ignores_non_increasing_or_invalid_samples() {
    let mut e = RateEstimator::new(None);
    e.push(1.0, 20.0);
    e.push(2.0, 20.0); // média immobile
    e.push(3.0, 10.0); // média qui recule
    e.push(f64::NAN, 50.0);
    e.push(4.0, f64::INFINITY);
    e.push(4.0, 0.0); // out_time_us=0 au démarrage
    assert_eq!(e.rate(), None, "aucun échantillon exploitable n'a été ajouté");
    e.push(3.0, 60.0);
    assert!(rel_err(e.rate().unwrap(), 20.0) < 0.001);
}

#[test]
fn adapts_when_speed_changes() {
    // 20x pendant 30 s puis 5x : la fenêtre de 15 s doit suivre.
    let mut sim = Sim::new(1.0);
    let mut e = RateEstimator::new(None);
    for _ in 0..30 {
        if let Some((w, m)) = sim.tick(20.0) { e.push(w, m); }
    }
    assert!(rel_err(e.rate().unwrap(), 20.0) < 0.01);
    for _ in 0..20 {
        if let Some((w, m)) = sim.tick(5.0) { e.push(w, m); }
    }
    let r = e.rate().unwrap();
    assert!(rel_err(r, 5.0) < 0.05, "20 s après le changement: rate={r}, attendu ~5x");
}

#[test]
fn pause_does_not_crush_the_measured_rate() {
    // Pause de 60 s (SIGSTOP) au milieu d'un encodage à 20x.
    let mut e = RateEstimator::new(None);
    for w in 1..=10 {
        e.push(w as f64, w as f64 * 20.0);
    }
    assert!(rel_err(e.rate().unwrap(), 20.0) < 0.001);

    // Reprise : 60 s de mur sans progression média.
    let resume_wall = 10.0 + 60.0;
    e.push(resume_wall, 10.0 * 20.0 + 20.0);
    let r = e.rate().unwrap();
    assert!(
        rel_err(r, 20.0) < 0.05,
        "juste après la reprise rate={r} : la pause ne doit pas faire chuter la vitesse"
    );
    // Quelques secondes plus tard, la nouvelle mesure prend le relais.
    for k in 1..=5 {
        e.push(resume_wall + k as f64, 10.0 * 20.0 + 20.0 + k as f64 * 20.0);
    }
    assert!(rel_err(e.rate().unwrap(), 20.0) < 0.001);
}

#[test]
fn stall_gap_constant_is_longer_than_a_normal_block_interval() {
    // Garde-fou : -stats_period vaut 1 s ; un écart normal ne doit jamais
    // être pris pour un arrêt.
    assert!(STALL_GAP_SECS >= 5.0);
}

#[test]
fn noisy_speed_stays_within_tolerance() {
    // Débit instantané bruité ±25 % (LCG déterministe), moyenne 20x.
    let mut seed: u64 = 0x2545F4914F6CDD1D;
    let mut noise = move || {
        seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        ((seed >> 33) as f64 / (1u64 << 31) as f64) * 0.5 - 0.25 // [-0.25, 0.25)
    };
    let duration = 3600.0;
    let mut sim = Sim::new(2.0);
    let mut e = RateEstimator::new(None);
    for _ in 0..60 {
        let speed = 20.0 * (1.0 + noise());
        if let Some((w, m)) = sim.tick(speed) {
            e.push(w, m);
            if w >= 12.0 {
                let r = e.rate().unwrap();
                assert!(rel_err(r, 20.0) < 0.15, "wall={w}: rate={r}");
                let _ = compute_eta(Some(r), duration, m, 0.0).unwrap();
            }
        }
    }
}

// ── compute_eta ─────────────────────────────────────────────────────────────

#[test]
fn compute_eta_basic_values() {
    // 1000 s de média, 200 faits, 10x, 600 s de média en file.
    let (rf, rt) = compute_eta(Some(10.0), 1000.0, 200.0, 600.0).unwrap();
    assert!(rel_err(rf, 80.0) < 1e-9);
    assert!(rel_err(rt, 140.0) < 1e-9);
}

#[test]
fn compute_eta_never_negative() {
    let (rf, rt) = compute_eta(Some(10.0), 100.0, 250.0, -50.0).unwrap();
    assert_eq!(rf, 0.0, "done > durée → 0, jamais négatif");
    assert_eq!(rt, 0.0, "file négative ignorée");
}

#[test]
fn compute_eta_total_equals_file_when_queue_is_empty() {
    let (rf, rt) = compute_eta(Some(4.0), 400.0, 100.0, 0.0).unwrap();
    assert_eq!(rf, rt);
}
