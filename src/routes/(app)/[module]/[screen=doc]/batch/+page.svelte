<script lang="ts">
	import { page } from '$app/state';
	import BatchScreen from './BatchScreen.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

{#key page.params.screen}<BatchScreen {data} />{/key}
