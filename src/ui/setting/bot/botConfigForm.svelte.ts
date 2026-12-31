// botConfigForm.svelte.ts — champs éditables de la configuration du bot (token, salons,
// liste d'accès) et leur synchronisation avec les props de Settings.

import { untrack } from "svelte";
import { invoke } from "@tauri-apps/api/core";
import { sameIds, parseUserId } from "./botModel";
import type { BotLog } from "./botLogStore.svelte";

export interface BotConfigProps {
  discordEnabled: boolean;
  discordBotToken: string;
  discordCmdChannelId: string;
  discordLogChannelId: string;
  discordBotStopped: boolean;
  allowedUserIds: string[];
  restrictAccess: boolean;
}

/** Charge la config, applique `patch`, la réécrit (le reste de la config est conservé). */
export async function patchConfig(patch: Record<string, unknown>): Promise<void> {
  const current = await invoke<Record<string, unknown>>("load_config");
  await invoke("save_config", { config: { ...current, ...patch } });
}

/** À appeler pendant l'initialisation du composant (utilise `$effect`). */
export function createBotConfigForm(
  props: () => BotConfigProps,
  log: BotLog,
  /** État « arrêté manuellement » courant (persisté avec la config). */
  botStopped: () => boolean,
  onSaved: (token: string, cmd: string, logCh: string, ids: string[], restrict: boolean) => void,
) {
  let token    = $state("");
  let cmd      = $state("");
  let logCh    = $state("");
  let ids      = $state<string[]>([]);
  let restrict = $state(false);
  let saving   = $state(false);
  let saveError = $state<string | null>(null);

  // ── Accès (liste blanche) ─────────────────────────────────────────────────
  let newId       = $state("");
  let accessError = $state<string | null>(null);
  /** « Seulement certaines personnes » choisi alors que la liste est vide : la restriction s'activera au premier ajout. */
  let limitWanted = $state(false);
  /** Pseudos résolus via l'API Discord, indexés par ID (chaîne). */
  let userNames   = $state<Record<string, string>>({});

  async function resolveNames(wanted: string[]) {
    const missing = wanted.filter((id) => !(id in userNames));
    if (missing.length === 0) return;
    try {
      const found = await invoke<Record<string, string>>("get_discord_user_names", { ids: missing });
      userNames = { ...userNames, ...found };
    } catch {
      /* token absent ou API injoignable : on garde l'affichage par ID seul */
    }
  }

  $effect(() => {
    const current = [...ids];
    untrack(() => { if (current.length > 0) void resolveNames(current); });
  });

  // ── Noms des salons (affichage seulement) ─────────────────────────────────
  /** Nom du salon par ID ; `null` = Discord a répondu sans ce salon (introuvable ou invisible pour le bot). */
  let channelNames = $state<Record<string, string | null>>({});
  const SNOWFLAKE = /^\d{17,20}$/;

  async function resolveChannels(wanted: string[]) {
    const missing = [...new Set(wanted)].filter((id) => SNOWFLAKE.test(id) && !(id in channelNames));
    if (missing.length === 0) return;
    try {
      const found = await invoke<Record<string, string>>("get_discord_channel_names", { ids: missing });
      const next = { ...channelNames };
      for (const id of missing) next[id] = found[id] ?? null;
      channelNames = next;
    } catch {
      /* token absent ou API injoignable : on n'affiche rien plutôt qu'un faux « introuvable » */
    }
  }

  /** Redemande les noms encore inconnus ou introuvables (token enregistré, bot invité, droits corrigés entre-temps). */
  async function refreshChannels() {
    channelNames = Object.fromEntries(Object.entries(channelNames).filter(([, name]) => name !== null));
    await resolveChannels([cmd.trim(), logCh.trim()]);
  }

  // Attend une courte pause de frappe avant d'interroger Discord.
  $effect(() => {
    const wanted = [cmd.trim(), logCh.trim()];
    const t = setTimeout(() => untrack(() => void resolveChannels(wanted)), 400);
    return () => clearTimeout(t);
  });

  function addId() {
    const id = parseUserId(newId);
    if (!id) {
      accessError = "ID invalide : 17 à 20 chiffres attendus (ex : 123456789012345678).";
      return;
    }
    if (ids.includes(id)) {
      accessError = "Cet ID est déjà dans la liste.";
      return;
    }
    ids = [...ids, id];
    if (limitWanted) { restrict = true; limitWanted = false; }
    newId = "";
    accessError = null;
  }

  // ── Édition d'un ID existant ───────────────────────────────────────────────
  /** ID en cours de modification (`null` = aucune édition). */
  let editingId = $state<string | null>(null);
  let editValue = $state("");

  function startEdit(id: string) {
    editingId = id;
    editValue = id;
    accessError = null;
  }

  function cancelEdit() {
    editingId = null;
    editValue = "";
    accessError = null;
  }

  /** Remplace l'ID édité à sa place (l'ordre de la liste est conservé). */
  function commitEdit() {
    if (editingId === null) return;
    const id = parseUserId(editValue);
    if (!id) {
      accessError = "ID invalide : 17 à 20 chiffres attendus (ex : 123456789012345678).";
      return;
    }
    if (id !== editingId && ids.includes(id)) {
      accessError = "Cet ID est déjà dans la liste.";
      return;
    }
    if (id !== editingId) {
      ids = ids.map((x) => (x === editingId ? id : x));
    }
    cancelEdit();
  }

  // ── Synchronisation props → champs locaux ──────────────────────────────────
  // Les props arrivent APRÈS le montage : Settings charge la config en async
  // (loadSettings) alors que cet onglet est déjà affiché. Copier les props une
  // seule fois au montage laissait tous les champs vides à chaque lancement (et un
  // « Sauvegarder » aurait écrasé la vraie config).
  // Règle : un champ est mis à jour seulement s'il n'a pas été modifié par
  // l'utilisateur (= il est encore égal à la dernière valeur reçue).
  let synced = { token: "", cmd: "", log: "", ids: [] as string[], restrict: false };

  $effect(() => {
    const p = props();
    const t = p.discordBotToken;
    const c = p.discordCmdChannelId;
    const l = p.discordLogChannelId;
    const newIds = [...p.allowedUserIds];
    const r = p.restrictAccess && newIds.length > 0;
    untrack(() => {
      if (token === synced.token)            token = t;
      if (cmd === synced.cmd)                cmd = c;
      if (logCh === synced.log)              logCh = l;
      if (sameIds(ids, synced.ids))          ids = newIds;
      if (restrict === synced.restrict)      restrict = r;
      synced = { token: t, cmd: c, log: l, ids: newIds, restrict: r };
    });
  });

  const tokenDirty = $derived(token !== props().discordBotToken);
  const credsDirty = $derived(
    tokenDirty ||
    cmd   !== props().discordCmdChannelId ||
    logCh !== props().discordLogChannelId,
  );
  const accessDirty = $derived.by(() => {
    const p = props();
    return (
      restrict !== (p.restrictAccess && p.allowedUserIds.length > 0) ||
      ids.length !== p.allowedUserIds.length ||
      ids.some((id, i) => id !== p.allowedUserIds[i])
    );
  });

  function removeId(id: string) {
    if (editingId === id) cancelEdit();
    ids = ids.filter((x) => x !== id);
    // Garde-fou : liste vide ⇒ restriction désactivée (sinon bot inutilisable).
    if (ids.length === 0 && restrict) { restrict = false; limitWanted = true; }
  }

  /** Accès limité à la liste (`true`) ou ouvert à tout le salon. Liste vide : effectif au premier ajout. */
  function setLimited(limited: boolean) {
    restrict = limited && ids.length > 0;
    limitWanted = limited && ids.length === 0;
  }

  /** Abandonne les modifications : tout revient à la configuration enregistrée. */
  function reset() {
    const p = props();
    token = p.discordBotToken;
    cmd = p.discordCmdChannelId;
    logCh = p.discordLogChannelId;
    ids = [...p.allowedUserIds];
    restrict = p.restrictAccess && p.allowedUserIds.length > 0;
    limitWanted = false;
    newId = "";
    saveError = null;
    cancelEdit();
  }

  /** Renvoie true si la configuration a bien été écrite. */
  async function save(): Promise<boolean> {
    if (saving) return false;
    saving = true;
    saveError = null;
    try {
      // Garde-fou : liste vide ⇒ restriction désactivée.
      const r = restrict && ids.length > 0;
      await patchConfig({
        discord_bot_token: token,
        discord_cmd_channel_id: cmd,
        discord_log_channel_id: logCh,
        discord_enabled: props().discordEnabled,
        discord_bot_stopped: botStopped(),
        allowed_user_ids: ids,
        restrict_access: r,
      });
      restrict = r;
      onSaved(token, cmd, logCh, [...ids], r);
      log.add("Configuration sauvegardée.", "success");
      void refreshChannels();
      return true;
    } catch (e) {
      saveError = String(e);
      log.add(`Erreur sauvegarde : ${e}`, "error");
      return false;
    } finally {
      saving = false;
    }
  }

  return {
    get token()    { return token; },    set token(v: string)    { token = v; },
    get cmd()      { return cmd; },      set cmd(v: string)      { cmd = v; },
    get logCh()    { return logCh; },    set logCh(v: string)    { logCh = v; },
    get ids()      { return ids; },      set ids(v: string[])    { ids = v; },
    get restrict() { return restrict; },
    /** Choix affiché : accès limité, même si la liste est encore vide. */
    get limited()  { return restrict || limitWanted; },
    setLimited,
    get saveError() { return saveError; },
    get saving()   { return saving; },
    get newId()    { return newId; },    set newId(v: string)    { newId = v; },
    get accessError() { return accessError; },
    clearAccessError() { accessError = null; },
    get userNames() { return userNames; },
    /** Nom du salon (`undefined` = pas encore connu, `null` = introuvable). */
    channelName: (id: string): string | null | undefined => channelNames[id.trim()],
    get editingId() { return editingId; },
    get editValue() { return editValue; },    set editValue(v: string) { editValue = v; },
    startEdit,
    cancelEdit,
    commitEdit,
    get tokenDirty()  { return tokenDirty; },
    get credsDirty()  { return credsDirty; },
    get accessDirty() { return accessDirty; },
    get dirty()    { return credsDirty || accessDirty; },
    /** Cherche le nom d'autres salons (calendrier, historique). */
    lookupChannels: resolveChannels,
    refreshChannels,
    reset,
    addId,
    removeId,
    save,
  };
}

export type BotConfigForm = ReturnType<typeof createBotConfigForm>;
