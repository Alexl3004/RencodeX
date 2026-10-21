<!--
  ConfigurationTab — onglet « Configuration » de l'inspecteur (lot B3, mono).
  · Type de média : « Auto » + les 5 ProfileKey (PROFILE_LABELS), branché sur `profileOverrides.ts` ;
    écrit via les actions existantes `encoder.setContentKind` + `encoder.setAnimation` (mêmes que le menu
    contextuel : les règles automatiques sont rejouées si le préréglage n'a pas été choisi à la main).
  · Préréglage du fichier : « Par défaut » (= pas de `preset_id`, hérite du global) + les préréglages ;
    écrit via `encoder.setFilePreset`. [Voir le détail] : popover (Menu du DS) en lecture seule.
  · Récapitulatif : `profileRecap(settings)` (même source que TrackPanel) sur le préréglage EFFECTIF.
  · États : non analysé → récap « En attente d'analyse » ; en file / en cours / terminé → selects désactivés
    (règles `canSetContentKind` / `canSetFilePreset` du store).
  · Multi (≥ 2 cibles) : placeholder — vue agrégée au lot C.
-->
<script lang="ts">
  import { Badge, Button, Menu, Note } from "$components/base";
  import { encoder } from "$lib/stores/encoder.svelte";
  import { inspector } from "$lib/stores/app/inspector.store.svelte";
  import { detectProfileKey, isProfileKey, PROFILE_LABELS } from "$lib/stores/encoding/contentProfiles";
  import { overridesFromProfileKey, profileSelectOptions } from "$lib/inspector/profileOverrides";
  import { resolveFilePreset } from "$lib/stores/encoding/filePreset";
  import { presetLabel } from "$lib/stores/encoding/progressView";
  import { profileRecap } from "$lib/stores/encoding/profileRecap";

  const AUTO = "auto";
  const DEFAULT_PRESET = "";
  const TYPE_OPTIONS = profileSelectOptions();

  const multi = $derived(inspector.targets.length > 1);
  const path = $derived(inspector.targets[0] ?? null);
  const file = $derived(path ? (encoder.files.find((f) => f.path === path) ?? null) : null);

  // ── Type de média ──
  const hasOverride = $derived(
    file !== null && (!!file.content_kind_override || typeof file.animation_override === "boolean"),
  );
  const autoKey = $derived(
    file ? detectProfileKey({ ...file, content_kind_override: null, animation_override: null }) : "movie",
  );
  const typeValue = $derived(file && hasOverride ? detectProfileKey(file) : AUTO);
  const typeLocked = $derived(file === null || encoder.encoding || !encoder.canSetContentKind(file));

  function onType(e: Event) {
    if (!file || typeLocked) return;
    const v = (e.currentTarget as HTMLSelectElement).value;
    const paths = [file.path];
    if (v === AUTO) {
      encoder.setContentKind(paths, null);
      encoder.setAnimation(paths, null);
      encoder.log(`Détection automatique du type rétablie (${PROFILE_LABELS[autoKey]})`, "success");
    } else if (isProfileKey(v)) {
      const o = overridesFromProfileKey(v);
      encoder.setContentKind(paths, o.content_kind_override);
      encoder.setAnimation(paths, o.animation_override);
      encoder.log(`Type de média « ${PROFILE_LABELS[v]} » appliqué`, "success");
    }
  }

  // ── Préréglage du fichier ──
  const presets = $derived(encoder.allEncodePresets());
  const globalLabel = $derived(presetLabel(encoder.activePresetId, encoder.customPresets) ?? "Custom");
  const presetState = $derived(file ? encoder.filePresetState(file) : ({ kind: "global" } as const));
  const presetValue = $derived(presetState.kind === "preset" ? presetState.preset.id : DEFAULT_PRESET);
  const presetLocked = $derived(file === null || encoder.encoding || !encoder.canSetFilePreset(file));
  const presetTag = $derived(
    presetState.kind !== "preset" ? "Par défaut" : file?.preset_auto ? "Auto" : "Personnalisé",
  );

  function onPreset(e: Event) {
    if (!file || presetLocked) return;
    const v = (e.currentTarget as HTMLSelectElement).value;
    const id = v === DEFAULT_PRESET ? null : v;
    encoder.setFilePreset([file.path], id);
    const label = id ? (presets.find((p) => p.id === id)?.label ?? id) : null;
    encoder.log(label ? `Préréglage « ${label} » appliqué` : "Réglages globaux rétablis", "success");
  }

  // ── Récapitulatif (préréglage effectif) ──
  const analysed = $derived(file !== null && file.status !== "pending" && file.status !== "analysing");
  const recap = $derived(file ? profileRecap(encoder.settingsFor(file.preset_id)) : []);

  const lockReason = $derived.by(() => {
    if (!file) return "";
    if (file.status === "done") return "Fichier terminé";
    if (file.status === "encoding") return "Encodage en cours";
    if (file.status === "queued") return "Fichier en file d'attente";
    return encoder.encoding ? "Encodage en cours" : "";
  });

  // ── Popover « Voir le détail » ──
  let detail = $state<{ x: number; y: number } | null>(null);
  function toggleDetail(e: MouseEvent) {
    if (detail) { detail = null; return; }
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    detail = { x: r.left, y: r.bottom + 2 };
  }
</script>

{#snippet row(label: string, value: string)}
  <div class="flex gap-3">
    <span class="w-24 shrink-0 text-subtext text-meta">{label}</span>
    <span class="min-w-0 break-words text-text text-body select-text">{value}</span>
  </div>
{/snippet}

{#if multi}
  <div class="flex h-full items-center justify-center p-4">
    <p class="text-subtext text-meta">Vue multi-fichiers — Lot C</p>
  </div>
{:else if !file}
  <div class="flex h-full items-center justify-center p-4">
    <p class="text-subtext text-meta">Fichier non chargé</p>
  </div>
{:else}
  <div class="flex flex-col gap-4 p-3">
    {#if (typeLocked || presetLocked) && lockReason}
      <Note>{lockReason} : la configuration n'est plus modifiable.</Note>
    {/if}

    <section class="flex flex-col gap-1">
      <label for="insp-cfg-type" class="text-subtext text-meta">Type de média</label>
      <select id="insp-cfg-type" class="ctl-input ctl-input--sm w-full" value={typeValue} disabled={typeLocked} onchange={onType}>
        <option value={AUTO}>Auto ({PROFILE_LABELS[autoKey]})</option>
        {#each TYPE_OPTIONS as o (o.value)}
          <option value={o.value}>{o.label}</option>
        {/each}
      </select>
      <span class="text-subtext text-meta">
        {hasOverride ? `Détecté automatiquement : ${PROFILE_LABELS[autoKey]}` : "Automatique"}
      </span>
    </section>

    <section class="flex flex-col gap-1">
      <label for="insp-cfg-preset" class="text-subtext text-meta">Préréglage du fichier</label>
      <div class="flex items-center gap-2">
        <select id="insp-cfg-preset" class="ctl-input ctl-input--sm min-w-0 flex-1" value={presetValue} disabled={presetLocked} onchange={onPreset}>
          <option value={DEFAULT_PRESET}>Par défaut ({globalLabel})</option>
          {#each presets as p (p.id)}
            <option value={p.id}>{p.label}</option>
          {/each}
        </select>
        <Badge tone="muted">{presetTag}</Badge>
        <Button size="sm" variant="secondary" aria-haspopup="menu" aria-expanded={!!detail} onclick={toggleDetail}>
          Voir le détail
        </Button>
      </div>
      {#if presetState.kind === "missing"}
        <Note tone="warn">Le préréglage choisi pour ce fichier n'existe plus : les réglages globaux s'appliquent.</Note>
      {/if}
    </section>

    <section class="flex flex-col gap-2">
      <h3 class="text-subtext text-meta">Récapitulatif d'encodage</h3>
      {#if analysed}
        {#each recap as r (r.label)}
          {@render row(r.label, r.value)}
        {/each}
      {:else}
        <p class="text-subtext text-body">En attente d'analyse</p>
      {/if}
    </section>
  </div>

  {#if detail}
    <Menu x={detail.x} y={detail.y} onclose={() => (detail = null)} label="Détail du préréglage" width={300} initialFocus="menu">
      <div class="flex flex-col gap-2 p-3">
        <span class="text-text text-body">{presetState.kind === "preset" ? presetState.preset.label : `Par défaut (${globalLabel})`}</span>
        {#each recap as r (r.label)}
          {@render row(r.label, r.value)}
        {/each}
      </div>
    </Menu>
  {/if}
{/if}
