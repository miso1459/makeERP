<script lang="ts">
	import { page } from '$app/state';
	import ClosingScreen from './ClosingScreen.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

{#key page.params.screen}<ClosingScreen {data} />{/key}
