//! Boutons de miniature de la barre des tâches (services/taskbar.rs) : partie pure, sans API Windows.

use rencodex::services::taskbar::{
    action_for, button_specs, glyph_contains, glyph_coverage, Controls, Glyph, ID_CANCEL, ID_PLAY_PAUSE, ID_SKIP,
};

const RUNNING: Controls = Controls { visible: true, paused: false, can_skip: true };

#[test]
fn hidden_outside_encoding() {
    let specs = button_specs(Controls::default());
    assert!(specs.iter().all(|s| s.hidden));
}

#[test]
fn order_and_ids_are_stable() {
    let ids: Vec<u32> = button_specs(RUNNING).iter().map(|s| s.id).collect();
    assert_eq!(ids, vec![ID_PLAY_PAUSE, ID_SKIP, ID_CANCEL]);
}

#[test]
fn play_pause_follows_paused_state() {
    let running = button_specs(RUNNING);
    assert_eq!(running[0].glyph, Glyph::Pause);
    assert_eq!(action_for(ID_PLAY_PAUSE, RUNNING), Some("pause"));

    let paused = Controls { paused: true, can_skip: false, ..RUNNING };
    assert_eq!(button_specs(paused)[0].glyph, Glyph::Play);
    assert_eq!(action_for(ID_PLAY_PAUSE, paused), Some("resume"));
}

#[test]
fn skip_is_disabled_and_inert_when_unavailable() {
    let no_skip = Controls { can_skip: false, ..RUNNING };
    assert!(!button_specs(no_skip)[1].enabled);
    assert_eq!(action_for(ID_SKIP, no_skip), None);
    assert_eq!(action_for(ID_SKIP, RUNNING), Some("skip"));
}

#[test]
fn cancel_always_available_while_visible() {
    let paused = Controls { paused: true, can_skip: false, ..RUNNING };
    assert!(button_specs(paused)[2].enabled);
    assert_eq!(action_for(ID_CANCEL, paused), Some("cancel"));
    assert_eq!(action_for(99, RUNNING), None);
}

#[test]
fn glyphs_have_expected_shape() {
    // Pause : deux barres séparées par un vide au centre.
    assert!(glyph_contains(Glyph::Pause, 0.3, 0.5));
    assert!(!glyph_contains(Glyph::Pause, 0.5, 0.5));
    // Lecture : plein à gauche du centre, vide vers les coins droits.
    assert!(glyph_contains(Glyph::Play, 0.4, 0.5));
    assert!(!glyph_contains(Glyph::Play, 0.8, 0.2));
    // Suivant : barre verticale à droite.
    assert!(glyph_contains(Glyph::Next, 0.75, 0.25));
    // Stop : centre plein, coin arrondi vide.
    assert!(glyph_contains(Glyph::Stop, 0.5, 0.5));
    assert!(!glyph_contains(Glyph::Stop, 0.221, 0.221));
}

#[test]
fn coverage_is_sized_and_antialiased() {
    for g in [Glyph::Pause, Glyph::Play, Glyph::Next, Glyph::Stop] {
        let c = glyph_coverage(g, 16);
        assert_eq!(c.len(), 256);
        assert!(c.contains(&255), "{g:?} : aucun pixel plein");
        assert!(c.contains(&0), "{g:?} : aucun pixel vide");
    }
    // Le triangle a des bords lissés (valeurs intermédiaires).
    assert!(glyph_coverage(Glyph::Play, 16).iter().any(|&a| a > 0 && a < 255));
}
