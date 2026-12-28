<!-- VerifyHeadline — bandeau fixe de Encodage › Vérification : ce qui se passera après chaque encodage, en deux phrases. -->
<script lang="ts">
  import { encoder } from "#lib/stores/encoder.svelte";
  import { DEFAULT_SOURCE_MOVE_DIR } from "#lib/stores/encoding/sourceAction";
  import { verifyHeadlineOf, verifyLevelOf } from "#lib/stores/encoding/verifyLevels";

  const text = $derived(verifyHeadlineOf({
    level: verifyLevelOf(encoder.verifyEnabled, encoder.verifyCheckOverrides),
    quality: encoder.qualityMetric,
    audioCheck: encoder.audioCheckEnabled,
    sizeGuard: encoder.sizeGuardMode,
    sourceAction: encoder.sourceAction,
    moveDir: encoder.sourceMoveDir.trim() || DEFAULT_SOURCE_MOVE_DIR,
  }));
</script>

<div class="vh-wrap">
  <dl class="vh" aria-live="polite">
    <dt>Après l'encodage</dt><dd class="vh-main">{text.after}</dd>
    <dt>En cas de problème</dt><dd>{text.problem}</dd>
  </dl>
</div>

<style>
  .vh-wrap { flex: none; padding: var(--sp-6) var(--sp-7) var(--sp-2); }
  .vh {
    display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: baseline; gap: var(--sp-1) var(--sp-5);
    margin: 0; padding: var(--sp-5) var(--sp-6);
    background: var(--color-layer-1); border: 1px solid var(--color-border); border-radius: var(--r-card);
  }
  .vh dt { font-size: var(--fs-xs); color: var(--color-subtext); white-space: nowrap; }
  .vh dd { margin: 0; min-width: 0; font-size: var(--fs-body); line-height: 1.45; color: var(--color-subtext); }
  .vh .vh-main { font-size: var(--fs-subtitle); font-weight: 600; line-height: 1.35; color: var(--color-text); overflow-wrap: anywhere; }
</style>
