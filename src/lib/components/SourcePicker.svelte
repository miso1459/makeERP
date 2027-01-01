<script lang="ts">
	/** 앞 전표의 줄이나 재고를 여러 개 골라 넣는 창 */
	import { Search, X } from '@lucide/svelte';
	import type { Col } from '#lib/columns.ts';
	import { filterRows } from '#lib/filter.ts';
	import Grid, { type GridRow } from './Grid.svelte';

	let { title, columns, onpick }: { title: string; columns: readonly Col[]; onpick: (rows: GridRow[]) => void } = $props();
	let dialog: HTMLDialogElement;
	let rows = $state.raw<GridRow[]>([]);
	let keyword = $state('');
	let opened = $state(false);
	const shown = $derived(
		filterRows(rows, keyword, ['source_no', 'item_code', 'item_name', 'partner_name', 'lot_no', 'step_name'])
	);
	const chosen = $derived(rows.filter((r) => r.checked));
	const all = $derived(shown.length > 0 && shown.every((r) => r.checked));
	const CHECK: Col = { field: 'checked', header: '선택', width: 60, align: 'center', type: 'check' };

	export function open(list: GridRow[]) {
		rows = list;
		keyword = '';
		opened = true;
		dialog.showModal();
	}
	const check = (keys: Set<unknown>, value: boolean) =>
		(rows = rows.map((r) => (keys.has(r.key) ? { ...r, checked: value } : r)));
	function finish() {
		dialog.close();
		onpick(chosen.map(({ checked: _, key: __, ...row }) => row));
	}
</script>

<dialog
	bind:this={dialog}
	aria-label={title}
	onclose={() => (opened = false)}
	class="m-auto w-[min(1150px,95vw)] rounded-[14px] border border-line bg-bg p-4 text-fg backdrop:bg-black/40"
>
	<div class="flex flex-col gap-3">
		<div class="flex items-center">
			<h2 class="text-base font-semibold">{title}</h2>
			<button type="button" class="ml-auto" aria-label="닫기" onclick={() => dialog.close()}><X size={18} /></button>
		</div>
		<div class="flex items-center gap-2">
			<label class="relative w-full max-w-105">
				<Search size={16} class="absolute top-2 left-3 text-muted" />
				<input class="field pl-9!" aria-label="찾기" placeholder="전표번호, 품목, 거래처로 찾기" bind:value={keyword} />
			</label>
			<button type="button" class="btn ml-auto" disabled={shown.length === 0} onclick={() => check(new Set(shown.map((r) => r.key)), !all)}>
				{all ? '모두 빼기' : '모두 고르기'}
			</button>
		</div>
		{#if opened}
			<Grid
				label={title}
				rows={shown}
				columns={[CHECK, ...columns]}
				rowKey="key"
				height={380}
				filter={false}
				onselect={(row) => check(new Set([row.key]), !row.checked)}
				onedit={(key, _, value) => check(new Set([key]), !!value)}
				empty="불러올 내용이 없습니다."
			/>
		{/if}
		<button type="button" class="btn btn-primary ml-auto" disabled={chosen.length === 0} onclick={finish}>{chosen.length}건 넣기</button>
	</div>
</dialog>
