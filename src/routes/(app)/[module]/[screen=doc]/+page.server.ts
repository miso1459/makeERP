import { asc, eq } from 'drizzle-orm';
import { docKindOf, isAuto, type DocKindId } from '#lib/doc-kinds.ts';
import { readPeriod } from '#lib/period.ts';
import type { ScreenId } from '#lib/screens.ts';
import { screenAction } from '#lib/server/action.ts';
import { db } from '#lib/server/db/index.ts';
import { defect_types, warehouses } from '#lib/server/db/schema.ts';
import { cancelDoc, closeDoc, confirmDoc, removeDoc, saveDoc } from '#lib/server/docs/core.ts';
import { fillDoc } from '#lib/server/docs/fill.ts';
import { listDocs, listSources, previewParts, pricesOn, readDoc, readOrderDetail } from '#lib/server/docs/queries.ts';
import { AppError } from '#lib/server/errors.ts';
import { Input, today } from '#lib/server/input.ts';
import { loadSettings } from '#lib/server/settings.ts';
import type { RequestEvent } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

const kindOf = (event: { params: Partial<Record<string, string>> }): DocKindId => docKindOf(event.params.screen!)!.id;
const screenOf = (event: RequestEvent) => event.params.screen as ScreenId;

export const load: PageServerLoad = async ({ params, locals, url }) => {
	const kind = kindOf({ params });
	const access = locals.permissions![params.screen as ScreenId];
	const now = today();
	const period = readPeriod(url, now);
	const doc = await readDoc(db(), kind, Number(url.searchParams.get('id')), access);
	return {
		kind,
		period,
		rows: await listDocs(db(), kind, { ...period, price: access.price }),
		doc,
		fill: access.scope === 'write' ? await fillDoc(db(), kind, url.searchParams) : null,
		detail: doc && (await readOrderDetail(db(), kind, doc.lines.map((l) => l.id as number), access.price)),
		warehouses: await db()
			.select({ id: warehouses.id, name: warehouses.name, kind: warehouses.kind })
			.from(warehouses)
			.where(eq(warehouses.is_active, true))
			.orderBy(asc(warehouses.kind), asc(warehouses.code)),
		defects: (await db().select().from(defect_types).orderBy(asc(defect_types.code)))
			.filter((d) => d.is_active || doc?.lines.some((l) => l.defect_type_id === d.id))
			.map((d) => ({ value: String(d.id), label: d.name })),
		today: now,
		access,
		auto: isAuto(kind, (await loadSettings(db())).auto_confirm),
		mine: !doc || doc.head.created_by === locals.user!.id || access.editOthers
	};
};

const target = (data: Record<string, unknown>) => {
	const input = new Input(data);
	const t = [input.id('id', '전표'), input.int('version', '버전', { max: 2 ** 31 })] as const;
	input.done();
	return t;
};

export const actions = {
	save: screenAction(screenOf, 'write', (input, { actor, access, event }) => saveDoc({ actor, access }, kindOf(event), input)),
	confirm: screenAction(screenOf, 'write', (input, { actor, access, event }) => confirmDoc({ actor, access }, kindOf(event), ...target(input))),
	cancel: screenAction(screenOf, 'write', (input, { actor, access, event }) => cancelDoc({ actor, access }, kindOf(event), ...target(input))),
	remove: screenAction(screenOf, 'write', (input, { actor, access, event }) => removeDoc({ actor, access }, kindOf(event), ...target(input))),
	close: screenAction(screenOf, 'write', (input, { actor, access, event }) =>
		closeDoc({ actor, access }, kindOf(event), ...target(input), input.closed === true)
	),
	/** 불러올 수 있는 줄 */
	sources: screenAction(screenOf, 'read', (data, { access, event }) => {
		const input = new Input(data);
		const filter = {
			partner_id: input.optionalId('partner_id', '거래처'),
			warehouse_id: input.optionalId('warehouse_id', '창고'),
			date: input.date('doc_date', '일자'),
			price: access.price
		};
		input.done();
		return listSources(db(), kindOf(event), filter);
	}),
	/** 고른 품목과 단위의 그날 단가 */
	prices: screenAction(screenOf, 'read', async (data, { access, event }) => {
		const input = new Input(data);
		const partner = input.optionalId('partner_id', '거래처');
		const date = input.date('doc_date', '일자');
		input.done();
		const rows = (Array.isArray(data.rows) ? data.rows : []).slice(0, 2000).map((r) => ({ item_id: Number(r?.item_id), unit: String(r?.unit ?? '') }));
		if (!rows.every((r) => Number.isSafeInteger(r.item_id))) throw new AppError('품목을 다시 고르세요.');
		return pricesOn(db(), kindOf(event), partner, rows, date, access.price);
	}),
	/** 공정 실적이 차감할 부품 */
	parts: screenAction(screenOf, 'read', async (data) => {
		const input = new Input(data);
		const step = input.id('step_id', '공정');
		const qty = input.decimal('total', '수량');
		const date = input.date('doc_date', '일자');
		input.done();
		return previewParts(db(), step, qty, date);
	})
};
