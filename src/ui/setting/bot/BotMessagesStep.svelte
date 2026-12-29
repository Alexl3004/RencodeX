<!-- BotMessagesStep.svelte — étape 4 : les cinq messages (interrupteur, contenu dépliable), les mentions, l'envoi d'exemples. -->
<script lang="ts">
  import { invoke } from "@tauri-apps/api/core";
  import { Button, Field, Switch } from "#components/base";
  import { DISCORD_NOTIF_IDS, DISCORD_NOTIF_LABELS, discordNotifKey, type DiscordNotifId } from "#lib/stores/app/discordMenuModel";
  import { settingsConfig as cfg, type SavedConfig } from "#lib/stores/app/settingsConfig.svelte";
  import NotifRow from "../NotifRow.svelte";
  import type { BotConfigForm } from "./botConfigForm.svelte";

  let { form: bot }: { form: BotConfigForm } = $props();

  const form = $derived(cfg.form);
  const WHEN: Record<DiscordNotifId, string> = {
    start: "Au lancement", file_done: "Après chaque fichier", progress: "", summary: "Le bilan complet", error: "Quand un fichier échoue",
  };
  type NotifKey = "discord_notify_start" | "discord_notify_file_done" | "discord_notify_progress" | "discord_notify_summary" | "discord_notify_error";
  const keyOf = (id: DiscordNotifId) => discordNotifKey(id) as NotifKey & keyof SavedConfig;

  let openRow = $state<DiscordNotifId | null>(null);

  // L'envoi d'un exemple exige un token ET un salon des messages (saisis, ou fournis par l'environnement).
  const canTest = $derived((!!bot.token.trim() || cfg.envSource.token) && (!!bot.logCh.trim() || cfg.envSource.log));
  const activeCount = $derived(DISCORD_NOTIF_IDS.filter((id) => form[keyOf(id)]).length);
  const mentions = $derived(form.discord_mention_on_error || form.discord_mention_on_summary);
  const hasTarget = $derived(!!form.discord_mention_user_id.trim() || !!form.discord_mention_role_id.trim());

  /** Un ID Discord (snowflake) ne contient que des chiffres : on retire tout le reste à la saisie. */
  const digitsOnly = (v: unknown): string => String(v).replace(/\D/g, "").slice(0, 20);

  /** Envoie dans le salon des messages un exemple du type demandé, avec les valeurs affichées (même non enregistrées). */
  async function sendExample(notifType: string): Promise<void> {
    await invoke("send_discord_test_notification", {
      botToken: bot.token,
      logChannelId: bot.logCh,
      notifType,
      fields: form.discord_fields[notifType] ?? (cfg.catalog[notifType] ?? []).filter((f) => f.default !== false).map((f) => f.id),
      note: form.discord_custom_notes[notifType] ?? "",
    });
  }
</script>

<ul class="bm-list" aria-label="Messages du bot">
  {#each DISCORD_NOTIF_IDS as id (id)}
    {@const label = DISCORD_NOTIF_LABELS[id]}
    {@const isOpen = openRow === id}
    <li>
      <div class="bm-row">
        <span class="bm-text">{label}<small>{id === "progress" ? `Un message toutes les ${form.discord_progress_interval} s` : WHEN[id]}</small></span>
        <Button variant="ghost" size="sm" class="bm-more" onclick={() => (openRow = isOpen ? null : id)} aria-expanded={isOpen}
          aria-label="{isOpen ? 'Fermer le contenu' : 'Contenu'} du message « {label} »">{isOpen ? "Fermer" : "Contenu…"}</Button>
        <Switch checked={form[keyOf(id)]} onchange={() => { form[keyOf(id)] = !form[keyOf(id)]; }} {label} />
      </div>
      {#if isOpen}
        <NotifRow
          notifType={id}
          {label}
          catalog={cfg.catalog}
          discordFields={form.discord_fields}
          note={form.discord_custom_notes[id] ?? ""}
          onNoteChange={(v) => { form.discord_custom_notes = { ...form.discord_custom_notes, [id]: v }; }}
          interval={id === "progress" ? form.discord_progress_interval : undefined}
          onIntervalChange={(v) => { form.discord_progress_interval = v; }}
          onToggleField={cfg.toggleField}
          onToggleAllFields={cfg.toggleAllFields}
          {canTest}
          onTest={sendExample}
        />
      {/if}
    </li>
  {/each}
</ul>

<fieldset class="bm-ping">
  <legend>Vous mentionner</legend>
  <div class="bm-main">
    <div class="bm-checks">
      <label><input type="checkbox" bind:checked={form.discord_mention_on_error} /> En cas d'erreur</label>
      <label><input type="checkbox" bind:checked={form.discord_mention_on_summary} /> À la fin du lot</label>
    </div>
    <div class="bm-ids">
      <Field mono inputmode="numeric" placeholder="Identifiant de la personne" aria-label="Identifiant de la personne à mentionner" autocomplete="off" disabled={!mentions}
        bind:value={() => form.discord_mention_user_id, (v) => { form.discord_mention_user_id = digitsOnly(v); }} />
      <Field mono inputmode="numeric" placeholder="Identifiant d'un rôle" aria-label="Identifiant du rôle à mentionner" autocomplete="off" disabled={!mentions}
        bind:value={() => form.discord_mention_role_id, (v) => { form.discord_mention_role_id = digitsOnly(v); }} />
    </div>
    {#if mentions && !hasTarget}<small class="warn" role="alert">Indiquez une personne ou un rôle, sinon personne ne sera mentionné.</small>
    {:else}<small>Un rôle n'est prévenu que s'il est mentionnable, ou si le bot peut mentionner tous les rôles.</small>{/if}
  </div>
</fieldset>

<div class="bm-test">
  <Button variant="secondary" onclick={() => void cfg.testDiscord({ token: bot.token, logChannel: bot.logCh })} busy={cfg.testing}
    disabled={cfg.testing || !canTest || activeCount === 0}
    title={activeCount === 0 ? "Activez au moins un message" : canTest ? undefined : "Il faut un token et un salon des messages"}>Envoyer un exemple de chaque message</Button>
  {#if cfg.testMessage}<small class={cfg.testFailed ? "ko" : "ok"} role="status">{cfg.testMessage}</small>{/if}
</div>

<style>
  small { font-size: var(--fs-xs); line-height: 1.42; color: var(--color-subtext); }
  small.warn { color: var(--color-warning); }
  .bm-list { list-style: none; margin: 0; padding: 0; border: 1px solid var(--color-border); border-radius: var(--r-ctl); }
  .bm-list li + li { border-top: 1px solid var(--color-border); }
  .bm-row { display: flex; align-items: center; gap: var(--sp-5); padding: var(--sp-3) var(--sp-5); }
  .bm-row :global(.btn) { font-weight: 400; }
  .bm-row :global(.btn.bm-more) { min-width: calc(var(--ctl-h-lg) * 2); }
  .bm-text { flex: 1 1 0; min-width: 0; font-size: var(--fs-sm); line-height: 1.42; color: var(--color-text); }
  .bm-text small { display: block; }
  .bm-ping { display: grid; grid-template-columns: minmax(0, 150px) minmax(0, 1fr); gap: var(--sp-2) var(--sp-6); min-width: 0; margin: 0; padding: 0; border: 0; }
  .bm-ping legend { float: left; padding: 0; font-size: var(--fs-sm); line-height: var(--ctl-h-md); color: var(--color-text); }
  .bm-main { min-width: 0; display: grid; gap: var(--sp-3); }
  .bm-checks { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-2) var(--sp-7); min-height: var(--ctl-h-md); }
  .bm-checks label { display: inline-flex; align-items: center; gap: var(--sp-3); font-size: var(--fs-sm); color: var(--color-text); }
  .bm-ids { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--sp-4); }
  .bm-test { min-height: calc(var(--fs-xs) * 1.42 * 2); display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-3) var(--sp-5); }
  .bm-test small { flex: 1 1 0; min-width: 0; overflow-wrap: anywhere; }
  .bm-test small.ok { color: var(--color-success); }
  .bm-test small.ko { color: var(--color-danger); }
  @container win (max-width: 680px) {
    .bm-ping, .bm-ids { grid-template-columns: minmax(0, 1fr); }
  }
</style>
