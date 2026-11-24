import { describe, expect, it } from "vitest";
import { backupAction, savedFileCount } from "../files/sessionModel";

describe("copie de secours de la session", () => {
  it("garde la file enregistrée quand une sauvegarde vide arrive sans que l'utilisateur ait vidé la file", () => {
    expect(backupAction(0, 5, false)).toBe("save");
  });
  it("l'oublie quand l'utilisateur vide la file ou qu'une file non vide est enregistrée", () => {
    expect(backupAction(0, 5, true)).toBe("drop");
    expect(backupAction(3, 0, false)).toBe("drop");
  });
  it("n'y touche pas entre deux sauvegardes vides", () => {
    expect(backupAction(0, 0, false)).toBe("keep");
  });
  it("compte les fichiers d'une session enregistrée", () => {
    expect(savedFileCount(JSON.stringify({ v: 1, files: [{}, {}] }))).toBe(2);
    expect(savedFileCount(null)).toBe(0);
    expect(savedFileCount("{")).toBe(0);
  });
});
