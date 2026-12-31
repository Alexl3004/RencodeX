import { describe, expect, it } from "vitest";
import { fixOutputName, MAX_NAME, MAX_PATH, outputNameProblem } from "../files/outputNameCheck";

const mkv = { ext: ".mkv" };

describe("nom de sortie (ALE-144)", () => {
  it("refuse ce que Windows ne sait pas écrire", () => {
    for (const bad of ["Vacances : le retour", 'a<b>c:d"e|h?i*j', "..\\evade", "../evade", "sous\\dossier", "CON", "con.film", "LPT1", "x".repeat(300), "", "  "]) {
      expect(outputNameProblem(bad, mkv), bad).not.toBeNull();
    }
  });
  it("accepte les noms ordinaires, accents, points et émojis compris", () => {
    for (const ok of ["Vacances - le retour", "Dr. House", "Été à la mer – Noël & l'anniversaire (100%) #1 [été]", "Console", "Film 🎬", "Fin..."]) {
      expect(outputNameProblem(ok, mkv), ok).toBeNull();
    }
    expect(outputNameProblem("Fin.")).not.toBeNull();   // sans extension derrière
  });
  it("compte le dossier dans la longueur du chemin", () => {
    const name = "n".repeat(200);
    expect(outputNameProblem(name, { ...mkv, dir: "D:\\Films" })).toBeNull();
    const dir = `D:\\${"d".repeat(80)}`;
    expect(outputNameProblem(name, { ...mkv, dir })).toMatch(/Chemin trop long/);
    const fixed = fixOutputName(name, { ...mkv, dir });
    expect(`${dir}\\${fixed}.mkv`.length).toBe(MAX_PATH);
    expect(outputNameProblem(fixed, { ...mkv, dir })).toBeNull();
  });
  it("propose un nom valide", () => {
    expect(fixOutputName("Vacances : le retour", mkv)).toBe("Vacances - le retour");
    expect(fixOutputName("..\\evade", mkv)).toBe("evade");
    expect(fixOutputName('Dit "oui" ?', mkv)).toBe("Dit 'oui'");
    expect(fixOutputName("CON", mkv)).toBe("CON_");
    expect(fixOutputName("AC/DC", mkv)).toBe("AC-DC");
    expect(fixOutputName("x".repeat(300), mkv).length).toBe(MAX_NAME - 4);
    for (const bad of ["a<b>c:d\"e|h?i*j", "con.film", "fin. "]) expect(outputNameProblem(fixOutputName(bad, mkv), mkv)).toBeNull();
  });
});
