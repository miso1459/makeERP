<script lang="ts">
	import { Download, Search } from '@lucide/svelte';
	import { page } from '$app/state';
	import type { Snippet } from 'svelte';
	import type { Choice } from '#lib/columns.ts';

	let {
		keyword = $bindable(''),
		filters = [],
		values = $bindable({}),
		placeholder = '코드나 이름으로 찾기',
		excel = true,
		children
	}: {
		keyword?: string;
		/** 라디오로 고르는 조건. 값이 ''이면 전체다. */
		filters?: { field: string; label: string; choices: readonly Choice[] }[];
		values?: Record<string, string>;
		placeholder?: string;
		excel?: boolean;
		/** 조건 줄의 맨 앞에 둘 것 */
		children?: Snippet;
	} = $props();
	const uid = $props.id();
</script>

{#if filters.length > 0 || children}
	<div class="flex flex-wrap items-center gap-x-6 gap-y-2">
		{@render children?.()}
		{#each filters as filter (filter.field)}
			<div class="flex items-center gap-3" role="radiogroup" aria-label={filter.label}>
				<span class="note">{filter.label}</span>
				{#each [{ value: '', label: '전체' }, ...filter.choices] as choice (choice.value)}
					<label class="flex cursor-pointer items-center gap-1.5">
						<input
							type="radio"
							class="size-4 accent-primary"
							name="{uid}-{filter.field}"
							checked={(values[filter.field] ?? '') === choice.value}
							onchange={() => (values[filter.field] = choice.value)}
						/>
						{choice.label}
					</label>
				{/each}
			</div>
		{/each}
	</div>
{/if}
<div class="flex items-center gap-2">
	<label class="relative w-full max-w-105">
		<Search size={16} class="absolute top-2 left-3 text-muted" />
		<input class="field pl-9!" aria-label="찾기" {placeholder} bind:value={keyword} />
	</label>
	{#if excel}
		<a class="btn ml-auto" href="{page.url.pathname}/export{page.url.search}" download><Download size={15} />Excel</a>
	{/if}
</div>
