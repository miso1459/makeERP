<script lang="ts" module>
	export type GridRow = Record<string, unknown>;
</script>

<script lang="ts">
	import { renderComponent, SvGrid, type GridColumns } from '@svgrid/grid';
	import { labelOf, type Col } from '#lib/columns.ts';
	import { fitTyped, showNumber } from '#lib/formats.ts';
	import { formats } from '#lib/formats.svelte.ts';
	import { gridText } from '#lib/grid-locale.ts';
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
		height = 320,
		filter = true,
		paged = false,
		audit = false,
		label,
		empty = '표시할 데이터가 없습니다.'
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
		height?: number | string;
		filter?: boolean;
		paged?: boolean;
		/** 줄마다 등록·수정 정보를 보여 주는 첫 열. 행의 audit을 쓰거나 행으로 만든다. */
		audit?: boolean | ((row: GridRow) => Audit);
		label: string;
		empty?: string;
	} = $props();

	const canEdit = (col: Col, row: GridRow) =>
		!!onedit && col.type !== 'check' && (typeof col.edit === 'function' ? col.edit(row) : !!col.edit);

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

	/** 너비 40은 그리드가 허용하는 최소다. */
	const auditColumn: GridColumns<Shown>[number] = {
		field: '__audit',
		width: 40,
		align: 'center',
		sortable: false,
		editable: false,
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
				cellClass: (ctx) => (canEdit(col, original(ctx.row.original)) ? 'cell-edit' : '')
			})
		}))
	]);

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

<div class="erp-grid" style:height={typeof height === 'number' ? `${height}px` : height}>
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
	/>
</div>

<style>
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
</style>
