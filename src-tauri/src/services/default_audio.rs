//! Piste audio « par défaut » du fichier de sortie.
//!
//! Fonctions pures (aucun état global, aucun FFmpeg) : testables isolément.
//!
//! Règle de sélection, pour un type de contenu donné (film / série / animé) :
//!   1. la langue préférée de ce type, si une piste de cette langue existe ;
//!   2. sinon la première langue de l'ordre de repli présente dans le fichier ;
//!   3. sinon la première piste (de préférence hors commentaire / audiodescription).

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

fn same_lang(track_lang: &str, wanted: &str) -> bool {
    track_lang.trim().eq_ignore_ascii_case(wanted.trim())
}

/// Choisit l'index (dans la liste des pistes audio de sortie) de la piste à marquer « par défaut ».
/// `tracks` = (langue, titre). `preferred` peut être vide (→ seul le repli s'applique).
/// Retourne `None` uniquement si `tracks` est vide.
pub fn pick_default_audio(
    tracks: &[(String, String)],
    preferred: &str,
    fallback: &[String],
) -> Option<usize> {
    if tracks.is_empty() {
        return None;
    }
    let order = std::iter::once(preferred)
        .chain(fallback.iter().map(|s| s.as_str()))
        .filter(|l| !l.trim().is_empty());

    for lang in order {
        let hit = tracks
            .iter()
            .position(|t| same_lang(&t.0, lang) && !is_commentary_or_ad_title(&t.1))
            .or_else(|| tracks.iter().position(|t| same_lang(&t.0, lang)));
        if hit.is_some() {
            return hit;
        }
    }
    // Dernier recours : première piste, en évitant commentaire / audiodescription.
    tracks
        .iter()
        .position(|t| !is_commentary_or_ad_title(&t.1))
        .or(Some(0))
}

/// Arguments FFmpeg `-disposition:a:N` : `+default` sur la piste choisie, `-default` sur les autres.
/// Liste vide si aucune piste. Les autres flags (« comment », « original »…) ne sont jamais touchés.
pub fn audio_disposition_args(
    tracks: &[(String, String)],
    preferred: &str,
    fallback: &[String],
) -> Vec<String> {
    let Some(chosen) = pick_default_audio(tracks, preferred, fallback) else {
        return Vec::new();
    };
    let mut args = Vec::with_capacity(tracks.len() * 2);
    for i in 0..tracks.len() {
        args.push(format!("-disposition:a:{}", i));
        args.push(if i == chosen { "+default".to_string() } else { "-default".to_string() });
    }
    args
}
