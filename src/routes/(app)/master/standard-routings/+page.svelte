<script lang="ts">
	import { untrack } from 'svelte';
	import { afterNavigate, beforeNavigate, goto } from '$app/navigation';
	import type { Noted } from '#lib/call.ts';
	import { ACTIVE, type Col } from '#lib/columns.ts';
	import Field from '#lib/components/Field.svelte';
	import Grid from '#lib/components/Grid.svelte';
	import RowActions from '#lib/components/RowActions.svelte';
	import Screen from '#lib/components/Screen.svelte';
	import SearchBar from '#lib/components/SearchBar.svelte';
	import { filterRows } from '#lib/filter.ts';
	import { EditForm } from '#lib/form.svelte.ts';
	import { LineSet } from '#lib/lines.svelte.ts';
	import { nextSeq, stepColumns } from '#lib/steps.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const blank = () => ({ id: null as number | null, version: 1, name: '', is_active: true, remark: '' });
	const headOf = () => {
		const { id, version, name, is_active, remark } = data.list ?? blank();
		return { id, version, name, is_active, remark };
	};
	const form = new EditForm(untrack(headOf));
	const lines = new LineSet();
	untrack(() => lines.load(data.lines));
	let keyword = $state('');

	const dirty = $derived(form.dirty || lines.dirty);
	const open = $derived(data.writable);
	const shown = $derived(filterRows(data.lists, keyword, ['name', 'steps', 'remark']));
	const columns = $derived(stepColumns(data.processes, data.lines));
	const leave = () => !dirty || confirm('저장하지 않은 내용이 있습니다. 버리고 계속할까요?');
	beforeNavigate((nav) => {
		if (!nav.willUnload && !leave()) nav.cancel();
	});
	afterNavigate((nav) => (nav.type === 'link' || nav.type === 'popstate') && show());

	const LISTS: Col[] = [
		{ field: 'name', header: '별칭', width: 180 },
		{ field: 'steps', header: '공정 순서', width: 380 },
		{ field: 'item_count', header: '쓰는 품목 수', width: 125, type: 'number' },
		{ field: 'is_active', header: '사용여부', width: 105, align: 'center', choices: ACTIVE },
		{ field: 'remark', header: '비고', width: 180 }
	];

	function show() {
		form.load(headOf());
		lines.load(data.lines);
	}
	async function move(id: number | null) {
		await goto(id ? `?id=${id}` : '?');
		show();
		form.notice = null;
	}
	async function save() {
		const text = '표준공정을 저장했습니다.';
		const saved = await form.run<Noted>('save', { ...form.value, ...lines.changes() }, text);
		if (!saved) return;
		show();
		if (data.list?.id !== saved.id) await goto(`?id=${saved.id}`);
		show();
		form.notice = { tone: saved.note ? 'warn' : 'ok', text: `${text} ${saved.note}`.trim() };
	}
	async function remove() {
		if (!confirm('이 표준공정을 지울까요?')) return;
		const head = form.value;
		lines.reset();
		if ((await form.run('remove', head, '표준공정을 지웠습니다.')) !== null) show();
	}
</script>

<Screen
	id="standard-routings"
	notice={form.notice}
	busy={form.busy}
	query={() => move(form.value.id)}
	create={open && (() => move(null))}
	save={open && dirty && save}
	remove={open && form.value.id && remove}
	rowsOnGrid
	cancel={dirty &&
		(() => {
			form.reset();
			lines.reset();
		})}
>
	<SearchBar bind:keyword placeholder="별칭이나 공정으로 찾기" />
	<Grid
		label="표준공정 목록"
		audit
		rows={shown}
		columns={LISTS}
		height={230}
		filter={false}
		selected={form.value.id}
		onselect={(row) => row.id !== form.value.id && move(row.id as number)}
		empty="표준공정이 없습니다. 신규를 눌러 등록하세요."
	/>
	<div class="grid flex-1 gap-4 xl:grid-cols-[360px_minmax(0,1fr)]">
		<section class="card flex flex-col gap-3 self-start">
			<h2 class="text-base font-semibold">표준공정 정보</h2>
			<Field label="별칭" required placeholder="예: 재단·조립" disabled={!open} bind:value={form.value.name} error={form.errors.name} />
			<Field type="switch" label="사용" hint="끄면 품목등록에서 새로 고를 수 없습니다." disabled={!open} bind:value={form.value.is_active} />
			<Field label="비고" disabled={!open} bind:value={form.value.remark} />
		</section>
		<section class="flex min-w-0 flex-col gap-2">
			<div class="flex flex-wrap items-center justify-end gap-1.5">
				<h2 class="mr-auto font-semibold">공정 순서</h2>
				<RowActions
					busy={form.busy}
					addRow={open && (() => lines.add({ seq: nextSeq(lines.rows), process_id: '', inspect: 'false', remark: '' }))}
					removeRow={open && lines.targets.length && (() => lines.remove())}
					revertRow={open && lines.revertible && lines.revert}
					copyRow={open && lines.targets.length && lines.copy}
				/>
			</div>
			<p class="note">
				{#if data.list?.item_count}품목 {data.list.item_count}개가 이 표준공정을 골랐습니다. 고치면 그 품목들의 다음 제조오더부터 바뀝니다.{:else}품목등록에서 별칭으로 고릅니다.{/if}
				이미 확정한 제조오더는 바뀌지 않고, 품목별공정이 있는 품목은 품목별공정을 씁니다.
			</p>
			<Grid
				label="공정 순서"
				audit
				rows={lines.rows}
				{columns}
				rowKey="key"
				height="fill"
				filter={false}
				selected={lines.selected}
				onselect={(row) => (lines.selected = String(row.key))}
				onedit={open ? lines.edit : undefined}
				onrows={(keys) => (lines.picked = keys as string[])}
				empty="공정이 없습니다. 행추가를 눌러 등록하세요."
			/>
		</section>
	</div>
</Screen>
