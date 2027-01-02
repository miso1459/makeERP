<script lang="ts">
	import { ChevronDown, ChevronUp, Megaphone, Pin } from '@lucide/svelte';
	import { call } from '#lib/call.ts';
	import { MODULES, screenPath, SCREENS } from '#lib/screens.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const groups = $derived(
		MODULES.map((m) => ({
			...m,
			screens: SCREENS.filter((s) => s.module === m.id && data.screens.includes(s.id))
		})).filter((m) => m.screens.length > 0)
	);

	type Notice = PageProps['data']['notices'][number];
	let wide = $state(false);
	let chosen = $state.raw<Notice | null>(null);
	let body = $state('');
	async function show(notice: Notice | null) {
		wide = true;
		chosen = notice;
		body = '';
		if (!notice) return;
		const answer = await call<string>('notice', { id: notice.id }, { refresh: false });
		if (chosen === notice) body = answer.ok ? answer.result || '내용이 없습니다.' : answer.message;
	}
</script>

<svelte:head><title>MakeERP</title></svelte:head>

{#snippet line(notice: Notice)}
	<button
		type="button"
		class={['flex h-8 w-full items-center gap-2 px-3 text-left hover:bg-field', wide && chosen?.id === notice.id && 'bg-selected font-semibold']}
		aria-current={wide && chosen?.id === notice.id ? 'true' : undefined}
		onclick={() => show(notice)}
	>
		{#if notice.is_pinned}<Pin size={13} class="shrink-0 text-accent" aria-label="고정" />{/if}
		<span class="truncate">{notice.title}</span>
		<span class="note ml-auto shrink-0">{notice.posted_on}</span>
	</button>
{/snippet}

<div class="flex h-full min-h-130 flex-col">
	<section class="flex shrink-0 flex-col gap-3 border-b border-line px-6 py-4" aria-label="할일">
		<h1 class="text-xl font-bold text-title">{data.me.name}님의 할일</h1>
		{#if data.counts.length > 0}
			<ul class="flex flex-wrap gap-2">
				{#each data.counts as c (c.label)}
					<li>
						<a href={c.href} class="flex min-w-28 flex-col rounded-lg border border-line px-3 py-1.5 hover:bg-panel">
							<span class="note">{c.label}</span>
							<span class={['text-lg font-bold', c.bad && c.count > 0 && 'text-bad']}>{c.count.toLocaleString()}건</span>
						</a>
					</li>
				{/each}
			</ul>
		{/if}
	</section>

	{#if !wide}
		<div class="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto px-6 py-4">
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
	{/if}

	<section class={['flex flex-col border-t border-line bg-panel', wide ? 'min-h-0 flex-1' : 'shrink-0']} aria-label="공지사항">
		<div class="flex h-10 shrink-0 items-center gap-2 px-6">
			<Megaphone size={16} />
			<h2 class="font-semibold">공지사항</h2>
			<span class="note">{data.notices.length}건</span>
			<button type="button" class="btn ml-auto" aria-expanded={wide} onclick={() => (wide ? (wide = false) : show(data.notices[0] ?? null))}>
				{#if wide}<ChevronDown size={15} />접기{:else}<ChevronUp size={15} />전체보기{/if}
			</button>
		</div>
		{#if data.notices.length === 0}
			<p class="h-24 px-6 text-muted">등록한 공지사항이 없습니다.</p>
		{:else if !wide}
			<ul class="mb-2 h-24 px-3">
				{#each data.notices.slice(0, 3) as notice (notice.id)}<li>{@render line(notice)}</li>{/each}
			</ul>
		{:else}
			<div class="grid min-h-0 flex-1 grid-cols-[minmax(220px,2fr)_3fr] border-t border-line bg-bg">
				<ul class="overflow-y-auto border-r border-line py-1">
					{#each data.notices as notice (notice.id)}<li>{@render line(notice)}</li>{/each}
				</ul>
				{#if chosen}
					<article class="flex flex-col gap-2 overflow-y-auto p-5">
						<h3 class="text-lg font-bold">{chosen.title}</h3>
						<p class="note">{chosen.posted_on}{chosen.author ? `, ${chosen.author}` : ''}</p>
						<p class="leading-relaxed break-words whitespace-pre-wrap">{body}</p>
					</article>
				{/if}
			</div>
		{/if}
	</section>
</div>
