// nvencPreflight.ts — test de l'encodeur NVENC (1 s par codec) avant le premier lot de la session.
// Sans GPU NVIDIA compatible (ou avec un pilote trop ancien), chaque fichier du lot échouerait l'un après l'autre :
// le test le dit une fois, avant tout changement de statut, et propose « Lancer quand même » (un faux négatif reste
// possible, ex. session NVENC occupée par une autre application). Résultat partagé avec Paramètres › FFmpeg
// (encoderTest) : un codec déjà testé avec succès dans la session n'est pas retesté ; un échec est retesté au lot
// suivant (pilote installé entre-temps). Ne bloque jamais sur une erreur technique du test lui-même.
import { encoderTest, NVENC_ENCODERS, type EncoderTestResult } from "../app/encoderTest.svelte";
import { normalizeVideoCodec, type EncodeJob, type VideoCodec } from "../types";
import { defaultAsk, type AskFn, type LogFn } from "./diskSpace";
import { explainError, formatExplained } from "./errorExplain";

export type NvencTestOutcome = { result: EncoderTestResult | null; error: string | null };
export type NvencTestFn = (codec: VideoCodec) => Promise<NvencTestOutcome>;

/** Codecs NVENC dont le lot a besoin (jobs réencodés seulement), HEVC d'abord, sans ceux déjà validés. */
export function codecsToTest(jobs: EncodeJob[], alreadyOk: (codec: VideoCodec) => boolean): VideoCodec[] {
  const needed = new Set(jobs.filter((j) => j.video_mode !== "copy").map((j) => normalizeVideoCodec(j.video_codec)));
  return NVENC_ENCODERS.map((e) => e.codec).filter((c) => needed.has(c) && !alreadyOk(c));
}

/** Cause lisible d'un test échoué : conseil du backend s'il en a un, sinon lecture de la sortie FFmpeg. */
export function failureCause(result: EncoderTestResult): string {
  if (result.hint) return result.hint;
  const detail = result.detail.trim();
  return detail ? formatExplained(explainError(detail)) : "FFmpeg n'a donné aucun détail.";
}

const encoderName = (codec: VideoCodec) => NVENC_ENCODERS.find((e) => e.codec === codec)?.name ?? codec;

async function defaultTest(codec: VideoCodec): Promise<NvencTestOutcome> {
  // Chemin vide : le backend prend le FFmpeg configuré.
  await encoderTest.test(codec, "");
  return { result: encoderTest.results[codec], error: encoderTest.errors[codec] };
}

/** `true` si le lot peut démarrer, `false` si l'utilisateur a renoncé après un échec du test. */
export async function preflightNvenc(
  jobs: EncodeJob[],
  log: LogFn,
  test: NvencTestFn = defaultTest,
  ask: AskFn = defaultAsk,
  alreadyOk: (codec: VideoCodec) => boolean = (c) => encoderTest.results[c]?.ok === true,
): Promise<boolean> {
  for (const codec of codecsToTest(jobs, alreadyOk)) {
    const name = encoderName(codec);
    log(`Test de l'encodeur ${name} avant le premier lot…`, "info");
    let outcome: NvencTestOutcome;
    try {
      outcome = await test(codec);
    } catch (e) {
      outcome = { result: null, error: String(e) };
    }
    const { result, error } = outcome;
    if (!result) {
      // Test impossible (FFmpeg introuvable, test déjà en cours…) : on ne bloque pas, l'encodage dira la cause.
      log(`Test de ${name} impossible${error ? ` : ${error}` : ""} — le lot démarre sans test`, "warn");
      continue;
    }
    if (result.ok) {
      log(`Encodeur ${name} disponible (${result.durationMs} ms)`, "info");
      continue;
    }
    const cause = failureCause(result);
    log(`Encodeur ${name} indisponible : ${cause}`, "error");
    let proceed = false;
    try {
      proceed = await ask(
        `Le test de l'encodeur ${name} a échoué : les fichiers du lot échoueraient probablement un par un.\n\n${cause}\n\nLancer quand même ?`,
        "Encodeur NVENC indisponible",
      );
    } catch (e) {
      log(`Confirmation impossible (${e}) — l'encodage démarre sans validation`, "warn");
      proceed = true;
    }
    if (!proceed) {
      log("── Encodage annulé : encodeur NVENC indisponible ──", "warn");
      return false;
    }
  }
  return true;
}
