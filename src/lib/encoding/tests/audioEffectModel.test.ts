import { expect, it } from "vitest";
import { trackNote } from "../audioEffectModel";

it("trackNote ne répète ni la langue ni le format", () => {
  const fr = (t: string) => trackNote(t, "fre", "Français");
  expect([fr("VFF E-AC3 5.1"), fr("Français 5.1"), fr(""), fr("Commentaire du réalisateur")]).toEqual(["VFF", "", "", "Commentaire du réalisateur"]);
});
