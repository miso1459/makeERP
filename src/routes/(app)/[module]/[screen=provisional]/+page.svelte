<script lang="ts">
	import { page } from '$app/state';
	import ProvisionalScreen from './ProvisionalScreen.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

{#key page.params.screen}<ProvisionalScreen {data} />{/key}
