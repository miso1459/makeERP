<script lang="ts">
	import { untrack } from 'svelte';
	import { beforeNavigate, goto } from '$app/navigation';
	import { Download } from '@lucide/svelte';
	import { call } from '#lib/call.ts';
	import { ACTIVE, SUPPLY, YES_NO, type Col } from '#lib/columns.ts';
	import Field from '#lib/components/Field.svelte';
	import Grid from '#lib/components/Grid.svelte';
	import Lookup, { type Found } from '#lib/components/Lookup.svelte';
	import LookupField from '#lib/components/LookupField.svelte';
	import RowActions from '#lib/components/RowActions.svelte';
	import Screen from '#lib/components/Screen.svelte';
	import SearchBar from '#lib/components/SearchBar.svelte';
	import { filterRows } from '#lib/filter.ts';
	import { EditForm } from '#lib/form.svelte.ts';
	import { STATE_COLUMN } from '#lib/line-form.svelte.ts';
	import { LineSet, withLoss } from '#lib/lines.svelte.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const blank = () => ({
		id: null as number | null,
		version: 1,
		partner_id: null as number | null,
		partner_code: '',
		partner_name: '',
		partner_no_return: false,
		item_id: null as number | null,
		item_code: '',
		item_name: '',
		no_return_free: false,
		is_active: true,
		remark: ''
	});
	const form = new EditForm(untrack(() => data.list ?? blank()));
	const lines = new LineSet((row) => ({ real_qty: withLoss(row.qty, row.loss_pct) }));
	untrack(() => lines.load(data.lines));
	let lookup: Lookup;
	let keyword = $state('');
	let date = $state(untrack(() => data.today));

	const dirty = $derived(form.dirty || lines.dirty);
	const open = $derived(data.writable);
	const shown = $derived(filterRows(data.lists, keyword, ['partner_code', 'partner_name', 'item_code', 'item_name']));
	const leave = () => !dirty || confirm('저장하지 않은 내용이 있습니다. 버리고 계속할까요?');
	beforeNavigate((nav) => {
		if (!nav.willUnload && !leave()) nav.cancel();
	});

	const LISTS: Col[] = [
		{ field: 'partner_code', header: '외주처코드', width: 120 },
		{ field: 'partner_name', header: '외주처', width: 200 },
		{ field: 'item_code', header: '가공 품목코드', width: 130 },
		{ field: 'item_name', header: '가공 품목명', width: 220 },
		{ field: 'no_return_free', header: '무상 자재 되돌리지 않음', width: 190, align: 'center', choices: YES_NO },
		{ field: 'is_active', header: '사용여부', width: 105, align: 'center', choices: ACTIVE },
		{ field: 'remark', header: '비고', width: 160 }
	];
	const LINES: Col[] = [
		STATE_COLUMN,
		{ field: 'child_code', header: '자재코드', width: 120 },
		{ field: 'child_name', header: '자재명', width: 200 },
		{ field: 'qty', header: '소요량', width: 105, type: 'number', edit: true, required: true },
		{ field: 'loss_pct', header: '로스율(%)', width: 105, type: 'number', edit: true },
		{ field: 'real_qty', header: '실소요량', width: 105, type: 'number' },
		{ field: 'unit', header: '단위', width: 80, align: 'center' },
		{ field: 'supply', header: '사급구분', width: 105, align: 'center', choices: SUPPLY, edit: true, required: true },
		{ field: 'start_date', header: '사용시작일', width: 125, type: 'date', align: 'center', edit: true, required: true },
		{ field: 'end_date', header: '사용종료일', width: 125, type: 'date', align: 'center', edit: true },
		{ field: 'remark', header: '비고', width: 160, edit: true }
	];

	function show() {
		form.load(data.list ?? blank());
		lines.load(data.lines);
	}
	async function move(id: number | null) {
		await goto(id ? `?id=${id}` : '?');
		show();
		form.notice = null;
	}
	async function save() {
		const id = await form.run<number>('save', { ...form.value, ...lines.changes() }, '외주 part list를 저장했습니다.');
		if (!id) return;
		const notice = form.notice;
		show();
		if (data.list?.id !== id) await goto(`?id=${id}`);
		show();
		form.notice = notice;
	}
	async function remove() {
		if (!confirm('이 외주 part list와 자재를 모두 지울까요?')) return;
		lines.reset();
		if ((await form.run('remove', form.value, '외주 part list를 지웠습니다.')) !== null) show();
	}
	const part = (f: object) => ({ loss_pct: '0', supply: 'free', start_date: date, end_date: '', remark: '', ...f });
	const addParts = (found: Found[]) =>
		lines.add(...found.map((f) => part({ child_id: f.id, child_code: f.code, child_name: f.name, unit: f.unit, qty: '1' })));
	async function loadBom() {
		if (lines.rows.length > 0 && !confirm('지금 자재를 모두 지우고 BOM의 자재로 바꿀까요?')) return;
		const answer = await call<Record<string, unknown>[]>('loadBom', { item_id: form.value.item_id, date }, { refresh: false });
		if (!answer.ok) form.notice = { tone: 'bad', text: answer.message };
		else if (answer.result.length === 0) form.notice = { tone: 'warn', text: `${date}에 쓰는 BOM 부품이 없습니다.` };
		else {
			lines.replace(answer.result.map((r) => part({ ...r, supply: r.supply ?? 'free' })));
			form.notice = { tone: 'warn', text: `BOM 부품 ${answer.result.length}개를 불러왔습니다. 확인하고 저장하세요.` };
		}
	}
	/** 낮은 화면에서는 위 목록을 줄인다. */
	let viewport = $state(900);
</script>

<svelte:window bind:innerHeight={viewport} />

<Screen
	id="part-lists"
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
	<SearchBar bind:keyword placeholder="외주처나 가공 품목으로 찾기" />
	<Grid
		label="외주 part list"
		audit
		rows={shown}
		columns={LISTS}
		height={viewport < 950 ? 150 : 200}
		filter={false}
		selected={form.value.id}
		onselect={(row) => row.id !== form.value.id && move(row.id as number)}
		empty="외주 part list가 없습니다. 신규를 눌러 등록하세요."
	/>
	<div class="grid gap-4 lg:grid-cols-2">
		<section class="card flex flex-col gap-3">
			<h2 class="text-base font-semibold">part list 정보</h2>
			<LookupField
				label="외주처"
				kind="partners"
				filter="subcontractor"
				required
				disabled={!open || form.value.id !== null}
				text={form.value.partner_id ? `${form.value.partner_code} ${form.value.partner_name}` : ''}
				error={form.errors.partner_id}
				onpick={(p) => Object.assign(form.value, { partner_id: p.id, partner_code: p.code, partner_name: p.name })}
			/>
			<LookupField
				label="가공 품목"
				kind="items"
				filter="outsource"
				required
				disabled={!open || form.value.id !== null}
				text={form.value.item_id ? `${form.value.item_code} ${form.value.item_name}` : ''}
				error={form.errors.item_id}
				onpick={(i) => Object.assign(form.value, { item_id: i.id, item_code: i.code, item_name: i.name })}
			/>
			<Field type="switch" label="사용" disabled={!open} bind:value={form.value.is_active} />
			<Field label="비고" disabled={!open} bind:value={form.value.remark} />
		</section>
		<section class="card flex flex-col gap-3">
			<h2 class="text-base font-semibold">반품 설정</h2>
			<Field label="거래처 설정" disabled value={form.value.partner_no_return ? '되돌리지 않음' : '되돌림 (기본)'} />
			<Field type="switch" label="반품할 때 무상 자재를 되돌리지 않음" hint="거래처 설정이나 이 설정 중 하나라도 켜면 되돌리지 않습니다." disabled={!open} bind:value={form.value.no_return_free} />
		</section>
	</div>
	<div class="flex flex-wrap items-center gap-2">
		<h2 class="font-semibold">지급 자재</h2>
		<label class="ml-auto flex items-center gap-2">기준일<input type="date" class="field w-40!" bind:value={date} /></label>
		<button type="button" class="btn" disabled={!open || !form.value.item_id || !date} onclick={loadBom}><Download size={15} />BOM 불러오기</button>
		<RowActions
					busy={form.busy}
					addRow={open && (() => lookup.open())}
					removeRow={open && lines.targets.length && (() => lines.remove())}
					revertRow={open && lines.revertible && lines.revert}
					copyRow={open && lines.targets.length && lines.copy}
				/>
	</div>
	<Grid
		label="지급 자재"
		audit
		rows={lines.rows}
		columns={LINES}
		rowKey="key"
		height="fill"
		filter={false}
		selected={lines.selected}
		onselect={(row) => (lines.selected = String(row.key))}
		onedit={open ? lines.edit : undefined}
				onrows={(keys) => (lines.picked = keys as string[])}
		empty="자재가 없습니다. BOM 불러오기나 행추가를 누르세요."
	>
		{#snippet note()}
			BOM을 불러와 외주처에 맞게 고칩니다. 외주 발주에는 발주일에 사용기간 안에 있는 자재만 적용합니다.
		{/snippet}
	</Grid>
</Screen>
<Lookup bind:this={lookup} kind="items" title="자재 찾기" multiple onpick={addParts} />
