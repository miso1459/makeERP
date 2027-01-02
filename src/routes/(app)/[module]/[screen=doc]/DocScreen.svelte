<script lang="ts">
	import { untrack } from 'svelte';
	import { afterNavigate, beforeNavigate, goto, invalidateAll } from '$app/navigation';
	import { page } from '$app/state';
	import { CheckCheck, CircleStop, Download, ListChecks, Printer, Undo2 } from '@lucide/svelte';
	import { call } from '#lib/call.ts';
	import { DOC_STATUS, labelOf, SUPPLY, type Col } from '#lib/columns.ts';
	import Badge from '#lib/components/Badge.svelte';
	import Field from '#lib/components/Field.svelte';
	import Grid, { type GridRow } from '#lib/components/Grid.svelte';
	import Lookup, { type Found } from '#lib/components/Lookup.svelte';
	import LookupField from '#lib/components/LookupField.svelte';
	import PeriodBar from '#lib/components/PeriodBar.svelte';
	import RowActions from '#lib/components/RowActions.svelte';
	import Screen from '#lib/components/Screen.svelte';
	import SearchBar from '#lib/components/SearchBar.svelte';
	import SourcePicker from '#lib/components/SourcePicker.svelte';
	import { docLineColumns, docListColumns, ITEM_FILTER, SOURCE_NAME, sourceColumns } from '#lib/doc-columns.ts';
	import { docKind } from '#lib/doc-kinds.ts';
	import { filterRows } from '#lib/filter.ts';
	import { EditForm } from '#lib/form.svelte.ts';
	import { LineSet, type Line } from '#lib/lines.svelte.ts';
	import { formats, show as showNumber } from '#lib/formats.svelte.ts';
	import { amountOf, fromQty, toQty } from '#lib/qty.ts';
	import type { ScreenId } from '#lib/screens.ts';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
	const kind = untrack(() => data.kind);
	const def = docKind(kind);
	const filter = ITEM_FILTER[kind];
	const sourceName = SOURCE_NAME[kind];
	const own = untrack(() => data.warehouses.filter((w) => w.kind === 'own'));
	const places = ['stock_adjust', 'stock_count', 'stock_move', 'disposal'].includes(kind) ? untrack(() => data.warehouses) : own;

	const PLACES = (def.warehouses ?? []).map((label, i) => ({ label: label!, key: i === 0 ? ('warehouse_id' as const) : ('to_warehouse_id' as const) }));

	const blank = () => ({
		id: null as number | null,
		version: 1,
		doc_date: data.today,
		partner_id: null as number | null,
		partner_code: '',
		partner_name: '',
		warehouse_id: (own.length === 1 && def.warehouses ? own[0].id : null) as number | null,
		to_warehouse_id: null as number | null,
		remark: '',
		copied_from: null as number | null
	});
	type Head = ReturnType<typeof blank>;
	const headOf = (): Head =>
		data.doc ? { ...blank(), ...Object.fromEntries(Object.keys(blank()).map((k) => [k, (data.doc!.head as Record<string, unknown>)[k] ?? null])), copied_from: null } as Head : blank();

	/** 입력하는 동안 금액과 차이를 미리 보인다. 저장하는 값은 서버가 다시 계산한다. */
	function derive(row: Line) {
		try {
			return {
				...('price' in row && { amount: row.price ? amountOf(row.qty, row.price, formats().amount) : null }),
				...('system_qty' in row && row.system_qty !== null && { diff_qty: fromQty(toQty(row.qty) - toQty(row.system_qty)) })
			};
		} catch {
			return {};
		}
	}
	const form = new EditForm<Head>(untrack(headOf));
	const lines = new LineSet(derive);
	untrack(() => lines.load(data.doc?.lines ?? []));

	let keyword = $state('');
	let values = $state<Record<string, string>>({});
	let items = $state<Lookup>();
	let lots: Lookup;
	let picker: SourcePicker;

	const head = $derived(data.doc?.head ?? null);
	const status = $derived(head?.status ?? 'draft');
	const canWrite = $derived(data.access.scope === 'write');
	const open = $derived(canWrite && data.mine && status === 'draft');
	const dirty = $derived(form.dirty || lines.dirty);
	const shown = $derived(filterRows(data.rows, keyword, ['no', 'partner_name', 'item_text', 'remark'], values));
	const columns = $derived(
		docLineColumns(kind, { price: data.access.price, defects: data.defects }).filter(
			(c) => c.field !== 'left_qty' || lines.rows.some((r) => r.left_qty)
		)
	);
	const selected = $derived(lines.rows.find((r) => r.key === lines.selected));
	const canConfirm = $derived(
		canWrite && (data.access.confirm || (data.auto && data.mine))
	);
	/** 확정 권한이 없으면 자동확정된 전표만 취소한다. */
	const canCancel = $derived(canConfirm && (data.access.confirm || !def.auto || !!head?.auto_confirmed));
	const AUTO_LOT = '로트번호를 비우면 먼저 들어온 로트부터 자동으로 씁니다.';
	const LOT_HINT: Partial<Record<typeof kind, string>> = {
		stock_move: AUTO_LOT, supply_issue: AUTO_LOT, shipment: AUTO_LOT, disposal: AUTO_LOT,
		receipt: '로트번호를 비우면 품목 설정대로 자동으로 만듭니다.',
		subcontract_receipt: '로트번호를 비우면 품목 설정대로 자동으로 만듭니다.',
		sales_return: '출고를 불러오면 나간 로트로 되돌립니다.'
	};
	const leave = () => !dirty || confirm('저장하지 않은 내용이 있습니다. 버리고 계속할까요?');
	beforeNavigate((nav) => {
		if (!nav.willUnload && !leave()) nav.cancel();
	});
	/** 홈의 할일에서 왔으면 새 전표를 한 번만 채우고, 다시 채우지 않게 주소에서 조건을 뺀다. */
	let filled = false;
	const search = () => {
		const query = new URLSearchParams(page.url.search);
		query.delete('fill');
		query.delete('warehouse');
		return query;
	};
	afterNavigate(async (nav) => {
		// 메뉴나 뒤로 가기로 왔으면 앞에서 보던 전표를 남기지 않는다.
		if (nav.type === 'link' || nav.type === 'popstate') {
			show();
			form.notice = null;
		}
		const { fill } = data;
		if (filled || !fill) return;
		filled = true;
		const left = search();
		// 채우기 전에 바꿔야 "저장하지 않은 내용"을 묻지 않는다.
		await goto(`${page.url.pathname}${left.size ? `?${left}` : ''}`, { shallow: true, replace: true });
		if (fill.warehouse_id) form.value.warehouse_id = fill.warehouse_id;
		lines.add(...fill.lines.map(({ key: _, ...r }) => ({ ...common(), ...r, remark: '' })));
		form.notice = { tone: fill.lines.length ? 'ok' : 'warn', text: fill.notice };
	});
	function show() {
		form.load(headOf());
		lines.load(data.doc?.lines ?? []);
	}
	async function move(id: number | null) {
		if (!leave()) return;
		show();
		const query = search();
		if (id) query.set('id', String(id));
		else query.delete('id');
		await goto(`?${query}`, { reset: false });
		show();
		form.notice = null;
	}
	async function query() {
		if (!leave()) return;
		await invalidateAll();
		show();
		form.notice = null;
	}
	/** 저장한 뒤 알림을 둔 채 그 전표를 다시 보인다. */
	async function reload(id: number, notice: typeof form.notice) {
		show();
		if (data.doc?.head.id !== id) {
			const query = search();
			query.set('id', String(id));
			await goto(`?${query}`, { reset: false });
		}
		show();
		form.notice = notice;
	}
	async function save() {
		if (!def.auto && !confirm('저장하면 바로 반영됩니다. 저장할까요?')) return;
		const saved = await form.run<{ id: number; no: string; note: string; confirmed: boolean }>(
			'save',
			{ ...form.value, lines: lines.rows },
			''
		);
		if (!saved) return;
		const done = saved.confirmed ? '저장하고 확정했습니다.' : '저장했습니다.';
		await reload(saved.id, { tone: saved.note ? 'warn' : 'ok', text: `${saved.no} ${done} ${saved.note}`.trim() });
	}
	async function act(action: string, input: object, done: string) {
		const id = head!.id;
		const note = await form.run<string>(action, { id, version: head!.version, ...input }, '');
		if (note === null) return;
		await reload(id, { tone: note ? 'warn' : 'ok', text: `${head!.no} ${done} ${note ?? ''}`.trim() });
	}
	const cancelDoc = () =>
		confirm(`${head!.no}의 확정을 취소할까요? 취소한 전표는 고칠 수 없고, 복사해서 새로 만들 수 있습니다.`) && act('cancel', {}, '확정을 취소했습니다.');
	async function remove() {
		if (!confirm(`${head!.no}을 지울까요?`)) return;
		const no = head!.no;
		show();
		if ((await form.run('remove', { id: head!.id, version: head!.version }, `${no}을 지웠습니다.`)) === null) return;
		const notice = form.notice;
		await move(null);
		form.notice = notice;
	}
	function copy() {
		if (!leave()) return;
		const from = head!;
		const old = data.doc!.lines.map((l) => ({ ...l, system_qty: null, diff_qty: null, left_qty: null, used_lots: null, return_free: null, ...(!!l.request_qty && { qty: l.request_qty, request_qty: null }) }));
		const copied = { ...headOf(), id: null, version: 1, doc_date: data.today, copied_from: from.id };
		move(null).then(() => {
			form.load({ ...blank() });
			Object.assign(form.value, copied);
			lines.add(...old);
			form.notice = { tone: 'warn', text: `${from.no}을 복사했습니다. 확인하고 저장하세요.` };
		});
	}

	const common = () => ({
		qty: '', unit: '', remark: '', lot_no: '',
		...(data.access.price && def.price && { price: '', price_kind: def.order ? 'final' : null, amount: null }),
		...(def.dueDate && { due_date: lines.rows.at(-1)?.due_date ?? '' }),
		...(kind === 'stock_move' && { stock_state: 'ok' }),
		...((kind === 'stock_adjust' || kind === 'stock_count') && { stock_state: 'ok', system_qty: null, reason: '' }),
		...(kind === 'purchase_return' && { stock_state: 'bad' }),
		...(kind === 'disposal' && { disposal: 'scrap' })
	});
	/** 줄마다 그 품목과 단위의 단가와, 쓸 수 있는 단위를 찾는다. */
	type Priced = { price: string | null; units: string[] };
	async function findPrices(rows: { item_id: unknown; unit: unknown }[]): Promise<Priced[] | null> {
		if (!def.price || kind === 'supply_issue' || !form.value.doc_date || rows.length === 0) return null;
		const answer = await call<Priced[]>('prices', { ...form.value, rows }, { refresh: false });
		return answer.ok ? answer.result : null;
	}
	/** 단위를 고치면 앞 단위의 단가를 남기지 않고 그 단위의 단가를 다시 찾는다. */
	async function edit(key: unknown, field: string, value: unknown) {
		const before = lines.rows.find((r) => r.key === key);
		lines.edit(key, field, value);
		if (field !== 'unit' || !before || before.source_line_id || before.unit === value) return;
		const shown = data.access.price && def.price;
		if (shown) lines.edit(key, 'price', '');
		const answer = await findPrices([{ item_id: before.item_id, unit: value }]);
		const now = lines.rows.find((r) => r.key === key);
		if (!answer || !now || now.unit !== value) return;
		const [{ price, units }] = answer;
		if (!units.includes(String(value)))
			form.notice = { tone: 'bad', text: `${before.item_name}에 등록하지 않은 단위입니다: ${value || '빈칸'}. 쓸 수 있는 단위: ${units.join(', ')}` };
		else if (shown && price && !now.price) {
			lines.edit(key, 'price', price);
			form.notice = null;
		} else if (shown && !price && form.value.partner_id)
			form.notice = { tone: 'warn', text: `${before.item_name}의 ${value} 단가가 없습니다. 단가를 입력하세요.` };
		else form.notice = null;
	}
	async function addItems(found: Found[]) {
		if (kind === 'production_order' && (found.length > 1 || lines.rows.length > 0)) {
			form.notice = { tone: 'bad', text: '제조오더에는 생산품을 하나만 넣습니다.' };
			return;
		}
		const prices = data.access.price && form.value.partner_id ? await findPrices(found.map((f) => ({ item_id: f.id, unit: f.unit }))) : null;
		lines.add(
			...found.map((f, i) => ({
				...common(), item_id: f.id, item_code: f.code, item_name: f.name, spec: f.spec, unit: f.unit, lot_mode: f.lot_mode,
				...(prices?.[i].price && { price: prices[i].price })
			}))
		);
	}
	/** 거래처를 고르면 단가가 비어 있는 줄에 그 거래처의 단가를 채운다. */
	async function pickPartner(p: Found) {
		Object.assign(form.value, { partner_id: p.id, partner_code: p.code, partner_name: p.name });
		const empty = lines.rows.filter((r) => !r.source_line_id && !r.price);
		const answer = data.access.price ? await findPrices(empty.map((r) => ({ item_id: r.item_id, unit: r.unit }))) : null;
		if (!answer) return;
		const none = empty.filter((_, i) => !answer[i].price);
		for (const [i, r] of empty.entries()) if (answer[i].price) lines.edit(r.key, 'price', answer[i].price);
		if (none.length)
			form.notice = { tone: 'warn', text: `${p.name}의 단가가 없는 품목: ${none.map((r) => r.item_name).join(', ')}. 다른 거래처의 품목이면 행삭제하세요.` };
	}
	function addRow() {
		if (def.partner && !form.value.partner_id) form.notice = { tone: 'warn', text: `${def.partner.label}를 먼저 고르세요.` };
		else items?.open();
	}
	async function loadSources() {
		const answer = await call<GridRow[]>('sources', form.value, { refresh: false });
		form.errors = answer.ok ? {} : answer.fields;
		if (!answer.ok) form.notice = { tone: 'bad', text: answer.message };
		else picker.open(answer.result);
	}
	const keyOf = (r: GridRow) => [r.source_line_id, r.part_id, r.step_id, r.item_id, r.stock_state, r.lot_no].join('/');
	function pickSources(rows: GridRow[]) {
		if (def.partner) {
			const partners = new Map(rows.map((r) => [r.partner_id, r]));
			if (form.value.partner_id === null && partners.size === 1) {
				const [r] = rows;
				Object.assign(form.value, { partner_id: r.partner_id, partner_code: r.partner_code, partner_name: r.partner_name });
			} else if (partners.size > 1) {
				form.notice = { tone: 'bad', text: `전표 하나에는 ${def.partner.label} 한 곳만 넣을 수 있습니다.` };
				return;
			}
		}
		const have = new Set(lines.rows.map(keyOf));
		const fresh = rows.filter((r) => !have.has(keyOf(r)));
		if (kind === 'production_order' && lines.rows.length + fresh.length > 1) {
			form.notice = { tone: 'bad', text: '제조오더에는 생산품을 하나만 넣습니다.' };
			return;
		}
		lines.add(...fresh.map(({ partner_id: _, partner_code: __, partner_name: ___, doc_date: ____, ...r }) => ({ ...common(), ...r, remark: '' })));
		if (fresh.length < rows.length) form.notice = { tone: 'warn', text: '이미 넣은 줄은 빼고 넣었습니다.' };
	}

	/** 공정 실적: 고른 줄이 쓸 부품과 로트 */
	type Part = { item_id: number; code: string; name: string; unit: string; lot_mode: string; stock: string; need: string; lots: { id: number; lot_no: string; qty: string; expired: boolean }[] };
	let parts = $state.raw<Part[]>([]);
	const asked = $derived.by(() => {
		if (kind !== 'production_result' || !open || !selected) return null;
		try {
			const total = fromQty(toQty(selected.qty) + toQty(selected.bad_qty));
			return JSON.stringify({ step_id: selected.step_id, total, doc_date: form.value.doc_date });
		} catch {
			return null;
		}
	});
	$effect(() => {
		const input = asked;
		if (!input) {
			parts = [];
			return;
		}
		const timer = setTimeout(async () => {
			const answer = await call<Part[]>('parts', JSON.parse(input), { refresh: false });
			if (input === asked) parts = answer.ok ? answer.result : [];
		}, 250);
		return () => clearTimeout(timer);
	});
	const picks = $derived((selected?.lot_picks ?? {}) as Record<string, number>);

	const PARTS = $derived.by((): Col[] => [
		...(data.doc && data.doc.lines.length > 1 ? [{ field: 'order_item', header: '오더 품목', width: 120 }] : []),
		...(kind === 'production_order' ? [{ field: 'step_name', header: '공정', width: 120 }] : [{ field: 'supply', header: '사급구분', width: 100, align: 'center', choices: SUPPLY } as Col]),
		{ field: 'item_code', header: '자재코드', width: 120 },
		{ field: 'item_name', header: '자재명', width: 190 },
		{ field: 'unit', header: '단위', width: 75, align: 'center' },
		{ field: 'unit_qty', header: '단위당 소요량', width: 125, type: 'number' },
		{ field: 'need_qty', header: '필요 수량', width: 110, type: 'number', as: 'qty', sum: true },
		{ field: 'done_qty', header: kind === 'production_order' ? '차감 수량' : '보낸 수량', width: 110, type: 'number', as: 'qty', sum: true },
		...(data.access.price && kind === 'subcontract_order' ? [{ field: 'price', header: '유상 단가', width: 110, type: 'number', as: 'price' } as Col] : [])
	]);
	/** 공정과 자재는 전표를 확정할 때 프로그램이 만들고 고치지 않는다. */
	const made = (row: GridRow) => {
		const { confirmed_name: name, confirmed_at: at } = head!;
		return { ...row, audit: at && { created_name: name, created_at: at, modified_name: name, modified_at: at } };
	};
	const STEPS: Col[] = [
		{ field: 'seq', header: '순서', width: 70, type: 'number' },
		{ field: 'name', header: '공정', width: 130 },
		{ field: 'limit', header: '넣을 수 있는 합계', width: 150, type: 'number', as: 'qty' },
		{ field: 'good', header: '양품', width: 95, type: 'number', as: 'qty' },
		{ field: 'bad', header: '불량', width: 95, type: 'number', as: 'qty' },
		{ field: 'left', header: '남은 수량', width: 110, type: 'number', as: 'qty' }
	];
	/** 낮은 화면에서는 전표 목록을 줄여 페이지가 넘치지 않게 한다. */
	let viewport = $state(900);
</script>

<svelte:window bind:innerHeight={viewport} />

<Screen
	id={page.params.screen as ScreenId}
	notice={form.notice}
	busy={form.busy}
	{query}
	create={data.access.scope === 'write' && (() => move(null))}
	save={open && dirty && lines.rows.length > 0 && save}
	remove={open && head && remove}
	copy={data.access.scope === 'write' && head && copy}
	rowsOnGrid
	cancel={dirty &&
		(() => {
			form.reset();
			lines.reset();
		})}
>
	{#snippet extra()}
		{#if def.print && head}
			<a class="btn" href="{page.url.pathname}/{head.id}/print" target="_blank" rel="noopener"><Printer size={15} />{def.print}</a>
		{/if}
		{#if def.order && status === 'confirmed' && data.access.close && (head?.is_closed || head?.shown_status !== 'done')}
			<button type="button" class="btn" disabled={form.busy} onclick={() => act('close', { closed: !head!.is_closed }, head!.is_closed ? '끝냄을 풀었습니다.' : '끝냈습니다.')}>
				<CircleStop size={15} />{head?.is_closed ? '끝냄 풀기' : '끝냄'}
			</button>
		{/if}
		{#if def.batch && data.access.scope === 'write'}
			<a class="btn" href="{page.url.pathname}/batch"><ListChecks size={15} />{def.batch}</a>
		{/if}
		{#if def.auto}
			<button
				type="button"
				class="btn btn-primary"
				disabled={!canConfirm || !head || dirty || form.busy || !['draft', 'waiting'].includes(status)}
				title={dirty ? '먼저 저장하세요.' : undefined}
				onclick={() => act('confirm', {}, '확정했습니다.')}
			>
				<CheckCheck size={15} />확정
			</button>
		{/if}
		<button type="button" class="btn btn-danger" disabled={!canCancel || !head || form.busy || !['confirmed', 'waiting'].includes(status)} onclick={cancelDoc}>
			<Undo2 size={15} />확정 취소
		</button>
	{/snippet}

	<SearchBar
		bind:keyword
		bind:values
		filters={[{ field: 'status', label: '상태', choices: DOC_STATUS.filter((c) => (def.order || !['done', 'closed'].includes(c.value)) && (kind === 'shipment' || c.value !== 'waiting') && (!!def.auto || c.value !== 'draft')) }]}
		placeholder="전표번호, 거래처, 품목으로 찾기"
	>
		<PeriodBar period={data.period} label={def.date} />
	</SearchBar>
	<Grid
		label="{def.name} 목록"
		audit
		rows={shown}
		columns={docListColumns(kind, data.access.price)}
		height={viewport < 850 ? 170 : 230}
		filter={false}
		selected={form.value.id}
		counted={(row) => row.status !== 'canceled'}
		onselect={(row) => row.id !== form.value.id && move(row.id as number)}
		empty="이 기간의 {def.name} 전표가 없습니다. 신규를 눌러 등록하세요."
	/>

	<section class="card flex flex-col gap-3">
		<div class="flex flex-wrap items-center gap-2">
			<h2 class="text-base font-semibold">{head?.no ?? `새 ${def.name}`}</h2>
			{#if head}
				<Badge label={labelOf(DOC_STATUS, head.shown_status)} tone={DOC_STATUS.find((c) => c.value === head.shown_status)?.tone} />
				<span class="note">
					작성 {head.created_name ?? '시스템'}{head.confirmed_name ? `, ${head.auto_confirmed ? '자동확정' : '확정'} ${head.confirmed_name}` : ''}{head.copied_no ? `, ${head.copied_no}에서 복사` : ''}{head.request_date ? `, 검사요청일 ${head.request_date}` : ''}
				</span>
			{/if}
		</div>
		<div class="grid gap-x-8 gap-y-2.5 md:grid-cols-2 xl:grid-cols-3">
			<Field label={def.date} type="date" required disabled={!open} bind:value={form.value.doc_date} error={form.errors.doc_date} />
			{#if def.partner}
				<LookupField
					label={def.partner.label}
					kind="partners"
					filter={def.partner.role}
					required
					disabled={!open || lines.rows.some((r) => r.source_line_id || r.part_id)}
					text={form.value.partner_id ? `${form.value.partner_code} ${form.value.partner_name}` : ''}
					error={form.errors.partner_id}
					onpick={pickPartner}
				/>
			{/if}
			{#each PLACES as { label, key } (key)}
				{const current = $derived(key === 'warehouse_id' ? head?.warehouse_name : head?.to_warehouse_name)}
				{#if open}
					<Field
						{label}
						type="select"
						required
						choices={places.map((w) => ({ value: String(w.id), label: w.name }))}
						bind:value={() => (form.value[key] === null ? null : String(form.value[key])), (v) => (form.value[key] = v ? Number(v) : null)}
						error={form.errors[key]}
					/>
				{:else}
					<Field {label} disabled value={current ?? ''} />
				{/if}
			{/each}
			<Field label="비고" disabled={!open} bind:value={form.value.remark} />
		</div>
	</section>

	<div class="flex flex-wrap items-center gap-2">
		<h2 class="font-semibold">품목</h2>
		<span class="note">
			{#if lines.rows.length > 0}{lines.rows.length}줄{/if}
			{#if open && LOT_HINT[kind]}{LOT_HINT[kind]}{/if}
		</span>
		<div class="ml-auto flex gap-1.5">
			{#if open && selected && selected.lot_mode !== 'none' && columns.some((c) => c.field === 'lot_no' && c.edit)}
				<button type="button" class="btn" onclick={() => lots.open()}>로트 찾기</button>
			{/if}
			{#if sourceName}
				<button type="button" class="btn" disabled={!open || form.busy} onclick={loadSources}><Download size={15} />{sourceName}</button>
			{/if}
			<RowActions
				busy={form.busy}
				addRow={open && filter !== undefined && addRow}
				removeRow={open && lines.targets.length && (() => lines.remove())}
				revertRow={open && lines.revertible && lines.revert}
				copyRow={open && filter !== undefined && kind !== 'production_order' && lines.targets.some((r) => !r.source_line_id) && lines.copy}
			/>
		</div>
	</div>
	<Grid
		label="{def.name} 품목"
		audit
		rows={lines.rows}
		{columns}
		rowKey="key"
		height={kind === 'production_result' && parts.length > 0 && selected ? 170 : data.detail?.parts.length ? 270 : 'fill'}
		filter={false}
		selected={lines.selected}
		onselect={(row) => (lines.selected = String(row.key))}
		onedit={open ? edit : undefined}
		onrows={(keys) => (lines.picked = keys as string[])}
		empty={open ? `품목이 없습니다. ${sourceName ?? ''}${sourceName && filter !== undefined ? '나 ' : ''}${filter !== undefined ? '행추가' : ''}를 누르세요.` : '품목이 없습니다.'}
	/>

	{#if parts.length > 0 && selected}
		<section class="flex flex-col gap-2">
			<h2 class="font-semibold">{selected.source_no} {selected.step_name}에서 차감할 자재</h2>
			<div class="overflow-x-auto rounded-lg border border-line">
				<table class="w-full border-separate border-spacing-0 text-left">
					<thead class="bg-panel text-muted"><tr class="h-8 *:px-3"><th>자재코드</th><th>자재명</th><th class="text-right">차감 수량</th><th class="text-right">가용 재고</th><th>단위</th><th>먼저 쓸 로트</th></tr></thead>
					<tbody>
						{#each parts as part (part.item_id)}
							{const lack = $derived(toQty(part.need) > toQty(part.stock))}
							<tr class="*:border-t *:border-line *:px-3 *:py-1">
								<td>{part.code}</td><td>{part.name}</td><td class="text-right">{showNumber(part.need, 'qty')}</td>
								<td class={['text-right', lack && 'font-semibold text-bad']}>{showNumber(part.stock, 'qty')}</td><td>{part.unit}</td>
								<td>
									{#if part.lot_mode === 'none'}<span class="note">로트 사용안함</span>
									{:else}
										<select
											class="field"
											aria-label="{part.name} 로트"
											value={String(picks[part.item_id] ?? '')}
											onchange={(e) => lines.edit(selected.key, 'lot_picks', { ...picks, [part.item_id]: Number(e.currentTarget.value) || undefined })}
										>
											<option value="">자동(먼저 들어온 로트부터)</option>
											{#each part.lots as lot (lot.id)}<option value={String(lot.id)}>{lot.lot_no} ({showNumber(lot.qty, 'qty')}){lot.expired ? ' 기한 지남' : ''}</option>{/each}
										</select>
									{/if}
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		</section>
	{/if}

	{#if data.detail && data.detail.parts.length > 0}
		<h2 class="font-semibold">{kind === 'production_order' ? '공정과 자재' : '사급대상'}</h2>
		{#if data.detail.steps.length > 0}
			<Grid label="공정" audit rows={data.detail.steps.map(made)} columns={STEPS} height={150} filter={false} />
		{/if}
		<Grid label={kind === 'production_order' ? '자재' : '사급대상'} audit rows={data.detail.parts.map(made)} columns={PARTS} height="fill" filter={false} />
	{/if}
</Screen>
{#if filter !== undefined}
	<Lookup bind:this={items} kind="items" title="품목 찾기" {filter} multiple={kind !== 'production_order'} onpick={addItems} />
{/if}
<Lookup
	bind:this={lots}
	kind="lots"
	title="로트 찾기"
	headers={['로트번호', '날짜', '가용', '불량']}
	filter={`${selected?.item_id ?? 0}${form.value.warehouse_id && kind !== 'sales_return' ? `,${form.value.warehouse_id}` : ''}`}
	onpick={([lot]) => selected && lines.edit(selected.key, 'lot_no', lot.code)}
/>
<SourcePicker bind:this={picker} title={sourceName ?? '불러오기'} columns={sourceColumns(kind)} onpick={pickSources} />
