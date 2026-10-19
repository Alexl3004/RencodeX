<script lang="ts">
  import { Badge, Button, Field, SettingGroup, SettingPage } from "$components/base";
  import { prefs } from "$lib/stores/prefs/prefs.store.svelte";
  import { LANG_NAMES } from "$lib/stores/naming";
  import { Check, Search, Subtitles, Volume2, X } from "@lucide/svelte";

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
    { kind: "audio", title: "Audio",       sub: "Pistes audio cochées à l'ouverture" },
    { kind: "sub",   title: "Sous-titres", sub: "Pistes de sous-titres cochées à l'ouverture" },
  ];
</script>

<SettingPage
  title="Langues sélectionnées"
  description="Langues cochées automatiquement à l'ouverture d'un fichier. La piste lue d'office se règle dans « Audio par défaut » et « Sous-titres par défaut »."
>
  <div class="search">
    <Search size={13} class="search-ico" aria-hidden="true" />
    <Field class="w-full"
      bind:value={query}
      placeholder="Filtrer les langues…"
      aria-label="Filtrer les langues"
      onkeydown={(e) => { if (e.key === "Escape") query = ""; }}
    />
    {#if query}
      <button type="button" class="search-clear" aria-label="Effacer le filtre" onclick={() => (query = "")}><X size={12} /></button>
    {/if}
  </div>

  {#each COLUMNS as col (col.kind)}
    {@const sel = current(col.kind)}
    <SettingGroup title={col.title} description={col.sub} padded>
      <div class="col-head">
        <span class="col-title">
          {#if col.kind === "audio"}<Volume2 size={14} aria-hidden="true" />{:else}<Subtitles size={14} aria-hidden="true" />{/if}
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
        <ul class="chips" aria-label="Langues {col.title.toLowerCase()} sélectionnées par défaut">
          {#each visible as code (code)}
            {@const on = sel.includes(code)}
            <li>
              <button type="button" class="chip" class:chip--on={on} aria-pressed={on} onclick={() => toggle(col.kind, code)}>
                {#if on}<Check size={12} aria-hidden="true" />{/if}
                <span class="chip-name">{langLabel(code)}</span>
                <span class="chip-code">{code}</span>
              </button>
            </li>
          {/each}
        </ul>
      {/if}
    </SettingGroup>
  {/each}
</SettingPage>

<style>
  .search { position: relative; display: flex; align-items: center; }
  .search :global(.ctl-input) { width: 100%; padding: 0 28px; }
  .search :global(.search-ico) { position: absolute; left: 9px; color: var(--color-subtext2); pointer-events: none; }
  .search-clear { position: absolute; right: 6px; display: inline-flex; padding: 3px; border: none; background: transparent; color: var(--color-subtext); cursor: pointer; border-radius: var(--r-ctl); }
  .search-clear:hover { color: var(--color-text); }

  .col-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; margin-bottom: var(--sp-4); }
  .col-title { display: inline-flex; align-items: center; gap: 8px; color: var(--color-subtext); }
  .col-actions { display: inline-flex; gap: 4px; }

  .chips { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 6px; }
  .chip {
    display: inline-flex; align-items: center; gap: 5px; max-width: 100%; min-height: var(--ctl-h-sm); padding: 0 10px; cursor: pointer; user-select: none; font-family: inherit;
    font-size: var(--fs-xs); color: var(--color-subtext); border: 1px solid var(--color-border2); border-radius: var(--r-ctl); background: var(--color-field);
    transition: border-color calc(0.12s * var(--motion-scale, 1)) var(--ease), color calc(0.12s * var(--motion-scale, 1)) var(--ease), background calc(0.12s * var(--motion-scale, 1)) var(--ease);
  }
  .chip:hover:not(.chip--on) { border-color: var(--color-subtext2); color: var(--color-text); }
  .chip--on { color: var(--color-text); border-color: var(--color-subtext2); background: var(--color-muted); }
  .chip-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 500; }
  .chip-code { font-size: var(--fs-2xs); opacity: 0.6; }
  .empty { margin: 0; font-size: var(--fs-xs); color: var(--color-subtext2); }

  .chip:focus-visible, .search-clear:focus-visible { outline: 2px solid var(--color-accent); outline-offset: 1px; }
</style>
