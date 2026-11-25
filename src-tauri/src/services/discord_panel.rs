//! Panneau de contrôle Discord « en direct » : rendu à partir de l'état de l'encodeur (sans réseau, testable)
//! et mémorisation du message suivi, pour reprendre sa mise à jour après un redémarrage.

use crate::services::discord_embed::color;
use crate::services::discord_reply::footer;
use crate::services::end_action::EndAction;
use crate::state::EncoderSnapshot;
use twilight_model::channel::message::component::{ActionRow, Button, ButtonStyle, Component};
use twilight_model::channel::message::Embed;
use twilight_model::id::marker::{ChannelMarker, MessageMarker};
use twilight_model::id::Id;
use twilight_util::builder::embed::{EmbedBuilder, EmbedFieldBuilder, EmbedFooterBuilder};

// ── Formats ───────────────────────────────────────────────────────────────────

/// Taille lisible : Mo en dessous de 1 Go, Go au-dessus.
pub(crate) fn fmt_mb(mb: f64) -> String {
    let mb = mb.max(0.0);
    if mb >= 1024.0 { format!("{:.2} Go", mb / 1024.0) } else { format!("{:.0} Mo", mb) }
}

/// Durée lisible : `1h12`, `12m05s`, `45s`.
pub(crate) fn fmt_dur(secs: u64) -> String {
    let (h, m, s) = (secs / 3600, (secs % 3600) / 60, secs % 60);
    if h > 0 { format!("{h}h{m:02}") } else if m > 0 { format!("{m}m{s:02}s") } else { format!("{s}s") }
}

/// Heure de fin estimée au format d'horodatage Discord : affichée dans le fuseau de chaque lecteur, et
/// « dans 12 minutes » se met à jour tout seul côté client. Date incluse si la fin tombe un autre jour.
/// `None` tant que l'ETA est inconnue (vitesse pas encore mesurée).
pub(crate) fn fmt_eta_discord(remaining_secs: f64) -> Option<String> {
    if !remaining_secs.is_finite() || remaining_secs < 1.0 {
        return None;
    }
    let now = chrono::Local::now();
    let end = now + chrono::Duration::seconds(remaining_secs as i64);
    let style = if end.date_naive() == now.date_naive() { 't' } else { 'f' };
    let ts = end.timestamp();
    Some(format!("<t:{ts}:{style}> (<t:{ts}:R>)"))
}

/// Économie cumulée des fichiers déjà terminés ; `None` si aucun n'est terminé.
pub(crate) fn fmt_saved(original_mb: f64, encoded_mb: f64) -> Option<String> {
    if original_mb <= 0.0 {
        return None;
    }
    let saved = original_mb - encoded_mb;
    let pct = 100.0 * saved / original_mb;
    Some(if saved >= 0.0 {
        format!("{} économisés ({:.1}%)", fmt_mb(saved), pct)
    } else {
        format!("{} de plus que les sources ({:.1}%)", fmt_mb(-saved), -pct)
    })
}

/// Barre de progression texte sur 20 cases.
pub(crate) fn progress_bar(percent: f64) -> String {
    let filled = ((percent.clamp(0.0, 100.0) / 100.0 * 20.0) as usize).min(20);
    format!("[{}{}]", "█".repeat(filled), "░".repeat(20 - filled))
}

/// Nom affichable dans du code Markdown : tronqué à 60 caractères, sans accent grave (fermerait le bloc).
pub(crate) fn short_name(name: &str) -> String {
    let name = name.replace('`', "'");
    if name.chars().count() > 60 {
        format!("{}…", name.chars().take(59).collect::<String>())
    } else {
        name
    }
}

// ── Espace disque ─────────────────────────────────────────────────────────────

/// Seuils d'espace libre faible : moins de 10 Go, ou moins de 5 % du disque.
pub const DISK_LOW_BYTES: u64 = 10 * 1024 * 1024 * 1024;
pub const DISK_LOW_PCT: u64 = 5;

/// Espace du disque où s'écrit le fichier en cours.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DiskInfo {
    pub free: u64,
    pub total: u64,
    /// « D: », « \\serveur\partage »…
    pub volume: String,
}

impl DiskInfo {
    /// `None` hors encodage ou si le volume est illisible.
    pub fn read(s: &EncoderSnapshot) -> Option<Self> {
        let out = s.current_out.as_deref().filter(|_| s.encoding)?;
        let (free, total) = crate::services::disk_space::space_for_output(out)?;
        Some(Self { free, total, volume: crate::services::disk_space::volume_key(out) })
    }

    pub fn is_low(&self) -> bool {
        self.free < DISK_LOW_BYTES || (self.total > 0 && self.free.saturating_mul(100) < self.total.saturating_mul(DISK_LOW_PCT))
    }

    /// Libellé arrondi (« 182 Go », « 8.2 Go ») : le panneau n'est pas modifié à chaque octet écrit.
    pub fn label(&self) -> String {
        format!("{}{} libres sur {}", if self.is_low() { "⚠️ " } else { "" }, fmt_bytes_rounded(self.free), self.volume)
    }
}

/// Taille arrondie : entier au-delà de 100 Go, une décimale entre 1 et 100 Go, Mo en dessous.
pub(crate) fn fmt_bytes_rounded(bytes: u64) -> String {
    let gb = bytes as f64 / (1024.0 * 1024.0 * 1024.0);
    if gb >= 100.0 { format!("{gb:.0} Go") }
    else if gb >= 1.0 { format!("{gb:.1} Go") }
    else { format!("{:.0} Mo", gb * 1024.0) }
}

// ── Rendu ─────────────────────────────────────────────────────────────────────

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PanelState { Running, Paused, Idle }

impl PanelState {
    pub fn of(s: &EncoderSnapshot) -> Self {
        match (s.encoding, s.pause) {
            (false, _) => Self::Idle,
            (true, true) => Self::Paused,
            (true, false) => Self::Running,
        }
    }

    /// Palette des notifications : bleu en cours, orange en pause, gris inactif.
    pub fn color(self) -> u32 {
        match self {
            Self::Running => color::INFO,
            Self::Paused  => color::WARNING,
            Self::Idle    => color::NEUTRAL,
        }
    }
}

/// Contenu visible du panneau, hors heure de mise à jour : deux vues égales donnent le même message.
#[derive(Debug, Clone, PartialEq)]
pub struct PanelView {
    pub state: PanelState,
    pub file_index: usize,
    /// Action programmée à la fin du lot (champ « À la fin »).
    pub end_action: EndAction,
    pub title: String,
    pub description: String,
    /// (nom, valeur, en ligne)
    pub fields: Vec<(String, String, bool)>,
}

impl PanelView {
    pub fn of(s: &EncoderSnapshot) -> Self {
        let state = PanelState::of(s);
        let saved = fmt_saved(s.done_original_mb, s.done_encoded_mb);
        let mut fields = Vec::new();

        let (title, description) = if state == PanelState::Idle {
            let description = match &saved {
                Some(saved) if s.file_total > 0 => {
                    format!("Dernier lot : {} fichier(s), {saved}.", s.file_total)
                }
                _ => "Lancez un encodage depuis RenCodeX.".to_string(),
            };
            ("💤 Aucun encodage en cours".to_string(), description)
        } else {
            let title = if state == PanelState::Paused { "⏸ Encodage en pause" } else { "📦 Encodage en cours" };
            fields.push(("Fichier".into(), format!("{}/{}", s.file_index + 1, s.file_total), true));
            fields.push(("Vitesse".into(), format!("{:.2}x", s.speed), true));
            fields.push(("Restant".into(), fmt_dur(s.remaining.max(0.0) as u64), true));
            // En pause, l'heure de fin recule à chaque seconde : elle n'a pas de sens.
            if state == PanelState::Running {
                if let Some(eta) = fmt_eta_discord(s.remaining) {
                    fields.push(("Fin estimée".into(), eta, false));
                }
            }
            if let Some(saved) = saved {
                fields.push(("Déjà terminés".into(), saved, false));
            }
            let description = format!(
                "`{}`\n{} **{:.1}%**",
                short_name(&s.current_file), progress_bar(s.percent), s.percent,
            );
            (title.to_string(), description)
        };

        Self { state, file_index: s.file_index, end_action: EndAction::None, title, description, fields }
    }

    /// Ajoute l'espace libre du disque de sortie (pendant un encodage seulement).
    pub fn with_disk(mut self, disk: Option<&DiskInfo>) -> Self {
        if let (Some(disk), true) = (disk, self.state != PanelState::Idle) {
            self.fields.push(("Espace libre".into(), disk.label(), false));
        }
        self
    }

    /// Ajoute l'action programmée à la fin du lot (rien si « Rien »).
    pub fn with_end_action(mut self, action: EndAction) -> Self {
        self.end_action = action;
        if action != EndAction::None {
            self.fields.push(("À la fin du lot".into(), format!("⏻ {}", action.label()), false));
        }
        self
    }

    /// `true` si passer de `self` à `next` doit être affiché tout de suite (pas d'attente du rythme normal).
    pub fn is_transition_to(&self, next: &Self) -> bool {
        self.state != next.state || self.file_index != next.file_index || self.end_action != next.end_action
    }

    /// `updated_at` : heure affichée en pied de message (« 23:41:05 »).
    pub fn embed(&self, updated_at: &str) -> Embed {
        self.embed_with_footer(footer(&format!("Mis à jour à {updated_at}")))
    }

    pub fn embed_with_footer(&self, footer: EmbedFooterBuilder) -> Embed {
        let mut b = EmbedBuilder::new()
            .title(&self.title)
            .description(&self.description)
            .color(self.state.color())
            .footer(footer);
        for (name, value, inline) in &self.fields {
            let f = EmbedFieldBuilder::new(name, value);
            b = b.field(if *inline { f.inline() } else { f });
        }
        b.build()
    }
}

fn btn(id: &str, label: &str, style: ButtonStyle, disabled: bool) -> Component {
    Component::Button(Button {
        custom_id: Some(id.to_string()),
        disabled,
        emoji: None,
        label: Some(label.to_string()),
        style,
        url: None,
        sku_id: None,
    })
}

/// Boutons du panneau selon l'état ; chaque `custom_id` est le nom d'une action du bot.
pub fn components(state: PanelState) -> Vec<Component> {
    let idle = state == PanelState::Idle;
    let toggle = if state == PanelState::Paused {
        btn("resume", "▶️ Reprendre", ButtonStyle::Success, false)
    } else {
        btn("pause", "⏸️ Pause", ButtonStyle::Secondary, idle)
    };
    vec![Component::ActionRow(ActionRow {
        components: vec![
            toggle,
            btn("skip",   "⏭️ Skip",    ButtonStyle::Primary,   idle),
            btn("cancel", "🛑 Annuler", ButtonStyle::Danger,    idle),
            btn("queue",  "📋 Queue",   ButtonStyle::Secondary, false),
        ],
    })]
}

/// Heure locale courante pour le pied du panneau.
pub fn now_clock() -> String {
    chrono::Local::now().format("%H:%M:%S").to_string()
}

// ── Message suivi ─────────────────────────────────────────────────────────────

#[derive(serde::Serialize, serde::Deserialize)]
struct Stored {
    // Chaînes : un snowflake dépasse 2^53 (fichier lisible aussi côté JS).
    channel_id: String,
    message_id: String,
}

fn stored_path() -> std::path::PathBuf {
    crate::utils::config_dir().join("discord_panel.json")
}

/// Panneau mémorisé pour ce salon ; `None` s'il n'y en a pas ou s'il appartient à un autre salon.
pub fn load(channel: Id<ChannelMarker>) -> Option<Id<MessageMarker>> {
    let data = std::fs::read_to_string(stored_path()).ok()?;
    let s: Stored = serde_json::from_str(&data).ok()?;
    if s.channel_id.parse::<u64>().ok()? != channel.get() {
        return None;
    }
    Id::new_checked(s.message_id.parse().ok()?)
}

pub fn save(channel: Id<ChannelMarker>, message: Id<MessageMarker>) {
    let s = Stored { channel_id: channel.to_string(), message_id: message.to_string() };
    let res = serde_json::to_string(&s)
        .map_err(|e| e.to_string())
        .and_then(|json| std::fs::write(stored_path(), json).map_err(|e| e.to_string()));
    if let Err(e) = res {
        eprintln!("[Discord bot] Panneau non mémorisé : {e}");
    }
}

pub fn forget() {
    let _ = std::fs::remove_file(stored_path());
}

#[cfg(test)]
mod tests {
    use super::*;

    fn snap(encoding: bool, pause: bool) -> EncoderSnapshot {
        EncoderSnapshot {
            encoding, cancel: false, skip: false, pause, child_pid: None,
            percent: 42.0, speed: 1.5, remaining: 600.0, file_index: 2, file_total: 5,
            current_file: "Film `test`.mkv".into(), current_out: None, queue_names: vec![],
            elapsed_secs: 120, done_original_mb: 4096.0, done_encoded_mb: 1024.0,
        }
    }

    fn buttons(state: PanelState) -> Vec<(String, bool)> {
        components(state)
            .into_iter()
            .flat_map(|row| match row { Component::ActionRow(r) => r.components, _ => vec![] })
            .filter_map(|c| match c { Component::Button(b) => Some((b.custom_id.unwrap(), b.disabled)), _ => None })
            .collect()
    }

    #[test]
    fn state_follows_snapshot() {
        assert_eq!(PanelState::of(&snap(true, false)), PanelState::Running);
        assert_eq!(PanelState::of(&snap(true, true)), PanelState::Paused);
        assert_eq!(PanelState::of(&snap(false, true)), PanelState::Idle);
    }

    #[test]
    fn running_view_shows_progress() {
        let v = PanelView::of(&snap(true, false));
        assert!(v.title.contains("en cours"));
        assert!(v.description.contains("42.0%"));
        assert!(v.description.contains("Film 'test'.mkv"), "accent grave neutralisé : {}", v.description);
        let names: Vec<&str> = v.fields.iter().map(|f| f.0.as_str()).collect();
        assert_eq!(names, ["Fichier", "Vitesse", "Restant", "Fin estimée", "Déjà terminés"]);
        assert_eq!(v.fields[0].1, "3/5");
    }

    #[test]
    fn paused_view_hides_eta() {
        let v = PanelView::of(&snap(true, true));
        assert!(v.title.contains("pause"));
        assert!(v.fields.iter().all(|f| f.0 != "Fin estimée"));
    }

    #[test]
    fn idle_view_shows_last_batch_or_hint() {
        let v = PanelView::of(&snap(false, false));
        assert!(v.fields.is_empty());
        assert!(v.description.starts_with("Dernier lot : 5 fichier(s), 3.00 Go économisés"), "{}", v.description);

        let mut fresh = snap(false, false);
        fresh.done_original_mb = 0.0;
        fresh.file_total = 0;
        assert_eq!(PanelView::of(&fresh).description, "Lancez un encodage depuis RenCodeX.");
    }

    #[test]
    fn buttons_follow_state() {
        assert_eq!(buttons(PanelState::Running), [
            ("pause".into(), false), ("skip".into(), false), ("cancel".into(), false), ("queue".into(), false),
        ]);
        assert_eq!(buttons(PanelState::Paused)[0], ("resume".into(), false));
        assert_eq!(buttons(PanelState::Idle), [
            ("pause".into(), true), ("skip".into(), true), ("cancel".into(), true), ("queue".into(), false),
        ]);
    }

    #[test]
    fn same_state_gives_same_view() {
        assert_eq!(PanelView::of(&snap(false, false)), PanelView::of(&snap(false, false)));
        let a = PanelView::of(&snap(true, false));
        let mut next = snap(true, false);
        next.percent = 43.0;
        let b = PanelView::of(&next);
        assert_ne!(a, b);
        assert!(!a.is_transition_to(&b), "simple avancement : rythme normal");
        next.file_index = 3;
        assert!(a.is_transition_to(&PanelView::of(&next)), "fichier suivant : immédiat");
        assert!(a.is_transition_to(&PanelView::of(&snap(true, true))), "pause : immédiat");
    }

    #[test]
    fn disk_low_thresholds() {
        let gb = 1024 * 1024 * 1024u64;
        let d = |free, total| DiskInfo { free, total, volume: "D:".into() };
        assert!(!d(200 * gb, 1000 * gb).is_low());
        assert!(d(9 * gb, 100 * gb).is_low(), "sous 10 Go");
        assert!(d(40 * gb, 1000 * gb).is_low(), "sous 5 %");
        assert!(!d(60 * gb, 1000 * gb).is_low());
        assert_eq!(d(200 * gb, 1000 * gb).label(), "200 Go libres sur D:");
        assert_eq!(d(8 * gb + gb / 5, 100 * gb).label(), "⚠️ 8.2 Go libres sur D:");
        assert_eq!(fmt_bytes_rounded(512 * 1024 * 1024), "512 Mo");
    }

    #[test]
    fn disk_field_only_while_encoding() {
        let disk = DiskInfo { free: 1 << 40, total: 1 << 41, volume: "D:".into() };
        let running = PanelView::of(&snap(true, false)).with_disk(Some(&disk));
        assert_eq!(running.fields.last().map(|f| f.0.as_str()), Some("Espace libre"));
        assert!(PanelView::of(&snap(false, false)).with_disk(Some(&disk)).fields.is_empty());
        assert!(PanelView::of(&snap(true, false)).with_disk(None).fields.iter().all(|f| f.0 != "Espace libre"));
    }

    #[test]
    fn end_action_field_and_transition() {
        let base = PanelView::of(&snap(true, false));
        let sleep = PanelView::of(&snap(true, false)).with_end_action(EndAction::Sleep);
        assert_eq!(sleep.fields.last().map(|f| f.1.as_str()), Some("⏻ Mise en veille"));
        assert!(base.is_transition_to(&sleep), "changer l'action : affichage immédiat");
        assert_eq!(PanelView::of(&snap(true, false)).with_end_action(EndAction::None), base);
        assert_eq!(
            PanelView::of(&snap(false, false)).with_end_action(EndAction::Shutdown).fields.len(), 1,
            "visible aussi hors encodage : vaut pour la fin du prochain lot",
        );
    }

    #[test]
    fn progress_bar_is_bounded() {
        assert_eq!(progress_bar(-5.0).chars().filter(|c| *c == '█').count(), 0);
        assert_eq!(progress_bar(150.0).chars().filter(|c| *c == '█').count(), 20);
    }
}
