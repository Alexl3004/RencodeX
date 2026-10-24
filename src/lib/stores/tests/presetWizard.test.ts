// Lot 2 — assistant de création de préréglage : navigation, blocage de la création, garde d'abandon, « Précédent » grisé.
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  WIZARD_LAST, WIZARD_STEPS, canAbandon, canCreate, canGoNext, canGoPrev, createBlockedReason, goNext, goPrev, goTo,
  initialWizard, isLastStep, needsAbandonConfirm, stepValid, unvisitedSteps,
  type WizardContext, type WizardState,
} from "../app/presetWizardModel";
import { windows } from "../app/windows.svelte";

const raw = import.meta.glob<string>([ "/src/**/*.{ts,svelte}", "!/src/**/tests/**" ], { query: "?raw", import: "default", eager: true });
const src = (suffix: string): string => {
  const k = Object.keys(raw).find((p) => p.endsWith(suffix));
  expect(k, `${suffix} introuvable`).toBeDefined();
  return raw[k!];
};
const code = (s: string) => s.replace(/<!--[\s\S]*?-->/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

const OK: WizardContext = { name: "Anime 1080p", nameTaken: false };
const EMPTY: WizardContext = { name: "  ", nameTaken: false };

/** Parcourt « Suivant » jusqu'à l'étape `n` (0-based) avec un nom valide. */
function walkTo(n: number): WizardState {
  let s = initialWizard();
  for (let i = 0; i < n; i++) s = goNext(s, OK);
  return s;
}

beforeEach(() => {
  windows.unregisterGuard("encoding-preset-editor");
  windows.close();
});

describe("étapes", () => {
  it("6 étapes, dans l'ordre des groupes de l'éditeur", () => {
    expect(WIZARD_STEPS.map((s) => s.title)).toEqual([
      "Nom et icône", "Mode vidéo", "Audio", "Qualité vidéo", "AQ et Multipass", "Options avancées",
    ]);
    expect(WIZARD_LAST).toBe(5);
  });

  it("départ : étape 1, seule la 1re est visitée", () => {
    const s = initialWizard();
    expect(s.step).toBe(0);
    expect(s.visited).toEqual([true, false, false, false, false, false]);
    expect(unvisitedSteps(s)).toEqual([1, 2, 3, 4, 5]);
  });
});

describe("navigation", () => {
  it("« Suivant » avance d'une étape et la marque visitée", () => {
    const s = goNext(initialWizard(), OK);
    expect(s.step).toBe(1);
    expect(s.visited[1]).toBe(true);
    expect(s.visited[2]).toBe(false);
  });

  it("« Suivant » est grisé et sans effet tant que le nom est vide ou déjà pris (étape 1)", () => {
    const s0 = initialWizard();
    expect(canGoNext(s0, EMPTY)).toBe(false);
    expect(goNext(s0, EMPTY)).toBe(s0); // même objet : rien n'a changé
    const taken = { name: "Équilibré", nameTaken: true };
    expect(canGoNext(s0, taken)).toBe(false);
    expect(goNext(s0, taken)).toBe(s0);
  });

  it("les étapes 2 à 5 ne bloquent pas « Suivant » (valeurs par défaut héritées)", () => {
    for (let i = 1; i < WIZARD_LAST; i++) expect(stepValid(i, EMPTY)).toBe(true);
    const s = walkTo(1);
    expect(canGoNext(s, OK)).toBe(true);
  });

  it("parcours complet jusqu'à la dernière étape, qui n'a plus de « Suivant »", () => {
    const s = walkTo(WIZARD_LAST);
    expect(s.step).toBe(5);
    expect(isLastStep(s)).toBe(true);
    expect(canGoNext(s, OK)).toBe(false);
    expect(goNext(s, OK)).toBe(s);
    expect(unvisitedSteps(s)).toEqual([]);
  });

  it("« Précédent » revient en arrière sans perdre les étapes visitées (✓)", () => {
    const s = goPrev(goPrev(walkTo(3)));
    expect(s.step).toBe(1);
    expect(s.visited).toEqual([true, true, true, true, false, false]);
  });

  it("la barre de progression ne mène qu'à une étape déjà visitée", () => {
    const s = walkTo(3);
    expect(goTo(s, 1).step).toBe(1);
    expect(goTo(s, 0).step).toBe(0);
    expect(goTo(s, 4)).toBe(s); // jamais atteinte : on ne saute pas d'étape
    expect(goTo(s, 99)).toBe(s);
    expect(goTo(s, -1)).toBe(s);
    expect(goTo(s, s.step)).toBe(s);
  });

  it("revenir puis repartir en avant ne revalide rien d'autre que l'étape quittée", () => {
    const back = goPrev(walkTo(2));
    expect(goNext(back, OK).step).toBe(2);
  });
});

describe("« Précédent » grisé en étape 1", () => {
  it("modèle : désactivé à l'étape 1, actif ensuite", () => {
    expect(canGoPrev(initialWizard())).toBe(false);
    expect(canGoPrev(walkTo(1))).toBe(true);
  });

  it("goPrev en étape 1 est sans effet", () => {
    const s = initialWizard();
    expect(goPrev(s)).toBe(s);
  });

  it("la coque lie le bouton au modèle (disabled = !canGoPrev)", () => {
    const wiz = code(src("encoding/PresetWizard.svelte"));
    expect(wiz).toMatch(/Précédent/);
    expect(wiz).toMatch(/disabled=\{!canGoPrev\(wizard\)\}/);
  });
});

describe("création bloquée tant qu'une étape n'a pas été visitée", () => {
  it("rien de visité : impossible de créer, la raison nomme les étapes manquantes", () => {
    const s = initialWizard();
    expect(canCreate(s, OK)).toBe(false);
    expect(createBlockedReason(s, OK)).toContain("Mode vidéo");
    expect(createBlockedReason(s, OK)).toContain("Avancé");
  });

  it("une seule étape manquante (ex. saut forcé) suffit à bloquer", () => {
    const s: WizardState = { step: 5, visited: [true, true, true, false, true, true] };
    expect(canCreate(s, OK)).toBe(false);
    expect(createBlockedReason(s, OK)).toBe("Étape à visiter : Qualité.");
  });

  it("toutes visitées + nom valide : création possible, sans raison de blocage", () => {
    const s = walkTo(WIZARD_LAST);
    expect(canCreate(s, OK)).toBe(true);
    expect(createBlockedReason(s, OK)).toBeNull();
  });

  it("toutes visitées mais nom vide ou déjà pris : création refusée", () => {
    const s = walkTo(WIZARD_LAST);
    expect(canCreate(s, EMPTY)).toBe(false);
    expect(createBlockedReason(s, EMPTY)).toBe("Donnez un nom au préréglage.");
    expect(canCreate(s, { name: "x", nameTaken: true })).toBe(false);
    expect(createBlockedReason(s, { name: "x", nameTaken: true })).toBe("Un préréglage porte déjà ce nom.");
  });

  it("la coque lie « Créer le préréglage » au modèle et le substitue à « Suivant » en dernière étape", () => {
    const wiz = code(src("encoding/PresetWizard.svelte"));
    expect(wiz).toMatch(/\{#if last\}[\s\S]*Créer le préréglage[\s\S]*\{:else\}[\s\S]*Suivant/);
    expect(wiz).toMatch(/disabled=\{!canCreate\(wizard, ctx\)\}/);
    expect(wiz).toMatch(/disabled=\{!canGoNext\(wizard, ctx\)\}/);
  });

  it("PresetsTab revérifie à l'enregistrement (aucun contournement par Entrée ou autre)", () => {
    const tab = code(src("encoding/PresetsTab.svelte"));
    expect(tab).toMatch(/if \(wizardActive && !canCreate\(wiz, wizCtx\)\) return;/);
    // Entrée dans le champ Nom = « Suivant », pas une création.
    expect(tab).toMatch(/if \(editTarget\) saveChanges\(\);\s*else wizNext\(\);/);
  });
});

describe("garde d'abandon", () => {
  const confirmYes = () => vi.fn(async () => true);
  const confirmNo = () => vi.fn(async () => false);

  it("rien à perdre (assistant tout juste ouvert) : fermeture sans question", async () => {
    const confirm = confirmNo();
    expect(needsAbandonConfirm(initialWizard(), { name: "", nameTaken: false, icon: null })).toBe(false);
    expect(await canAbandon(true, initialWizard(), { name: "", nameTaken: false, icon: null }, confirm)).toBe(true);
    expect(confirm).not.toHaveBeenCalled();
  });

  it("nom saisi, icône choisie ou étape avancée : confirmation demandée", () => {
    expect(needsAbandonConfirm(initialWizard(), { name: "Mon preset", nameTaken: false })).toBe(true);
    expect(needsAbandonConfirm(initialWizard(), { name: "", nameTaken: false, icon: "film" })).toBe(true);
    expect(needsAbandonConfirm(walkTo(1), { name: "", nameTaken: false })).toBe(true);
    // revenu en étape 1 après avoir visité la 2 : toujours de la progression à perdre
    expect(needsAbandonConfirm(goPrev(walkTo(1)), { name: "", nameTaken: false })).toBe(true);
  });

  it("l'utilisateur refuse d'abandonner : la garde répond false (il reste)", async () => {
    const confirm = confirmNo();
    expect(await canAbandon(true, walkTo(2), OK, confirm)).toBe(false);
    expect(confirm).toHaveBeenCalledOnce();
  });

  it("l'utilisateur confirme : la garde répond true", async () => {
    const confirm = confirmYes();
    expect(await canAbandon(true, walkTo(2), OK, confirm)).toBe(true);
    expect(confirm).toHaveBeenCalledOnce();
  });

  it("hors création (modification, liste) : jamais de confirmation", async () => {
    const confirm = confirmNo();
    expect(await canAbandon(false, walkTo(3), OK, confirm)).toBe(true);
    expect(confirm).not.toHaveBeenCalled();
  });

  it("fermeture de la fenêtre Préréglages : refus → elle reste ouverte ; acceptation → elle se ferme", async () => {
    windows.open({ id: "encoding-preset-editor" });
    let answer = false;
    const confirm = vi.fn(async () => answer);
    const guard = () => canAbandon(true, walkTo(2), OK, confirm);
    windows.registerGuard("encoding-preset-editor", guard);

    expect(await windows.requestClose("encoding-preset-editor")).toBe(false);
    expect(windows.isOpen("encoding-preset-editor")).toBe(true);

    answer = true;
    expect(await windows.requestClose("encoding-preset-editor")).toBe(true);
    expect(windows.anyOpen).toBe(false);
    expect(confirm).toHaveBeenCalledTimes(2);
  });

  it("PresetsTab enregistre la garde sur la fenêtre Préréglages et pose la question « Abandonner la création ? »", () => {
    const tab = code(src("encoding/PresetsTab.svelte"));
    expect(tab).toMatch(/windows\.registerGuard\("encoding-preset-editor", mayAbandon\)/);
    expect(tab).toMatch(/windows\.unregisterGuard\("encoding-preset-editor", mayAbandon\)/);
    expect(tab).toContain('title: "Abandonner la création ?"');
    expect(tab).toMatch(/if \(!\(await mayAbandon\(\)\)\) return;/); // « Créer un preset… » ne jette pas un assistant entamé sans demander
  });
});

describe("« Annuler » supprimé de la création, conservé en modification", () => {
  it("l'assistant n'a aucun bouton « Annuler »", () => {
    expect(code(src("encoding/PresetWizard.svelte"))).not.toContain("Annuler");
  });

  it("dans PresetsTab, « Annuler » n'existe que dans la branche d'édition classique", () => {
    const tab = code(src("encoding/PresetsTab.svelte"));
    const count = (tab.match(/>Annuler</g) ?? []).length;
    expect(count).toBe(1);
    const iWizard = tab.indexOf("<PresetWizard");
    const iClassic = tab.indexOf('<TabView label="Sections de l\'éditeur de préréglage"');
    const iCancel = tab.indexOf(">Annuler<");
    expect(iWizard).toBeGreaterThan(-1);
    expect(iClassic).toBeGreaterThan(iWizard);
    expect(iCancel).toBeGreaterThan(iClassic);
    expect(tab).toContain("Enregistrer les modifications");
  });

  it("la modification n'utilise pas l'assistant : wizardActive exige qu'aucun préréglage ne soit ciblé", () => {
    const tab = code(src("encoding/PresetsTab.svelte"));
    expect(tab).toMatch(/let wizardActive = \$derived\(editorOpen && editTargetId === null\)/);
    // beginEdit ne touche pas à l'état de l'assistant
    const edit = tab.slice(tab.indexOf("function beginEdit"), tab.indexOf("function cancelEditor"));
    expect(edit).not.toMatch(/wiz\b|initialWizard/);
  });
});
