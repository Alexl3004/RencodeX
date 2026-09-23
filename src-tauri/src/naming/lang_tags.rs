//! Moteur de tags de langue (VF, VFQ, VOSTFR, MULTI…) piloté par un mapping
//! éditable, et détection de région des pistes.
//!
//! ⚠ Pendant TypeScript : `src/lib/stores/langTags.ts`. Les deux moteurs
//! partagent `shared/lang_tag_default_mapping.json` (mapping par défaut) et
//! `shared/lang_tag_cases.json` (jeu de cas testé des deux côtés).
//!
//! Fichier à placer dans `src-tauri/src/naming/` puis déclarer dans
//! `naming/mod.rs` : `pub mod lang_tags;`

use once_cell::sync::Lazy;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::sync::RwLock;

// ── Modèle (miroir de types.ts) ────────────────────────────────────────────

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct LangTagWhen {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub audio_count: Option<String>, // "one" | "many"
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub audio_lang: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub audio_region: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub subs_include: Option<Vec<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub subs_count: Option<String>, // "none" | "one" | "many"
}

fn default_true() -> bool { true }

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct LangTagRule {
    #[serde(default)]
    pub id: String,
    #[serde(default = "default_true")]
    pub enabled: bool,
    #[serde(default)]
    pub when: LangTagWhen,
    #[serde(default)]
    pub tag: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct LangAlias {
    pub lang: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub region: Option<String>,
}

fn default_version() -> u32 { 1 }

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct LangTagMapping {
    #[serde(default = "default_version")]
    pub version: u32,
    #[serde(default)]
    pub aliases: BTreeMap<String, LangAlias>,
    #[serde(default)]
    pub rules: Vec<LangTagRule>,
}

/// Mapping par défaut : source unique partagée avec le frontend.
const DEFAULT_MAPPING_JSON: &str =
    include_str!("../../../shared/lang_tag_default_mapping.json");

impl Default for LangTagMapping {
    fn default() -> Self {
        serde_json::from_str(DEFAULT_MAPPING_JSON)
            .expect("shared/lang_tag_default_mapping.json invalide")
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct LangEntry {
    pub lang: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub region: Option<String>,
}

impl LangEntry {
    pub fn new(lang: &str, region: Option<&str>) -> Self {
        Self { lang: lang.to_string(), region: region.map(|r| r.to_string()) }
    }
}

// ── Moteur ─────────────────────────────────────────────────────────────────

fn eq_ci(a: Option<&str>, b: &str) -> bool {
    a.map_or(false, |a| a.eq_ignore_ascii_case(b))
}

fn matches(when: &LangTagWhen, audio: &[LangEntry], subs: &[LangEntry]) -> bool {
    let main = audio.first();

    if let Some(c) = &when.audio_count {
        let actual = if audio.len() > 1 { "many" } else { "one" };
        if actual != c { return false; }
    }
    if let Some(l) = &when.audio_lang {
        if !eq_ci(main.map(|m| m.lang.as_str()), l) { return false; }
    }
    if let Some(r) = &when.audio_region {
        if !eq_ci(main.and_then(|m| m.region.as_deref()), r) { return false; }
    }
    if let Some(list) = &when.subs_include {
        if !list.is_empty()
            && !subs.iter().any(|s| list.iter().any(|l| l.eq_ignore_ascii_case(&s.lang)))
        {
            return false;
        }
    }
    if let Some(c) = &when.subs_count {
        let actual = match subs.len() { 0 => "none", 1 => "one", _ => "many" };
        if actual != c { return false; }
    }
    true
}

/// Tag de langue. Aucun audio ou uniquement `und` → "" ; sinon première règle
/// activée qui correspond ; sinon code de la 1re langue en majuscules.
pub fn compute_lang_tag(audio: &[LangEntry], subs: &[LangEntry], mapping: &LangTagMapping) -> String {
    if audio.is_empty() || audio.iter().all(|a| a.lang == "und") {
        return String::new();
    }
    for rule in &mapping.rules {
        if rule.enabled && matches(&rule.when, audio, subs) {
            return rule.tag.clone();
        }
    }
    audio[0].lang.to_uppercase()
}

/// Regroupe par langue ; la région n'est gardée que si toutes les pistes de
/// cette langue qui en déclarent une sont d'accord.
#[allow(dead_code)]
pub fn collapse_by_lang(items: &[LangEntry]) -> Vec<LangEntry> {
    let mut order: Vec<String> = Vec::new();
    let mut regions: BTreeMap<String, Vec<String>> = BTreeMap::new();
    for it in items {
        if !order.contains(&it.lang) { order.push(it.lang.clone()); }
        let e = regions.entry(it.lang.clone()).or_default();
        if let Some(r) = &it.region {
            let r = r.to_uppercase();
            if !e.contains(&r) { e.push(r); }
        }
    }
    order
        .into_iter()
        .map(|lang| {
            let r = &regions[&lang];
            LangEntry { region: if r.len() == 1 { Some(r[0].clone()) } else { None }, lang }
        })
        .collect()
}

/// Variante « langues seules » (sans région) utilisée par `clean_filename`,
/// qui ne reçoit que des listes de codes langue. Utilise le mapping global.
#[allow(dead_code)]
pub fn compute_tag_from_langs(audio_langs: &[String], sub_langs: &[String]) -> String {
    compute_tag_from_langs_hint(audio_langs, sub_langs, false)
}

/// Comme `compute_tag_from_langs`, avec en plus l'indice « le nom d'origine
/// contient déjà un tag MULTI » (`force_multi`). Une seule piste audio est
/// alors traitée comme « plusieurs » (piste factice `und` ajoutée en fin :
/// la piste principale reste la première).
pub fn compute_tag_from_langs_hint(
    audio_langs: &[String],
    sub_langs: &[String],
    force_multi: bool,
) -> String {
    let mut a: Vec<LangEntry> = audio_langs.iter().map(|l| LangEntry::new(l, None)).collect();
    let s: Vec<LangEntry> = sub_langs.iter().map(|l| LangEntry::new(l, None)).collect();
    if force_multi && a.len() == 1 {
        a.push(LangEntry::new("und", None));
    }
    compute_lang_tag(&a, &s, &current_mapping())
}

// ── Mapping global (même modèle que set_custom_tech_tags & co) ─────────────

static MAPPING: Lazy<RwLock<LangTagMapping>> =
    Lazy::new(|| RwLock::new(LangTagMapping::default()));

pub fn current_mapping() -> LangTagMapping {
    MAPPING.read().map(|m| m.clone()).unwrap_or_default()
}

/// Remplace le mapping global après assainissement, et met à jour la liste
/// des tags personnalisés retirés des titres (`regex::set_lang_tag_strip`).
pub fn set_lang_tag_mapping(mapping: LangTagMapping) {
    let clean = sanitize_mapping(mapping);
    let strip = customized_tag_texts(&clean);
    if let Ok(mut w) = MAPPING.write() { *w = clean; }
    crate::naming::regex::set_lang_tag_strip(&strip);
}

/// Tags du mapping qui ne figurent pas dans le mapping par défaut : ce sont
/// eux qu'il faut apprendre à retirer d'un titre (`VFQ`, `MULTi`, `VF-QC`…).
pub fn customized_tag_texts(mapping: &LangTagMapping) -> Vec<String> {
    let defaults = all_tag_texts(&LangTagMapping::default());
    all_tag_texts(mapping)
        .into_iter()
        .filter(|t| !defaults.iter().any(|d| d.eq_ignore_ascii_case(t)))
        .collect()
}

/// Tags distincts et non vides du mapping (pour la liste de mots à retirer
/// d'un titre, cf. `strip_tech_tags`).
pub fn all_tag_texts(mapping: &LangTagMapping) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for r in &mapping.rules {
        if !r.tag.is_empty() && !out.contains(&r.tag) { out.push(r.tag.clone()); }
    }
    out
}

// ── Validation ─────────────────────────────────────────────────────────────

/// Retire les caractères interdits dans un nom de fichier ; espaces → `-`.
pub fn sanitize_tag_text(raw: &str) -> String {
    let cleaned: String = raw
        .chars()
        .filter(|c| !matches!(c, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*') && !c.is_control())
        .collect();
    let dashed = cleaned.split_whitespace().collect::<Vec<_>>().join("-");
    dashed.trim_matches(|c| c == '.' || c == '-').chars().take(32).collect()
}

pub fn normalize_alias_key(k: &str) -> String {
    k.trim().to_lowercase().replace('_', "-").split_whitespace().collect::<Vec<_>>().join(" ")
}

fn is_lang_code(s: &str) -> bool { s.len() == 3 && s.chars().all(|c| c.is_ascii_lowercase()) }
fn is_region_code(s: &str) -> bool { s.len() == 2 && s.chars().all(|c| c.is_ascii_uppercase()) }

/// Même garanties que `sanitizeLangTagMapping` (TS) : règles invalides
/// ignorées, ids dupliqués régénérés, tags nettoyés, vide → défaut.
pub fn sanitize_mapping(m: LangTagMapping) -> LangTagMapping {
    let mut seen: Vec<String> = Vec::new();
    let mut rules: Vec<LangTagRule> = Vec::new();
    for r in m.rules {
        let mut id = if r.id.is_empty() { format!("rule-{}", rules.len() + 1) } else { r.id.clone() };
        while seen.contains(&id) { id = format!("{}-{}", id, rules.len() + 1); }
        seen.push(id.clone());

        let mut w = r.when;
        w.audio_lang = w.audio_lang.map(|l| l.to_lowercase()).filter(|l| is_lang_code(l));
        w.audio_region = w.audio_region.map(|l| l.to_uppercase()).filter(|l| is_region_code(l));
        w.audio_count = w.audio_count.filter(|c| c == "one" || c == "many");
        w.subs_count = w.subs_count.filter(|c| c == "none" || c == "one" || c == "many");
        w.subs_include = w.subs_include.and_then(|v| {
            let mut out: Vec<String> = Vec::new();
            for l in v.into_iter().map(|l| l.to_lowercase()).filter(|l| is_lang_code(l)) {
                if !out.contains(&l) { out.push(l); }
            }
            if out.is_empty() { None } else { Some(out) }
        });
        rules.push(LangTagRule { id, enabled: r.enabled, when: w, tag: sanitize_tag_text(&r.tag) });
    }
    if rules.is_empty() { return LangTagMapping::default(); }

    let mut aliases = BTreeMap::new();
    for (k, a) in m.aliases {
        let key = normalize_alias_key(&k);
        let lang = a.lang.to_lowercase();
        if key.is_empty() || !is_lang_code(&lang) { continue; }
        let region = a.region.map(|r| r.to_uppercase()).filter(|r| is_region_code(r));
        aliases.insert(key, LangAlias { lang, region });
    }
    if aliases.is_empty() { aliases = LangTagMapping::default().aliases; }
    LangTagMapping { version: 1, aliases, rules }
}

// ── Détection de région ────────────────────────────────────────────────────

/// Normalise un texte pour la recherche de mots : minuscules, tout ce qui
/// n'est pas alphanumérique devient espace, bornes d'espaces.
fn word_pad(s: &str) -> String {
    let body: String = s
        .to_lowercase()
        .chars()
        .map(|c| if c.is_alphanumeric() { c } else { ' ' })
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");
    format!(" {} ", body)
}

/// Détecte la région d'une piste.
///
/// 1. tag `language` brut (`fr-CA`, `fra-CA`) : alias exact, sinon suffixe
///    `xx-YY` générique ;
/// 2. titre de piste (« VFQ », « Français (Québec) »…) : alias présent comme
///    mot entier, à condition que la langue de l'alias corresponde à celle
///    de la piste. En cas de plusieurs régions différentes → aucune (ambigu).
///
/// `lang` est le code ISO 3 lettres déjà normalisé (`normalize_lang`).
/// Ne modifie jamais `language` : la région ne sert qu'au nom de fichier.
pub fn detect_region(
    lang: &str,
    raw_lang_tag: &str,
    title: &str,
    aliases: &BTreeMap<String, LangAlias>,
) -> Option<String> {
    // 1. tag brut
    let raw = normalize_alias_key(raw_lang_tag);
    if let Some(a) = aliases.get(&raw) {
        if a.lang == lang { if let Some(r) = &a.region { return Some(r.clone()); } }
    }
    let parts: Vec<&str> = raw.split('-').collect();
    if parts.len() == 2 && parts[0].len() >= 2 && parts[0].len() <= 3 && parts[1].len() == 2
        && parts[1].chars().all(|c| c.is_ascii_alphabetic())
    {
        return Some(parts[1].to_uppercase());
    }

    // 2. titre
    if title.trim().is_empty() { return None; }
    let padded = word_pad(title);
    let mut found: Vec<String> = Vec::new();
    for (key, a) in aliases {
        let Some(region) = &a.region else { continue };
        if a.lang != lang { continue; }
        let needle = format!(" {} ", word_pad(key).trim());
        if padded.contains(&needle) && !found.contains(region) {
            found.push(region.clone());
        }
    }
    if found.len() == 1 { found.pop() } else { None }
}

/// Raccourci utilisant le mapping global (appelé depuis `analyze_file`).
pub fn detect_region_global(lang: &str, raw_lang_tag: &str, title: &str) -> Option<String> {
    detect_region(lang, raw_lang_tag, title, &current_mapping().aliases)
}