<script lang="ts">
	import { DOC_STATUS, labelOf } from '#lib/columns.ts';
	import { showNumber, type NumberKind } from '#lib/formats.ts';
	import { docKind } from '#lib/doc-kinds.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const def = $derived(docKind(data.kind));
	const shipment = $derived(data.kind === 'shipment');
	const total = $derived(data.lines.reduce((sum, l) => sum + Number(l.amount ?? 0), 0));
	/** 인쇄물에는 ≈ 표시를 넣지 않는다. */
	const comma = (value: unknown, kind: NumberKind) => showNumber(value, data.formats[kind]).replace('≈', '');
	const ready = $derived(data.head.status === 'confirmed');
</script>

<svelte:head><title>{data.title} {data.head.no}</title></svelte:head>

<div class="sheet">
	<div class="no-print mb-6 flex items-center gap-3">
		<button type="button" class="btn btn-primary" onclick={() => window.print()}>인쇄</button>
		<span class="note">PDF로 저장하려면 인쇄 창에서 프린터를 "PDF로 저장"으로 고르세요.</span>
	</div>
	<h1>{data.title}</h1>
	{#if !ready}<p class="draft">{labelOf(DOC_STATUS, data.head.status)} 상태의 전표입니다.</p>{/if}
	<div class="parties">
		<dl>
			<dt>{def.partner!.label}</dt><dd><b>{data.partner.name}</b> 귀중</dd>
			{#if data.partner.biz_no}<dt>사업자번호</dt><dd>{data.partner.biz_no}</dd>{/if}
			<dt>전표번호</dt><dd>{data.head.no}</dd>
			<dt>{def.date}</dt><dd>{data.head.doc_date}</dd>
		</dl>
		<dl>
			<dt>상호</dt><dd><b>{data.company?.name ?? ''}</b></dd>
			<dt>사업자번호</dt><dd>{data.company?.biz_no ?? ''}</dd>
			<dt>대표자</dt><dd>{data.company?.ceo ?? ''}</dd>
			<dt>주소</dt><dd>{data.company?.address ?? ''}</dd>
			<dt>연락처</dt><dd>{data.company?.phone ?? ''}</dd>
		</dl>
	</div>
	<table>
		<thead>
			<tr>
				<th>번호</th><th>품목코드</th><th>품목명</th><th>규격</th><th>단위</th><th>수량</th>
				{#if data.price}<th>단가</th><th>금액</th>{/if}
				<th>{shipment ? '로트번호' : '납기'}</th><th>비고</th>
			</tr>
		</thead>
		<tbody>
			{#each data.lines as line, i (line.id)}
				<tr>
					<td class="center">{i + 1}</td><td>{line.item_code}</td><td>{line.item_name}</td><td>{line.spec}</td><td class="center">{line.unit}</td>
					<td class="right">{comma(line.qty, 'qty')}</td>
					{#if data.price}
						<td class="right">{comma(line.price, 'price')}{line.price_kind === 'provisional' ? ' (가단가)' : ''}</td>
						<td class="right">{comma(line.amount, 'amount')}</td>
					{/if}
					<td class="center">{(shipment ? line.used_lots : line.due_date) ?? ''}</td><td>{line.remark}</td>
				</tr>
			{/each}
		</tbody>
		{#if data.price}
			<tfoot><tr><td colspan="7" class="center">합계 (부가세 별도)</td><td class="right">{comma(total.toFixed(2), 'amount')}</td><td colspan="2"></td></tr></tfoot>
		{/if}
	</table>
	{#if data.head.remark}<p class="mt-4">비고: {data.head.remark}</p>{/if}
	{#if shipment}<p class="mt-10 text-right">인수자 ____________________ (서명)</p>{/if}
</div>

<style>
	.sheet {
		margin: 0 auto;
		max-width: 210mm;
		min-height: 100vh;
		background: #fff;
		padding: 15mm;
		color: #000;
		color-scheme: light;
	}
	h1 {
		margin-bottom: 20px;
		text-align: center;
		font-size: 26px;
		font-weight: 700;
		letter-spacing: 0.3em;
	}
	.draft {
		margin-bottom: 12px;
		text-align: center;
		font-weight: 600;
		color: #a50008;
	}
	.parties {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 24px;
		margin-bottom: 20px;
	}
	dl {
		display: grid;
		grid-template-columns: 80px 1fr;
		align-content: start;
		gap: 4px 8px;
	}
	dt {
		color: #555;
	}
	table {
		width: 100%;
		border-collapse: collapse;
		font-size: 12px;
	}
	th,
	td {
		border: 1px solid #888;
		padding: 5px 6px;
	}
	th,
	tfoot td {
		background: #f2f2f2;
		font-weight: 600;
	}
	tr {
		break-inside: avoid;
	}
	.center {
		text-align: center;
	}
	.right {
		text-align: right;
		white-space: nowrap;
	}
	@media print {
		.no-print {
			display: none !important;
		}
		.sheet {
			max-width: none;
			padding: 0;
		}
	}
	@page {
		size: A4;
		margin: 12mm;
	}
</style>
