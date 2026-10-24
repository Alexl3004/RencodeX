import { describe, it, expect } from "vitest";
import {
  COLUMN_ALIGN, COLUMN_HEADER_LABEL, STATUS_SIGNAL_KINDS, codecShortLabel, mediaKindBadge, pickStatusSignal,
  signalReplacesStatusText, trackCountBadge, langChips, langChipCapacity, type StatusSignalInput,
} from "../rowSignals";
import { COLUMNS, columnDef } from "../columns";
import { PROFILE_KEYS } from "#lib/stores/encoding/contentProfiles";
import type { AppFile, VerifyReport } from "#lib/stores/types";

const verify = (status: "ok" | "warning" | "failed", qualityStatus?: "ok" | "warning" | "failed"): VerifyReport => ({
  status,
  checks: [
    { id: "duration", status: "ok", expected: "", actual: "", message: "Durée conforme" },
    ...(qualityStatus
      ? [{ id: "quality" as const, status: qualityStatus, expected: "", actual: "", message: "VMAF sous le seuil" }]
      : []),
  ],
});

/** Tous les signaux possibles en même temps : chaque test en retire un à un. */
const everything = (): StatusSignalInput => ({
  status: "error",
  failure: { short: "Échec", detail: "détail" },
  verify: verify("failed", "warning"),
  presetMissing: true,
  copyWarn: { title: "copie conseillée" },
  codecBadge: { title: "H.264", hdrWarn: { title: "HDR perdu" } },
  trackWarning: "aucune piste par défaut",
});

describe("pickStatusSignal — priorité", () => {
  it("suit l'ordre : erreur > vérification > préréglage > copie / H.264 > qualité > piste", () => {
    const input = everything();
    const seen: string[] = [];
    // On retire le signal gagnant à chaque tour : l'ordre observé doit être l'ordre figé.
    for (let guard = 0; guard < 10; guard++) {
      const s = pickStatusSignal(input);
      if (!s) break;
      seen.push(s.kind);
      if (s.kind === "error") input.status = "done";
      else if (s.kind === "verifyFailed") input.verify = verify("warning", "warning");
      else if (s.kind === "presetMissing") input.presetMissing = false;
      else if (s.kind === "copyWarning") { input.copyWarn = null; input.codecBadge = null; }
      else if (s.kind === "quality") input.verify = verify("ok");
      else if (s.kind === "trackWarning") input.trackWarning = null;
    }
    expect(seen).toEqual([...STATUS_SIGNAL_KINDS]);
  });

  it("aucun signal → null (le texte de statut habituel s'affiche)", () => {
    expect(pickStatusSignal({ status: "ready" })).toBeNull();
    expect(pickStatusSignal({ status: "done", verify: verify("ok") })).toBeNull();
  });

  it("erreur : ton danger, message = résumé + détail", () => {
    const s = pickStatusSignal({ status: "error", failure: { short: "Disque plein", detail: "Libérez de l'espace." } });
    expect(s).toMatchObject({ kind: "error", tone: "danger" });
    expect(s!.message).toBe("Disque plein\nLibérez de l'espace.");
  });

  it("erreur sans résumé : message de repli", () => {
    expect(pickStatusSignal({ status: "error" })?.message).toBe("Échec de l'encodage");
  });

  it("vérification : seul l'échec est un signal (un avertissement seul ne l'est pas)", () => {
    expect(pickStatusSignal({ status: "done", verify: verify("failed") })?.kind).toBe("verifyFailed");
    expect(pickStatusSignal({ status: "done", verify: verify("warning") })).toBeNull();
  });

  it("vérification en échec : l'infobulle reprend le détail des contrôles", () => {
    expect(pickStatusSignal({ status: "done", verify: verify("failed") })!.message).toContain("Durée conforme");
  });

  it("préréglage introuvable : ton warn, message par défaut ou fourni", () => {
    expect(pickStatusSignal({ status: "ready", presetMissing: true })).toMatchObject({ kind: "presetMissing", tone: "warn" });
    expect(pickStatusSignal({ status: "ready", presetMissing: true, presetMissingMessage: "X" })?.message).toBe("X");
  });

  it("copie : l'alerte copie prime sur le badge H.264 ; H.264 seul ajoute la ligne « HDR perdu »", () => {
    expect(pickStatusSignal({ status: "ready", copyWarn: { title: "A" }, codecBadge: { title: "B" } })!.message).toBe("A");
    expect(pickStatusSignal({ status: "ready", codecBadge: { title: "B", hdrWarn: { title: "C" } } })!.message).toBe("B\nC");
    expect(pickStatusSignal({ status: "ready", codecBadge: { title: "B", hdrWarn: null } })!.message).toBe("B");
  });

  it("qualité : seul le contrôle « quality » non OK compte", () => {
    expect(pickStatusSignal({ status: "done", verify: verify("warning", "warning") })).toMatchObject({
      kind: "quality", message: "VMAF sous le seuil",
    });
    expect(pickStatusSignal({ status: "done", verify: verify("ok", "ok") })).toBeNull();
  });

  it("warning de piste en dernier recours", () => {
    expect(pickStatusSignal({ status: "ready", trackWarning: "x" })).toMatchObject({ kind: "trackWarning", tone: "warn" });
  });
});

describe("signalReplacesStatusText", () => {
  const f = (status: AppFile["status"], sub?: AppFile["sub_extract_status"]) =>
    ({ status, sub_extract_status: sub }) as Pick<AppFile, "status" | "sub_extract_status">;

  it("la progression en direct n'est jamais masquée par un signal", () => {
    expect(signalReplacesStatusText(f("encoding"), true)).toBe(false);
    expect(signalReplacesStatusText(f("analysing"), false)).toBe(false);
    expect(signalReplacesStatusText(f("ready", "extracting"), false)).toBe(false);
    expect(signalReplacesStatusText(f("ready", "paused"), false)).toBe(false);
  });

  it("dans les autres cas le signal prend la place du texte", () => {
    for (const s of ["ready", "queued", "done", "error", "skipped", "cancelled"] as const) {
      expect(signalReplacesStatusText(f(s), false)).toBe(true);
    }
  });
});

describe("mediaKindBadge", () => {
  it("libellés courts figés pour les 5 profils", () => {
    expect(PROFILE_KEYS.map((k) => mediaKindBadge(k).label)).toEqual([
      "Film", "Série", "Animé", "Film anim.", "Série anim.",
    ]);
  });

  it("l'infobulle porte le libellé complet", () => {
    expect(mediaKindBadge("animation_movie").title).toBe("Film d'animation");
    expect(mediaKindBadge("animation_series").title).toBe("Série d'animation");
    expect(mediaKindBadge("movie").title).toBe("Film");
  });
});

describe("codecShortLabel", () => {
  const v = (codec_name: string) => ({ streams: [{ codec_type: "video", codec_name, index: 0 }] }) as unknown as Pick<AppFile, "streams">;

  it("codecs usuels en texte court", () => {
    expect(codecShortLabel(v("hevc"))).toBe("HEVC");
    expect(codecShortLabel(v("h264"))).toBe("H.264");
    expect(codecShortLabel(v("av1"))).toBe("AV1");
    expect(codecShortLabel(v("vp9"))).toBe("VP9");
  });

  it("codec non classé : nom brut en majuscules", () => {
    expect(codecShortLabel(v("vc1"))).toBe("VC1");
  });

  it("pas de flux vidéo ou pas encore analysé : tiret", () => {
    expect(codecShortLabel({ streams: [] } as unknown as Pick<AppFile, "streams">)).toBe("—");
    expect(codecShortLabel({} as unknown as Pick<AppFile, "streams">)).toBe("—");
  });
});

describe("trackCountBadge", () => {
  it("A{n} / S{n} = nombre de langues, infobulle = langues en majuscules", () => {
    const a = trackCountBadge("A", ["fre", "eng"]);
    expect(a).toEqual({ text: "A2", empty: false, title: "FRE · ENG" });
    expect(trackCountBadge("S", ["fre"]).text).toBe("S1");
  });

  it("n = 0 : A0 / S0 grisés + infobulle explicite", () => {
    expect(trackCountBadge("A", [])).toEqual({ text: "A0", empty: true, title: "Aucune piste audio" });
    expect(trackCountBadge("S", [])).toMatchObject({ text: "S0", empty: true, title: "Aucune piste sous-titre" });
  });

  it("note ajoutée à l'infobulle", () => {
    expect(trackCountBadge("A", ["fre"], { note: "pistes personnalisées" }).title).toBe("FRE — pistes personnalisées");
    expect(trackCountBadge("A", ["fre", "eng"], { excluded: ["eng"] }).title).toBe("FRE · ENG\nExclues de la sortie : ENG");
  });
});

describe("disposition des colonnes", () => {
  it("chaque colonne a un alignement ; Nom à gauche, Taille à droite", () => {
    for (const c of COLUMNS) expect(["start", "center", "end"]).toContain(COLUMN_ALIGN[c.id]);
    expect(COLUMN_ALIGN.name).toBe("start");
    expect(COLUMN_ALIGN.size).toBe("end");
  });

  it("libellés d'en-tête abrégés : Type et Sub (le libellé complet reste dans la définition)", () => {
    expect(COLUMN_HEADER_LABEL.mediaKind).toBe("Type");
    expect(COLUMN_HEADER_LABEL.subs).toBe("Sub");
    expect(columnDef("mediaKind").label).toBe("Type de média");
    expect(columnDef("subs").label).toBe("Sous-titres");
  });
});

describe("langChips", () => {
  it("une étiquette par langue, en majuscules, actives d'abord", () => {
    const r = langChips(["eng", "fre", "jpn"], { excluded: ["eng"] });
    expect(r.chips).toEqual([
      { code: "fre", excluded: false },
      { code: "jpn", excluded: false },
      { code: "eng", excluded: true },
    ]);
    expect(r.more).toBe(0);
    expect(r.title).toBe("ENG · FRE · JPN\nExclues de la sortie : ENG");
  });

  it("trop de langues : la dernière place devient « +N »", () => {
    const r = langChips(["fre", "eng", "jpn", "ger"], { capacity: 3 });
    expect(r.chips.map((c) => c.code)).toEqual(["fre", "eng"]);
    expect(r.more).toBe(2);
  });

  it("aucune langue : vide, infobulle explicite", () => {
    const r = langChips([], { noun: "sous-titre" });
    expect(r.empty).toBe(true);
    expect(r.title).toBe("Aucune piste sous-titre");
    expect(r.chips).toEqual([]);
  });

  it("capacité d'une colonne : au moins 1, croît avec la largeur", () => {
    expect(langChipCapacity(60)).toBe(1);
    expect(langChipCapacity(100)).toBe(3);
    expect(langChipCapacity(150)).toBe(4);
    expect(langChipCapacity(Number.NaN)).toBe(1);
  });
});
