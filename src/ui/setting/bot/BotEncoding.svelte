<!-- BotEncoding.svelte — onglet « Encodage » : à gauche les cinq messages, leur salon et les mentions ; à droite le contenu du
     message choisi. Les commandes à taper s'ouvrent dans une fenêtre. -->
<script lang="ts">
  import { untrack } from "svelte";
  import { invoke } from "@tauri-apps/api/core";
  import { Button, Modal, Switch } from "#components/base";
  import { DISCORD_NOTIF_IDS, DISCORD_NOTIF_LABELS, discordNotifKey, type DiscordNotifId } from "#lib/stores/app/discordMenuModel";
  import { settingsConfig as cfg, type SavedConfig } from "#lib/stores/app/settingsConfig.svelte";
  import { windows } from "#lib/stores/app/windows.svelte";
  import NotifRow from "../NotifRow.svelte";
  import ServiceGrid from "#components/setting/service/ServiceGrid.svelte";
  import ServicePanel from "#components/setting/service/ServicePanel.svelte";
  import BotChannels from "./BotChannels.svelte";
  import BotCommandsRef from "./BotCommandsRef.svelte";
  import type { BotConfigForm } from "./botConfigForm.svelte";
  import type { BotDiagnostic } from "./botDiagnosticStore.svelte";

  let { form: bot, diag, envToken, envLog }: {
    form: BotConfigForm; diag: BotDiagnostic; envToken: boolean; envLog: boolean;
  } = $props();

  const form = $derived(cfg.form);
  const WHEN: Record<DiscordNotifId, string> = {
    start: "Au lancement", file_done: "Après chaque fichier", progress: "", summary: "Le bilan complet", error: "Quand un fichier échoue",
  };
  type NotifKey = "discord_notify_start" | "discord_notify_file_done" | "discord_notify_progress" | "discord_notify_summary" | "discord_notify_error";
  const keyOf = (id: DiscordNotifId) => discordNotifKey(id) as NotifKey & keyof SavedConfig;

  let commands = $state(false);
  let picked = $state<DiscordNotifId>("file_done");
  // Message choisi dans la palette ou la recherche : son contenu s'affiche.
  $effect(() => {
    const anchor = windows.pendingAnchor?.id === "settings-discord" ? windows.pendingAnchor.anchor : undefined;
    const id = DISCORD_NOTIF_IDS.find((n) => DISCORD_NOTIF_LABELS[n] === anchor);
    if (id) untrack(() => { picked = id; });
  });

  // L'envoi d'un exemple exige un token ET un salon des messages (saisis, ou fournis par l'environnement).
  const canTest = $derived((!!bot.token.trim() || envToken) && (!!bot.logCh.trim() || envLog));
  const activeCount = $derived(DISCORD_NOTIF_IDS.filter((id) => form[keyOf(id)]).length);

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

<ServiceGrid cols="pair">
  <ServicePanel title="Messages" note="Choisissez un message pour régler son contenu">
    {#snippet actions()}
      <Switch checked={!form.discord_encoding_off} onchange={(on) => { form.discord_encoding_off = !on; }} label="Encodage sur Discord" />
    {/snippet}
    <div class="en-list" role="group" aria-label="Messages du bot">
      {#each DISCORD_NOTIF_IDS as id (id)}
        {@const label = DISCORD_NOTIF_LABELS[id]}
        <div class={["en-row", picked === id && "en-row--on", form.discord_encoding_off && "en-row--off"]}>
          <Button variant="ghost" class="en-pick" onclick={() => (picked = id)} aria-pressed={picked === id}>
            <span>{label}<small>{id === "progress" ? `Toutes les ${form.discord_progress_interval} s` : WHEN[id]}</small></span>
          </Button>
          <Switch checked={form[keyOf(id)]} disabled={form.discord_encoding_off} onchange={(on) => { form[keyOf(id)] = on; }} {label} />
        </div>
      {/each}
    </div>
    <div class="en-all">
      <Button variant="ghost" onclick={() => void cfg.testDiscord({ token: bot.token, logChannel: bot.logCh })} busy={cfg.testing}
        disabled={cfg.testing || !canTest || activeCount === 0}
        title={activeCount === 0 ? "Activez au moins un message" : canTest ? "Envoie un exemple de chaque message activé" : "Il faut un token et un salon des messages"}>Tout essayer</Button>
      <small class={[cfg.testMessage && (cfg.testFailed ? "ko" : "ok")]} role="status">{cfg.testMessage || (form.discord_encoding_off ? "Encodage désactivé : ni message, ni commande" : "")}</small>
    </div>
    <BotChannels form={bot} {diag} {envToken} {envLog} />
  </ServicePanel>

  {#key picked}
    <NotifRow
      notifType={picked}
      label={DISCORD_NOTIF_LABELS[picked]}
      catalog={cfg.catalog}
      discordFields={form.discord_fields}
      note={form.discord_custom_notes[picked] ?? ""}
      onNoteChange={(v) => { form.discord_custom_notes = { ...form.discord_custom_notes, [picked]: v }; }}
      interval={picked === "progress" ? form.discord_progress_interval : undefined}
      onIntervalChange={(v) => { form.discord_progress_interval = v; }}
      onToggleField={cfg.toggleField}
      onToggleAllFields={cfg.toggleAllFields}
      {canTest}
      onTest={sendExample}
      off={form.discord_encoding_off || !form[keyOf(picked)]}
      oncommands={() => (commands = true)}
    />
  {/key}

</ServiceGrid>

{#if commands}
  <Modal title="Commandes à taper dans Discord" size="lg" onclose={() => (commands = false)}>
    <div class="en-cmds"><BotCommandsRef /></div>
  </Modal>
{/if}

<style>
  .en-cmds { display: grid; gap: var(--sp-6); padding: var(--sp-6); }
  .en-list { flex: 1 0 auto; display: flex; flex-direction: column; margin: 0 calc(-1 * var(--sp-5)); }
  .en-row {
    flex: 1 0 auto; display: flex; align-items: stretch; min-height: calc(var(--ctl-h-lg) + var(--sp-2)); max-height: calc(var(--ctl-h-lg) * 3);
    padding-right: var(--sp-5); border-top: 1px solid var(--color-border);
  }
  .en-row > :global(.toggle) { align-self: center; }
  .en-row:hover { background: var(--row-hover); }
  .en-row--on, .en-row--on:hover { background: var(--row-selected); border-radius: var(--r-ctl); }
  .en-row--on, .en-row--on + .en-row { border-top-color: transparent; }
  .en-row :global(.btn.en-pick), .en-row :global(.btn.en-pick:hover) {
    flex: 1 1 0; min-width: 0; height: auto; justify-content: flex-start; padding: var(--sp-3) var(--sp-5); border: 0; background: transparent;
    font-size: var(--fs-body-lg); font-weight: 400; line-height: 1.42; text-align: left; white-space: normal; color: var(--color-text);
  }
  .en-row :global(.btn.en-pick:focus-visible) { outline-offset: -2px; }
  .en-row--off :global(.btn.en-pick) { color: var(--color-subtext); }
  small { font-size: var(--fs-xs); line-height: 1.42; color: var(--color-subtext); }
  .en-row small { display: block; }
  .en-all { display: flex; align-items: center; gap: var(--sp-4); margin: var(--sp-4) 0 var(--sp-4) calc(-1 * var(--sp-5)); }
  .en-all small { flex: 1 1 0; min-width: 0; overflow-wrap: anywhere; }
  .en-all small.ok { color: var(--color-success); }
  .en-all small.ko { color: var(--color-danger); }
</style>
