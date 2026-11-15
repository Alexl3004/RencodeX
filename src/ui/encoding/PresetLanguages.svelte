<script lang="ts">
  import { Badge, Button, SettingGroup, SearchField } from "#components/base";
  import { prefs } from "#lib/stores/prefs/prefs.store.svelte";
  import { LANG_NAMES } from "#lib/stores/naming";
  import { Check, Subtitles, Volume2 } from "@lucide/svelte";

  let langOrder        = $derived(prefs.langOrder as string[]);
  let defaultAudioLangs = $derived(prefs.defaultAudioLangs as string[]);
  let defaultSubLangs   = $derived(prefs.defaultSubLangs as string[]);

  let query = $state("");

  const langLabel = (code: string) => LANG_NAMES[code] ?? code.toUpperCase();

  /** Langues affichées : filtrées par la recherche (nom ou code), ordre de priorité conservé. */
  let visible = $derived.by(() => {
    const q = query.trim().toLowerCase();
    if (!q) return langOrder;
    return langOrder.filter((c) => c.toLowerCase().includes(q) || langLabel(c).toLowerCase().includes(q));
  });

  type Kind = "audio" | "sub";
  const current = (k: Kind) => (k === "audio" ? defaultAudioLangs : defaultSubLangs);
  const save    = (k: Kind, next: string[]) =>
    k === "audio" ? prefs.setDefaultAudioLangs(next) : prefs.setDefaultSubLangs(next);

  function toggle(k: Kind, code: string) {
    const cur = current(k);
    save(k, cur.includes(code) ? cur.filter((c) => c !== code) : [...cur, code]);
  }
  /** « Tout » agit sur les langues affichées (donc sur le résultat d'une recherche). */
  function selectAll(k: Kind) {
    save(k, [...new Set([...current(k), ...visible])]);
  }
  function clearAll(k: Kind) {
    save(k, current(k).filter((c) => !visible.includes(c)));
  }

  const COLUMNS: { kind: Kind; title: string; sub: string }[] = [
    { kind: "audio", title: "Langues conservées · Audio",       sub: "Pistes audio cochées à l'ouverture d'un fichier" },
    { kind: "sub",   title: "Langues conservées · Sous-titres", sub: "Pistes de sous-titres cochées à l'ouverture d'un fichier" },
  ];
</script>

  <SearchField bind:value={query} placeholder="Filtrer les langues…" label="Filtrer les langues" />

  {#each COLUMNS as col (col.kind)}
    {@const sel = current(col.kind)}
    <SettingGroup title={col.title} description={col.sub} padded>
      <div class="col-head">
        <span class="col-title">
          {#if col.kind === "audio"}<Volume2 class="ico-sm" aria-hidden="true" />{:else}<Subtitles class="ico-sm" aria-hidden="true" />{/if}
          <Badge tone="muted" pill>{sel.length}/{langOrder.length}</Badge>
        </span>
        <span class="col-actions">
          <Button variant="ghost" size="sm" onclick={() => selectAll(col.kind)}>Tout</Button>
          <Button variant="ghost" size="sm" onclick={() => clearAll(col.kind)} disabled={!sel.some((c) => visible.includes(c))}>Aucun</Button>
        </span>
      </div>

      {#if visible.length === 0}
        <p class="empty">Aucune langue ne correspond à « {query} ».</p>
      {:else}
        <ul class="chips" aria-label="{col.title} : langues sélectionnées par défaut">
          {#each visible as code (code)}
            {@const on = sel.includes(code)}
            <li>
              <button type="button" class="chip" class:chip--on={on} aria-pressed={on} onclick={() => toggle(col.kind, code)}>
                {#if on}<Check class="ico-sm" aria-hidden="true" />{/if}
                <span class="chip-name">{langLabel(code)}</span>
                <span class="chip-code">{code}</span>
              </button>
            </li>
          {/each}
        </ul>
      {/if}
    </SettingGroup>
  {/each}

<style>

  .col-head { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-4); flex-wrap: wrap; margin-bottom: var(--sp-4); }
  .col-title { display: inline-flex; align-items: center; gap: var(--sp-4); color: var(--color-subtext); }
  .col-actions { display: inline-flex; gap: var(--sp-2); }

  .chips { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: var(--sp-3); }
  .chip {
    display: inline-flex; align-items: center; gap: var(--sp-2); max-width: 100%; min-height: var(--ctl-h-sm); padding: 0 var(--sp-4); user-select: none; font-family: inherit;
    font-size: var(--fs-xs); color: var(--color-subtext); border: 1px solid var(--color-border2); border-radius: var(--r-ctl); background: var(--color-field);
    transition: border-color calc(0.12s * var(--motion-scale, 1)) var(--ease), color calc(0.12s * var(--motion-scale, 1)) var(--ease), background calc(0.12s * var(--motion-scale, 1)) var(--ease);
  }
  .chip:hover:not(.chip--on) { border-color: var(--color-subtext2); color: var(--color-text); }
  .chip--on { color: var(--color-text); border-color: var(--color-subtext2); background: var(--color-muted); }
  .chip-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 500; }
  .chip-code { font-size: var(--fs-2xs); opacity: 0.6; }
  .empty { margin: 0; font-size: var(--fs-xs); color: var(--color-subtext2); }

</style>
