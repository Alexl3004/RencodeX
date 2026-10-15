<script lang="ts">
  import "../app.css";
  import { onMount } from "svelte";
  import { theme } from "$lib/stores/appearance/theme.svelte";
  import { appearance } from "$lib/stores/appearance/appearance.svelte";
  import { installNativeGuard } from "$lib/nativeGuard";
  import GlobalContextMenu from "$components/menus/GlobalContextMenu.svelte";
  import GlobalTooltip from "$components/GlobalTooltip.svelte";

  let { children } = $props();

  onMount(() => {
    theme.init();
    appearance.init();
    // Plus de raccourcis navigateur (F5, Ctrl+P…) ; F12 reste libre en `tauri dev`.
    return installNativeGuard();
  });

  $effect(() => {
    document.documentElement.classList.toggle("dark", theme.dark);
    document.documentElement.classList.toggle("light", !theme.dark);
  });
</script>

{@render children()}
<GlobalContextMenu />
<GlobalTooltip />