<script lang="ts">
	import { page } from '$app/state';
	import { ChevronRight, FileText, FolderOpen, LogOut, Moon, PanelLeft, Search, Sun } from '@lucide/svelte';
	import { MODULES, moduleName, screenOfPath, screenPath, SCREENS } from '#lib/screens.ts';
	import type { LayoutProps } from './$types';

	let { data, children }: LayoutProps = $props();
	let open = $state(true);
	let dark = $state(false);
	let keyword = $state('');

	const current = $derived(screenOfPath(page.url.pathname));
	const menus = $derived(
		MODULES.map((module) => ({
			...module,
			screens: SCREENS.filter(
				(s) =>
					s.module === module.id &&
					data.screens.includes(s.id) &&
					s.name.toLowerCase().includes(keyword.trim().toLowerCase())
			)
		})).filter((m) => m.screens.length > 0)
	);

	$effect(() => {
		dark = localStorage.getItem('theme') === 'dark';
	});
	$effect(() => {
		document.documentElement.dataset.theme = dark ? 'dark' : 'light';
	});
	function toggleTheme() {
		dark = !dark;
		localStorage.setItem('theme', dark ? 'dark' : 'light');
	}
</script>

<div class="flex h-screen">
	{#if open}
		<nav class="flex w-60 shrink-0 flex-col gap-3 overflow-y-auto border-r border-line bg-panel p-3" aria-label="메뉴">
			<a href="/" class="flex items-center gap-2 px-1 text-lg font-semibold">
				<img src="/favicon.svg" alt="" width="32" height="32" />MakeERP
			</a>
			<label class="relative">
				<Search size={16} class="absolute top-2 left-2.5 text-muted" />
				<input class="h-8 w-full rounded-lg border border-line bg-bg pl-8" placeholder="메뉴 검색..." bind:value={keyword} />
			</label>
			<div class="flex flex-col gap-1">
				{#each menus as module (module.id)}
					<details open>
						<summary class="flex h-7 list-none items-center gap-2 px-1 font-semibold">
							<FolderOpen size={16} />{module.name}
							<span class="note ml-auto font-normal">{module.screens.length}</span>
						</summary>
						<ul class="pl-2">
							{#each module.screens as screen (screen.id)}
								<li>
									<a
										href={screenPath(screen)}
										aria-current={current?.id === screen.id ? 'page' : undefined}
										class="flex h-6.5 items-center gap-2 rounded-full px-2 hover:bg-field aria-[current]:bg-selected aria-[current]:font-semibold"
									>
										<FileText size={15} class="text-muted" />{screen.name}
									</a>
								</li>
							{/each}
						</ul>
					</details>
				{/each}
			</div>
			{#if data.systemHidden}
				<p class="note px-1">시스템 메뉴는 허용된 사내 주소에서만 나옵니다.</p>
			{/if}
		</nav>
	{/if}
	<div class="flex min-w-0 flex-1 flex-col">
		<header class="flex h-12 shrink-0 items-center gap-3 border-b border-line px-4">
			<button type="button" aria-label="메뉴 접기" onclick={() => (open = !open)}><PanelLeft size={18} /></button>
			{#if current}
				<span class="text-muted">{moduleName(current.module)}</span>
				<ChevronRight size={14} class="text-muted" />
				<span>{current.name}</span>
			{/if}
			<div class="ml-auto flex items-center gap-3">
				{#if data.me.isTest}<span class="badge badge-warn">테스트 로그인</span>{/if}
				<span title={data.me.email}>{data.me.name}</span>
				<button type="button" aria-label="밝은 화면과 어두운 화면 바꾸기" onclick={toggleTheme}>
					{#if dark}<Moon size={17} />{:else}<Sun size={17} />{/if}
				</button>
				<form method="POST" action="/logout"><button class="btn"><LogOut size={14} />로그아웃</button></form>
			</div>
		</header>
		<main class="min-h-0 flex-1 overflow-y-auto">{@render children()}</main>
	</div>
</div>
