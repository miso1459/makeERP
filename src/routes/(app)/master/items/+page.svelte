<script lang="ts">
	import { ACTIVE, CATEGORY, ISSUE_METHOD, LIST_COLUMNS, LOT_DATE, LOT_MODE, PROCUREMENT } from '#lib/columns.ts';
	import AuditCell, { type Audit } from '#lib/components/AuditCell.svelte';
	import Field from '#lib/components/Field.svelte';
	import MasterScreen from '#lib/components/MasterScreen.svelte';
	import { X } from '@lucide/svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	type Unit = { id: number | null; unit: string; factor: string; audit: Audit | null };
	const blank = () => ({
		id: null as number | null,
		version: 1,
		code: '',
		name: '',
		spec: '',
		category: null as string | null,
		unit: 'EA',
		procurement: null as string | null,
		issue_method: null as string | null,
		allow_negative: false,
		inspect_in: false,
		inspect_final: false,
		inspect_ship: false,
		lot_mode: 'none',
		lot_date_format: null as string | null,
		lot_use_seq: null as boolean | null,
		shelf_days: null as string | null,
		safety_stock: null as string | null,
		is_active: true,
		remark: '',
		units: [] as Unit[]
	});
	type Item = ReturnType<typeof blank>;

	function lotExample(item: Item) {
		if (item.lot_mode === 'none') return '관리하지 않음';
		if (item.lot_mode === 'manual') return '입고나 생산할 때 직접 입력';
		const day = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(new Date()).replaceAll('-', '');
		return (item.lot_date_format === 'YYMMDD' ? day.slice(2) : day) + (item.lot_use_seq ? '-001' : '');
	}
	function setLotMode(item: Item, mode: string) {
		item.lot_mode = mode;
		item.lot_date_format = mode === 'auto' ? (item.lot_date_format ?? 'YYYYMMDD') : null;
		item.lot_use_seq = mode === 'auto' ? (item.lot_use_seq ?? true) : null;
	}
	function setProcurement(item: Item, value: string | null) {
		item.procurement = value;
		item.issue_method = value === 'make' ? (item.issue_method ?? 'by_process') : null;
	}
</script>

<MasterScreen
	id="items"
	noun="품목"
	rows={data.rows}
	columns={LIST_COLUMNS.items}
	writable={data.writable}
	{blank}
	search={['code', 'name', 'spec']}
	filters={[
		{ field: 'category', label: '품목구분', choices: CATEGORY },
		{ field: 'is_active', label: '사용여부', choices: ACTIVE }
	]}
	copyable={(item) => ({ ...item, code: '', units: item.units.map((u) => ({ ...u, id: null, audit: null })) })}
	rowAction={{
		add: (item) => item.units.push({ id: null, unit: '', factor: '', audit: null }),
		remove: (item) => item.units.pop()
	}}
>
	{#snippet cards(form, locked)}
		{const item = $derived(form.value)}
		<div class="grid gap-4 xl:grid-cols-3">
			<section class="card flex flex-col gap-3">
				<h2 class="text-base font-semibold">품목 정보</h2>
				<Field label="품목코드" required disabled={locked || item.id !== null} bind:value={item.code} error={form.errors.code} />
				<Field label="품목명" required disabled={locked} bind:value={item.name} error={form.errors.name} />
				<Field label="규격" disabled={locked} bind:value={item.spec} error={form.errors.spec} />
				<Field label="품목구분" type="select" required choices={CATEGORY} disabled={locked} bind:value={item.category} error={form.errors.category} />
				<Field label="재고 단위" required disabled={locked} bind:value={item.unit} error={form.errors.unit} />
				<Field
					label="조달구분"
					type="select"
					required
					choices={PROCUREMENT}
					disabled={locked}
					bind:value={() => item.procurement, (value) => setProcurement(item, value)}
					error={form.errors.procurement}
				/>
				<Field
					label="자재 사용 방식"
					type="select"
					required={item.procurement === 'make'}
					blank={item.procurement === 'make' ? undefined : '생산 품목만 선택'}
					choices={ISSUE_METHOD}
					disabled={locked || item.procurement !== 'make'}
					bind:value={item.issue_method}
					error={form.errors.issue_method}
				/>
			</section>
			<section class="card flex flex-col gap-3">
				<h2 class="text-base font-semibold">재고와 검사</h2>
				<Field type="switch" label="마이너스 재고 허용" disabled={locked} bind:value={item.allow_negative} />
				<Field label="안전재고" type="number" disabled={locked} bind:value={item.safety_stock} error={form.errors.safety_stock} />
				<Field type="switch" label="수입검사" hint="입고한 뒤 검사합니다." disabled={locked} bind:value={item.inspect_in} />
				<Field type="switch" label="최종검사" hint="마지막 공정을 마친 뒤 검사합니다." disabled={locked} bind:value={item.inspect_final} />
				<Field type="switch" label="출하검사" hint="출고하기 전에 검사합니다." disabled={locked} bind:value={item.inspect_ship} />
				<Field type="switch" label="사용" hint="끄면 찾기 창에 나오지 않습니다." disabled={locked} bind:value={item.is_active} />
				<Field label="비고" disabled={locked} bind:value={item.remark} error={form.errors.remark} />
			</section>
			<div class="flex flex-col gap-4">
				<section class="card flex flex-col gap-3">
					<h2 class="text-base font-semibold">로트 설정</h2>
					<Field label="로트 관리" type="segment" choices={LOT_MODE} disabled={locked} bind:value={() => item.lot_mode, (mode) => setLotMode(item, mode)} />
					<Field label="날짜형식" type="segment" choices={LOT_DATE} disabled={locked || item.lot_mode !== 'auto'} bind:value={item.lot_date_format} />
					<Field type="switch" label="순번 사용" disabled={locked || item.lot_mode !== 'auto'} bind:value={() => item.lot_use_seq ?? false, (on) => (item.lot_use_seq = on)} />
					<Field label="유효일수" type="number" placeholder="비우면 관리 안 함" disabled={locked} bind:value={item.shelf_days} error={form.errors.shelf_days} />
					<Field label="로트번호 예시" disabled value={lotExample(item)} />
				</section>
				<section class="card flex flex-col gap-2">
					<h2 class="text-base font-semibold">단위환산</h2>
					<p class="note">전표 수량 × 환산값 = 재고 수량. 행추가로 단위를 더합니다.</p>
					{#each item.units as unit, i (unit)}
						<div class="flex items-center gap-2">
							<span>1</span>
							<input class="field" aria-label="단위" placeholder="BOX" disabled={locked} bind:value={unit.unit} />
							<span>=</span>
							<input class="field text-right" aria-label="환산값" placeholder="100" inputmode="decimal" disabled={locked} bind:value={unit.factor} />
							<span class="whitespace-nowrap">{item.unit}</span>
							{#if unit.audit}<AuditCell audit={unit.audit} />{/if}
							<button type="button" class="btn" aria-label="단위 삭제" disabled={locked} onclick={() => item.units.splice(i, 1)}><X size={14} /></button>
						</div>
					{/each}
					{#if form.errors.factor}<p class="text-xs text-bad">{form.errors.factor}</p>{/if}
				</section>
			</div>
		</div>
	{/snippet}
</MasterScreen>
