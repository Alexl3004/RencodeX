import { beforeEach, describe, expect, it } from "vitest";
import { windows } from "../app/windows.svelte";
import { tour } from "../app/tour.svelte";
import { presetsEditorRequest } from "../app/presetsEditor.svelte";

beforeEach(() => {
  windows.close();
  tour.close();
  presetsEditorRequest.pending = false;
});

describe("windows store — ouverture d'une section", () => {
  it("open({ id }) : la fenêtre de la section est ouverte, sans ancre", () => {
    windows.open({ id: "settings-ffmpeg" });
    expect(windows.current?.id).toBe("settings-ffmpeg");
    expect(windows.isOpen("settings-ffmpeg")).toBe(true);
    expect(windows.pendingAnchor).toBeNull();
  });

  it("open avec ancre : demande déposée pour CETTE fenêtre", () => {
    windows.open({ id: "settings-ffmpeg", anchor: "Chemin vers ffmpeg.exe" });
    expect(windows.current?.id).toBe("settings-ffmpeg");
    expect(windows.pendingAnchor).toMatchObject({ id: "settings-ffmpeg", anchor: "Chemin vers ffmpeg.exe" });
  });

  it("le store n'a plus aucun lien avec navMemory (section interne)", async () => {
    const { navMemory } = await import("../app/nav.svelte");
    const before = JSON.stringify(navMemory);
    windows.open({ id: "encoding-verify" });
    windows.close();
    windows.open({ id: "settings-discord", sub: "notifs" });
    expect(JSON.stringify(navMemory)).toBe(before);
  });

  it("ouverture simple (bouton, raccourci) : pas de demande d'ancre", () => {
    windows.open({ id: "stats-encoding" });
    expect(windows.pendingAnchor).toBeNull();
  });

  it("rouvrir la fenêtre affichée sans ancre : demande « haut de la fenêtre », rien n'est remonté", () => {
    windows.open({ id: "renaming-preview" });
    const seq = windows.seq;
    windows.open({ id: "renaming-preview" });
    expect(windows.seq).toBe(seq);
    expect(windows.pendingAnchor).toMatchObject({ id: "renaming-preview", anchor: undefined });
  });

  it("choisir deux fois la même destination relance la demande (nonce différent)", () => {
    windows.open({ id: "settings-appearance", anchor: "Densité" });
    const first = windows.pendingAnchor!;
    windows.consumeAnchor(first.nonce);
    expect(windows.pendingAnchor).toBeNull();
    const seq = windows.seq;
    windows.open({ id: "settings-appearance", anchor: "Densité" });
    expect(windows.pendingAnchor).not.toBeNull();
    expect(windows.pendingAnchor!.nonce).toBeGreaterThan(first.nonce);
    expect(windows.seq).toBe(seq); // déjà affichée : rien n'est remonté
  });

  it("consumeAnchor ignore une demande plus ancienne que la courante", () => {
    windows.open({ id: "help-about", anchor: "Mises à jour" });
    const old = windows.pendingAnchor!.nonce;
    windows.open({ id: "help-about", anchor: "Journal des modifications" });
    windows.consumeAnchor(old);
    expect(windows.pendingAnchor?.anchor).toBe("Journal des modifications");
  });

  it("help-changelog : ancre par défaut « Journal des modifications »", () => {
    windows.open({ id: "help-changelog" });
    expect(windows.current?.id).toBe("help-changelog");
    expect(windows.pendingAnchor).toMatchObject({ id: "help-changelog", anchor: "Journal des modifications" });
  });

  it("fermer la fenêtre abandonne la demande", () => {
    windows.open({ id: "help-about", anchor: "À propos" });
    windows.close();
    expect(windows.pendingAnchor).toBeNull();
  });

  it("Paramètres › Bot Discord › Notifications : le sous-onglet est retenu", () => {
    windows.open({ id: "settings-discord", sub: "notifs", anchor: "Erreur" });
    expect(windows.current).toMatchObject({ id: "settings-discord", sub: "notifs" });
  });

  it("sous-onglet changé sur la fenêtre déjà affichée : contenu remonté", () => {
    windows.open({ id: "settings-discord", sub: "bot" });
    const seq = windows.seq;
    windows.open({ id: "settings-discord", sub: "notifs", anchor: "Erreur" });
    expect(windows.seq).toBe(seq + 1);
  });

  it("ligne de l'éditeur de préréglage : demande l'ouverture de l'éditeur, seulement sur encoding-preset-editor", () => {
    windows.open({ id: "encoding-preset-editor", anchor: "Format de sortie", editor: true });
    expect(presetsEditorRequest.pending).toBe(true);
    presetsEditorRequest.pending = false;
    windows.close();
    windows.open({ id: "encoding-audio", anchor: "Préréglages" });
    expect(presetsEditorRequest.pending).toBe(false);
  });

  it("id inconnu (dont les anciens ids de groupe) : ignoré, aucune demande", async () => {
    for (const id of ["home", "encoding", "renaming", "stats", "settings", "about"]) {
      await expect(windows.open({ id: id as never })).resolves.toBe(false);
    }
    expect(windows.current).toBeNull();
    expect(windows.pendingAnchor).toBeNull();
  });
});

describe("windows store — un second id est refusé", () => {
  it("une autre fenêtre ouverte : open retourne false, rien ne change", async () => {
    windows.open({ id: "encoding-audio" });
    const seq = windows.seq;
    await expect(windows.open({ id: "renaming-template" })).resolves.toBe(false);
    expect(windows.current?.id).toBe("encoding-audio");
    expect(windows.seq).toBe(seq);
    expect(windows.pendingAnchor).toBeNull();
  });

  it("refus aussi avec ancre : aucune demande d'ancre n'est déposée pour la fenêtre refusée", async () => {
    windows.open({ id: "logs" });
    await expect(windows.open({ id: "settings-ffmpeg", anchor: "Chemin vers ffmpeg.exe" })).resolves.toBe(false);
    expect(windows.pendingAnchor).toBeNull();
    expect(windows.isOpen("settings-ffmpeg")).toBe(false);
  });

  it("refus d'une ligne de l'éditeur : l'éditeur de préréglage n'est pas demandé", async () => {
    windows.open({ id: "logs" });
    await expect(windows.open({ id: "encoding-presets", anchor: "Format de sortie", editor: true })).resolves.toBe(false);
    expect(presetsEditorRequest.pending).toBe(false);
  });

  it("après fermeture, l'autre fenêtre s'ouvre", async () => {
    windows.open({ id: "encoding-audio" });
    expect(await windows.requestClose()).toBe(true);
    await expect(windows.open({ id: "renaming-template" })).resolves.toBe(true);
    expect(windows.current?.id).toBe("renaming-template");
  });
});

describe("windows store — help-tour (recouvrement, pas une fenêtre)", () => {
  it("sans fenêtre ouverte : lance la visite, aucune fenêtre", async () => {
    await expect(windows.open({ id: "help-tour" })).resolves.toBe(true);
    expect(tour.visible).toBe(true);
    expect(windows.anyOpen).toBe(false);
  });

  it("avec une fenêtre ouverte : la ferme (sans garde) puis lance la visite", async () => {
    windows.open({ id: "logs" });
    await expect(windows.open({ id: "help-tour" })).resolves.toBe(true);
    expect(windows.anyOpen).toBe(false);
    expect(tour.visible).toBe(true);
  });

  it("garde qui refuse : la fenêtre reste ouverte et la visite ne démarre pas", async () => {
    windows.open({ id: "settings-discord" });
    windows.registerGuard("settings-discord", async () => false);
    await expect(windows.open({ id: "help-tour" })).resolves.toBe(false);
    expect(windows.isOpen("settings-discord")).toBe(true);
    expect(tour.visible).toBe(false);
    windows.unregisterGuard("settings-discord");
  });
});
