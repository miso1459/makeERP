<script lang="ts" generics="T extends { id: number | null; version: number }">
	/** 위에 목록, 아래에 입력 카드가 있는 등록 화면 */
	import { untrack, type Snippet } from 'svelte';
	import { invalidateAll } from '$app/navigation';
	import type { Choice, Col } from '#lib/columns.ts';
	import { filterRows } from '#lib/filter.ts';
	import { EditForm } from '#lib/form.svelte.ts';
	import type { ScreenId } from '#lib/screens.ts';
	import type { Noted } from '#lib/call.ts';
	import Grid from './Grid.svelte';
	import Screen from './Screen.svelte';
	import SearchBar from './SearchBar.svelte';

	let {
		id,
		noun,
		rows,
		columns,
		blank,
		writable,
		search = ['code', 'name'],
		filters = [],
		canCreate = true,
		copyable = (value: T) => ({ ...value, code: '' }),
		lock = () => false,
		rowAction,
		cards
	}: {
		id: ScreenId;
		/** 알림에 쓰는 이름. 예: 품목 */
		noun: string;
		rows: Record<string, unknown>[];
		columns: readonly Col[];
		blank: () => T;
		writable: boolean;
		search?: string[];
		filters?: { field: string; label: string; choices: readonly Choice[] }[];
		canCreate?: boolean;
		/** 복사할 때 비우거나 바꿀 값 */
		copyable?: ((value: T) => T) | null;
		/** 이 행은 고칠 수 없는지 */
		lock?: (value: T) => boolean;
		/** 행추가·행삭제 단추가 하는 일 */
		rowAction?: { add: (value: T) => void; remove: (value: T) => void };
		cards: Snippet<[EditForm<T>, boolean]>;
	} = $props();

	const keys = untrack(() => Object.keys(blank()));
	const pick = (row: Record<string, unknown>) =>
		Object.fromEntries(keys.map((key) => [key, row[key] ?? null])) as T;

	const form = new EditForm<T>(untrack(() => blank()));
	let keyword = $state('');
	let values = $state<Record<string, string>>({});
	const shown = $derived(filterRows(rows, keyword, search, values));
	const locked = $derived(!writable || (form.value.id !== null && lock(form.value)));

	async function save() {
		const done = `${noun} 정보를 저장했습니다.`;
		const saved = await form.run<number | Noted>('save', form.value, done);
		const { id, note } = typeof saved === 'object' ? (saved ?? { id: null, note: '' }) : { id: saved, note: '' };
		if (note) form.notice = { tone: 'warn', text: `${done} ${note}` };
		const row = rows.find((r) => r.id === id);
		if (row) form.load(pick(row));
	}
	async function remove() {
		if (!confirm(`고른 ${noun} 정보를 지울까요?`)) return;
		const done = `${noun} 정보를 지웠습니다.`;
		const removed = await form.run<Noted | undefined>('remove', form.value, done);
		if (removed === null) return;
		if (removed?.note) form.notice = { tone: 'warn', text: `${done} ${removed.note}` };
		form.load(blank());
	}
	async function query() {
		if (!form.canLeave()) return;
		await invalidateAll();
		const row = rows.find((r) => r.id === form.value.id);
		form.load(row ? pick(row) : blank());
		form.notice = null;
	}
	function copy() {
		if (!form.canLeave()) return;
		form.load({ ...copyable!($state.snapshot(form.value) as T), id: null, version: 1 });
		form.notice = { tone: 'warn', text: '복사했습니다. 빈칸을 채우고 저장하세요.' };
	}
	function choose(row: Record<string, unknown>) {
		if (row.id === form.value.id || !form.canLeave()) return;
		form.load(pick(row));
		form.notice = null;
	}
</script>

<Screen
	{id}
	notice={form.notice}
	busy={form.busy}
	{query}
	create={writable &&
		canCreate &&
		(() => {
			if (!form.canLeave()) return;
			form.load(blank());
			form.notice = null;
		})}
	save={!locked && (canCreate || form.value.id) && form.dirty && save}
	remove={!locked && form.value.id && remove}
	copy={writable && canCreate && copyable && form.value.id && copy}
	addRow={rowAction && !locked && (() => rowAction.add(form.value))}
	removeRow={rowAction && !locked && (() => rowAction.remove(form.value))}
	cancel={form.dirty && (() => form.reset())}
>
	<SearchBar bind:keyword bind:values {filters} />
	<Grid
		label="{noun} 목록"
		audit
		rows={shown}
		{columns}
		paged
		height={340}
		selected={form.value.id}
		onselect={choose}
		empty="{noun} 정보가 없습니다. 신규를 눌러 등록하세요."
	/>
	<p class="note">{rows.length === shown.length ? '' : `${rows.length}건 중 `}{shown.length}건</p>
	{@render cards(form, locked)}
</Screen>
