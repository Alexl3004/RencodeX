//! Tests du blocage de la mise en veille (`services::power`).
//!
//! Le comptage est testé avec un faux backend qui enregistre les appels :
//! aucun appel à l'API Windows, aucun état global (l'inhibiteur global de
//! l'application n'est jamais utilisé ici).

use rencodex::services::power::{system_inhibitor, SleepBackend, SleepInhibitor};
use std::sync::{Arc, Mutex};

#[derive(Default)]
struct Fake {
    events: Mutex<Vec<&'static str>>,
}

impl SleepBackend for Fake {
    fn engage(&self) {
        self.events.lock().unwrap().push("engage");
    }
    fn release(&self) {
        self.events.lock().unwrap().push("release");
    }
}

impl Fake {
    fn events(&self) -> Vec<&'static str> {
        self.events.lock().unwrap().clone()
    }
}

fn setup() -> (Arc<Fake>, Arc<SleepInhibitor>) {
    let fake = Arc::new(Fake::default());
    let inhibitor = SleepInhibitor::new(fake.clone());
    (fake, inhibitor)
}

#[test]
fn nothing_is_engaged_before_the_first_acquire() {
    let (fake, inhibitor) = setup();
    assert!(fake.events().is_empty());
    assert_eq!(inhibitor.holders(), 0);
}

#[test]
fn first_acquire_engages_and_drop_releases() {
    let (fake, inhibitor) = setup();
    let guard = inhibitor.acquire();
    assert_eq!(fake.events(), ["engage"]);
    assert_eq!(inhibitor.holders(), 1);

    drop(guard);
    assert_eq!(fake.events(), ["engage", "release"]);
    assert_eq!(inhibitor.holders(), 0);
}

#[test]
fn nested_guards_engage_once_and_release_only_with_the_last() {
    let (fake, inhibitor) = setup();
    let a = inhibitor.acquire();
    let b = inhibitor.acquire();
    assert_eq!(fake.events(), ["engage"], "pas de second engage");
    assert_eq!(inhibitor.holders(), 2);

    drop(a);
    assert_eq!(fake.events(), ["engage"], "encore un détenteur : pas de release");
    assert_eq!(inhibitor.holders(), 1);

    drop(b);
    assert_eq!(fake.events(), ["engage", "release"]);
}

#[test]
fn guards_can_be_dropped_in_any_order() {
    let (fake, inhibitor) = setup();
    let a = inhibitor.acquire();
    let b = inhibitor.acquire();
    let c = inhibitor.acquire();
    drop(b);
    drop(c);
    assert_eq!(fake.events(), ["engage"]);
    drop(a);
    assert_eq!(fake.events(), ["engage", "release"]);
}

#[test]
fn can_be_acquired_again_after_a_full_release() {
    let (fake, inhibitor) = setup();
    drop(inhibitor.acquire());
    drop(inhibitor.acquire());
    assert_eq!(fake.events(), ["engage", "release", "engage", "release"]);
}

#[test]
fn guard_is_released_when_a_panic_unwinds() {
    let (fake, inhibitor) = setup();
    let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        let _guard = inhibitor.acquire();
        panic!("échec simulé pendant l'encodage");
    }));
    assert!(result.is_err());
    assert_eq!(fake.events(), ["engage", "release"]);
    assert_eq!(inhibitor.holders(), 0);
}

#[test]
fn guard_is_released_on_early_return() {
    fn run(inhibitor: &Arc<SleepInhibitor>) -> Result<(), String> {
        let _guard = inhibitor.acquire();
        Err("sortie anticipée".into())
    }
    let (fake, inhibitor) = setup();
    assert!(run(&inhibitor).is_err());
    assert_eq!(fake.events(), ["engage", "release"]);
}

#[test]
fn concurrent_use_keeps_transitions_balanced() {
    let (fake, inhibitor) = setup();
    let threads: Vec<_> = (0..8)
        .map(|_| {
            let inhibitor = Arc::clone(&inhibitor);
            std::thread::spawn(move || {
                for _ in 0..200 {
                    let _guard = inhibitor.acquire();
                    std::thread::yield_now();
                }
            })
        })
        .collect();
    for t in threads {
        t.join().unwrap();
    }

    assert_eq!(inhibitor.holders(), 0);
    let events = fake.events();
    assert_eq!(events.first(), Some(&"engage"));
    assert_eq!(events.last(), Some(&"release"));
    // Jamais deux engage (ou deux release) d'affilée : transitions strictement alternées.
    for pair in events.windows(2) {
        assert_ne!(pair[0], pair[1], "transitions non alternées : {events:?}");
    }
}

#[test]
fn real_system_backend_engages_and_releases_without_panic() {
    // Sous Windows, appelle réellement SetThreadExecutionState via le thread
    // dédié ; ailleurs, le backend est un no-op. Instance locale : l'inhibiteur
    // global de l'application n'est pas touché.
    let inhibitor = system_inhibitor();
    {
        let _a = inhibitor.acquire();
        let _b = inhibitor.acquire();
        assert_eq!(inhibitor.holders(), 2);
    }
    assert_eq!(inhibitor.holders(), 0);
    // Cycle répété : le thread dédié doit pouvoir être recréé.
    drop(inhibitor.acquire());
    assert_eq!(inhibitor.holders(), 0);
}
