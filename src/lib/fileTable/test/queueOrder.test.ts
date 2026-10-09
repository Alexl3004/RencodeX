import { describe, it, expect } from "vitest";
import { isMovable, moveTarget } from "../queueOrder";
import { files } from "./helpers";

describe("isMovable", () => {
  const [ready, queued, enc, done] = files(["r"], ["q", "queued"], ["e", "encoding"], ["d", "done"]);
  it("à l'arrêt : ready et queued", () => {
    expect([ready, queued, enc, done].map((f) => isMovable(f, false))).toEqual([true, true, false, false]);
  });
  it("pendant l'encodage : uniquement queued (seuls ceux-là existent côté Rust)", () => {
    expect([ready, queued, enc, done].map((f) => isMovable(f, true))).toEqual([false, true, false, false]);
  });
});

describe("moveTarget", () => {
  const list = files(["done1", "done"], ["a"], ["b"], ["c"]);

  it("premier : cible = premier fichier déplaçable (pas un fichier terminé)", () => {
    expect(moveTarget(list, "c", "first", false)).toBe("a");
  });
  it("dernier : cible = dernier fichier déplaçable", () => {
    expect(moveTarget(list, "a", "last", false)).toBe("c");
  });
  it("null si déjà en première / dernière position", () => {
    expect(moveTarget(list, "a", "first", false)).toBeNull();
    expect(moveTarget(list, "c", "last", false)).toBeNull();
  });
  it("null si le fichier n'est pas déplaçable", () => {
    expect(moveTarget(list, "done1", "last", false)).toBeNull();
    expect(moveTarget(list, "inconnu", "first", false)).toBeNull();
  });
  it("pendant l'encodage : ne vise que la file (queued), jamais le fichier en cours", () => {
    const l = files(["cur", "encoding"], ["q1", "queued"], ["q2", "queued"], ["q3", "queued"]);
    expect(moveTarget(l, "q3", "first", true)).toBe("q1");
    expect(moveTarget(l, "q1", "last", true)).toBe("q3");
    expect(moveTarget(l, "cur", "first", true)).toBeNull();
  });
});
