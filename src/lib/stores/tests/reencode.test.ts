import { describe, expect, it } from "vitest";
import {
  CRF_MAX, CRF_MIN, canMoveCrf, clampCrf, crfShift, reencodeAdvice, reencodeBlockedReason, suggestCrf,
} from "../encoding/reencode";
import type { FileResult, VerifyCheck } from "../types";

function result(over: Partial<FileResult> = {}, quality?: VerifyCheck["status"]): FileResult {
  return {
    job_id: "j", path: "C:\\out\\a.mkv", name: "a", status: "ok",
    original_mb: 1000, encoded_mb: 500, duration_secs: 60, encode_secs: 30,
    ...(quality
      ? { verify: { status: quality, checks: [{ id: "quality", status: quality, message: "m", expected: "", actual: "" }] } as FileResult["verify"] }
      : {}),
    ...over,
  };
}

describe("clampCrf / suggestCrf", () => {
  it("clampCrf / suggestCrf", () => {
    // borne et arrondit
    {
      expect(clampCrf(0)).toBe(CRF_MIN);
      expect(clampCrf(99)).toBe(CRF_MAX);
      expect(clampCrf(23.6)).toBe(24);
      expect(clampCrf(NaN)).toBeNull();
    }
    // suggère dans le bon sens et reste dans les bornes
    {
      expect(suggestCrf(24, -1)).toBe(22);
      expect(suggestCrf(24, 1)).toBe(26);
      expect(suggestCrf(CRF_MIN, -1)).toBe(CRF_MIN);
      expect(canMoveCrf(CRF_MIN, -1)).toBe(false);
      expect(canMoveCrf(CRF_MAX, 1)).toBe(false);
      expect(canMoveCrf(24, -1)).toBe(true);
    }
    // formate le décalage
    { expect(crfShift(24, 22)).toBe("CRF 24 → 22"); }
  });
});

describe("reencodeAdvice", () => {
  it("reencodeAdvice", () => {
    // rien à proposer quand tout va bien
    {
      expect(reencodeAdvice({}, result({}, "ok"))).toBeNull();
      expect(reencodeAdvice({}, null)).toBeNull();
    }
    // qualité sous le seuil → CRF plus bas
    {
      for (const st of ["warning", "failed"] as const) {
        const a = reencodeAdvice({}, result({}, st));
        expect(a).toEqual({ reasons: ["quality"], primary: "quality", direction: -1 });
      }
    }
    // sortie plus lourde → CRF plus haut
    {
      const a = reencodeAdvice({}, result({ encoded_mb: 1200 }));
      expect(a).toEqual({ reasons: ["size"], primary: "size", direction: 1 });
      expect(reencodeAdvice({}, result({ encoded_mb: 1000 }))?.primary).toBe("size"); // égalité = pas plus légère
    }
    // garde-fou déclenché (mode avertir) même si les tailles arrondies diffèrent
    {
      const a = reencodeAdvice({}, result({ size_guard: { discarded: false, original_mb: 1000, encoded_mb: 1001 } }));
      expect(a?.reasons).toEqual(["size"]);
    }
    // les deux défauts : la qualité prime
    {
      const a = reencodeAdvice({}, result({ encoded_mb: 1500 }, "failed"));
      expect(a).toEqual({ reasons: ["quality", "size"], primary: "quality", direction: -1 });
    }
    // copie vidéo : le CRF ne sert à rien
    {
      expect(reencodeAdvice({ video_copy: true }, result({ encoded_mb: 1200 }))).toBeNull();
    }
    // fichier non encodé : rien
    {
      expect(reencodeAdvice({}, result({ status: "error", encoded_mb: 2000 }))).toBeNull();
    }
  });
});

describe("reencodeBlockedReason", () => {
  it("reencodeBlockedReason", () => {
    // possible par défaut
    { expect(reencodeBlockedReason(result(), false)).toBeNull(); }
    // bloqué pendant un lot
    { expect(reencodeBlockedReason(result(), true)).toMatch(/en cours/); }
    // bloqué quand la source est partie
    {
      const r = result({ source_action: { action: "trash", outcome: "trashed", message: "x" } });
      expect(reencodeBlockedReason(r, false)).toMatch(/source/);
    }
  });
});
