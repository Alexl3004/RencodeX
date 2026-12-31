<!-- BotHeader.svelte — tête de la page Bot Discord : le bot tourne-t-il, sinon pourquoi et que faire ; démarrer, arrêter, redémarrer. -->
<script lang="ts">
  import { Button } from "#components/base";
  import { statusColor, formatAgo } from "./botModel";
  import { explainBotError, kindLabel, type SentMessage } from "./botHistory";
  import type { BotConnection } from "./botConnection.svelte";

  let { conn, missing, last, calendarOn, onfixtoken }: {
    conn: BotConnection;
    /** Ce qui manque pour démarrer (« Il manque le token ») ; `null` = rien. */
    missing: string | null;
    /** Dernier message envoyé. */
    last: SentMessage | undefined;
    /** Le calendrier est publié en ligne : il continue bot arrêté. */
    calendarOn: boolean;
    onfixtoken: () => void;
  } = $props();

  const status = $derived(conn.status);
  const live = $derived(status === "connected" || status === "connecting");
  const name = $derived(conn.botName ?? "Le bot");
  const title = $derived(
    status === "connected" ? `${name} est en ligne`
    : status === "connecting" ? "Connexion à Discord…"
    : status === "error" ? "Le bot n'arrive pas à se connecter"
    : "Le bot est arrêté",
  );
  const activity = $derived(
    last ? `Dernière activité : ${kindLabel(last.kind).toLowerCase()}, ${formatAgo(last.at, conn.now)}`
    : conn.lastEvent ? `${conn.lastEvent.msg} ${formatAgo(conn.lastEvent.at, conn.now)}` : "",
  );
  const detail = $derived.by(() => {
    const n = conn.reconnectCount;
    if (status === "connected") {
      const since = conn.uptimeStr && conn.uptimeStr !== "—" ? `Depuis ${conn.uptimeStr}` : "À l'instant";
      return [n > 0 ? `${since}, ${n} reconnexion${n > 1 ? "s" : ""}` : since, activity].filter(Boolean).join(". ");
    }
    if (status !== "disconnected") return activity;
    if (missing) return `${missing} pour démarrer.`;
    return calendarOn ? "Le calendrier reste publié. Les commandes d'encodage ne répondent pas." : "Les commandes d'encodage ne répondent pas.";
  });
  const problem = $derived(conn.lastError ? explainBotError(conn.lastError) : null);
</script>

<div class="bh" style:--status-color={statusColor(status)}>
  <span class="bh-av" aria-hidden="true">{(conn.botName ?? "R").charAt(0).toUpperCase()}<span class="bh-dot"></span></span>
  <div class="bh-text" aria-live="polite">
    <h1>{title}</h1>
    <div class="bh-detail" title={detail}>{detail}</div>
  </div>
  {#if live}
    <Button variant="secondary" onclick={() => conn.restart()} busy={conn.restarting} disabled={!conn.hasToken}>Redémarrer</Button>
    <Button variant="danger" onclick={() => conn.stop()} busy={conn.stopping}>Arrêter</Button>
  {:else}
    <Button variant="primary" onclick={() => conn.start()} busy={conn.starting} disabled={!conn.canStart} title={missing ?? undefined}>Démarrer</Button>
  {/if}
</div>
{#if problem}
  <div class="bh-err" role="alert">
    <span class="bh-why"><strong>{problem.title}</strong> {problem.advice}</span>
    {#if problem.token}<Button variant="secondary" size="sm" onclick={onfixtoken}>Changer le token</Button>{/if}
    <Button variant="ghost" size="sm" onclick={() => conn.copyError()}>Copier l'erreur</Button>
  </div>
{/if}

<style>
  .bh { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-4) var(--sp-5); padding: var(--sp-6) var(--sp-7) var(--sp-5); background: var(--color-layer-1); }
  /* Sans fond : le rouge d'alerte reste lisible (≥ 4,5:1) dans tous les thèmes clairs. */
  .bh :global(.btn.btn-danger:not(:hover, :active)) { background-color: transparent; border-color: var(--color-border2); }
  .bh-av {
    position: relative; flex: none; display: grid; place-items: center; width: var(--ctl-h-lg); height: var(--ctl-h-lg);
    border: 1px solid var(--color-border2); border-radius: var(--radius-full); background: var(--color-layer-3);
    font-size: var(--fs-subtitle); font-weight: 600; color: var(--color-text);
  }
  .bh-dot {
    position: absolute; right: -2px; bottom: -2px; box-sizing: border-box; width: 14px; height: 14px;
    border: 3px solid var(--color-layer-1); border-radius: var(--radius-full); background: var(--status-color);
  }
  .bh-text { flex: 1 1 0; min-width: calc(var(--ctl-h-lg) * 4); }
  h1 { margin: 0; font-family: var(--font-display); font-size: var(--fs-display); font-weight: 600; line-height: 1.25; color: var(--color-text); }
  .bh-detail { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-height: calc(var(--fs-xs) * 1.42); font-size: var(--fs-xs); line-height: 1.42; font-variant-numeric: tabular-nums; color: var(--color-subtext); }
  .bh-err { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-2) var(--sp-4); padding: 0 var(--sp-7) var(--sp-4); background: var(--color-layer-1); font-size: var(--fs-sm); color: var(--color-text); }
  .bh-why { flex: 1 1 calc(var(--ctl-h-lg) * 6); min-width: 0; overflow-wrap: anywhere; }
  .bh-why strong { font-weight: 600; color: var(--color-danger); }
</style>
