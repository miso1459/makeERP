<script lang="ts" module>
	export type Notice = { tone: 'ok' | 'bad' | 'warn'; text: string } | null;
</script>

<script lang="ts">
	import type { Component, Snippet } from 'svelte';
	import {
		Copy,
		Plus,
		RotateCcw,
		Save,
		Search,
		Trash2
	} from '@lucide/svelte';
	import { SCREENS, type ScreenId } from '#lib/screens.ts';
	import RowActions, { type Handler } from './RowActions.svelte';
	let {
		id,
		title,
		desc,
		notice = null,
		busy = false,
		query,
		create,
		save,
		remove,
		copy,
		addRow,
		removeRow,
		revertRow,
		cancel,
		copyRow,
		rowsOnGrid = false,
		extra,
		children
	}: {
		id: ScreenId;
		/** 화면 이름과 설명 대신 보일 말 */
		title?: string;
		desc?: string;
		notice?: Notice;
		busy?: boolean;
		/** 넘기지 않거나 거짓인 단추는 비활성이 된다. */
		query?: Handler;
		create?: Handler;
		save?: Handler;
		remove?: Handler;
		copy?: Handler;
		addRow?: Handler;
		removeRow?: Handler;
		revertRow?: Handler;
		/** 화면의 저장하지 않은 변경을 모두 버린다. */
		cancel?: Handler;
		copyRow?: Handler;
		/** 줄 단추를 그리드 위에 따로 둔 화면 */
		rowsOnGrid?: boolean;
		extra?: Snippet;
		children: Snippet;
	} = $props();

	const screen = $derived(SCREENS.find((s) => s.id === id)!);

	function shortcut(event: KeyboardEvent) {
		if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
			event.preventDefault();
			if (save && !busy) save();
		}
	}
</script>

<svelte:head><title>{title ?? screen.name} · MakeERP</title></svelte:head>
<svelte:window onkeydown={shortcut} />

{#snippet button(label: string, Icon: Component<{ size?: number }>, handler: Handler, tone = '')}
	<button type="button" class="btn {tone}" disabled={!handler || busy} onclick={() => handler && handler()}>
		<Icon size={15} />{label}
	</button>
{/snippet}

<div class="screen flex min-h-full flex-col gap-3 px-6 pt-3 pb-0.5">
	<div class="flex flex-wrap items-baseline gap-x-3">
		<h1 class="border-b-2 border-accent pb-1 text-2xl font-bold text-title">{title ?? screen.name}</h1>
		<p class="text-muted">{desc ?? screen.desc}</p>
	</div>
	<div class="flex flex-wrap items-center gap-1.5" role="toolbar" aria-label="표준 단추">
		{@render button('조회', Search, query)}
		{@render button('신규', Plus, create)}
		{@render button('저장', Save, save, 'btn-primary')}
		{@render button('취소', RotateCcw, cancel)}
		{@render button('삭제', Trash2, remove, 'btn-danger')}
		{@render button('복사', Copy, copy)}
		{#if !rowsOnGrid}
			<span class="mx-1 h-5 w-px bg-line"></span>
			<RowActions {addRow} {removeRow} {revertRow} {copyRow} {busy} />
		{/if}
		<div class="ml-auto flex gap-1.5">{@render extra?.()}</div>
	</div>
	<div role="status" aria-live="polite">
		{#if notice}
			<p
				class={[
					'rounded-lg px-3.5 py-2.5 font-medium',
					notice.tone === 'ok' && 'bg-ok-bg text-ok',
					notice.tone === 'warn' && 'bg-warn-bg text-warn',
					notice.tone === 'bad' && 'bg-bad-bg text-bad'
				]}
			>
				{notice.text}
			</p>
		{/if}
	</div>
	{@render children()}
</div>
