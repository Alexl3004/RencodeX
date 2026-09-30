//! Estimation du temps restant d'un encodage ffmpeg.
//!
//! Module volontairement **pur** (aucune I/O, aucune horloge interne, aucun
//! état global) : l'appelant fournit le temps mur en secondes. Cela rend
//! l'estimateur entièrement testable de façon déterministe
//! (voir `tests/tests_eta.rs`).
//!
//! # Pourquoi ne pas utiliser le champ `speed=` de ffmpeg ?
//!
//! `speed=` vaut `temps_média_produit / temps_mur_depuis_le_lancement_du_process`.
//! Le coût fixe de démarrage (init CUDA/NVENC, ouverture du fichier, filtres)
//! est donc compté dans chaque valeur et ne se dilue que lentement. Avec NVENC
//! (10x à 30x), un démarrage de 2 s suffit à afficher ~6,7x au lieu de 20x à
//! t = 3 s : l'ETA part 3 fois trop haut puis « descend progressivement ».
//!
//! # Principe retenu
//!
//! On mesure la vitesse *marginale* : (Δ média) / (Δ temps mur) entre deux
//! échantillons `out_time` d'une fenêtre glissante. Le premier échantillon
//! valide sert de référence, donc le démarrage est exclu du calcul par
//! construction. Tant que la fenêtre est trop courte pour être fiable, on
//! n'invente rien : on retombe sur la vitesse du fichier précédent (`prior`),
//! ou on renvoie `None` (l'UI affiche « — »).

use std::collections::VecDeque;

/// Largeur de la fenêtre glissante (secondes de temps mur).
pub const RATE_WINDOW_SECS: f64 = 15.0;
/// Durée mur minimale couverte par la fenêtre avant de croire la mesure.
pub const RATE_MIN_SPAN_SECS: f64 = 2.0;
/// Écart mur max entre deux échantillons avant de considérer un arrêt
/// (pause/SIGSTOP, disque bloqué…) : la fenêtre est alors repartie de zéro
/// pour que l'arrêt ne fasse pas chuter la vitesse mesurée.
pub const STALL_GAP_SECS: f64 = 10.0;

const RATE_MIN: f64 = 0.01;
const RATE_MAX: f64 = 500.0;

#[inline]
fn valid_rate(r: f64) -> bool {
    r.is_finite() && r > RATE_MIN && r < RATE_MAX
}

/// Estimateur de vitesse d'encodage (secondes de média par seconde réelle)
/// pour **un** fichier. À recréer au début de chaque fichier.
#[derive(Debug, Clone)]
pub struct RateEstimator {
    /// Échantillons `(temps_mur, temps_média)` de la fenêtre courante.
    samples: VecDeque<(f64, f64)>,
    /// Dernière vitesse mesurée fiable (conservée à travers un arrêt).
    measured: Option<f64>,
    /// Vitesse finale du fichier précédent, utilisée tant que rien n'est mesuré.
    prior: Option<f64>,
}

impl RateEstimator {
    /// `prior` : vitesse finale du fichier précédent (ou `None` au premier).
    pub fn new(prior: Option<f64>) -> Self {
        Self {
            samples: VecDeque::new(),
            measured: None,
            prior: prior.filter(|&r| valid_rate(r)),
        }
    }

    /// Enregistre un point de progression : `wall` = secondes écoulées depuis
    /// le lancement du fichier, `media` = secondes de média déjà produites.
    /// Les valeurs invalides, nulles ou non croissantes sont ignorées.
    pub fn push(&mut self, wall: f64, media: f64) {
        if !wall.is_finite() || !media.is_finite() || media <= 0.0 {
            return;
        }
        if let Some(&(last_wall, last_media)) = self.samples.back() {
            if media <= last_media || wall < last_wall {
                return;
            }
            if wall - last_wall > STALL_GAP_SECS {
                self.samples.clear();
            }
        }
        self.samples.push_back((wall, media));

        while self.samples.len() > 2
            && self.samples.front().map_or(false, |&(w, _)| wall - w > RATE_WINDOW_SECS)
        {
            self.samples.pop_front();
        }

        if let (Some(&(w0, m0)), Some(&(w1, m1))) = (self.samples.front(), self.samples.back()) {
            let span = w1 - w0;
            if span >= RATE_MIN_SPAN_SECS && m1 > m0 {
                let r = (m1 - m0) / span;
                if valid_rate(r) {
                    self.measured = Some(r);
                }
            }
        }
    }

    /// Vitesse mesurée sur ce fichier uniquement (sans `prior`).
    pub fn measured_rate(&self) -> Option<f64> {
        self.measured
    }

    /// Meilleure vitesse disponible : mesure du fichier courant, sinon
    /// `prior`, sinon `None`.
    pub fn rate(&self) -> Option<f64> {
        self.measured.or(self.prior)
    }
}

/// Temps restant `(fichier courant, total)` en secondes, ou `None` si la
/// vitesse est inconnue (l'appelant doit alors afficher « — », pas un nombre).
///
/// `remaining_next` = somme des durées média des fichiers encore en file.
pub fn compute_eta(
    rate: Option<f64>,
    file_duration: f64,
    done: f64,
    remaining_next: f64,
) -> Option<(f64, f64)> {
    let r = rate.filter(|&r| valid_rate(r))?;
    let remaining_file = ((file_duration - done) / r).max(0.0);
    let remaining_total = remaining_file + remaining_next.max(0.0) / r;
    Some((remaining_file, remaining_total))
}
