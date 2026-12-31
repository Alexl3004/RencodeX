<!-- BotStatusCard.svelte — bande d'état en tête de la page Bot Discord : le bot tourne-t-il, sinon pourquoi ; démarrer, arrêter, redémarrer. -->
<script lang="ts">
  import { Button } from "#components/base";
  import { statusColor, formatAgo } from "./botModel";
  import type { BotConnection } from "./botConnection.svelte";

  let { conn, missing }: {
    conn: BotConnection;
    /** Ce qui manque pour démarrer (« Il manque le token ») ; `null` = rien. */
    missing: string | null;
  } = $props();

  const status = $derived(conn.status);
  const live = $derived(status === "connected" || status === "connecting");
  const title = $derived(
    status === "connected" ? `${conn.botName ?? "Le bot"} est connecté`
    : status === "connecting" ? "Connexion à Discord…"
    : status === "error" ? "Le bot n'arrive pas à se connecter"
    : "Le bot est arrêté",
  );
  const ago = $derived(conn.lastEvent ? `${conn.lastEvent.msg} ${formatAgo(conn.lastEvent.at, conn.now)}` : "");
  const detail = $derived.by(() => {
    const n = conn.reconnectCount;
    if (status === "connected") return `${conn.uptimeStr && conn.uptimeStr !== "—" ? `Depuis ${conn.uptimeStr}` : "À l'instant"}${n > 0 ? `, ${n} reconnexion${n > 1 ? "s" : ""}` : ""}`;
    if (status === "connecting") return ago;
    return missing ?? (ago || "Prêt à démarrer");
  });
</script>

<div class="st" style:--status-color={statusColor(status)}>
  <span class="st-dot" aria-hidden="true"></span>
  <div class="st-body" aria-live="polite">
    <div class="st-title">{title}</div>
    {#if conn.lastError}
      <div class="st-err"><span title={conn.lastError}>{conn.lastError}</span>
        <Button variant="ghost" size="sm" onclick={() => conn.copyError()}>Copier l'erreur</Button></div>
    {:else if detail}
      <div class="st-detail" title={conn.lastEvent ? new Date(conn.lastEvent.at).toLocaleString("fr-FR") : undefined}>{detail}</div>
    {/if}
  </div>
  {#if live}
    <Button variant="secondary" onclick={() => conn.restart()} busy={conn.restarting} disabled={!conn.hasToken}>Redémarrer</Button>
    <Button variant="danger" onclick={() => conn.stop()} busy={conn.stopping}>Arrêter</Button>
  {:else}
    <Button variant="primary" onclick={() => conn.start()} busy={conn.starting} disabled={!conn.canStart} title={missing ?? undefined}>Démarrer</Button>
  {/if}
</div>

<style>
  .st {
    display: flex; align-items: center; gap: var(--sp-5); padding: var(--sp-4) var(--sp-7);
    background: var(--bar-bg); border-bottom: 1px solid var(--color-border);
  }
  /* Sans fond : le rouge d'alerte reste lisible (≥ 4,5:1) sur la bande, dans tous les thèmes clairs. */
  .st :global(.btn.btn-danger:not(:hover, :active)) { background-color: transparent; border-color: var(--color-border2); }
  .st-dot { flex: none; width: var(--sp-4); height: var(--sp-4); border-radius: var(--radius-full); background: var(--status-color); }
  .st-body { flex: 1 1 0; min-width: 0; }
  .st-title { font-size: var(--fs-body-lg); font-weight: 600; line-height: 1.42; color: var(--color-text); }
  .st-detail { font-size: var(--fs-xs); line-height: 1.42; color: var(--color-subtext); font-variant-numeric: tabular-nums; }
  .st-detail, .st-err { min-height: var(--ctl-h-sm); }
  .st-err { display: flex; align-items: center; gap: var(--sp-4); min-width: 0; font-size: var(--fs-xs); color: var(--color-danger); }
  .st-err span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
</style>
