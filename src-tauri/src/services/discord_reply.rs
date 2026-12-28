//! Réponses du bot Discord en embed (`/status`, `/queue`, `/help`, retours d'action, erreurs) :
//! rendu à partir de l'état de l'encodeur, sans réseau, testable.

use crate::services::discord_embed::{color, BOT_NAME};
use crate::models::{EncodedFileRow, FileRecord, Stats};
use crate::services::discord_panel::{
    fmt_bytes_rounded, fmt_dur, fmt_eta_discord, fmt_mb, fmt_saved, short_name, DiskInfo, PanelState, PanelView,
};
use crate::services::end_action::{EndAction, Finished};
use crate::state::EncoderSnapshot;
use twilight_model::channel::message::Embed;
use twilight_util::builder::embed::{EmbedBuilder, EmbedFieldBuilder, EmbedFooterBuilder};

/// Limite Discord de la description d'un embed.
pub const DESCRIPTION_MAX: usize = 4096;
/// Lignes de fichiers listées par `/queue` (fenêtre autour du fichier en cours).
pub const QUEUE_MAX_LINES: usize = 25;

/// Couleur de la barre latérale, alignée sur la palette des notifications.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Tone { Info, Success, Warning, Danger, Neutral }

impl Tone {
    pub fn color(self) -> u32 {
        match self {
            Self::Info    => color::INFO,
            Self::Success => color::SUCCESS,
            Self::Warning => color::WARNING,
            Self::Danger  => color::DANGER,
            Self::Neutral => color::NEUTRAL,
        }
    }
}

/// Pied commun aux embeds du bot : « RenCodeX · … ».
pub fn footer(text: &str) -> EmbedFooterBuilder {
    EmbedFooterBuilder::new(format!("{BOT_NAME} · {text}"))
}

/// Description tronquée à la limite Discord.
fn clamp_description(text: &str) -> String {
    if text.chars().count() <= DESCRIPTION_MAX {
        return text.to_string();
    }
    format!("{}…", text.chars().take(DESCRIPTION_MAX - 1).collect::<String>())
}

/// Retour court d'une action ou d'une erreur : un titre, une précision facultative.
pub fn feedback(tone: Tone, title: &str, description: Option<&str>) -> Embed {
    let mut b = EmbedBuilder::new().title(title).color(tone.color());
    if let Some(d) = description {
        b = b.description(clamp_description(d));
    }
    b.build()
}

/// `/status` : même rendu que le panneau (espace disque, action de fin de file), plus le temps écoulé.
pub fn status(s: &EncoderSnapshot, disk: Option<&DiskInfo>, end: EndAction) -> Embed {
    let mut view = PanelView::of(s).with_disk(disk).with_end_action(end);
    if view.state != PanelState::Idle {
        view.fields.insert(3, ("Écoulé".into(), fmt_dur(s.elapsed_secs), true));
    }
    view.embed_with_footer(footer("Statut"))
}

/// `/queue` : fichiers avec leur état (✅ fait, ⏳ en cours, ⏸ en attente), fin estimée et économie.
pub fn queue(s: &EncoderSnapshot) -> Embed {
    let state = PanelState::of(s);
    if s.queue_names.is_empty() {
        return EmbedBuilder::new()
            .title("📭 File vide")
            .description("Aucun fichier en attente.")
            .color(Tone::Neutral.color())
            .footer(footer("File d'attente"))
            .build();
    }

    let total = s.queue_names.len();
    let start = if total <= QUEUE_MAX_LINES { 0 }
        else { s.file_index.saturating_sub(2).min(total - QUEUE_MAX_LINES) };
    let end = (start + QUEUE_MAX_LINES).min(total);

    let mut lines = Vec::new();
    if start > 0 {
        lines.push(format!("… {start} fichier(s) déjà traité(s)"));
    }
    for (i, name) in s.queue_names.iter().enumerate().skip(start).take(end - start) {
        let prefix = if i < s.file_index { "✅" }
            else if i == s.file_index && s.encoding { "⏳" }
            else { "⏸" };
        lines.push(format!("{prefix} `{}`", short_name(name)));
    }
    if end < total {
        lines.push(format!("… +{} autre(s) en attente", total - end));
    }

    let mut b = EmbedBuilder::new()
        .title(format!("📋 File d'attente — {}/{}", (s.file_index + 1).min(s.file_total.max(1)), s.file_total))
        .description(clamp_description(&lines.join("\n")))
        .color(state.color())
        .footer(footer("File d'attente"));
    if state == PanelState::Running {
        if let Some(eta) = fmt_eta_discord(s.remaining) {
            b = b.field(EmbedFieldBuilder::new("Fin estimée", eta).inline());
        }
    }
    if let Some(saved) = fmt_saved(s.done_original_mb, s.done_encoded_mb) {
        b = b.field(EmbedFieldBuilder::new("Déjà terminés", saved).inline());
    }
    b.build()
}

/// Nombre d'encodages listés par `/history` sans option, et au maximum.
pub const HISTORY_DEFAULT: usize = 10;
pub const HISTORY_MAX: usize = 25;

/// Gain en pourcentage (positif : plus petit que la source).
fn gain_pct(original_mb: f64, encoded_mb: f64) -> Option<f64> {
    (original_mb > 0.0).then_some(100.0 * (original_mb - encoded_mb) / original_mb)
}

/// Nom court pour une ligne d'historique (45 caractères) : 25 lignes tiennent dans un embed.
fn history_name(name: &str) -> String {
    let short = short_name(name);
    if short.chars().count() > 45 {
        format!("{}…", short.chars().take(44).collect::<String>())
    } else {
        short
    }
}

/// `/history` : derniers encodages, du plus récent au plus ancien (`rows` déjà triées et limitées).
pub fn history(rows: &[EncodedFileRow]) -> Embed {
    if rows.is_empty() {
        return EmbedBuilder::new()
            .title("🕘 Historique vide")
            .description("Aucun encodage enregistré pour l'instant.")
            .color(Tone::Neutral.color())
            .footer(footer("Historique"))
            .build();
    }
    let lines: Vec<String> = rows
        .iter()
        .map(|r| {
            let gain = gain_pct(r.original_mb, r.encoded_mb)
                .map(|g| format!(" ({}{:.0} %)", if g >= 0.0 { "−" } else { "+" }, g.abs()))
                .unwrap_or_default();
            let when = chrono::DateTime::parse_from_rfc3339(&r.encoded_at)
                .map(|d| format!(" · <t:{}:R>", d.timestamp()))
                .unwrap_or_default();
            format!(
                "`{}` — {} → {}{gain} · {}{when}",
                history_name(&r.name), fmt_mb(r.original_mb), fmt_mb(r.encoded_mb),
                fmt_dur(r.encode_secs.max(0.0) as u64),
            )
        })
        .collect();
    EmbedBuilder::new()
        .title(format!("🕘 {} dernier(s) encodage(s)", rows.len()))
        .description(clamp_description(&lines.join("\n")))
        .color(Tone::Info.color())
        .footer(footer("Historique"))
        .build()
}

fn record_line(r: &FileRecord) -> String {
    format!("`{}` — {} → {}", history_name(&r.name), fmt_mb(r.original_mb), fmt_mb(r.encoded_mb))
}

/// `/stats` : bilan global, les mêmes chiffres que les statistiques de l'app.
pub fn stats(st: &Stats) -> Embed {
    if st.total_files == 0 {
        return EmbedBuilder::new()
            .title("📊 Aucune statistique")
            .description("Aucun fichier encodé pour l'instant.")
            .color(Tone::Neutral.color())
            .footer(footer("Statistiques"))
            .build();
    }
    let field = |name: &str, value: String| EmbedFieldBuilder::new(name, value).inline();
    let saved = fmt_saved(st.total_original_mb, st.total_encoded_mb).unwrap_or_else(|| "—".into());
    let gain = gain_pct(st.total_original_mb, st.total_encoded_mb)
        .map(|g| format!("{g:.1} %"))
        .unwrap_or_else(|| "—".into());
    let mut b = EmbedBuilder::new()
        .title("📊 Statistiques d'encodage")
        .color(color::STATS)
        .footer(footer("Statistiques"))
        .field(field("Fichiers encodés", st.total_files.to_string()))
        .field(field("Volume traité", fmt_mb(st.total_original_mb)))
        .field(field("Économisé", saved))
        .field(field("Temps d'encodage", fmt_dur(st.total_secs.max(0.0) as u64)))
        .field(field("Gain moyen", gain));
    if let Some(r) = &st.record_heaviest {
        b = b.field(EmbedFieldBuilder::new("Le plus lourd", record_line(r)));
    }
    if let Some(r) = &st.record_best_ratio {
        b = b.field(EmbedFieldBuilder::new("Meilleur gain", record_line(r)));
    }
    b.build()
}

/// Alerte publiée une fois par lot quand l'espace libre passe sous le seuil.
pub fn disk_alert(disk: &DiskInfo) -> Embed {
    feedback(
        Tone::Warning,
        &format!("⚠️ Espace disque faible : {} libres sur {}", fmt_bytes_rounded(disk.free), disk.volume),
        Some("L'encodage continue, mais le disque de sortie risque d'être plein avant la fin du lot."),
    )
}

/// Réponse à `/fin` une fois le choix enregistré.
pub fn end_choice(action: EndAction, by: &str) -> Embed {
    if action == EndAction::None {
        return feedback(Tone::Neutral, "⏻ À la fin du lot : rien", Some(&format!("Programmé par {by}.")));
    }
    feedback(
        Tone::Info,
        &format!("⏻ À la fin du lot : {}", action.label()),
        Some(&format!(
            "Programmé par {by}. Compte à rebours de {} s une fois le lot terminé, annulable ici ou dans l'application. \
             Sans effet si le lot est annulé.",
            crate::services::end_action::COUNTDOWN_SECS,
        )),
    )
}

/// Message du compte à rebours (avec bouton « Annuler »).
pub fn end_countdown(action: EndAction, deadline_unix: i64) -> Embed {
    feedback(
        Tone::Warning,
        &format!("⏻ Fin de lot : {}", action.label()),
        Some(&format!("Le lot est terminé. Action <t:{deadline_unix}:R> (à <t:{deadline_unix}:T>).")),
    )
}

/// Issue du compte à rebours, qui remplace son message.
pub fn end_finished(action: EndAction, outcome: &Finished) -> Embed {
    match outcome {
        Finished::Cancelled { by } => feedback(Tone::Success, &format!("↩ Annulé : {}", action.label()), Some(&format!("Par {by}."))),
        Finished::Executed => feedback(Tone::Neutral, &format!("⏻ {} en cours", action.label()), None),
        Finished::Failed(e) => feedback(Tone::Danger, &format!("⚠️ {} impossible", action.label()), Some(e)),
    }
}

/// `/help` : une ligne par commande, limite d'usage en pied.
pub fn help(commands: &[(&str, &str)], max: usize, window_secs: u64) -> Embed {
    let lines: Vec<String> = commands.iter().map(|(name, desc)| format!("`/{name}` — {desc}")).collect();
    EmbedBuilder::new()
        .title("🤖 Commandes RenCodeX")
        .description(clamp_description(&lines.join("\n")))
        .color(Tone::Info.color())
        .footer(footer(&format!("Limite : {max} commandes / {window_secs} s par utilisateur")))
        .build()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn snap(encoding: bool, pause: bool, names: usize, file_index: usize) -> EncoderSnapshot {
        EncoderSnapshot {
            encoding, cancel: false, skip: false, pause, child_pid: None,
            percent: 42.0, speed: 1.5, remaining: 600.0, file_index, file_total: names,
            current_file: "Film.mkv".into(), current_out: None,
            queue_names: (0..names).map(|i| format!("Fichier {i:03}.mkv")).collect(),
            elapsed_secs: 125, done_original_mb: 2048.0, done_encoded_mb: 1024.0,
        }
    }

    fn field_names(e: &Embed) -> Vec<&str> {
        e.fields.iter().map(|f| f.name.as_str()).collect()
    }

    #[test]
    fn feedback_color_follows_tone() {
        let e = feedback(Tone::Danger, "⛔ Accès refusé", Some("Non autorisé."));
        assert_eq!(e.color, Some(color::DANGER));
        assert_eq!(e.description.as_deref(), Some("Non autorisé."));
        assert_eq!(feedback(Tone::Neutral, "x", None).color, Some(color::NEUTRAL));
        assert!(feedback(Tone::Info, "x", None).description.is_none());
    }

    #[test]
    fn feedback_description_is_clamped() {
        let long = "a".repeat(DESCRIPTION_MAX + 50);
        let e = feedback(Tone::Info, "x", Some(&long));
        assert_eq!(e.description.unwrap().chars().count(), DESCRIPTION_MAX);
    }

    #[test]
    fn status_adds_elapsed_while_encoding() {
        let e = status(&snap(true, false, 5, 2), None, EndAction::None);
        assert_eq!(field_names(&e), ["Fichier", "Vitesse", "Restant", "Écoulé", "Fin estimée", "Déjà terminés"]);
        assert_eq!(e.fields[3].value, "2m05s");
        assert_eq!(e.color, Some(color::INFO));
        assert_eq!(e.footer.unwrap().text, "RenCodeX · Statut");

        let paused = status(&snap(true, true, 5, 2), None, EndAction::None);
        assert_eq!(paused.color, Some(color::WARNING));

        let idle = status(&snap(false, false, 0, 0), None, EndAction::None);
        assert!(idle.fields.is_empty());
        assert_eq!(idle.color, Some(color::NEUTRAL));
    }

    #[test]
    fn queue_marks_each_file_state() {
        let e = queue(&snap(true, false, 4, 1));
        let d = e.description.unwrap();
        let lines: Vec<&str> = d.lines().collect();
        assert_eq!(lines.len(), 4);
        assert!(lines[0].starts_with("✅") && lines[1].starts_with("⏳") && lines[2].starts_with("⏸"));
        assert_eq!(e.title.as_deref(), Some("📋 File d'attente — 2/4"));
        assert_eq!(field_names(&queue(&snap(true, false, 4, 1))), ["Fin estimée", "Déjà terminés"]);
    }

    #[test]
    fn queue_window_is_limited() {
        let e = queue(&snap(true, false, 100, 50));
        let d = e.description.unwrap();
        let files = d.lines().filter(|l| l.contains('`')).count();
        assert_eq!(files, QUEUE_MAX_LINES);
        assert!(d.starts_with("… 48 fichier(s) déjà traité(s)"), "{d}");
        assert!(d.ends_with("… +27 autre(s) en attente"), "{d}");
        assert!(d.chars().count() <= DESCRIPTION_MAX);
    }

    #[test]
    fn queue_truncates_long_names() {
        let mut s = snap(false, false, 1, 0);
        s.queue_names = vec!["x".repeat(200)];
        let d = queue(&s).description.unwrap();
        assert!(d.contains('…') && d.chars().count() < 80, "{d}");
    }

    #[test]
    fn empty_queue() {
        let e = queue(&snap(false, false, 0, 0));
        assert_eq!(e.title.as_deref(), Some("📭 File vide"));
    }

    fn row(name: &str, original_mb: f64, encoded_mb: f64) -> EncodedFileRow {
        EncodedFileRow {
            name: name.into(), original_mb, encoded_mb, ratio_pct: 0.0, duration_s: 0.0, encode_secs: 725.0,
            encoded_at: "2026-11-25T20:00:00+00:00".into(), crf: 24, preset: "p5".into(), video_mode: String::new(),
            video_codec: "hevc".into(), quality_metric: None, quality_score: None,
        }
    }

    #[test]
    fn history_lines_show_sizes_gain_and_date() {
        let e = history(&[row("Film.mkv", 4300.0, 1126.0), row("Gros.mkv", 1000.0, 1200.0)]);
        let d = e.description.unwrap();
        let lines: Vec<&str> = d.lines().collect();
        assert_eq!(lines[0], "`Film.mkv` — 4.20 Go → 1.10 Go (−74 %) · 12m05s · <t:1795636800:R>");
        assert!(lines[1].contains("(+20 %)"), "{}", lines[1]);
        assert_eq!(e.title.as_deref(), Some("🕘 2 dernier(s) encodage(s)"));
    }

    #[test]
    fn history_fits_discord_limits() {
        let rows: Vec<EncodedFileRow> = (0..HISTORY_MAX).map(|_| row(&"x".repeat(200), 4300.0, 1126.0)).collect();
        let d = history(&rows).description.unwrap();
        assert_eq!(d.lines().count(), HISTORY_MAX);
        assert!(d.chars().count() <= DESCRIPTION_MAX);
        assert_eq!(history(&[]).title.as_deref(), Some("🕘 Historique vide"));
    }

    #[test]
    fn stats_summary() {
        let st = Stats {
            total_files: 12, total_original_mb: 40960.0, total_encoded_mb: 10240.0, total_secs: 7200.0,
            record_heaviest: Some(FileRecord {
                name: "Gros.mkv".into(), original_mb: 8192.0, encoded_mb: 2048.0, ratio_pct: 25.0,
            }),
            ..Default::default()
        };
        let e = stats(&st);
        let fields: Vec<(&str, &str)> = e.fields.iter().map(|f| (f.name.as_str(), f.value.as_str())).collect();
        assert_eq!(fields[0], ("Fichiers encodés", "12"));
        assert_eq!(fields[2], ("Économisé", "30.00 Go économisés (75.0%)"));
        assert_eq!(fields[3], ("Temps d'encodage", "2h00"));
        assert_eq!(fields[4], ("Gain moyen", "75.0 %"));
        assert_eq!(fields[5].0, "Le plus lourd");
        assert_eq!(e.color, Some(color::STATS));
        assert_eq!(stats(&Stats::default()).title.as_deref(), Some("📊 Aucune statistique"));
    }

    #[test]
    fn disk_alert_names_the_volume() {
        let e = disk_alert(&DiskInfo { free: 8 * 1024 * 1024 * 1024, total: 1 << 40, volume: "D:".into() });
        assert_eq!(e.title.as_deref(), Some("⚠️ Espace disque faible : 8.0 Go libres sur D:"));
        assert_eq!(e.color, Some(color::WARNING));
    }

    #[test]
    fn end_action_messages() {
        assert_eq!(end_choice(EndAction::Sleep, "alex").color, Some(color::INFO));
        assert!(end_choice(EndAction::Sleep, "alex").description.unwrap().contains("Programmé par alex"));
        assert_eq!(end_choice(EndAction::None, "alex").color, Some(color::NEUTRAL));
        let cd = end_countdown(EndAction::Shutdown, 1_800_000_000);
        assert_eq!(cd.title.as_deref(), Some("⏻ Fin de lot : Arrêt du PC"));
        assert!(cd.description.unwrap().contains("<t:1800000000:R>"));
        let c = end_finished(EndAction::Sleep, &Finished::Cancelled { by: "Discord (alex)".into() });
        assert_eq!(c.color, Some(color::SUCCESS));
        assert_eq!(end_finished(EndAction::Sleep, &Finished::Failed("x".into())).color, Some(color::DANGER));
    }

    #[test]
    fn help_lists_commands_and_limit() {
        let e = help(&[("status", "Progression"), ("help", "Aide")], 2, 10);
        assert_eq!(e.description.as_deref(), Some("`/status` — Progression\n`/help` — Aide"));
        assert_eq!(e.footer.unwrap().text, "RenCodeX · Limite : 2 commandes / 10 s par utilisateur");
    }
}
