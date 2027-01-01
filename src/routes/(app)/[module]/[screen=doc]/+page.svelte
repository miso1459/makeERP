<script lang="ts">
	import { page } from '$app/state';
	import DocScreen from './DocScreen.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<!-- 같은 경로를 여러 전표 화면이 쓰므로 화면이 바뀌면 처음부터 다시 만든다. -->
{#key page.params.screen}<DocScreen {data} />{/key}
