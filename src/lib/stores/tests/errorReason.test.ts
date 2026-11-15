import { describe, it, expect } from "vitest";
import { shortErrorReason, ERROR_REASON_MAX } from "../encoding/errorReason";

describe("shortErrorReason", () => {
  it("shortErrorReason", () => {
    // garde la dernière ligne non vide
    {
      expect(shortErrorReason("frame=  10\nav_interleaved_write_frame(): No space left on device\n\n")).toBe(
        "av_interleaved_write_frame(): No space left on device",
      );
    }
    // gère CRLF, espaces multiples et séquences ANSI
    {
      expect(shortErrorReason("a\r\n\u001b[31mErreur   de   lecture\u001b[0m  \r\n")).toBe("Erreur de lecture");
    }
    // renvoie null pour une valeur absente, vide ou faite d'espaces
    {
      expect(shortErrorReason(undefined)).toBeNull();
      expect(shortErrorReason(null)).toBeNull();
      expect(shortErrorReason("")).toBeNull();
      expect(shortErrorReason(" \n \r\n")).toBeNull();
    }
    // tronque avec « … » sans dépasser la longueur demandée
    {
      const out = shortErrorReason("x".repeat(300))!;
      expect(out.length).toBe(ERROR_REASON_MAX);
      expect(out.endsWith("…")).toBe(true);
      expect(shortErrorReason("abcdef", 4)).toBe("abc…");
      expect(shortErrorReason("abcd", 4)).toBe("abcd");
    }
  });
});
