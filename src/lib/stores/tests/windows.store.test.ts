import { beforeEach, describe, expect, it } from "vitest";
import { windows } from "../app/windows.svelte";
import { navMemory } from "../app/nav.svelte";
import { presetsEditorRequest } from "../app/presetsEditor.svelte";

beforeEach(() => {
  windows.close();
  presetsEditorRequest.pending = false;
  navMemory.settings = "appearance";
  navMemory.settingsDiscord = "bot";
  navMemory.encoding = "presets";
});

describe("windows store — ancres en attente", () => {
  it("open avec ancre : fenêtre ouverte, section mémorisée, demande déposée", () => {
    windows.open({ id: "settings", section: "ffmpeg", anchor: "Chemin vers ffmpeg.exe" });
    expect(windows.current?.id).toBe("settings");
    expect(navMemory.settings).toBe("ffmpeg");
    expect(windows.pendingAnchor).toMatchObject({ id: "settings", anchor: "Chemin vers ffmpeg.exe" });
  });

  it("section sans ancre : demande sans ancre (= haut de la fenêtre)", () => {
    windows.open({ id: "renaming", section: "format" });
    expect(windows.pendingAnchor?.anchor).toBeUndefined();
    expect(windows.pendingAnchor?.id).toBe("renaming");
  });

  it("ouverture simple (bouton, raccourci sans section) : pas de demande d'ancre", () => {
    windows.open({ id: "stats" });
    expect(windows.pendingAnchor).toBeNull();
  });

  it("choisir deux fois la même destination relance la demande (nonce différent)", () => {
    windows.open({ id: "settings", section: "appearance", anchor: "Densité" });
    const first = windows.pendingAnchor!;
    windows.consumeAnchor(first.nonce);
    expect(windows.pendingAnchor).toBeNull();
    const seq = windows.seq;
    windows.open({ id: "settings", section: "appearance", anchor: "Densité" });
    expect(windows.pendingAnchor).not.toBeNull();
    expect(windows.pendingAnchor!.nonce).toBeGreaterThan(first.nonce);
    expect(windows.seq).toBe(seq); // déjà affichée : rien n'est remonté
  });

  it("consumeAnchor ignore une demande plus ancienne que la courante", () => {
    windows.open({ id: "settings", section: "about", anchor: "Mises à jour" });
    const old = windows.pendingAnchor!.nonce;
    windows.open({ id: "settings", section: "about", anchor: "Notes de version" });
    windows.consumeAnchor(old);
    expect(windows.pendingAnchor?.anchor).toBe("Notes de version");
  });

  it("fermer la fenêtre abandonne la demande", () => {
    windows.open({ id: "settings", section: "about", anchor: "À propos" });
    windows.close();
    expect(windows.pendingAnchor).toBeNull();
  });

  it("Paramètres › Discord › Notifications : sous-onglet mémorisé", () => {
    windows.open({ id: "settings", section: "discord", sub: "notifs", anchor: "Erreur" });
    expect(navMemory.settings).toBe("discord");
    expect(navMemory.settingsDiscord).toBe("notifs");
  });

  it("sous-onglet changé sur une fenêtre déjà affichée : contenu remonté", () => {
    windows.open({ id: "settings", section: "discord", sub: "bot" });
    const seq = windows.seq;
    windows.open({ id: "settings", section: "discord", sub: "notifs", anchor: "Erreur" });
    expect(windows.seq).toBe(seq + 1);
  });

  it("ligne de l'éditeur de préréglage : demande l'ouverture de l'éditeur", () => {
    windows.open({ id: "encoding", section: "presets", anchor: "Format de sortie", editor: true });
    expect(presetsEditorRequest.pending).toBe(true);
    presetsEditorRequest.pending = false;
    windows.open({ id: "encoding", section: "audio", anchor: "Préréglages" });
    expect(presetsEditorRequest.pending).toBe(false);
  });

  it("id inconnu : ignoré, aucune demande", () => {
    windows.open({ id: "home" as never, section: "x" });
    expect(windows.current).toBeNull();
    expect(windows.pendingAnchor).toBeNull();
  });
});
