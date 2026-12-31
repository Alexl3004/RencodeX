<!-- BotChannels.svelte — salon des messages, salon des commandes (collés sous forme de lien ou d'identifiant) et mentions. -->
<script lang="ts">
  import { Field } from "#components/base";
  import { settingsConfig as cfg } from "#lib/stores/app/settingsConfig.svelte";
  import BotField from "./BotField.svelte";
  import type { BotConfigForm } from "./botConfigForm.svelte";
  import type { BotDiagnostic } from "./botDiagnosticStore.svelte";
  import { channelIdFrom, isSnowflake } from "./botHelpers";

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

  const c = $derived(cfg.form);
  const mentions = $derived(c.discord_mention_on_error || c.discord_mention_on_summary);
  const hasTarget = $derived(!!c.discord_mention_user_id.trim() || !!c.discord_mention_role_id.trim());
  /** Un ID Discord (snowflake) ne contient que des chiffres : on retire tout le reste à la saisie. */
  const digitsOnly = (v: unknown): string => String(v).replace(/\D/g, "").slice(0, 20);
</script>

<BotField id="bot-log-channel" label="Salon des messages" aside={aside(form.logCh)} warn={warn(form.logCh)}
  hint={envLog ? fromEnv("RENCODEX_DISCORD_LOG_CHANNEL") : "Début, fin et erreurs. Tester y envoie un vrai message."} testKey="log" {diag}
  canTest={hasToken && !!form.logCh.trim()} ontest={() => void test(diag.logChannel)}>
  <Field id="bot-log-channel" mono bind:value={() => form.logCh, (v) => { form.logCh = channelIdFrom(String(v)); diag.forget("log"); }}
    placeholder="Lien ou identifiant du salon" autocomplete="off" />
</BotField>

<BotField id="bot-cmd-channel" label="Salon des commandes" aside={aside(form.cmd)} warn={warn(form.cmd)}
  hint={envCmd ? fromEnv("RENCODEX_DISCORD_CMD_CHANNEL") : "Où vous tapez /status, /pause… Peut être le même."} testKey="cmd" {diag}
  canTest={hasToken && !!form.cmd.trim()} ontest={() => void test(diag.cmdChannel)}>
  <Field id="bot-cmd-channel" mono bind:value={() => form.cmd, (v) => { form.cmd = channelIdFrom(String(v)); diag.forget("cmd", "panel"); }}
    placeholder="Lien ou identifiant du salon" autocomplete="off" />
</BotField>
<p class="bc-help">Pour copier un salon : clic droit dessus dans Discord, puis « Copier le lien ».</p>

<fieldset class="bc-ping">
  <legend>Vous mentionner</legend>
  <div class="bc-checks">
    <label><input type="checkbox" bind:checked={c.discord_mention_on_error} /> En cas d'erreur</label>
    <label><input type="checkbox" bind:checked={c.discord_mention_on_summary} /> À la fin du lot</label>
  </div>
  <div class="bc-ids">
    <Field mono inputmode="numeric" placeholder="Identifiant personne" aria-label="Identifiant de la personne à mentionner" autocomplete="off"
      bind:value={() => c.discord_mention_user_id, (v) => { c.discord_mention_user_id = digitsOnly(v); }} />
    <Field mono inputmode="numeric" placeholder="Identifiant rôle" aria-label="Identifiant du rôle à mentionner" autocomplete="off"
      bind:value={() => c.discord_mention_role_id, (v) => { c.discord_mention_role_id = digitsOnly(v); }} />
  </div>
  {#if mentions && !hasTarget}<small class="warn" role="alert">Indiquez une personne ou un rôle, sinon personne ne sera mentionné.</small>
  {:else}<small>Un rôle n'est prévenu que s'il est mentionnable, ou si le bot peut mentionner tous les rôles.</small>{/if}
</fieldset>

<style>
  .bc-help { margin: 0 0 var(--sp-5); font-size: var(--fs-xs); line-height: 1.42; color: var(--color-subtext); }
  .bc-ping { min-width: 0; margin: 0; padding: var(--sp-5) 0 0; border: 0; border-top: 1px solid var(--color-border); display: grid; gap: var(--sp-4); }
  .bc-ping legend { float: left; padding: 0; font-size: var(--fs-body-lg); line-height: 1.42; color: var(--color-text); }
  .bc-checks { display: flex; flex-wrap: wrap; gap: var(--sp-2) var(--sp-7); }
  .bc-checks label { display: inline-flex; align-items: center; gap: var(--sp-3); font-size: var(--fs-sm); color: var(--color-text); }
  .bc-ids { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--sp-4); }
  small { min-height: calc(var(--fs-xs) * 1.42 * 2); font-size: var(--fs-xs); line-height: 1.42; color: var(--color-subtext); }
  small.warn { color: var(--color-warning); }
</style>
