// nameTrial.svelte.ts — noms essayés dans Nommage, partagés par le Banc d'essai et le bandeau des pages Langues et
// Mots exclus (le temps de la session). Chaque nom passe par `clean_filename` (Rust, donc avec les mots exclus actuels),
// puis par le même calcul que la file. Rien n'est renommé ni ajouté à la file.

import { invoke } from "@tauri-apps/api/core";
import { encoder } from "#lib/stores/encoder.svelte";
import { appLogFail } from "#lib/stores/app/appLog";
import { showUndo } from "#lib/stores/app/notice.svelte";
import { fileMediaKind } from "#lib/fileTable/sortFilter";
import { selectedFile } from "#lib/renamingPreview";
import { ORIGINAL_TEMPLATE, detectMediaKind, isAnimeFile } from "#lib/stores/naming";
import type { AppFile, CleanedName, MediaKind, StreamInfo } from "#lib/stores/types";
import {
  MAX_TRIAL_NAMES, TRIAL_EXAMPLES, TRIAL_FIELDS, isDoubtful, missingFields, parseTrialNames, removedWords, trialLangsOf,
  type TrialLangs,
} from "./nameTrialModel";

export interface TrialRow {
  raw: string;
  /** Fichier de la file qui porte ce nom : ses pistes et son préréglage servent au calcul. */
  file: AppFile | null;
  cleaned: CleanedName;
  name: string;
  ext: string;
  kind: MediaKind;
  /** Type choisi à la main plutôt que reconnu. */
  forced: boolean;
  doubtful: boolean;
}

const DEBOUNCE_MS = 200;

/** Fichier supposé d'un nom seul : une piste audio par langue (inconnue sinon), aucune piste vidéo. */
function fakeFile(raw: string, cleaned: CleanedName, langs: TrialLangs): AppFile {
  const { audio, subs } = trialLangsOf(langs);
  const stream = (codec_type: string, codec_name: string) => (language: string) => ({ codec_type, codec_name, language });
  const streams: StreamInfo[] = [
    ...(audio.length ? audio : ["und"]).map(stream("audio", "aac")),
    ...subs.map(stream("subtitle", "subrip")),
  ].map((s, index) => ({ index, ...s }));
  return {
    cleaned, streams, filename: raw, path: "", output_name: "", output_ext: encoder.container === "mp4" ? ".mp4" : ".mkv",
    size_mb: 0, duration_secs: 0, fps: 0, audio_langs: audio, sub_langs: subs, status: "ready",
    sub_extract_status: "none", external_subs: [],
  };
}

const templateKind = (f: AppFile): MediaKind => {
  const k = fileMediaKind(f);
  return k === "movie" || k === "animation_movie" ? "movie" : k === "anime" ? "anime" : "series";
};

class NameTrial {
  /** Texte saisi par l'utilisateur ; `null` tant qu'il n'a rien essayé. */
  #typed = $state<string | null>(null);
  #langs = $state<TrialLangs>("auto");
  #kinds = $state<Record<string, MediaKind>>({});
  #cleaned = $state.raw<Record<string, CleanedName>>({});
  #seq = 0;
  /** Les mots exclus ont changé : tout est à relire, même les noms déjà nettoyés. */
  #stale = false;
  #file = $derived(selectedFile());

  selected = $state(0);
  loading = $state(false);
  error = $state("");
  /** Mots exclus depuis cette page pendant la session (en minuscules) : mis en avant dans « Retiré du nom ». */
  excluded = $state<string[]>([]);
  busy = $state(false);

  /** Un nom a été essayé : il remplace l'exemple, ici et dans le bandeau. */
  active = $derived(!!this.#typed?.trim());
  text = $derived(this.#typed ?? this.#file?.filename ?? TRIAL_EXAMPLES[0].text);
  langs = $derived<TrialLangs>(this.#typed === null && !this.#file ? TRIAL_EXAMPLES[0].langs : this.#langs);
  allNames = $derived(parseTrialNames(this.text));
  names = $derived(this.allNames.slice(0, MAX_TRIAL_NAMES));

  rows = $derived.by((): TrialRow[] => {
    const byName = new Map(encoder.files.filter((f) => f.cleaned).map((f) => [f.filename, f]));
    return this.names.flatMap((raw) => {
      const read = this.#cleaned[raw];
      return read ? [this.#row(raw, read, byName.get(raw) ?? null)] : [];
    });
  });
  current = $derived<TrialRow | null>(this.rows[Math.min(this.selected, this.rows.length - 1)] ?? null);
  /** Au moins un nom vient de la file : « Non précisées » y signifie « comme dans le fichier ». */
  fromQueue = $derived(this.rows.some((r) => r.file));

  #row(raw: string, read: CleanedName, queued: AppFile | null): TrialRow {
    const file = this.langs === "auto" ? queued : null;
    // Même règle que la file : le HDR mesuré dans la vidéo passe avant celui du nom.
    const cleaned = file ? { ...read, hdr: file.hdr_format || read.hdr } : read;
    const forced = this.#kinds[raw];
    const base = file ? { ...file, cleaned } : fakeFile(raw, cleaned, this.langs);
    const f = forced ? { ...base, content_kind_override: forced } : base;
    const kind = forced ?? (file ? templateKind(f) : detectMediaKind(cleaned, isAnimeFile(f)));
    return {
      raw, file, cleaned, kind, forced: !!forced, ext: base.output_ext, doubtful: isDoubtful(cleaned),
      name: file ? encoder.previewNameFor(f, cleaned) : encoder.trialNameFor(f),
    };
  }

  /** Champs reconnus d'un nom, écrits comme dans le nom de sortie (titre et année tels que lus). */
  fieldsOf(row: TrialRow): { key: string; label: string; value: string }[] {
    const f = { ...fakeFile(row.raw, row.cleaned, this.langs), content_kind_override: row.kind };
    return TRIAL_FIELDS.filter((d) => d.key !== "title" && row.cleaned[d.key]).map((d) => ({
      key: d.key, label: d.label,
      value: (d.tpl && encoder.trialNameFor(f, { movie: d.tpl, series: d.tpl, anime: d.tpl })) || row.cleaned[d.key],
    }));
  }
  missingOf = (row: TrialRow): string[] => missingFields(row.cleaned);
  removedOf = (row: TrialRow): string[] => removedWords(row.raw, row.cleaned);
  /** « Nom d'origine » : le nettoyage ne change rien au nom de ce type. */
  keepsOriginal = (row: TrialRow): boolean => encoder.namingTemplates[row.kind].trim() === ORIGINAL_TEMPLATE;

  setText(text: string, langs: TrialLangs = this.#langs) {
    this.#typed = text;
    this.#langs = langs;
    if (this.selected >= parseTrialNames(text).length) this.selected = 0;
  }
  /** Remplace le nom affiché (bandeau) ; les autres noms collés restent. */
  replaceCurrent(name: string) {
    const next = parseTrialNames(name);
    if (next.length === 0) return;
    const names = this.active ? [...this.allNames] : [];
    names.splice(this.selected, names.length ? 1 : 0, ...next);
    this.setText(names.join("\n"));
  }
  setLangs(langs: TrialLangs) {
    if (this.#typed === null) this.#typed = this.text;
    this.#langs = langs;
  }
  setKind(raw: string, kind: MediaKind | null) {
    const { [raw]: _old, ...rest } = this.#kinds;
    this.#kinds = kind ? { ...rest, [raw]: kind } : rest;
  }
  /** Oublie les noms essayés : retour au fichier sélectionné, sinon à l'exemple. */
  reset() {
    this.#typed = null;
    this.#langs = "auto";
    this.#kinds = {};
    this.selected = 0;
  }
  takeQueue() {
    const names = encoder.files.map((f) => f.filename);
    if (names.length === 0) return;
    this.selected = 0;
    this.setText(names.join("\n"), "auto");
  }

  /** À appeler depuis un `$effect` : lit les noms pas encore nettoyés, après une courte pause de frappe. */
  watch(): (() => void) | void {
    const wanted = this.names;
    if (wanted.every((n) => this.#cleaned[n])) { this.loading = false; this.error = ""; return; }
    this.loading = true;
    const timer = setTimeout(() => void this.#clean(), DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }

  /** Relit tous les noms (les mots exclus ont changé). */
  refresh(): Promise<void> {
    this.#stale = true;
    return this.#clean();
  }

  async #clean() {
    const seq = ++this.#seq;
    const replace = this.#stale;   // une lecture interrompue par une autre laisse la suivante tout relire
    const names = replace ? this.names : this.names.filter((n) => !this.#cleaned[n]);
    try {
      const read = await Promise.all(names.map(async (raw) =>
        [raw, await invoke<CleanedName>("clean_filename", { raw, audioLangs: [], subLangs: [] })] as const));
      if (seq !== this.#seq) return;
      this.#cleaned = { ...(replace ? {} : this.#cleaned), ...Object.fromEntries(read) };
      this.#stale = false;
      this.error = "";
    } catch (e) {
      if (seq === this.#seq) this.error = String(e);
    } finally {
      if (seq === this.#seq) this.loading = false;
    }
  }

  /**
   * Ajoute un mot aux mots exclus (`anywhere` : tag retiré partout ; sinon groupe retiré en fin de nom), puis relit les
   * noms essayés et ceux de la file. Annulable. Renvoie le message d'erreur à afficher, ou "".
   */
  async exclude(word: string, anywhere: boolean): Promise<string> {
    if (this.busy) return "";
    this.busy = true;
    try {
      let undo: () => Promise<unknown>;
      const key = word.toLowerCase();
      // Un tag intégré que l'utilisateur avait choisi de garder : il suffit de le réactiver.
      const kept = anywhere && (await invoke<{ disabled: string[] }>("get_tech_tags")).disabled.some((t) => t.toLowerCase() === key);
      if (kept) {
        await invoke("set_tech_tag_enabled", { name: word, enabled: true });
        undo = () => invoke("set_tech_tag_enabled", { name: word, enabled: false });
      } else {
        await invoke(anywhere ? "add_custom_tech_tag" : "add_custom_group", { name: word });
        undo = () => invoke(anywhere ? "remove_custom_tech_tag" : "remove_custom_group", { name: word });
      }
      this.excluded = [...this.excluded, key];
      await this.#reapply();
      showUndo(anywhere ? `« ${word} » est maintenant exclu` : `« ${word} » sera retiré en fin de nom`, () => {
        void undo().then(() => {
          this.excluded = this.excluded.filter((w) => w !== key);
          return this.#reapply();
        }).catch((e) => appLogFail(e, "Annulation impossible"));
      });
      return "";
    } catch (e) {
      return String(e);
    } finally {
      this.busy = false;
    }
  }

  async #reapply() {
    await Promise.all([this.refresh(), encoder.recomputeNames(encoder.files.map((f) => f.path))]);
  }
}

export const nameTrial = new NameTrial();
