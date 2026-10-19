<!--
  Badge OK / avertissement / échec d'un fichier encodé (table + résumé).
  Rien n'est rendu quand la vérification est désactivée (pas de rapport).
  Usage dans la table : <VerifyBadge report={file.result?.verify} compact />
-->
<script lang="ts">
  import { Badge } from "$components/base";
  import type { VerifyReport } from "$lib/stores/types";
  import { VERIFY_STATUS_ICON, VERIFY_STATUS_LABEL, verifyTooltip } from "$lib/stores/encoding/verify";

  interface Props {
    report?: VerifyReport | null;
    /** true = icône seule (ligne de table, sans mot « Rapport ») ; le libellé reste dans l'infobulle et aria-label. */
    compact?: boolean;
    /** Fourni = le badge devient un bouton qui ouvre le rapport détaillé. */
    onopen?: () => void;
  }
  let { report = null, compact = false, onopen }: Props = $props();
  const TONE: Record<string, "success" | "warn" | "danger"> = { ok: "success", warning: "warn", failed: "danger" };
  const tone = $derived<"success" | "warn" | "danger" | "muted">(report ? (TONE[report.status] ?? "muted") : "muted");
</script>

{#if report}
  {#if onopen}
    <button
      type="button"
      class="badge badge--{tone} vbadge--btn"
      title={`${verifyTooltip(report)}\n\nCliquer pour ouvrir le rapport détaillé`}
      aria-label={`Vérification : ${VERIFY_STATUS_LABEL[report.status]} — ouvrir le rapport`}
      onclick={(e) => { e.stopPropagation(); onopen(); }}
      ondblclick={(e) => e.stopPropagation()}
    >
      <span class="icon" aria-hidden="true">{VERIFY_STATUS_ICON[report.status]}</span>
      {#if !compact}<span>{VERIFY_STATUS_LABEL[report.status]}</span>{/if}
      <!-- Indice de découvrabilité : sans lui, ce n'est qu'une pastille ✓ rien n'indique qu'elle ouvre un rapport. -->
      {#if !compact}<span class="open-hint">Rapport</span>{/if}
    </button>
  {:else}
    <Badge
      {tone}
      title={verifyTooltip(report)}
      role="img"
      aria-label={`Vérification : ${VERIFY_STATUS_LABEL[report.status]}`}
    >
      <span class="icon" aria-hidden="true">{VERIFY_STATUS_ICON[report.status]}</span>
      {#if !compact}<span>{VERIFY_STATUS_LABEL[report.status]}</span>{/if}
    </Badge>
  {/if}
{/if}

<style>
  .vbadge--btn { cursor: pointer; transition: filter calc(0.1s * var(--motion-scale, 1)); }
  .vbadge--btn:hover { filter: brightness(1.25); }
  .vbadge--btn:focus-visible { outline: 2px solid var(--color-accent); outline-offset: 1px; }
  .icon { font-weight: 700; }
  .open-hint { font-weight: 500; text-decoration: underline; text-decoration-color: color-mix(in srgb, currentColor 40%, transparent); text-underline-offset: 2px; }
  .vbadge--btn:hover .open-hint { text-decoration-color: currentColor; }
</style>
