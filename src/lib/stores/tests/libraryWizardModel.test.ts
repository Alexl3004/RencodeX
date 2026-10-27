import { describe, it, expect } from "vitest";
import { defaultLibrarySortConfig, detectLibraryLayout, LIBRARY_PROFILES, LIBRARY_PROFILE_LABELS } from "../encoding/librarySort";
import {
  LIBRARY_LAST, LIBRARY_STEPS, asksAboutSeason, canFinish, canGoNext, canGoPrev, commitDraft, draftFrom, enabledProfiles,
  finishBlockedReason, finishLabel, goNext, goPrev, goTo, initialLibraryWizard, isAbsoluteLibraryPath, isLastStep,
  isLibraryConfigured, libraryStepIndex, rootProblem, stepValid, summarizeLibrary, typesProblem, unvisitedSteps,
  withLayout, withProfileEnabled, detectProfileLayout, withProfileLayout, withProfileTemplate, withProfileRoot, profileTabs,
} from "../app/libraryWizardModel";

const withRoot = (root: string) => ({ ...defaultLibrarySortConfig(), root });

describe("chemins absolus", () => {
  it.each(["D:\\Médias", "d:/Médias", "C:\\", "\\\\NAS\\Médias", "/mnt/media", '"D:\\Médias"', "  D:\\Médias  "])("%s : accepté", (p) => {
    expect(isAbsoluteLibraryPath(p)).toBe(true);
  });
  it.each(["", "   ", "Médias", "..\\Médias", "./media", "D:", "\\", null, undefined])("%s : refusé", (p) => {
    expect(isAbsoluteLibraryPath(p as string | null | undefined)).toBe(false);
  });
});

describe("étape Emplacement", () => {
  it("racine vide : bloquée, avec un message", () => {
    expect(rootProblem(defaultLibrarySortConfig())).toMatch(/dossier principal/);
    expect(stepValid(0, defaultLibrarySortConfig())).toBe(false);
  });

  it("racine relative : bloquée, le message cite un exemple", () => {
    expect(rootProblem(withRoot("Médias"))).toMatch(/D:\\Médias/);
  });

  it("racine absolue : valide", () => {
    expect(rootProblem(withRoot("D:\\Médias"))).toBeNull();
  });

  it("pas de racine globale mais une racine propre à CHAQUE type rangé : valide", () => {
    const c = defaultLibrarySortConfig();
    for (const p of LIBRARY_PROFILES) c[p] = { ...c[p], enabled: p === "movie" || p === "series", root: p === "movie" ? "D:\\Films" : "E:\\Séries" };
    expect(rootProblem(c)).toBeNull();
  });

  it("pas de racine globale et un type rangé sans racine propre : bloquée", () => {
    const c = defaultLibrarySortConfig();
    c.movie = { ...c.movie, root: "D:\\Films" };
    expect(rootProblem(c)).not.toBeNull();
  });
});

describe("étape Contenus", () => {
  it("au moins un type : sinon bloquée", () => {
    let c = withRoot("D:\\M");
    for (const p of LIBRARY_PROFILES) c = withProfileEnabled(c, p, false);
    expect(typesProblem(c)).toMatch(/au moins un type/);
    expect(stepValid(1, c)).toBe(false);
    c = withProfileEnabled(c, "anime", true);
    expect(typesProblem(c)).toBeNull();
    expect(enabledProfiles(c)).toEqual(["anime"]);
  });

  it("withProfileEnabled ne modifie pas l'original", () => {
    const c = defaultLibrarySortConfig();
    const d = withProfileEnabled(c, "movie", false);
    expect(c.movie.enabled).toBe(true);
    expect(d.movie.enabled).toBe(false);
  });
});

describe("étapes sans condition", () => {
  it("Dossiers, Cas particuliers, Contrôle, Récapitulatif : toujours quittables", () => {
    for (const i of [2, 3, 4, 5]) expect(stepValid(i, defaultLibrarySortConfig())).toBe(true);
  });
});

describe("navigation (mode setup)", () => {
  const ok = withRoot("D:\\Médias");

  it("part de l'étape 1, seule visitée", () => {
    const s = initialLibraryWizard("setup");
    expect(s.step).toBe(0);
    expect(s.visited).toEqual([true, false, false, false, false, false]);
    expect(canGoPrev(s)).toBe(false);
  });

  it("« Suivant » est refusé tant que l'emplacement est invalide (même objet renvoyé)", () => {
    const s = initialLibraryWizard("setup");
    const bad = defaultLibrarySortConfig();
    expect(canGoNext(s, bad)).toBe(false);
    expect(goNext(s, bad)).toBe(s);
  });

  it("avancer marque l'étape suivante comme visitée", () => {
    const s = goNext(initialLibraryWizard("setup"), ok);
    expect(s.step).toBe(1);
    expect(s.visited[1]).toBe(true);
    expect(s.visited[2]).toBe(false);
  });

  it("« Précédent » revient d'une étape sans perdre les visites", () => {
    const s = goPrev(goNext(initialLibraryWizard("setup"), ok));
    expect(s.step).toBe(0);
    expect(s.visited[1]).toBe(true);
  });

  it("la barre de progression ne mène qu'aux étapes visitées", () => {
    let s = initialLibraryWizard("setup");
    expect(goTo(s, 3, ok)).toBe(s);
    s = goNext(goNext(s, ok), ok); // étape 3 (index 2)
    expect(goTo(s, 0, ok).step).toBe(0);
    expect(goTo(s, 1, ok).step).toBe(1);
  });

  it("indices invalides ignorés", () => {
    const s = initialLibraryWizard("setup");
    for (const i of [-1, 99, 1.5, NaN]) expect(goTo(s, i, withRoot("D:\\M"))).toBe(s);
  });

  it("on ne saute pas par-dessus une étape devenue invalide", () => {
    let s = initialLibraryWizard("setup");
    for (let i = 0; i < LIBRARY_LAST; i++) s = goNext(s, ok);
    expect(isLastStep(s)).toBe(true);
    const back = goTo(s, 0, ok);
    expect(back.step).toBe(0);
    // La racine est vidée, puis on tente de repartir vers la fin : refusé.
    expect(goTo(back, LIBRARY_LAST, defaultLibrarySortConfig())).toBe(back);
  });

  it("« Suivant » n'existe pas à la dernière étape", () => {
    let s = initialLibraryWizard("setup");
    for (let i = 0; i < LIBRARY_LAST; i++) s = goNext(s, ok);
    expect(canGoNext(s, ok)).toBe(false);
    expect(goNext(s, ok)).toBe(s);
  });
});

describe("terminer", () => {
  const ok = withRoot("D:\\Médias");

  it("setup : exige d'avoir vu toutes les étapes, et le dit", () => {
    const s = goNext(initialLibraryWizard("setup"), ok);
    expect(canFinish(s, ok)).toBe(false);
    expect(unvisitedSteps(s)).toEqual([2, 3, 4, 5]);
    expect(finishBlockedReason(s, ok)).toBe("Étapes à voir : Dossiers, Cas particuliers, Contrôle, Terminer.");
  });

  it("setup : possible une fois tout visité, et le tri est ACTIVÉ", () => {
    let s = initialLibraryWizard("setup");
    for (let i = 0; i < LIBRARY_LAST; i++) s = goNext(s, ok);
    expect(canFinish(s, ok)).toBe(true);
    expect(finishBlockedReason(s, ok)).toBeNull();
    expect(finishLabel(s)).toBe("Activer le tri");
    expect(ok.enabled).toBe(false);
    expect(commitDraft(draftFrom(ok), "setup").enabled).toBe(true);
  });

  it("edit : tout est déjà visité ; « Enregistrer » ne change pas l'état Activé / Désactivé", () => {
    const s = initialLibraryWizard("edit", libraryStepIndex("cases"));
    expect(s.step).toBe(3);
    expect(unvisitedSteps(s)).toEqual([]);
    expect(canFinish(s, ok)).toBe(true);
    expect(finishLabel(s)).toBe("Enregistrer");
    expect(commitDraft({ ...ok, enabled: false }, "edit").enabled).toBe(false);
    expect(commitDraft({ ...ok, enabled: true }, "edit").enabled).toBe(true);
  });

  it("edit : bloqué si la racine est invalide", () => {
    const s = initialLibraryWizard("edit", 0);
    expect(canFinish(s, defaultLibrarySortConfig())).toBe(false);
    expect(finishBlockedReason(s, defaultLibrarySortConfig())).toMatch(/dossier principal/);
  });

  it("edit : l'étape de départ est bornée", () => {
    expect(initialLibraryWizard("edit", 99).step).toBe(LIBRARY_LAST);
    expect(initialLibraryWizard("edit", -3).step).toBe(0);
  });

  it("commitDraft retire guillemets et espaces des racines, sans toucher l'original", () => {
    const draft = { ...withRoot('  "D:\\Médias"  '), series: { enabled: true, root: ' "E:\\Séries" ', template: "S/{title}" } };
    const out = commitDraft(draft, "edit");
    expect(out.root).toBe("D:\\Médias");
    expect(out.series.root).toBe("E:\\Séries");
    expect(draft.root).toBe('  "D:\\Médias"  ');
  });
});

describe("brouillon", () => {
  it("draftFrom : copie profonde", () => {
    const c = defaultLibrarySortConfig();
    const d = draftFrom(c);
    d.movie.template = "X";
    expect(c.movie.template).not.toBe("X");
  });

  it("withLayout applique le schéma sans toucher aux racines ni aux types cochés", () => {
    let c = withRoot("D:\\M");
    c = withProfileEnabled(c, "anime", false);
    const d = withLayout(c, "by_title");
    expect(detectLibraryLayout(d)).toBe("by_title");
    expect(d.root).toBe("D:\\M");
    expect(d.anime.enabled).toBe(false);
  });
});

describe("question « saison introuvable »", () => {
  it("posée dès qu'un type rangé a des saisons", () => {
    expect(asksAboutSeason(defaultLibrarySortConfig())).toBe(true);
  });
  it("cachée quand seuls des films sont rangés", () => {
    let c = defaultLibrarySortConfig();
    for (const p of LIBRARY_PROFILES) c = withProfileEnabled(c, p, p === "movie" || p === "animation_movie");
    expect(asksAboutSeason(c)).toBe(false);
  });
});

describe("configuré ou non", () => {
  it("défaut : non (l'assistant s'ouvre)", () => {
    expect(isLibraryConfigured(defaultLibrarySortConfig())).toBe(false);
  });
  it("racine absolue + au moins un type : oui (le résumé s'ouvre), même si le tri est désactivé", () => {
    expect(isLibraryConfigured(withRoot("D:\\Médias"))).toBe(true);
  });
  it("tous les types décochés : non", () => {
    let c = withRoot("D:\\Médias");
    for (const p of LIBRARY_PROFILES) c = withProfileEnabled(c, p, false);
    expect(isLibraryConfigured(c)).toBe(false);
  });
});

describe("résumé", () => {
  it("défaut", () => {
    expect(summarizeLibrary(defaultLibrarySortConfig())).toEqual({
      root: "Non définie", types: "Tous les types", layout: "Par catégorie",
      perType: LIBRARY_PROFILES.map((p) => ({ profile: p, label: LIBRARY_PROFILE_LABELS[p], layout: "Par catégorie", root: "" })),
      noSeason: "Omettre le dossier", ifExists: "Numéroter", titleSource: "Nom du fichier",
      review: "Avant le lot", mergeVariants: "Oui", onlyIfVerified: "Oui",
    });
  });

  it("types listés dans l'ordre d'affichage ; schéma personnalisé détecté", () => {
    let c = withRoot("D:\\Médias");
    c = withProfileEnabled(withProfileEnabled(withProfileEnabled(c, "anime", false), "animation_movie", false), "animation_series", false);
    c.series = { ...c.series, template: "Perso/{title}" };
    const s = summarizeLibrary(c);
    expect(s.types).toBe("Film, Série");
    expect(s.layout).toBe("Personnalisée");
    expect(s.root).toBe("D:\\Médias");
  });

  it("aucun type", () => {
    let c = defaultLibrarySortConfig();
    for (const p of LIBRARY_PROFILES) c = withProfileEnabled(c, p, false);
    expect(summarizeLibrary(c).types).toBe("Aucun");
  });
});

describe("structure des étapes", () => {
  it("6 étapes, identifiants uniques, textes renseignés", () => {
    expect(LIBRARY_STEPS).toHaveLength(6);
    expect(new Set(LIBRARY_STEPS.map((s) => s.id)).size).toBe(6);
    for (const s of LIBRARY_STEPS) { expect(s.label).toBeTruthy(); expect(s.title).toBeTruthy(); expect(s.help).toBeTruthy(); }
  });
});

describe("réglages par type", () => {
  it("un schéma appliqué à un type ne touche pas les autres", () => {
    const d = withProfileLayout(defaultLibrarySortConfig(), "series", "by_title");
    expect(detectProfileLayout(d, "series")).toBe("by_title");
    expect(detectProfileLayout(d, "movie")).toBe("by_category");
    expect(detectProfileLayout(d, "anime")).toBe("by_category");
    expect(d.series.template).toBe("{title}/Saison {season}");
  });

  it("film, série et animé peuvent avoir chacun le leur ; le global devient « personnalisé »", () => {
    let c = defaultLibrarySortConfig();
    c = withProfileLayout(c, "movie", "by_title");
    c = withProfileLayout(c, "series", "no_season");
    expect(detectProfileLayout(c, "movie")).toBe("by_title");
    expect(detectProfileLayout(c, "series")).toBe("no_season");
    expect(detectProfileLayout(c, "anime")).toBe("by_category");
    expect(detectLibraryLayout(c)).toBe("custom");
    const s = summarizeLibrary(c);
    expect(s.perType.find((x) => x.profile === "movie")?.layout).toBe("Directement par titre");
    expect(s.perType.find((x) => x.profile === "series")?.layout).toBe("Sans saisons");
  });

  it("modèle libre : « Personnalisée » pour ce type", () => {
    const c = withProfileTemplate(defaultLibrarySortConfig(), "anime", "Mes animés/{title}");
    expect(detectProfileLayout(c, "anime")).toBe("custom");
  });

  it("racine propre : copie, sans toucher l'original", () => {
    const c = defaultLibrarySortConfig();
    const d = withProfileRoot(c, "movie", "E:\\Films");
    expect(c.movie.root).toBe("");
    expect(d.movie.root).toBe("E:\\Films");
  });

  it("racine propre relative : bloque l'étape Emplacement, en nommant le type", () => {
    const c = withProfileRoot(withRoot("D:\\Médias"), "anime", "Animés");
    expect(rootProblem(c)).toMatch(/Racine de « Animé »/);
    expect(rootProblem(withProfileRoot(c, "anime", "E:\\Animés"))).toBeNull();
  });

  it("une racine relative sur un type NON rangé ne gêne pas", () => {
    let c = withProfileRoot(withRoot("D:\\Médias"), "anime", "Animés");
    c = withProfileEnabled(c, "anime", false);
    expect(rootProblem(c)).toBeNull();
  });

  it("onglets : uniquement les types rangés", () => {
    const c = withProfileEnabled(defaultLibrarySortConfig(), "series", false);
    expect(profileTabs(c).map((t) => t.id)).not.toContain("series");
    expect(profileTabs(c)).toHaveLength(4);
  });
});
