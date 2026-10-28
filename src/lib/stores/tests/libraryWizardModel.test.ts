import { describe, it, expect } from "vitest";
import {
  defaultLibrarySortConfig, detectLibraryLayout, LIBRARY_ATTACHMENT_RULES_MAX, LIBRARY_CUSTOM_EXAMPLE, LIBRARY_CUSTOM_TYPES_MAX,
  LIBRARY_LAYOUTS, LIBRARY_PROFILES, LIBRARY_PROFILE_LABELS,
} from "../encoding/librarySort";
import {
  LIBRARY_LAST, LIBRARY_STEPS, asksAboutSeason, canFinish, canGoNext, canGoPrev, commitDraft, draftFrom, enabledProfiles,
  finishBlockedReason, finishLabel, goNext, goPrev, goTo, initialLibraryWizard, isAbsoluteLibraryPath, isLastStep,
  isLibraryConfigured, libraryStepIndex, rootProblem, stepValid, summarizeLibrary, typesProblem, unvisitedSteps,
  withLayout, withProfileEnabled, detectProfileLayout, withProfileLayout, withProfileTemplate, withProfileRoot, profileTabs,
  addAttachmentRule, addCustomType, attachmentKindOf, attachmentValueProblem, customTypeOf, detectTypeLayout, enabledTypes,
  exampleJobForType, inactiveCustomTypes, moveAttachmentRule, moveCustomType, removeAttachmentRule, removeCustomType, removalSummary,
  renameCustomType, resolveTypeTab, ruleOfType, tabAfterRemoval, typeLabel, typeTabs, updateAttachmentRule, withCustomTypeEnabled,
  withTypeEnabled, withTypeLayout, withTypeRoot, withTypeTemplate, type CustomTypeResult,
} from "../app/libraryWizardModel";
import type { LibrarySortConfig } from "../types";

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


// ─── Types de contenu personnalisés (phase 4) ────────────────────────────────

/** Ajoute un type au brouillon ; échoue le test si la création est refusée. */
function withCustom(c: LibrarySortConfig, name: string, layout: Parameters<typeof addCustomType>[2] = "by_category") {
  const r: CustomTypeResult = addCustomType(c, name, layout);
  if (!r.ok) throw new Error(`création refusée : ${r.message}`);
  return { config: r.config, id: r.id };
}

describe("types personnalisés : ajout", () => {
  it("ajoute un type activé, sans racine ni règle, avec un id stable ct_…", () => {
    const base = withRoot("D:\\Médias");
    const { config, id } = withCustom(base, "Documentaire");
    expect(config.custom_types).toHaveLength(1);
    expect(config.custom_types[0]).toEqual({ id, name: "Documentaire", enabled: true, root: "", template: "{kind}/{title}/Saison {season}", rules: [] });
    expect(id).toMatch(/^ct_[a-z0-9]{10}$/);
  });

  it("ne modifie jamais le brouillon d'origine", () => {
    const base = withRoot("D:\\Médias");
    const before = JSON.stringify(base);
    withCustom(base, "Documentaire");
    expect(JSON.stringify(base)).toBe(before);
  });

  it.each(LIBRARY_LAYOUTS.map((l) => [l.id, l.customTemplate] as const))("schéma de départ %s → modèle %s", (layout, tpl) => {
    const { config, id } = withCustom(defaultLibrarySortConfig(), "Concert", layout);
    expect(customTypeOf(config, id)?.template).toBe(tpl);
    expect(detectTypeLayout(config, id)).toBe(layout);
  });

  it("le nom est normalisé (espaces de bord et doubles)", () => {
    const { config, id } = withCustom(defaultLibrarySortConfig(), "   Mon   type  ");
    expect(customTypeOf(config, id)?.name).toBe("Mon type");
  });

  it("deux ajouts : ids distincts, ordre conservé", () => {
    const a = withCustom(defaultLibrarySortConfig(), "Documentaire");
    const b = withCustom(a.config, "Concert");
    expect(b.config.custom_types.map((t) => t.name)).toEqual(["Documentaire", "Concert"]);
    expect(a.id).not.toBe(b.id);
  });

  it("refuse au-delà de la limite", () => {
    let c = defaultLibrarySortConfig();
    for (let i = 0; i < LIBRARY_CUSTOM_TYPES_MAX; i++) c = withCustom(c, `Type ${i}`).config;
    const r = addCustomType(c, "Un de trop");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toBe("limit");
  });
});

describe("types personnalisés : unicité des noms", () => {
  const base = withCustom(defaultLibrarySortConfig(), "Documentaire");

  it("refuse un nom vide ou blanc", () => {
    for (const n of ["", "   "]) {
      const r = addCustomType(base.config, n);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error).toBe("empty");
    }
  });

  it.each(["Documentaire", "documentaire", "  DOCUMENTAIRE ", "Documentaire "])("refuse le doublon « %s » (casse et espaces ignorés)", (n) => {
    const r = addCustomType(base.config, n);
    expect(r.ok).toBe(false);
    if (!r.ok) { expect(r.error).toBe("duplicate"); expect(r.message).toMatch(/existe déjà/); }
  });

  it.each(Object.values(LIBRARY_PROFILE_LABELS))("refuse le nom d'un type intégré « %s »", (n) => {
    const r = addCustomType(defaultLibrarySortConfig(), n);
    expect(r.ok).toBe(false);
  });

  it("un échec ne change rien", () => {
    const before = JSON.stringify(base.config);
    addCustomType(base.config, "documentaire");
    expect(JSON.stringify(base.config)).toBe(before);
  });
});

describe("types personnalisés : renommage", () => {
  const a = withCustom(defaultLibrarySortConfig(), "Documentaire");
  const b = withCustom(a.config, "Concert");

  it("renomme sans changer l'id (les affectations manuelles restent valides)", () => {
    const r = renameCustomType(b.config, a.id, "Docu");
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.config.custom_types.map((t) => [t.id, t.name])).toEqual([[a.id, "Docu"], [b.id, "Concert"]]);
      expect(r.id).toBe(a.id);
    }
  });

  it("changer la casse de son propre nom est permis", () => {
    const r = renameCustomType(b.config, a.id, "DOCUMENTAIRE");
    expect(r.ok).toBe(true);
  });

  it("refuse le nom d'un autre type, d'un type intégré, ou vide", () => {
    for (const n of ["concert", "Film", ""]) expect(renameCustomType(b.config, a.id, n).ok).toBe(false);
  });

  it("type inconnu : refus", () => {
    const r = renameCustomType(b.config, "ct_inconnu0001", "Autre");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toBe("unknown");
  });
});

describe("types personnalisés : suppression", () => {
  const a = withCustom(defaultLibrarySortConfig(), "Documentaire");
  const withRules = { ...a, config: addAttachmentRule(a.config, a.id, "name", "docu") };
  const b = withCustom(withRules.config, "Concert");

  it("retire le type et laisse les autres intacts", () => {
    const next = removeCustomType(b.config, a.id);
    expect(next.custom_types.map((t) => t.name)).toEqual(["Concert"]);
    expect(next.movie).toEqual(b.config.movie);
  });

  it("n'altère pas le brouillon d'origine", () => {
    removeCustomType(b.config, a.id);
    expect(b.config.custom_types).toHaveLength(2);
  });

  it("supprimer un id inconnu ne change rien", () => {
    expect(removeCustomType(b.config, "ct_inconnu0001").custom_types).toHaveLength(2);
  });

  it("le message de confirmation nomme le type, ses règles et précise que rien n'est supprimé sur le disque", () => {
    const r = removalSummary(b.config, a.id);
    expect(r?.name).toBe("Documentaire");
    expect(r?.ruleCount).toBe(1);
    expect(r?.message).toMatch(/Documentaire/);
    expect(r?.message).toMatch(/1 règle /);
    expect(r?.message).toMatch(/détection normale/);
    expect(r?.message).toMatch(/disque/);
    expect(removalSummary(b.config, "ct_inconnu0001")).toBeNull();
  });

  it("l'onglet affiché après suppression est le voisin, jamais le type supprimé", () => {
    const next = removeCustomType(b.config, a.id);
    const tab = tabAfterRemoval(b.config, next, a.id);
    expect(tab).not.toBe(a.id);
    expect(typeTabs(next).map((t) => t.id)).toContain(tab);
    expect(tabAfterRemoval(b.config, removeCustomType(b.config, b.id), b.id)).toBe(a.id);
  });
});

describe("types personnalisés : activation et validité des étapes", () => {
  it("un type désactivé n'est plus un onglet, mais reste listé comme inactif", () => {
    const a = withCustom(defaultLibrarySortConfig(), "Documentaire");
    const off = withCustomTypeEnabled(a.config, a.id, false);
    expect(typeTabs(off).map((t) => t.id)).not.toContain(a.id);
    expect(inactiveCustomTypes(off)).toEqual([{ ref: a.id, label: "Documentaire" }]);
    expect(typeTabs(a.config).map((t) => t.id)).toContain(a.id);
  });

  it("withTypeEnabled agit sur un type intégré comme sur un personnalisé", () => {
    const a = withCustom(defaultLibrarySortConfig(), "Documentaire");
    expect(withTypeEnabled(a.config, "movie", false).movie.enabled).toBe(false);
    expect(withTypeEnabled(a.config, a.id, false).custom_types[0].enabled).toBe(false);
  });

  it("étape Contenus : un type personnalisé coché suffit", () => {
    let c = withRoot("D:\\M");
    const a = withCustom(c, "Documentaire");
    c = a.config;
    for (const p of LIBRARY_PROFILES) c = withProfileEnabled(c, p, false);
    expect(typesProblem(c)).toBeNull();
    expect(enabledTypes(c).map((t) => t.ref)).toEqual([a.id]);
    expect(typesProblem(withCustomTypeEnabled(c, a.id, false))).not.toBeNull();
  });

  it("étape Emplacement : la racine propre d'un type personnalisé doit être complète", () => {
    const a = withCustom(withRoot("D:\\M"), "Documentaire");
    expect(rootProblem(withTypeRoot(a.config, a.id, "Docs"))).toMatch(/Documentaire/);
    expect(rootProblem(withTypeRoot(a.config, a.id, "E:\\Docs"))).toBeNull();
  });

  it("sans racine globale, un type personnalisé rangé doit avoir la sienne", () => {
    const a = withCustom(defaultLibrarySortConfig(), "Documentaire");
    let c = a.config;
    for (const p of LIBRARY_PROFILES) c = withProfileEnabled(c, p, false);
    expect(rootProblem(c)).not.toBeNull();
    expect(rootProblem(withTypeRoot(c, a.id, "E:\\Docs"))).toBeNull();
  });

  it("un type personnalisé avec {season} fait poser la question « saison introuvable »", () => {
    let c = defaultLibrarySortConfig();
    for (const p of LIBRARY_PROFILES) c = withProfileEnabled(c, p, p === "movie");
    expect(asksAboutSeason(c)).toBe(false);
    const a = withCustom(c, "Cours");
    expect(asksAboutSeason(a.config)).toBe(true);
    expect(asksAboutSeason(withCustomTypeEnabled(a.config, a.id, false))).toBe(false);
  });

  it("modèle, racine et schéma d'un type personnalisé", () => {
    const a = withCustom(defaultLibrarySortConfig(), "Documentaire");
    let c = withTypeTemplate(a.config, a.id, "{title} ({year})");
    c = withTypeRoot(c, a.id, "E:\\Docs");
    expect(ruleOfType(c, a.id)).toEqual({ enabled: true, root: "E:\\Docs", template: "{title} ({year})" });
    expect(detectTypeLayout(c, a.id)).toBe("custom");
    expect(customTypeOf(withTypeLayout(c, a.id, "by_title"), a.id)?.template).toBe("{title}/Saison {season}");
    expect(c.movie).toEqual(a.config.movie);
  });
});

describe("types personnalisés : règles de rattachement", () => {
  const a = withCustom(defaultLibrarySortConfig(), "Documentaire");
  const rulesOf = (c: LibrarySortConfig) => customTypeOf(c, a.id)!.rules;

  it("mot-clé du nom → champ filename ; motif de dossier → champ path ; opérateur « contient »", () => {
    let c = addAttachmentRule(a.config, a.id, "name", "documentaire");
    c = addAttachmentRule(c, a.id, "folder", "\\Docs\\");
    expect(rulesOf(c)).toEqual([
      { field: "filename", op: "contains", value: "documentaire" },
      { field: "path", op: "contains", value: "\\Docs\\" },
    ]);
    expect(rulesOf(c).map(attachmentKindOf)).toEqual(["name", "folder"]);
  });

  it("les règles plus fines (autre opérateur, type de base) gardent leur nature, sans gabarit", () => {
    expect(attachmentKindOf({ field: "title", op: "equals", value: "x" })).toBeNull();
    expect(attachmentKindOf({ field: "path", op: "contains", value: "x", base: "series" })).toBeNull();
  });

  it("modifie la valeur et le gabarit d'une règle", () => {
    let c = addAttachmentRule(a.config, a.id, "name", "a");
    c = updateAttachmentRule(c, a.id, 0, { value: "docu" });
    c = updateAttachmentRule(c, a.id, 0, { kind: "folder" });
    expect(rulesOf(c)).toEqual([{ field: "path", op: "contains", value: "docu" }]);
    expect(updateAttachmentRule(c, a.id, 5, { value: "x" })).toBe(c);
  });

  it("l'ordre est modifiable : première règle qui correspond gagne", () => {
    let c = addAttachmentRule(a.config, a.id, "name", "un");
    c = addAttachmentRule(c, a.id, "name", "deux");
    c = addAttachmentRule(c, a.id, "name", "trois");
    c = moveAttachmentRule(c, a.id, 2, -1);
    expect(rulesOf(c).map((r) => r.value)).toEqual(["un", "trois", "deux"]);
    c = moveAttachmentRule(c, a.id, 0, 1);
    expect(rulesOf(c).map((r) => r.value)).toEqual(["trois", "un", "deux"]);
    // Bords : sans effet (même objet).
    expect(moveAttachmentRule(c, a.id, 0, -1)).toBe(c);
    expect(moveAttachmentRule(c, a.id, 2, 1)).toBe(c);
  });

  it("supprime une règle", () => {
    let c = addAttachmentRule(a.config, a.id, "name", "un");
    c = addAttachmentRule(c, a.id, "name", "deux");
    expect(rulesOf(removeAttachmentRule(c, a.id, 0)).map((r) => r.value)).toEqual(["deux"]);
  });

  it(`plafonné à ${LIBRARY_ATTACHMENT_RULES_MAX} règles`, () => {
    let c = a.config;
    for (let i = 0; i < LIBRARY_ATTACHMENT_RULES_MAX + 5; i++) c = addAttachmentRule(c, a.id, "name", `m${i}`);
    expect(rulesOf(c)).toHaveLength(LIBRARY_ATTACHMENT_RULES_MAX);
  });

  it("valeur vide signalée, et la règle vide est écartée à l'enregistrement", () => {
    expect(attachmentValueProblem("")).not.toBeNull();
    expect(attachmentValueProblem("   ")).not.toBeNull();
    expect(attachmentValueProblem("docu")).toBeNull();
    expect(attachmentValueProblem("x".repeat(201))).not.toBeNull();
    let c = addAttachmentRule(a.config, a.id, "name", "docu");
    c = addAttachmentRule(c, a.id, "name"); // ligne ajoutée, pas encore saisie
    expect(rulesOf(c)).toHaveLength(2);
    expect(rulesOf(commitDraft(c, "edit")).map((r) => r.value)).toEqual(["docu"]);
  });

  it("l'ordre des types est modifiable (le premier type qui correspond gagne)", () => {
    const b = withCustom(a.config, "Concert");
    const moved = moveCustomType(b.config, b.id, -1);
    expect(moved.custom_types.map((t) => t.name)).toEqual(["Concert", "Documentaire"]);
    expect(moveCustomType(moved, b.id, -1)).toBe(moved);
  });
});

describe("types personnalisés : application du brouillon", () => {
  it("scénario « Documentaire » : racine E:\\Docs, modèle {title} ({year}) → enregistré tel quel, sanitize inchangé", () => {
    let c = withRoot("D:\\Médias");
    const a = withCustom(c, "Documentaire");
    c = withTypeTemplate(a.config, a.id, "{title} ({year})");
    c = withTypeRoot(c, a.id, '  "E:\\Docs"  ');
    const out = commitDraft(c, "setup");
    expect(out.enabled).toBe(true);
    expect(out.custom_types).toEqual([{ id: a.id, name: "Documentaire", enabled: true, root: "E:\\Docs", template: "{title} ({year})", rules: [] }]);
  });

  it("atomique : ajout + renommage + suppression + règles ne sortent que dans le résultat final", () => {
    const original = withRoot("D:\\Médias");
    const snapshot = JSON.stringify(original);
    const a = withCustom(original, "Documentaire");
    const b = withCustom(a.config, "Concert");
    let c = b.config;
    const r = renameCustomType(c, a.id, "  Docu  "); if (r.ok) c = r.config;
    c = addAttachmentRule(c, a.id, "name", "docu");
    c = removeCustomType(c, b.id);
    const out = commitDraft(c, "edit");
    expect(JSON.stringify(original)).toBe(snapshot);
    expect(out.custom_types.map((t) => t.name)).toEqual(["Docu"]);
    expect(out.custom_types[0].rules).toEqual([{ field: "filename", op: "contains", value: "docu" }]);
  });

  it("le mode « edit » ne change pas l'état Activé / Désactivé, le mode « setup » active", () => {
    const a = withCustom(withRoot("D:\\M"), "Documentaire");
    expect(commitDraft(a.config, "edit").enabled).toBe(false);
    expect(commitDraft(a.config, "setup").enabled).toBe(true);
  });

  it("idempotent : appliquer deux fois donne le même résultat", () => {
    const a = withCustom(withRoot("D:\\M"), "Documentaire");
    const once = commitDraft(addAttachmentRule(a.config, a.id, "name", "docu"), "edit");
    expect(commitDraft(once, "edit")).toEqual(once);
  });

  it("annuler = ne rien appliquer : le brouillon est une copie, la config de départ reste intacte", () => {
    const base = withCustom(withRoot("D:\\M"), "Documentaire").config;
    const draft = draftFrom(base);
    draft.custom_types.push({ ...base.custom_types[0], id: "ct_zzzzzzzzzz", name: "Autre" });
    draft.custom_types[0].name = "Modifié";
    expect(base.custom_types).toHaveLength(1);
    expect(base.custom_types[0].name).toBe("Documentaire");
  });
});

describe("types personnalisés : résumé et ouverture du bon type", () => {
  const a = withCustom(withRoot("D:\\Médias"), "Documentaire");
  const c1 = addAttachmentRule(withTypeRoot(withTypeTemplate(a.config, a.id, "{title} ({year})"), a.id, "E:\\Docs"), a.id, "name", "docu");
  const b = withCustom(c1, "Concert");

  it("une ligne par type rangé, intégré ou personnalisé", () => {
    const s = summarizeLibrary(b.config);
    expect(s.perType).toHaveLength(LIBRARY_PROFILES.length + 2);
    expect(s.perType.slice(0, LIBRARY_PROFILES.length).map((t) => t.profile)).toEqual([...LIBRARY_PROFILES]);
    const doc = s.perType.find((t) => t.label === "Documentaire");
    expect(doc).toEqual({ profile: a.id, label: "Documentaire", layout: "Personnalisée", root: "E:\\Docs", custom: true, rules: 1 });
    expect(s.types).toBe("Tous les types");
  });

  it("les lignes des types intégrés gardent leur forme d'avant (pas de champ en plus)", () => {
    const s = summarizeLibrary(b.config);
    expect(s.perType[0]).toEqual({ profile: "movie", label: "Film", layout: "Par catégorie", root: "" });
  });

  it("« Modifier » ouvre le bon type : la référence de la ligne est celle de l'onglet affiché", () => {
    const s = summarizeLibrary(b.config);
    for (const t of s.perType) expect(resolveTypeTab(b.config, t.profile)).toBe(t.profile);
    const concert = s.perType.find((t) => t.label === "Concert")!;
    expect(resolveTypeTab(b.config, concert.profile)).toBe(b.id);
    expect(typeLabel(b.config, concert.profile)).toBe("Concert");
  });

  it("un type absent ou désactivé retombe sur le premier onglet", () => {
    expect(resolveTypeTab(b.config, "ct_inconnu0001")).toBe("movie");
    expect(resolveTypeTab(withCustomTypeEnabled(b.config, b.id, false), b.id)).toBe("movie");
    expect(resolveTypeTab(b.config, null)).toBe("movie");
  });

  it("un type désactivé disparaît des lignes rangées", () => {
    const s = summarizeLibrary(withCustomTypeEnabled(b.config, b.id, false));
    expect(s.perType.map((t) => t.label)).not.toContain("Concert");
    expect(s.types).not.toBe("Tous les types");
  });

  it("les types personnalisés apparaissent dans la liste des types rangés", () => {
    let c = b.config;
    for (const p of LIBRARY_PROFILES) c = withProfileEnabled(c, p, false);
    expect(summarizeLibrary(c).types).toBe("Documentaire, Concert");
  });
});

describe("types personnalisés : aperçu réel", () => {
  const a = withCustom(withRoot("D:\\Médias"), "Documentaire");

  it("le job d'aperçu porte l'id du type et l'exemple générique", () => {
    const { job, fileName } = exampleJobForType(a.id, a.config);
    expect(job.profile).toBe(a.id);
    expect(job.title).toBe(LIBRARY_CUSTOM_EXAMPLE.title);
    expect(job.season_episode).toBe(LIBRARY_CUSTOM_EXAMPLE.season_episode);
    expect(fileName).toBe(LIBRARY_CUSTOM_EXAMPLE.file);
    expect(job.file_mode).toBe("auto");
    expect(job.config.custom_types[0].id).toBe(a.id);
  });

  it("un type intégré garde son exemple propre", () => {
    const { job, fileName } = exampleJobForType("series", a.config);
    expect(job.profile).toBe("series");
    expect(fileName).toBe("Dark S02E05.mkv");
  });

  it("la config envoyée est une copie (jamais partagée avec le brouillon)", () => {
    const { job } = exampleJobForType(a.id, a.config);
    job.config.custom_types[0].name = "X";
    expect(a.config.custom_types[0].name).toBe("Documentaire");
  });
});
