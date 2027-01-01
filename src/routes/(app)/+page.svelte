<script lang="ts">
	import { MODULES, screenPath, SCREENS } from '#lib/screens.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const groups = $derived(
		MODULES.map((m) => ({
			...m,
			screens: SCREENS.filter((s) => s.module === m.id && data.screens.includes(s.id))
		})).filter((m) => m.screens.length > 0)
	);
</script>

<svelte:head><title>MakeERP</title></svelte:head>

<div class="flex flex-col gap-6 p-6">
	<h1 class="text-2xl font-bold text-title">{data.me.name}님, 어떤 일을 할까요?</h1>
	{#if data.counts.length > 0}
		<ul class="flex flex-wrap gap-3">
			{#each data.counts as c (c.label)}
				{const screen = SCREENS.find((s) => s.id === c.screen)!}
				<li>
					<a href={screenPath(screen)} class="card flex min-w-36 flex-col gap-1 hover:bg-panel">
						<span class="note">{c.label}</span>
						<span class={['text-2xl font-bold', c.bad && c.count > 0 && 'text-bad']}>{c.count.toLocaleString()}건</span>
					</a>
				</li>
			{/each}
		</ul>
	{/if}
	{#each groups as group (group.id)}
		<section class="flex flex-col gap-2">
			<h2 class="text-base font-semibold">{group.name}</h2>
			<ul class="grid grid-cols-[repeat(auto-fill,minmax(250px,1fr))] gap-3">
				{#each group.screens as screen (screen.id)}
					<li>
						<a href={screenPath(screen)} class="card flex h-full flex-col gap-1 hover:bg-panel">
							<span class="font-semibold">{screen.name}</span>
							<span class="note">{screen.desc}</span>
						</a>
					</li>
				{/each}
			</ul>
		</section>
	{:else}
		<p class="text-muted">사용할 수 있는 화면이 없습니다. 시스템 관리자에게 권한을 요청하세요.</p>
	{/each}
</div>
