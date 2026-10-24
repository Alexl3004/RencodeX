<!--
  ConfigApplyDetails — détail du dernier « Appliquer » (lot C4c-3), dans un popover Menu du DS.
  Sections : Appliqués · Ignorés (avec raison) · En échec (avec message). Lecture seule.
-->
<script lang="ts">
  import { Menu } from "#components/base";
  import { SKIP_LABELS, type ApplyResult } from "#lib/inspector/configApply";

  interface Props {
    x: number;
    y: number;
    result: ApplyResult;
    onclose: () => void;
  }

  let { x, y, result, onclose }: Props = $props();
</script>

<Menu {x} {y} {onclose} label="Détail de l'application" width={340} initialFocus="menu">
  <div class="flex max-h-80 flex-col gap-3 overflow-y-auto p-3">
    {#if result.failed.length > 0}
      <section class="flex flex-col gap-1">
        <h4 class="text-subtext text-meta">En échec ({result.failed.length})</h4>
        {#each result.failed as e (e.file.path)}
          <div class="min-w-0 break-words text-body select-text" title={e.file.path}>
            {e.file.filename} <span class="text-subtext">— {e.error}</span>
          </div>
        {/each}
      </section>
    {/if}
    {#if result.skipped.length > 0}
      <section class="flex flex-col gap-1">
        <h4 class="text-subtext text-meta">Ignorés ({result.skipped.length})</h4>
        {#each result.skipped as e (e.file.path)}
          <div class="min-w-0 break-words text-body select-text" title={e.file.path}>
            {e.file.filename} <span class="text-subtext">— {SKIP_LABELS[e.reason]}</span>
          </div>
        {/each}
      </section>
    {/if}
    <section class="flex flex-col gap-1">
      <h4 class="text-subtext text-meta">Appliqués ({result.applied.length})</h4>
      {#each result.applied as f (f.path)}
        <div class="min-w-0 break-words text-body select-text" title={f.path}>{f.filename}</div>
      {/each}
    </section>
  </div>
</Menu>
