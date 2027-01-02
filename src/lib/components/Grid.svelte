<script lang="ts" module>
	export type GridRow = Record<string, unknown>;
</script>

<script lang="ts">
	import { untrack, type Snippet } from 'svelte';
	import { compileExcelFilter, renderComponent, SvGrid, type GridColumns, type SvGridApi } from '@svgrid/grid';
	import { page } from '$app/state';
	import { labelOf, type Col } from '#lib/columns.ts';
	import { fitTyped, showNumber } from '#lib/formats.ts';
	import { formats } from '#lib/formats.svelte.ts';
	import { gridText } from '#lib/grid-locale.ts';
	import { columnTotals, selectionStats, type Picked } from '#lib/summary.ts';
	import AuditCell, { type Audit } from './AuditCell.svelte';
	import AuditHead from './AuditHead.svelte';
	import Badge from './Badge.svelte';
	import CheckCell from './CheckCell.svelte';
	import CheckHead from './CheckHead.svelte';

	let {
		rows,
		columns,
		rowKey = 'id',
		selected = null,
		onselect,
		onedit,
		oncheck,
		onrows,
		counted,
		height = 320,
		filter = true,
		paged = false,
		audit = false,
		label,
		empty = '표시할 데이터가 없습니다.',
		note
	}: {
		rows: GridRow[];
		columns: readonly Col[];
		rowKey?: string;
		/** 강조할 행의 키 */
		selected?: unknown;
		onselect?: (row: GridRow) => void;
		/** 셀을 고쳤을 때. 부모가 rows를 바꿔야 반영된다. */
		onedit?: (key: unknown, field: string, value: unknown) => void;
		/** 체크 열을 누르거나, 제목의 전체선택으로 보이는 줄을 모두 바꿀 때. 없으면 체크를 바꿀 수 없다. */
		oncheck?: (keys: unknown[], field: string, value: boolean) => void;
		/** 순번 칸을 끌어 고른 줄의 키. 고른 줄이 없어지면 빈 목록 */
		onrows?: (keys: unknown[]) => void;
		/** 하단 합계에 넣을 줄 */
		counted?: (row: GridRow) => boolean;
		/** fill이면 화면의 남은 높이를 채운다. */
		height?: number | 'fill';
		filter?: boolean;
		paged?: boolean;
		/** 줄마다 등록·수정 정보를 보여 주는 첫 열. 행의 audit을 쓰거나 행으로 만든다. */
		audit?: boolean | ((row: GridRow) => Audit);
		label: string;
		empty?: string;
		/** 그리드 왼쪽 아래의 안내. 아래에 따로 두면 화면 여백이 늘어난다. */
		note?: Snippet;
	} = $props();

	const canEdit = (col: Col, row: GridRow) =>
		!!onedit && col.type !== 'check' && (typeof col.edit === 'function' ? col.edit(row) : !!col.edit);
	/** 포커스 줄의 셀 테두리를 정하는 구분 */
	function cellKind(col: Col, row: GridRow) {
		if (col.type === 'check') return oncheck ? 'cell-edit cell-optional' : 'cell-readonly';
		if (!canEdit(col, row)) return 'cell-readonly';
		return col.required ? 'cell-edit cell-required' : 'cell-edit cell-optional';
	}

	/** 그리드에는 화면 이름으로 바꾼 사본을 준다. 그래야 필터와 정렬이 보이는 글자대로 된다. */
	const display = (col: Col, value: unknown) => {
		if (value === null || value === undefined) return '';
		if (col.choices) return labelOf(col.choices, value);
		if (col.type === 'datetime') return formatTime(value as Date | string);
		return value;
	};
	const formatTime = (value: Date | string) =>
		new Intl.DateTimeFormat('sv-SE', {
			timeZone: 'Asia/Seoul',
			dateStyle: 'short',
			timeStyle: 'short'
		}).format(new Date(value));
	const scaleOf = (col: Col) => (col.as ? formats()[col.as] : undefined);

	const source = $derived(new Map(rows.map((row) => [String(row[rowKey]), row])));
	const data = $derived(
		rows.map(
			(row): Shown => ({
				...Object.fromEntries(columns.map((col) => [col.field, display(col, row[col.field])])),
				__key: String(row[rowKey])
			})
		)
	);
	type Shown = { __key: string; [field: string]: unknown };
	const original = (row: Shown) => source.get(row.__key) ?? {};

	/** 그리드의 열 필터. 합계는 쪽에 상관없이 필터에 걸린 줄 전부를 더한다. */
	type Filter = { id: string; operator: string; value?: string; valueTo?: string; selectedValues?: string[] };
	let filters = $state.raw<Filter[]>([]);
	const filtered = $derived.by(() => {
		const tests = filters.map((f) => {
			const chosen = f.selectedValues && new Set(f.selectedValues);
			const match = chosen ? (v: unknown) => chosen.has(String(v ?? '')) : compileExcelFilter(f as Parameters<typeof compileExcelFilter>[0]);
			return (row: Shown) => match(row[f.id]);
		});
		return data.filter((row) => tests.every((test) => test(row))).map(original);
	});
	const summing = $derived(rows.length > 0 && columns.some((c) => c.sum));
	const totals = $derived(columnTotals(counted ? filtered.filter(counted) : filtered, columns, formats()));
	/** "합계"라고 쓸 첫 글자 열 */
	const title = $derived(columns.find((c) => !c.sum && c.type !== 'check')?.field);

	/** 너비 40은 그리드가 허용하는 최소다. */
	const auditColumn: GridColumns<Shown>[number] = {
		field: '__audit',
		width: 40,
		align: 'center',
		sortable: false,
		editable: false,
		summary: false,
		header: () => renderComponent(AuditHead, {}),
		cell: (ctx) => {
			const row = original(ctx.row.original);
			const value = typeof audit === 'function' ? audit(row) : (row.audit as Audit | null | undefined);
			return value ? renderComponent(AuditCell, { audit: value }) : '';
		}
	};
	const gridColumns: GridColumns<Shown> = $derived([
		...(audit ? [auditColumn] : []),
		...columns.map((col): GridColumns<Shown>[number] => ({
			field: col.field,
			header: col.required ? `${col.header} *` : col.header,
			width: col.width ?? 120,
			align: col.align ?? (col.type === 'number' ? 'right' : 'left'),
			editable: (ctx) => canEdit(col, original(ctx.row.original)),
			summary: col.sum ? () => totals[col.field] ?? '' : col.field === title ? () => '합계' : false,
			cellDataType: col.type === 'number' ? 'number' : 'text',
			editorType: col.choices ? 'select' : col.type === 'date' ? 'date-native' : 'text',
			...(col.choices && { editorOptions: col.choices.map((c) => c.label) }),
			...(col.type === 'number' && { formatter: ({ value }) => showNumber(value, scaleOf(col)) }),
			...(col.choices?.some((c) => c.tone) && {
				cell: (ctx) => {
					const text = String(ctx.getValue() ?? '');
					const tone = col.choices!.find((c) => c.label === text)?.tone;
					return renderComponent(Badge, { label: text, tone });
				}
			}),
			...(col.type === 'check' && {
				header: () =>
					renderComponent(CheckHead, {
						label: col.header,
						count: () => ({ all: oncheck ? rows.length : 0, on: rows.filter((r) => r[col.field]).length }),
						onchange: (value: boolean) => oncheck?.(rows.map((r) => r[rowKey]), col.field, value)
					}),
				cell: (ctx) => {
					const row = original(ctx.row.original);
					return renderComponent(CheckCell, {
						label: col.header,
						checked: !!row[col.field],
						disabled: !oncheck,
						onchange: (value: boolean) => oncheck?.([row[rowKey]], col.field, value)
					});
				}
			}),
			...(onedit && {
				cellClass: (ctx) => cellKind(col, original(ctx.row.original))
			})
		}))
	]);

	let api: SvGridApi<Record<string, never>, Shown> | undefined;
	type Range = [number, number, number, number];
	let ranges = $state.raw<Range[]>([]);
	/** 순번 칸을 끌기 시작한 줄 */
	let from: number | null = null;
	/** 순번으로 고른 범위. 선택이 이것과 달라지면 고른 줄이 없어진 것이다. */
	let rowRange = '';

	function dropRows() {
		if (!rowRange) return;
		rowRange = '';
		onrows?.([]);
	}
	function clear() {
		api?.selectCells([]);
		ranges = [];
		dropRows();
	}
	function rangesChanged(next: Range[]) {
		ranges = next;
		if (JSON.stringify(next) !== rowRange) dropRows();
	}
	function selectRows(to: number) {
		if (!api || from === null) return;
		const range: Range = [Math.min(from, to), 0, Math.max(from, to), gridColumns.length - 1];
		rowRange = JSON.stringify([range]);
		ranges = [range];
		api.selectCells([range]);
		onrows?.(api.getDisplayedRows().slice(range[0], range[2] + 1).map((row) => original(row)[rowKey]));
	}
	/** 순번 칸에는 줄 번호가 없어 같은 줄의 다음 칸에서 읽는다. */
	function rowAt(target: EventTarget | null) {
		const number = (target as Element).closest('td.sv-grid-row-number-cell');
		const cell = number?.closest('tr')?.querySelector<HTMLElement>('td[data-svgrid-row]');
		return cell ? Number(cell.dataset.svgridRow) : null;
	}
	function rowDown(event: PointerEvent) {
		const at = event.button === 0 ? rowAt(event.target) : null;
		if (at === null) return;
		event.preventDefault();
		event.stopPropagation();
		from = at;
		selectRows(at);
	}
	function rowOver(event: PointerEvent) {
		const at = from === null ? null : rowAt(event.target);
		if (at !== null) selectRows(at);
	}

	const stats = $derived.by(() => {
		if (!ranges.length) return null;
		// 고른 범위는 화면의 줄과 열 순서다.
		const shown = (api?.getDisplayedRows() ?? []) as Shown[];
		const offset = audit ? 1 : 0;
		const cells = new Map<string, Picked>();
		for (const [top, left, bottom, right] of ranges)
			for (let r = top; r <= bottom; r++)
				for (let c = Math.max(left, offset); c <= right; c++) {
					const col = columns[c - offset];
					if (shown[r] && col && col.type !== 'check') cells.set(`${r}:${c}`, { col, value: original(shown[r])[col.field] });
				}
		return selectionStats([...cells.values()], formats());
	});

	// 선택은 줄의 위치라서, 줄 구성이 바뀌거나 다른 화면으로 가면 해제한다.
	const shape = $derived(JSON.stringify([page.url.pathname, data.map((r) => r.__key)]));
	$effect(() => {
		void shape;
		untrack(clear);
	});

	function edited(event: { columnId: string; newValue: unknown; row: Shown }) {
		const col = columns.find((c) => c.field === event.columnId);
		if (!col || !onedit) return;
		const text = String(event.newValue ?? '').trim();
		const value = col.choices
			? (col.choices.find((c) => c.label === text)?.value ?? '')
			: col.type === 'date'
				? text.slice(0, 10)
				: col.as
					? fitTyped(text, scaleOf(col)!)
					: text;
		onedit(original(event.row)[rowKey], col.field, value);
	}
</script>

<svelte:window onpointerup={() => (from = null)} />

<div class={['erp-grid-box', height === 'fill' && 'fill', paged && 'paged']}>
<div
	class="erp-grid"
	style:height={height === 'fill' ? undefined : `${height}px`}
	onpointerdowncapture={rowDown}
	onpointerover={rowOver}
	role="presentation"
>
	<SvGrid
		{data}
		columns={gridColumns}
		gridLabel={label}
		localization={{ text: gridText }}
		getRowId={(row: Shown) => row.__key}
		sortable
		filterable={filter}
		filterMode={filter ? 'row' : 'none'}
		editable={!!onedit}
		enableInlineEditing={!!onedit}
		selectionMode="cell"
		moveCells={false}
		pageable={paged}
		pageSize={50}
		pageSizeOptions={[50, 100, 300]}
		rowHeight={28}
		containerHeight="100%"
		columnResize
		columnVirtualization={false}
		showRowNumbers
		rowNumberWidth={44}
		zebraRows
		emptyMessage={empty}
		rowClass={({ row }: { row: Shown }) => (row.__key === String(selected) ? 'row-on' : '')}
		onRowClick={({ row }: { row: Shown }) => onselect?.(original(row))}
		onCellValueChange={edited}
		summary={summing}
		enableCellSelection
		onApiReady={(ready) => (api = ready)}
		onCellSelectionChange={rangesChanged}
		onSortingChange={clear}
		onPaginationChange={clear}
		onFiltersChange={(next) => {
			filters = next.columns as Filter[];
			clear();
		}}
	/>
</div>
<div class="stats" role="group" aria-label="선택 집계">
	{#each stats ?? [] as [name, value] (name)}<span><span class="note">{name}</span> {value}</span>{/each}
	{#if note}<span class="note remark">{@render note()}</span>{/if}
</div>
</div>

<style>
	.erp-grid-box {
		position: relative;
		display: flex;
		min-width: 0;
		flex-direction: column;
	}
	.erp-grid-box.fill {
		min-height: 120px;
		flex: 1 1 0;
	}
	.erp-grid-box.fill .erp-grid {
		min-height: 0;
		flex: 1 1 0;
	}
	.stats {
		display: flex;
		min-height: 18px;
		gap: 16px;
		padding: 0 4px;
		font-size: 13px;
		line-height: 18px;
		white-space: nowrap;
		overflow: hidden;
	}
	/* 화면을 채우는 그리드는 보일 것이 없으면 집계 줄을 접어 아래 여백을 없앤다. */
	.fill .stats {
		min-height: 0;
	}
	.remark {
		min-width: 0;
		font-size: 13px;
		white-space: normal;
	}
	/* 쪽 이동 줄의 왼쪽은 비어 있어 집계와 안내를 그 자리에 겹친다. */
	.paged .stats {
		position: absolute;
		bottom: 1px;
		left: 8px;
		max-width: calc(100% - 470px);
		min-height: 34px;
		align-items: center;
	}
	.erp-grid :global(.sv-grid-pagination) {
		min-height: 34px;
		padding-block: 2px;
	}
	/* 자료가 적어도 합계 줄은 그리드 바닥에 둔다. */
	.erp-grid :global(.sv-grid-table) {
		display: flex;
		min-height: 100%;
		flex-direction: column;
	}
	.erp-grid :global(.sv-grid-foot) {
		margin-top: auto;
	}
	/* 행 필터는 열의 filterable 설정을 따르지 않아 이력 열의 칸을 감춘다. */
	.erp-grid :global(.sv-grid-filter-row-control:has([data-svgrid-filter-col='__audit'])) {
		visibility: hidden;
	}
	.erp-grid :global(.sv-grid-summary-column) {
		text-align: right;
	}
	.erp-grid {
		overflow: hidden;
		border: 1px solid var(--line);
		border-radius: 8px;
		--sg-bg: var(--bg);
		--sg-fg: var(--fg);
		--sg-muted: var(--muted);
		--sg-border: var(--line);
		--sg-header-bg: var(--panel);
		--sg-header-fg: var(--muted);
		--sg-row-alt-bg: var(--panel);
		--sg-font: var(--font-sans);
	}
	.erp-grid :global(.row-on td) {
		background: var(--selected) !important;
		font-weight: 600;
	}
	.erp-grid :global(.sv-grid-filter-row-control input::placeholder) {
		color: transparent;
	}
	/* 체크 열은 정렬할 일이 없어 제목의 단추를 감추고 전체선택만 둔다. */
	.erp-grid :global(.sv-grid-header-custom ~ .sv-grid-col-menu-btn) {
		display: none;
	}
	/* 제목에는 너비를 바꾸는 손잡이 자리가 있어, 아래 단추와 가운데를 맞춘다. */
	.erp-grid :global(.audit-head) {
		margin-left: 11px;
	}
	.erp-grid :global(td.cell-edit) {
		background: color-mix(in oklab, var(--info-bg) 35%, var(--bg));
	}
	/* 포커스 줄은 강조색이 바탕을 덮으므로 필수(주황), 선택(파랑), 읽기전용(회색 바탕)을 다시 구분한다. */
	.erp-grid :global(tr:is(.row-on, :has(.sv-grid-cell-active)) td:is(.cell-required, .cell-optional)) {
		background: var(--bg) !important;
		outline: 1px solid var(--accent);
		outline-offset: -1px;
	}
	.erp-grid :global(tr:is(.row-on, :has(.sv-grid-cell-active)) td.cell-required) {
		outline: 2px solid var(--required);
		outline-offset: -2px;
	}
	.erp-grid :global(tr:is(.row-on, :has(.sv-grid-cell-active)) td.cell-readonly) {
		background: var(--field) !important;
	}
	.erp-grid :global(tr td.sv-grid-cell-active.cell-optional) {
		outline-width: 2px;
		outline-offset: -2px;
	}
	.erp-grid :global(tr td.sv-grid-cell-active.cell-required) {
		outline-width: 3px;
		outline-offset: -3px;
	}
</style>
