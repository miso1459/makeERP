<script lang="ts">
	import type { Snippet } from 'svelte';

	let { title, desc, children }: { title: string; desc: string; children: Snippet } = $props();
</script>

<svelte:head><title>{title} · MakeERP</title></svelte:head>

<main class="flex min-h-screen items-center justify-center bg-panel p-6">
	<div class="flex w-full max-w-[440px] flex-col gap-6 rounded-[14px] border border-line bg-bg p-8">
		<div class="flex items-center gap-2.5 text-lg font-semibold">
			<img src="/favicon.svg" alt="" width="36" height="36" />MakeERP
		</div>
		<div class="flex flex-col gap-4">
			<div>
				<h1 class="mb-1 text-2xl font-bold text-title">{title}</h1>
				<p class="text-muted">{desc}</p>
			</div>
			{@render children()}
		</div>
	</div>
</main>
