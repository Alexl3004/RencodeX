<!--
  LangChip — langue d'une piste (code ISO 639-2 : fre, eng, jpn… ou « und »), cliquable.
  Rendu en texte brut, minuscules, sans chip ni bordure (audit UI, quick win 5).
  Actif = langue conservée (texte normal, gras) ; inactif = langue exclue (grisé, barré) : le sens
  ne repose jamais sur la couleur seule. Infobulle (GlobalTooltip, via `title`) : nom complet si `label`.
-->
<script lang="ts">
  import { Button } from "#components/base";

  interface Props {
    code: string;
    /** Nom complet (« Français »), affiché en infobulle. */
    label?: string;
    active: boolean;
    onClick: () => void;
  }

  let { code, label, active, onClick }: Props = $props();
  const text = $derived(code.toLowerCase());
</script>

<Button
  size="sm"
  variant="ghost"
  class={active ? "lang-toggle lang-toggle--on" : "lang-toggle lang-toggle--off"}
  aria-pressed={active}
  title={label ? `${label} (${text})` : text}
  onclick={onClick}
>
  {text}
</Button>

<style>
  /* `.btn` fournit focus clavier, hauteur et survol (fond alpha) ; ici seulement le texte. */
  :global(.btn.lang-toggle) { padding-inline: var(--sp-2); font-weight: 400; color: var(--color-subtext2); }
  :global(.btn.lang-toggle--on) { color: var(--color-text); font-weight: 600; }
  :global(.btn.lang-toggle--off) { text-decoration: line-through; }
</style>
