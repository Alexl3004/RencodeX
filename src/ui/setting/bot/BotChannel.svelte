<!-- BotChannel.svelte — un salon du bot, collé sous forme de lien ou d'identifiant, avec son test : celui des messages
     (onglet Encodage) ou celui des commandes (onglet Connexion et accès). -->
<script lang="ts">
  import { Field } from "#components/base";
  import BotField from "./BotField.svelte";
  import type { BotConfigForm } from "./botConfigForm.svelte";
  import type { BotDiagnostic } from "./botDiagnosticStore.svelte";
  import { channelIdFrom, isSnowflake } from "./botHelpers";

  let { kind, form, diag, envToken, env }: {
    kind: "log" | "cmd"; form: BotConfigForm; diag: BotDiagnostic; envToken: boolean;
    /** Le salon vient d'une variable d'environnement. */
    env: boolean;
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

{#if kind === "log"}
<BotField id="bot-log-channel" label="Salon des messages" aside={aside(form.logCh)} warn={warn(form.logCh)}
  hint={env ? fromEnv("RENCODEX_DISCORD_LOG_CHANNEL") : "Début, fin et erreurs. Tester y envoie un vrai message."} testKey="log" {diag}
  canTest={hasToken && !!form.logCh.trim()} ontest={() => void test(diag.logChannel)}>
  <Field id="bot-log-channel" mono bind:value={() => form.logCh, (v) => { form.logCh = channelIdFrom(String(v)); diag.forget("log"); }}
    placeholder="Lien ou identifiant du salon" autocomplete="off" />
</BotField>
{:else}
<BotField id="bot-cmd-channel" label="Salon des commandes" aside={aside(form.cmd)} warn={warn(form.cmd)}
  hint={env ? fromEnv("RENCODEX_DISCORD_CMD_CHANNEL") : "Où vous tapez /status, /pause… Peut être celui des messages."} testKey="cmd" {diag}
  canTest={hasToken && !!form.cmd.trim()} ontest={() => void test(diag.cmdChannel)}>
  <Field id="bot-cmd-channel" mono bind:value={() => form.cmd, (v) => { form.cmd = channelIdFrom(String(v)); diag.forget("cmd", "panel"); }}
    placeholder="Lien ou identifiant du salon" autocomplete="off" />
</BotField>
{/if}
