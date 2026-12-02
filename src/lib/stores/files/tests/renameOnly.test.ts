import { describe, it, expect } from "vitest";
import { planRename, renameTarget } from "#lib/stores/files/renameOnly";

describe("renameOnly", () => {
  it("garde le dossier et l'extension de la source", () => {
    expect(renameTarget("D:\\in\\film.x264.mkv", "Film (2024)")).toBe("D:\\in\\Film (2024).mkv");
  });
  it("classe les lignes : ok, déjà au bon nom, sans nom, doublon", () => {
    const rows = planRename([
      { path: "D:\\a\\x.mkv", output_name: "X" },
      { path: "D:\\a\\Y.mkv", output_name: "Y" },
      { path: "D:\\a\\z.mkv", output_name: "  " },
      { path: "D:\\b\\1.mkv", output_name: "Dup" },
      { path: "D:\\b\\2.mkv", output_name: "dup" },
    ]);
    expect(rows.map((r) => r.status)).toEqual(["ok", "same", "empty", "conflict", "conflict"]);
  });
  it("ne vise pas le nom d'un fichier du lot qui ne bouge pas", () => {
    const rows = planRename([
      { path: "D:\\a\\Y.mkv", output_name: "Y" },
      { path: "D:\\a\\other.mkv", output_name: "y" },
    ]);
    expect(rows[1].status).toBe("conflict");
  });
});
