<!-- BotChannelsStep.svelte — étape 2 : salon de commandes et salon des messages, collés sous forme de lien ou d'identifiant. -->
<script lang="ts">
  import { Field } from "#components/base";
  import BotField from "./BotField.svelte";
  import type { BotConfigForm } from "./botConfigForm.svelte";
  import type { BotDiagnostic } from "./botDiagnosticStore.svelte";
  import { channelIdFrom, isSnowflake } from "./botSteps";

  let { form, diag, envToken, envCmd, envLog }: {
    form: BotConfigForm; diag: BotDiagnostic; envToken: boolean; envCmd: boolean; envLog: boolean;
  } = $props();

  const hasToken = $derived(!!form.token.trim() || envToken);
  /** Un test réussi peut révéler un salon jusque-là introuvable : on redemande son nom. */
  const test = async (run: () => Promise<boolean>) => { if (await run()) await form.refreshChannels(); };
  const aside = (id: string) => { const n = form.channelName(id); return n ? `#${n}` : null; };
  const warn = (id: string) => !id.trim() ? null
    : !isSnowflake(id) ? "Ce n'est pas un salon. Copiez son lien depuis Discord."
    : form.channelName(id) === null ? "Salon introuvable, ou le bot n'y a pas accès." : null;
  const fromEnv = (variable: string) => `Champ vide : le salon vient de la variable ${variable}.`;
</script>

<div class="bc">
  <BotField id="bot-cmd-channel" label="Salon de commandes" aside={aside(form.cmd)} warn={warn(form.cmd)}
    hint={envCmd ? fromEnv("RENCODEX_DISCORD_CMD_CHANNEL") : "Où vous tapez /status, /pause…"} testKey="cmd" {diag} stacked
    canTest={hasToken && !!form.cmd.trim()} ontest={() => void test(diag.cmdChannel)}>
    <Field id="bot-cmd-channel" mono bind:value={() => form.cmd, (v) => { form.cmd = channelIdFrom(String(v)); diag.forget("cmd", "panel"); }}
      placeholder="Lien ou identifiant du salon" autocomplete="off" />
  </BotField>

  <BotField id="bot-log-channel" label="Salon des messages" aside={aside(form.logCh)} warn={warn(form.logCh)}
    hint={envLog ? fromEnv("RENCODEX_DISCORD_LOG_CHANNEL") : "Où le bot annonce le début, la fin et les erreurs. Peut être le même."} testKey="log" {diag} stacked
    canTest={hasToken && !!form.logCh.trim()} ontest={() => void test(diag.logChannel)}>
    <Field id="bot-log-channel" mono bind:value={() => form.logCh, (v) => { form.logCh = channelIdFrom(String(v)); diag.forget("log"); }}
      placeholder="Lien ou identifiant du salon" autocomplete="off" />
  </BotField>
</div>

<p class="bc-help">Clic droit sur le salon dans Discord, puis « Copier le lien ». Tester y envoie un vrai message.</p>

<style>
  .bc { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--sp-5) var(--sp-7); }
  @container win (max-width: 680px) {
    .bc { grid-template-columns: minmax(0, 1fr); }
  }
  .bc-help { margin: 0; font-size: var(--fs-xs); line-height: 1.42; color: var(--color-subtext); }
</style>
