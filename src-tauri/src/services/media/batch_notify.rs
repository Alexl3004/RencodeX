//! Notifications choisies pour UN lot (récapitulatif avant encodage). Absent = réglages enregistrés, comme avant.
//! Rien n'est enregistré : ces choix ne valent que pour la file en cours.

/// Choix du lot transmis par `start_encoding`. Chaque champ absent laisse le réglage enregistré décider.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, serde::Deserialize)]
pub struct BatchNotify {
    /// Notifications Windows : `Some(false)` = silence pour ce lot (fichiers et fin de lot) ;
    /// `Some(true)` = notification de fin de lot même si le réglage est coupé.
    #[serde(default)]
    pub native: Option<bool>,
    /// Discord : `Some(false)` = aucun message pour ce lot. `Some(true)` ne force rien (le bot doit être configuré
    /// et chaque type de message activé dans ses réglages).
    #[serde(default)]
    pub discord: Option<bool>,
}

impl BatchNotify {
    /// Notification Windows de fin de lot.
    pub fn native_batch(&self, pref: bool) -> bool {
        self.native.unwrap_or(pref)
    }
    /// Notification Windows de fin de fichier : coupée seulement si le lot demande le silence.
    pub fn native_file(&self, pref: bool) -> bool {
        pref && self.native != Some(false)
    }
    /// Messages Discord autorisés pour ce lot.
    pub fn discord_allowed(&self) -> bool {
        self.discord != Some(false)
    }
}

#[cfg(test)]
mod tests {
    use super::BatchNotify;

    #[test]
    fn absent_follows_saved_settings() {
        let n = BatchNotify::default();
        assert!(n.native_batch(true));
        assert!(!n.native_batch(false));
        assert!(n.native_file(true));
        assert!(!n.native_file(false));
        assert!(n.discord_allowed());
    }

    #[test]
    fn native_off_silences_files_and_batch() {
        let n = BatchNotify { native: Some(false), discord: None };
        assert!(!n.native_batch(true));
        assert!(!n.native_file(true));
    }

    #[test]
    fn native_on_forces_batch_only() {
        let n = BatchNotify { native: Some(true), discord: None };
        assert!(n.native_batch(false));
        assert!(!n.native_file(false));
    }

    #[test]
    fn discord_off_mutes_the_batch() {
        assert!(!BatchNotify { native: None, discord: Some(false) }.discord_allowed());
        assert!(BatchNotify { native: None, discord: Some(true) }.discord_allowed());
    }

    #[test]
    fn deserializes_partial_payload() {
        let n: BatchNotify = serde_json::from_str(r#"{"discord":false}"#).unwrap();
        assert_eq!(n, BatchNotify { native: None, discord: Some(false) });
    }
}
