<script lang="ts">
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

<section class="tab">
  <header class="head">
    <h2 class="title">Langues sélectionnées</h2>
    <p class="desc">
      Langues cochées automatiquement à l'ouverture d'un fichier. La piste lue d'office se règle dans « Audio par défaut » et « Sous-titres par défaut ».
    </p>
  </header>

  <div class="search">
    <Search size={13} class="search-ico" aria-hidden="true" />
    <input type="text" bind:value={query} placeholder="Filtrer les langues…" aria-label="Filtrer les langues"
      onkeydown={(e) => { if (e.key === "Escape") query = ""; }} />
    {#if query}
      <button type="button" class="search-clear" aria-label="Effacer le filtre" onclick={() => (query = "")}><X size={12} /></button>
    {/if}
  </div>

  <div class="cols">
    {#each COLUMNS as col (col.kind)}
      {@const sel = current(col.kind)}
      <div class="col">
        <div class="col-head">
          <span class="col-title">
            {#if col.kind === "audio"}<Volume2 size={14} aria-hidden="true" />{:else}<Subtitles size={14} aria-hidden="true" />{/if}
            {col.title}
            <span class="count" title={col.sub}>{sel.length}/{langOrder.length}</span>
          </span>
          <span class="col-actions">
            <button type="button" class="link" onclick={() => selectAll(col.kind)}>Tout</button>
            <button type="button" class="link" onclick={() => clearAll(col.kind)} disabled={!sel.some((c) => visible.includes(c))}>Aucun</button>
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
      </div>
    {/each}
  </div>
</section>

<style>
  .tab { padding: 24px 28px; max-width: 660px; display: flex; flex-direction: column; gap: 18px; }
  .head { padding-bottom: 14px; border-bottom: 1px solid var(--color-border); }
  .title { margin: 0 0 4px; font-size: var(--fs-lg); font-weight: 600; letter-spacing: -0.02em; color: var(--color-text); }
  .desc { margin: 0; font-size: var(--fs-sm); color: var(--color-subtext); }

  .search { position: relative; display: flex; align-items: center; }
  .search :global(.search-ico) { position: absolute; left: 9px; color: var(--color-subtext2); pointer-events: none; }
  .search input {
    width: 100%; padding: 6px 28px 6px 28px; font-size: var(--fs-xs); color: var(--color-text);
    background: var(--color-panel); border: 1px solid var(--color-border); border-radius: var(--radius-sm); outline: none;
  }
  .search input:focus { border-color: var(--color-accent); }
  .search-clear { position: absolute; right: 6px; display: inline-flex; padding: 3px; border: none; background: transparent; color: var(--color-subtext); cursor: pointer; border-radius: var(--radius-sm); }
  .search-clear:hover { color: var(--color-text); }

  .cols { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; align-items: start; }
  .col { display: flex; flex-direction: column; gap: 10px; padding: 12px; border: 1px solid var(--color-border); border-radius: var(--radius-sm); background: var(--color-surface); min-width: 0; }
  .col-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
  .col-title { display: inline-flex; align-items: center; gap: 6px; font-size: var(--fs-xs); font-weight: 600; color: var(--color-text); }
  .count { padding: 0 6px; font-family: var(--font-mono), monospace; font-size: var(--fs-2xs); font-weight: 400; color: var(--color-subtext); border: 1px solid var(--color-border); border-radius: 999px; background: var(--color-panel); }
  .col-actions { display: inline-flex; gap: 10px; }
  .link { padding: 0; border: none; background: transparent; cursor: pointer; font-size: var(--fs-xs); color: var(--color-subtext); }
  .link:hover:not(:disabled) { color: var(--color-accent); }
  .link:disabled { opacity: 0.4; cursor: default; }

  .chips { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 6px; }
  .chip {
    display: inline-flex; align-items: center; gap: 5px; max-width: 100%; padding: 4px 10px; cursor: pointer; user-select: none;
    font-size: var(--fs-xs); color: var(--color-subtext); border: 1px solid var(--color-border); border-radius: var(--r-ctl); background: var(--color-panel);
    transition: border-color calc(0.12s * var(--motion-scale, 1)), color calc(0.12s * var(--motion-scale, 1)), background calc(0.12s * var(--motion-scale, 1));
  }
  .chip:hover:not(.chip--on) { border-color: var(--color-subtext2); color: var(--color-text); }
  .chip--on { color: var(--color-accent); border-color: color-mix(in srgb, var(--color-accent) 55%, var(--color-border)); background: color-mix(in srgb, var(--color-accent) 10%, var(--color-panel)); }
  .chip-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 500; }
  .chip-code { font-family: var(--font-mono), monospace; font-size: var(--fs-2xs); opacity: 0.6; }
  .empty { margin: 0; font-size: var(--fs-xs); color: var(--color-subtext2); }

  :is(.chip, .link, .search-clear):focus-visible { outline: 2px solid var(--color-accent); outline-offset: 1px; }

  @media (max-width: 560px) { .cols { grid-template-columns: 1fr; } }
</style>