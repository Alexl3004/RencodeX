//! Relevés de la machine pendant tout un lot : moyennes et maximums du récap « Machine » de « Lot terminé » et du
//! résumé Discord. Un thread lit les capteurs (services/machine_sensors.rs) toutes les 2 s, que « Lot en cours » soit
//! affiché ou non ; les pauses ne comptent pas. Seuls les totaux sont gardés, jamais la suite des relevés.

use std::sync::atomic::Ordering;
use std::sync::mpsc::{channel, RecvTimeoutError, Sender};
use std::sync::{Arc, Mutex, PoisonError};
use std::thread::JoinHandle;
use std::time::Duration;

use crate::models::MachineSummary;
use crate::services::machine_sensors::{self, MachineSample};

/// Intervalle entre deux relevés.
const PERIOD: Duration = Duration::from_secs(2);
/// Attente maximale du dernier relevé : un pilote bloqué ne doit pas retenir la fin du lot.
const STOP_WAIT: Duration = Duration::from_secs(1);

#[derive(Debug, Clone, Copy, Default)]
struct Metric {
    sum: u64,
    count: u64,
    max: Option<u32>,
}

impl Metric {
    fn add(&mut self, value: Option<u32>) {
        let Some(v) = value else { return };
        self.sum += u64::from(v);
        self.count += 1;
        self.max = self.max.max(Some(v));
    }

    /// Moyenne arrondie ; `None` si rien n'a été lu.
    fn avg(&self) -> Option<u32> {
        (self.count > 0).then(|| ((self.sum + self.count / 2) / self.count) as u32)
    }
}

/// Totaux d'un lot. Une valeur illisible est ignorée : elle ne compte pas pour zéro.
#[derive(Debug, Clone, Default)]
pub struct Totals {
    cpu_temp: Metric,
    cpu_load: Metric,
    gpu_temp: Metric,
    gpu_load: Metric,
    encoder_load: Metric,
}

impl Totals {
    pub fn add(&mut self, s: &MachineSample) {
        self.cpu_temp.add(s.cpu_temp_c);
        self.cpu_load.add(s.cpu_load_pct);
        self.gpu_temp.add(s.gpu_temp_c);
        self.gpu_load.add(s.gpu_load_pct);
        self.encoder_load.add(s.encoder_load_pct);
    }

    pub fn summary(&self) -> MachineSummary {
        MachineSummary {
            cpu_temp_avg_c: self.cpu_temp.avg(),
            cpu_temp_max_c: self.cpu_temp.max,
            cpu_load_avg_pct: self.cpu_load.avg(),
            gpu_temp_avg_c: self.gpu_temp.avg(),
            gpu_temp_max_c: self.gpu_temp.max,
            gpu_load_avg_pct: self.gpu_load.avg(),
            encoder_load_avg_pct: self.encoder_load.avg(),
        }
    }
}

/// Relevés en cours. S'arrête à `finish`, ou dès qu'il est abandonné (lot interrompu par une erreur).
pub struct BatchMonitor {
    stop: Sender<()>,
    thread: Option<JoinHandle<()>>,
    totals: Arc<Mutex<Totals>>,
}

impl BatchMonitor {
    pub fn start() -> Self {
        Self::start_with(PERIOD, machine_sensors::read, || crate::state::PAUSE.load(Ordering::Relaxed))
    }

    /// `read` : lecture des capteurs ; `paused` : le lot est en pause.
    pub fn start_with(
        period: Duration,
        read: impl Fn() -> MachineSample + Send + 'static,
        paused: impl Fn() -> bool + Send + 'static,
    ) -> Self {
        let totals = Arc::new(Mutex::new(Totals::default()));
        let (stop, stopped) = channel::<()>();
        let shared = Arc::clone(&totals);
        let add = move |s: &MachineSample| shared.lock().unwrap_or_else(PoisonError::into_inner).add(s);
        let thread = std::thread::Builder::new()
            .name("batch-monitor".into())
            .spawn(move || {
                // Point de départ de la charge du processeur (calculée entre deux lectures) : non compté.
                read();
                let mut was_paused = false;
                let mut recorded = false;
                while let Err(RecvTimeoutError::Timeout) = stopped.recv_timeout(period) {
                    // Lu aussi en pause : au retour, la charge ne porte que sur le temps écoulé depuis.
                    let sample = read();
                    let is_paused = paused();
                    if !is_paused && !was_paused {
                        add(&sample);
                        recorded = true;
                    }
                    was_paused = is_paused;
                }
                // Lot plus court qu'un intervalle : un relevé à la fin plutôt qu'aucun.
                if !recorded && !was_paused {
                    add(&read());
                }
                // « Lot en cours » encore affiché rouvre la session à son relevé suivant.
                machine_sensors::release_if_idle(machine_sensors::last_read());
            })
            .map_err(|e| eprintln!("[monitoring] Relevés du lot impossibles : {e}"))
            .ok();
        Self { stop, thread, totals }
    }

    /// Arrête les relevés et rend le récap.
    pub async fn finish(self) -> MachineSummary {
        let Self { stop, thread, totals } = self;
        drop(stop);
        if let Some(t) = thread {
            let _ = tokio::time::timeout(STOP_WAIT, tokio::task::spawn_blocking(move || t.join())).await;
        }
        let summary = totals.lock().unwrap_or_else(PoisonError::into_inner).summary();
        summary
    }
}
