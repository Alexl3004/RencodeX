import { describe, it, expect } from "vitest";
import {
  AUTO_OPEN_FROM_TABS, busyReason, decideAutoOpenInfos, type AutoOpenInput,
} from "../autoOpenInfos";

const base: AutoOpenInput = {
  enabled: true, path: "a.mkv", status: "done", targets: ["a.mkv"],
  activeTab: "pistes", trackFilter: null, busy: null,
};
const decide = (o: Partial<AutoOpenInput> = {}) => decideAutoOpenInfos({ ...base, ...o });

describe("decideAutoOpenInfos — cas où l'on bascule", () => {
  it("fichier terminé, seule cible, onglet Pistes, rien d'occupé → ouvre", () => {
    expect(decide()).toEqual({ open: true });
  });
  it("fichier en erreur : le rapport d'échec s'ouvre aussi", () => {
    expect(decide({ status: "error" })).toEqual({ open: true });
  });
  it("seul l'onglet passif « pistes » peut être quitté", () => {
    expect(AUTO_OPEN_FROM_TABS).toEqual(["pistes"]);
  });
});

describe("decideAutoOpenInfos — refus (une raison chacun)", () => {
  it("réglage coupé", () => expect(decide({ enabled: false })).toEqual({ open: false, reason: "disabled" }));

  it.each(["queued", "encoding", "cancelled", "skipped", "ready", ""])("statut non final « %s »", (status) => {
    expect(decide({ status })).toEqual({ open: false, reason: "not-final" });
  });

  it("le fichier n'est pas la cible", () => {
    expect(decide({ targets: ["b.mkv"] })).toEqual({ open: false, reason: "not-target" });
  });
  it("aucune cible", () => {
    expect(decide({ targets: [] })).toEqual({ open: false, reason: "not-target" });
  });
  it("sélection multiple, même si le fichier en fait partie", () => {
    expect(decide({ targets: ["a.mkv", "b.mkv"] })).toEqual({ open: false, reason: "not-target" });
  });

  it("déjà sur Infos", () => {
    expect(decide({ activeTab: "infos" })).toEqual({ open: false, reason: "already-open" });
  });
  it.each(["chapitre", "commande", "apercu", "configuration"] as const)("l'utilisateur est sur « %s »", (activeTab) => {
    expect(decide({ activeTab })).toEqual({ open: false, reason: "other-tab" });
  });

  it("filtre de piste actif", () => {
    expect(decide({ trackFilter: 2 })).toEqual({ open: false, reason: "track-filter" });
    expect(decide({ trackFilter: 0 })).toEqual({ open: false, reason: "track-filter" }); // index 0 ≠ « aucun »
  });

  it("modale ouverte / saisie en cours", () => {
    expect(decide({ busy: "modal" })).toEqual({ open: false, reason: "busy-modal" });
    expect(decide({ busy: "editing" })).toEqual({ open: false, reason: "busy-editing" });
  });

  it("priorité : réglage coupé l'emporte sur tout", () => {
    expect(decide({ enabled: false, status: "queued", targets: [], activeTab: "commande", busy: "modal" }))
      .toEqual({ open: false, reason: "disabled" });
  });
});

describe("busyReason (sonde sans DOM)", () => {
  const el = (tagName: string, extra: object = {}) => ({ tagName, ...extra });

  it("rien : null", () => {
    expect(busyReason({ active: null, hasModal: false })).toBeNull();
    expect(busyReason({ active: el("BODY"), hasModal: false })).toBeNull();
  });
  it("une modale ouverte prime", () => {
    expect(busyReason({ active: null, hasModal: true })).toBe("modal");
    expect(busyReason({ active: el("INPUT", { type: "text" }), hasModal: true })).toBe("modal");
  });
  it.each([
    ["TEXTAREA", {}], ["SELECT", {}], ["INPUT", { type: "text" }], ["INPUT", { type: "number" }],
    ["INPUT", { type: "search" }], ["INPUT", {}], ["DIV", { isContentEditable: true }],
  ])("saisie en cours : %s %j", (tag, extra) => {
    expect(busyReason({ active: el(tag, extra), hasModal: false })).toBe("editing");
  });
  it.each(["checkbox", "radio", "button", "range"])("input « %s » : pas de saisie", (type) => {
    expect(busyReason({ active: el("INPUT", { type }), hasModal: false })).toBeNull();
  });
  it("un bouton ou une ligne de table focalisés ne comptent pas comme saisie", () => {
    expect(busyReason({ active: el("BUTTON"), hasModal: false })).toBeNull();
    expect(busyReason({ active: el("TR"), hasModal: false })).toBeNull();
  });
  it("insensible à la casse du nom de balise", () => {
    expect(busyReason({ active: el("textarea"), hasModal: false })).toBe("editing");
  });
});
