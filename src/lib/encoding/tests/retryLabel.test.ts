import { describe, expect, it } from "vitest";
import { retryCounts, retryNoun, retryTitle } from "../retryLabel";

const err = { status: "error" as const, error_msg: "ffmpeg", skip_reason: undefined };
const skip = { status: "skipped" as const, error_msg: undefined, skip_reason: "Sortie déjà existante" };
const manualSkip = { status: "skipped" as const, error_msg: undefined, skip_reason: undefined };
const done = { status: "done" as const, error_msg: undefined, skip_reason: undefined };

describe("retryLabel", () => {
  it("sépare les échecs des fichiers ignorés, sans compter un « skip » manuel", () => {
    expect(retryCounts([err, skip, skip, manualSkip, done])).toEqual({ errors: 1, skipped: 2 });
  });
  it("nomme ce qui sera relancé", () => {
    expect(retryNoun({ errors: 0, skipped: 4 })).toBe("4 ignorés");
    expect(retryNoun({ errors: 1, skipped: 0 })).toBe("1 échec");
    expect(retryNoun({ errors: 2, skipped: 1 })).toBe("2 échecs et 1 ignoré");
    expect(retryNoun({ errors: 0, skipped: 0 })).toBe("");
  });
  it("prévient qu'un fichier ignoré le restera tant que la sortie existe", () => {
    expect(retryTitle({ errors: 0, skipped: 4 })).toContain("tant que cette sortie");
    expect(retryTitle({ errors: 1, skipped: 0 })).toBe("Relancer 1 échec");
  });
});
