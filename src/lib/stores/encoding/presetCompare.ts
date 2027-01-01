// presetCompare.ts
// Comparaison côte à côte de deux préréglages d'encodage : transforme deux
// `EncodePreset` en lignes {libellé, valeur A, valeur B, différent ?}.
// Pur (aucune dépendance Svelte / Tauri) → testable seul. Lecture : PresetCompare.

import { langCodesText } from "./allLangs";
import type { AudioCodecRules, EncodePreset, ContainerFormat, VideoCodec } from "../types";
import {
  ATTACHMENTS_OPTIONS, CHAPTERS_OPTIONS, ENCODER_OPTIONS, METADATA_OPTIONS, TITLE_OPTIONS, TRACK_TITLE_OPTIONS, metadataSummary,
} from "./outputMetadata";
import { crfBandLabel, crfScale } from "./crfScale";

export interface CompareRow {
  id:    string;
  label: string;
  a:     string;
  b:     string;
  /** true si les deux valeurs affichées diffèrent. */
  diff:  boolean;
}

export const SPEED_LABELS: Record<string, string> = {
  p1: "Ultra rapide", p2: "Très rapide", p3: "Rapide", p4: "Normal+",
  p5: "Normal",       p6: "Lent",        p7: "Très lent",
};

export const MULTIPASS_LABELS: Record<string, string> = {
  disabled: "Désactivé", qres: "¼ résolution", fullres: "Pleine résolution",
};

const NONE = "—";

/** Résumé court du traitement audio (copié / réencodé / les deux selon la piste). */
export function audioSummary(rules: AudioCodecRules | undefined, bitrate: number | undefined): string {
  const entries = Object.values(rules ?? {});
  if (entries.length === 0 || entries.every((r) => r.action === "copy")) return "Audio copié";
  if (entries.every((r) => r.action === "reencode")) {
    const targets = new Set(entries.map((r) => r.targetCodec));
    const codec = targets.size === 1 ? [...targets][0].toUpperCase() : "réencodé";
    return bitrate ? `Audio ${codec} ${bitrate}k` : `Audio ${codec}`;
  }
  return "Audio copié si possible"; // copié ou réencodé selon le format de la piste
}

/**
 * Libellé de qualité associé à une valeur de CQ, selon l'échelle du codec (HEVC par défaut ;
 * en H.264 les tranches sont décalées de 3 points, cf. crfScale.ts).
 */
export function crfBand(crf: number, codec?: VideoCodec): string {
  const lowest = crfScale(codec).min;
  if (crf < lowest) return "Quasi sans perte";
  if (crf > crfScale(codec).max) return "Très compact";
  return crfBandLabel(crf, codec);
}

function langsSummary(p: EncodePreset): string {
  const parts: string[] = [];
  if (p.defaultAudioLangs !== undefined) parts.push(`audio ${langCodesText(p.defaultAudioLangs, "aucune")}`);
  if (p.defaultSubLangs !== undefined)   parts.push(`ST ${langCodesText(p.defaultSubLangs, "aucun", "tous")}`);
  if (p.defaultSubLang !== undefined && p.defaultSubLang !== "") {
    parts.push(p.defaultSubLang === "__none__" ? "ST par défaut : aucun" : `ST par défaut : ${p.defaultSubLang}`);
  }
  if (p.defaultAudioRules !== undefined) parts.push("règles audio par défaut");
  if (p.defaultSubRules?.enabled) {
    const n = p.defaultSubRules.rules.filter((r) => r.enabled).length;
    parts.push(`ST par défaut selon ${n} exception${n > 1 ? "s" : ""}`);
  }
  if (p.trackRules !== undefined) {
    const n = p.trackRules.rules.filter((r) => r.enabled).length;
    parts.push(p.trackRules.enabled ? `pistes selon ${n} règle${n > 1 ? "s" : ""}` : "règles de pistes coupées");
  }
  return parts.length ? parts.join(" · ") : "Inchangé";
}

function namingSummary(p: EncodePreset): string {
  if (p.namingTemplates !== undefined) return "Modèles de nom inclus";
  return "Inchangé";
}

/** « H.265 · HEVC » ou « H.264 · AVC » ; un préréglage ancien sans le champ vaut HEVC. */
function codecLabel(p: EncodePreset): string {
  return p.videoCodec === "h264" ? "H.264 · AVC" : "H.265 · HEVC";
}

/** « Préservé » / « Non préservé » / « Inchangé » (préréglage ancien, sans le réglage). */
function dvLabel(p: EncodePreset): string {
  if (p.videoCodec === "h264") return "Sans objet (H.264)";
  if (p.preserveDv === undefined) return "Inchangé";
  return p.preserveDv ? "Préservé" : "Non préservé";
}

function row(id: string, label: string, a: string, b: string): CompareRow {
  return { id, label, a, b, diff: a !== b };
}

/** Détail complet d'un préréglage : une ligne {libellé, valeur} par réglage (lignes vidéo omises en copie). */
export function presetDetailRows(p: EncodePreset): { id: string; label: string; value: string }[] {
  return comparePresets(p, p)
    .filter((r) => r.a !== NONE)
    .map((r) => ({ id: r.id, label: r.label, value: r.a }));
}

/** Lignes de comparaison de `a` et `b`. Les réglages vidéo valent « — » en mode copie. */
/** `fallback` : conteneur général de l'utilisateur, donc celui d'un préréglage qui n'en impose pas. */
export function comparePresets(a: EncodePreset, b: EncodePreset, fallback?: ContainerFormat): CompareRow[] {
  const container = (p: EncodePreset) =>
    p.container ? `${p.container.toUpperCase()}, fixé par ce préréglage` : fallback ? `${fallback.toUpperCase()}, votre choix général` : "Inchangé";
  const enc = (p: EncodePreset) => p.videoMode === "encode";
  const onlyEnc = (p: EncodePreset, v: string) => (enc(p) ? v : NONE);
  const aq = (p: EncodePreset) =>
    p.spatialAq || p.temporalAq
      ? [p.spatialAq && "spatiale", p.temporalAq && "temporelle"].filter(Boolean).join(" + ") + ` · force ${p.aqStrength}`
      : "Désactivée";

  return [
    row("mode",      "Mode vidéo",   a.videoMode === "copy" ? "Copie (remux)" : "Encodage", b.videoMode === "copy" ? "Copie (remux)" : "Encodage"),
    row("codec",     "Codec",         onlyEnc(a, codecLabel(a)), onlyEnc(b, codecLabel(b))),
    row("crf",       "Qualité constante (CQ)", onlyEnc(a, `${a.crf} · ${crfBand(a.crf, a.videoCodec)}`), onlyEnc(b, `${b.crf} · ${crfBand(b.crf, b.videoCodec)}`)),
    row("speed",     "Vitesse",       onlyEnc(a, `${a.preset.toUpperCase()} · ${SPEED_LABELS[a.preset] ?? a.preset}`), onlyEnc(b, `${b.preset.toUpperCase()} · ${SPEED_LABELS[b.preset] ?? b.preset}`)),
    row("aq",        "AQ",            onlyEnc(a, aq(a)), onlyEnc(b, aq(b))),
    row("multipass", "Multipass",     onlyEnc(a, MULTIPASS_LABELS[a.multipass] ?? a.multipass), onlyEnc(b, MULTIPASS_LABELS[b.multipass] ?? b.multipass)),
    row("dv",        "Dolby Vision",  dvLabel(a), dvLabel(b)),
    row("audio",     "Audio",         audioSummary(a.audioCodecRules, a.audioBitrate), audioSummary(b.audioCodecRules, b.audioBitrate)),
    row("container", "Conteneur",     container(a), container(b)),
    row("metadata",  "Métadonnées",   metadataSummary(a.titleMode, a.encoderTag, a.trackTitleMode, a.chaptersMode, a.metadataMode, a.attachmentsMode), metadataSummary(b.titleMode, b.encoderTag, b.trackTitleMode, b.chaptersMode, b.metadataMode, b.attachmentsMode)),
    row("langs",     "Langues",       langsSummary(a), langsSummary(b)),
    row("naming",    "Nommage",       namingSummary(a), namingSummary(b)),
  ];
}

export interface RecapColumn { title: string; rows: { label: string; value: string }[] }

/** Onglet « Récap » : tout le préréglage en deux colonnes, en mots. `fallback` : conteneur général de l'utilisateur. */
export function recapColumns(p: EncodePreset, fallback?: ContainerFormat): RecapColumn[] {
  const copy = p.videoMode === "copy";
  const COMMON = "Réglage commun";
  const by = new Map(comparePresets(p, p, fallback).map((r) => [r.id, r.a]));
  const of = <T extends string>(options: readonly { id: T; label: string }[], v: T | undefined) =>
    v === undefined ? COMMON : (options.find((o) => o.id === v)?.label ?? v);
  const kept = [of(CHAPTERS_OPTIONS, p.chaptersMode), of(METADATA_OPTIONS, p.metadataMode), of(ATTACHMENTS_OPTIONS, p.attachmentsMode)];
  const extras = kept.every((v) => v === COMMON) ? COMMON
    : p.chaptersMode === "keep" && p.metadataMode === "keep" && p.attachmentsMode === "keep" ? "Conservés" : kept.join(", ");
  const langs = by.get("langs") ?? "";
  const naming = by.get("naming") ?? "";
  return [
    {
      title: "Vidéo",
      rows: [
        { label: "Mode", value: copy ? "Copie, sans réencoder" : "Réencoder" },
        { label: "Codec", value: copy ? "Celui du fichier" : by.get("codec")! },
        { label: "Dolby Vision", value: copy ? "Gardé" : by.get("dv")! },
        { label: "Qualité", value: copy ? "Inchangée" : `CQ ${by.get("crf")}` },
        { label: "Vitesse", value: copy ? "Sans objet" : by.get("speed")! },
        { label: "AQ", value: copy ? "Sans objet" : by.get("aq")!.replace(/^./, (c) => c.toUpperCase()) },
        { label: "Multipass", value: copy ? "Sans objet" : by.get("multipass")! },
      ],
    },
    {
      title: "Audio, pistes et fichier",
      rows: [
        { label: "Audio", value: by.get("audio")!.replace(/^Audio (.)/, (_, c: string) => c.toUpperCase()) },
        { label: "Langues gardées", value: langs === "Inchangé" ? COMMON : langs },
        { label: "Conteneur", value: by.get("container")! },
        { label: "Titre du fichier", value: of(TITLE_OPTIONS, p.titleMode) },
        { label: "Encodeur, titres des pistes", value: p.encoderTag === undefined && p.trackTitleMode === undefined ? COMMON : `${of(ENCODER_OPTIONS, p.encoderTag)}, ${of(TRACK_TITLE_OPTIONS, p.trackTitleMode)}` },
        { label: "Chapitres, tags, pièces jointes", value: extras },
        { label: "Nom de sortie", value: naming },
      ],
    },
  ];
}
