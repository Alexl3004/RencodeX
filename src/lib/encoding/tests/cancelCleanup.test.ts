import { describe, expect, it } from "vitest";
import { cleanupFromEvent, cleanupNote } from "../cancelCleanup";

describe("cancelCleanup", () => {
  const ev = { path: "C:\Bib\Film\Film.mkv.part", name: "Film.mkv.part", reason: "cancel", source: "D:\in\Film.mkv", dirs_removed: 1 };

  it("annulation : rattachée au fichier source, avec le nombre de dossiers retirés", () => {
    expect(cleanupFromEvent(ev, true)).toEqual({
      source: "D:\in\Film.mkv",
      cleanup: { deleted: true, dirsRemoved: 1, partPath: "C:\Bib\Film\Film.mkv.part" },
    });
  });

  it("garde-fou taille (même événement, sans raison) ou source inconnue : ignoré", () => {
    expect(cleanupFromEvent({ path: "x", name: "x" }, true)).toBeNull();
    expect(cleanupFromEvent({ ...ev, source: null }, true)).toBeNull();
  });

  it("texte de la synthèse selon ce qui a été fait", () => {
    const c = (deleted: boolean, dirsRemoved: number) => cleanupNote({ deleted, dirsRemoved, partPath: "p" });
    expect(c(true, 0)).toBe("Partiel supprimé");
    expect(c(true, 1)).toBe("Partiel supprimé · dossier vide retiré");
    expect(c(true, 2)).toBe("Partiel supprimé · dossiers vides retirés");
    expect(c(false, 0)).toBe("Partiel non supprimé");
  });
});
