//! Commande Tauri : le frontend pousse le mapping des tags de langue au
//! backend (au chargement des préférences et à chaque modification).

use crate::naming::lang_tags::{self, LangTagMapping};

#[tauri::command]
pub fn set_lang_tag_mapping(mapping: LangTagMapping) {
    lang_tags::set_lang_tag_mapping(mapping);
}