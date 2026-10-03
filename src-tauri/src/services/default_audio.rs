//! Piste audio « par défaut » du fichier de sortie.
//!
//! Fonctions pures (aucun état global, aucun FFmpeg) : testables isolément.
//!
//! Même principe que les tags de langue du nommage : une liste de **règles ordonnées**.
//! Pour chaque règle activée, dans l'ordre :
//!   1. ses conditions (`when`) doivent correspondre au fichier (type de contenu, nombre de
//!      pistes, langues audio / sous-titres présentes…) ;
//!   2. la piste qu'elle vise (`pick` : langue, région facultative) doit exister en sortie.
//!
//! La première règle qui remplit les deux conditions gagne. Sinon `if_none` décide :
//! `"first"` → 1re piste (hors commentaire / audiodescription), `"keep"` → on ne touche à rien.

use crate::models::{DefaultAudioPick, DefaultAudioRules, DefaultAudioWhen};

/// Piste audio de sortie, telle que connue au moment de poser le flag « par défaut ».
#[derive(Clone, Debug, Default, PartialEq)]
pub struct OutAudio {
    pub lang: String,
    pub title: String,
    /// Région (`FR`, `CA`…) ou vide.
    pub region: String,
}

impl OutAudio {
    pub fn new(lang: &str, title: &str, region: &str) -> Self {
        Self { lang: lang.to_string(), title: title.to_string(), region: region.to_string() }
    }
}

/// Ce que les règles savent du fichier en dehors des pistes audio elles-mêmes.
#[derive(Clone, Copy, Debug)]
pub struct AudioContext<'a> {
    /// `"anime"` | `"series"` | `"movie"`.
    pub kind: &'a str,
    /// Langues des sous-titres de sortie (une entrée par piste).
    pub subs: &'a [String],
}

/// Vrai si le titre d'une piste indique un commentaire ou une audiodescription :
/// on évite de la choisir comme piste par défaut quand une piste normale existe.
pub fn is_commentary_or_ad_title(title: &str) -> bool {
    let t = title.to_lowercase();
    let contains = [
        "commentary",
        "commentaire",
        "audio description",
        "audio-description",
        "audiodescription",
        "descriptive",
        "malvoyant",
        "visually impaired",
    ];
    contains.iter().any(|k| t.contains(k))
        // « AD » : uniquement en mot entier (évite « Download », « Canada »…)
        || t.split(|c: char| !c.is_alphanumeric()).any(|w| w == "ad")
}

fn same(a: &str, b: &str) -> bool {
    a.trim().eq_ignore_ascii_case(b.trim())
}

fn count_label(n: usize) -> &'static str {
    match n {
        0 => "none",
        1 => "one",
        _ => "many",
    }
}

fn any_lang(list: &[String], present: impl Fn(&str) -> bool) -> bool {
    list.iter().any(|l| !l.trim().is_empty() && present(l))
}

/// Les conditions d'une règle correspondent-elles à ce fichier ? (critère absent = ignoré)
fn when_matches(when: &DefaultAudioWhen, tracks: &[OutAudio], ctx: &AudioContext) -> bool {
    if let Some(k) = &when.kind {
        if !k.trim().is_empty() && !same(k, ctx.kind) {
            return false;
        }
    }
    if let Some(c) = &when.audio_count {
        // « one » / « many » seulement : « none » n'a pas de sens ici (il y a toujours une piste).
        let actual = if tracks.len() > 1 { "many" } else { "one" };
        if actual != c.trim() {
            return false;
        }
    }
    if let Some(list) = &when.audio_include {
        if !list.is_empty() && !any_lang(list, |l| tracks.iter().any(|t| same(&t.lang, l))) {
            return false;
        }
    }
    if let Some(list) = &when.subs_include {
        if !list.is_empty() && !any_lang(list, |l| ctx.subs.iter().any(|s| same(s, l))) {
            return false;
        }
    }
    if let Some(c) = &when.subs_count {
        if count_label(ctx.subs.len()) != c.trim() {
            return false;
        }
    }
    true
}

/// Index de la piste visée : langue (+ région si demandée) ; une piste normale est préférée à un
/// commentaire / une audiodescription de la même langue.
fn find_pick(tracks: &[OutAudio], pick: &DefaultAudioPick) -> Option<usize> {
    if pick.lang.trim().is_empty() {
        return None;
    }
    let region = pick.region.as_deref().map(str::trim).filter(|r| !r.is_empty());
    let is_hit = |t: &OutAudio| {
        same(&t.lang, &pick.lang) && region.map_or(true, |r| same(&t.region, r))
    };
    tracks
        .iter()
        .position(|t| is_hit(t) && !is_commentary_or_ad_title(&t.title))
        .or_else(|| tracks.iter().position(is_hit))
}

/// Choisit l'index (dans la liste des pistes audio de sortie) de la piste à marquer « par défaut ».
///
/// Retourne `None` si `tracks` est vide, ou si aucune règle ne désigne de piste alors que
/// `if_none == "keep"` (→ on ne touche pas aux flags de la source).
pub fn pick_default_audio(
    tracks: &[OutAudio],
    rules: &DefaultAudioRules,
    ctx: &AudioContext,
) -> Option<usize> {
    if tracks.is_empty() {
        return None;
    }
    for rule in rules.effective_rules() {
        if !rule.enabled || !when_matches(&rule.when, tracks, ctx) {
            continue;
        }
        if let Some(i) = find_pick(tracks, &rule.pick) {
            return Some(i);
        }
    }
    if rules.if_none.trim().eq_ignore_ascii_case("keep") {
        return None;
    }
    // Dernier recours : première piste, en évitant commentaire / audiodescription.
    tracks
        .iter()
        .position(|t| !is_commentary_or_ad_title(&t.title))
        .or(Some(0))
}

/// Arguments FFmpeg `-disposition:a:N` : `+default` sur la piste choisie, `-default` sur les autres.
/// Liste vide si aucune piste ou si rien n'est à changer. Les autres flags (« comment »,
/// « original »…) ne sont jamais touchés.
pub fn audio_disposition_args(
    tracks: &[OutAudio],
    rules: &DefaultAudioRules,
    ctx: &AudioContext,
) -> Vec<String> {
    let Some(chosen) = pick_default_audio(tracks, rules, ctx) else {
        return Vec::new();
    };
    let mut args = Vec::with_capacity(tracks.len() * 2);
    for i in 0..tracks.len() {
        args.push(format!("-disposition:a:{}", i));
        args.push(if i == chosen { "+default".to_string() } else { "-default".to_string() });
    }
    args
}