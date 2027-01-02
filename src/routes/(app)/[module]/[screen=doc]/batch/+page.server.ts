import { error, type RequestEvent } from '@sveltejs/kit';
import { and, asc, eq } from 'drizzle-orm';
import { docKindOf, type DocKindId } from '#lib/doc-kinds.ts';
import { readPeriod } from '#lib/period.ts';
import type { ScreenId } from '#lib/screens.ts';
import { screenAction } from '#lib/server/action.ts';
import { db } from '#lib/server/db/index.ts';
import { warehouses } from '#lib/server/db/schema.ts';
import { saveBatch } from '#lib/server/docs/batch.ts';
import { listSources, SOURCE_LIMIT } from '#lib/server/docs/queries.ts';
import { today } from '#lib/server/input.ts';
import type { PageServerLoad } from './$types';

/** 일괄 처리가 없는 전표는 404 */
const kindOf = (params: Partial<Record<string, string>>): DocKindId => {
	const kind = docKindOf(params.screen!)!;
	if (!kind.batch) error(404, '없는 화면입니다.');
	return kind.id;
};

export const load: PageServerLoad = async ({ params, locals, url }) => {
	const kind = kindOf(params);
	const now = today();
	// 반품할 수 있는 입고와 출고는 계속 쌓이므로 기간으로 좁힌다.
	const period = kind.endsWith('_return') ? readPeriod(url, now) : null;
	const rows = await listSources(db(), kind, { partner_id: null, warehouse_id: null, date: '9999-12-31', price: false, batch: period ?? {} });
	return {
		kind,
		rows,
		period,
		cut: rows.length >= SOURCE_LIMIT,
		warehouses: await db()
			.select({ id: warehouses.id, name: warehouses.name })
			.from(warehouses)
			.where(and(eq(warehouses.is_active, true), eq(warehouses.kind, 'own')))
			.orderBy(asc(warehouses.code)),
		today: now,
		/** 홈의 "납기 지난" 할일에서 왔으면 납기 조건을 어제까지로 채운다. */
		until: url.searchParams.get('late') ? new Date(Date.parse(now) - 86_400_000).toISOString().slice(0, 10) : '',
		writable: locals.permissions![params.screen as ScreenId].scope === 'write'
	};
};

export const actions = {
	save: screenAction((event: RequestEvent) => event.params.screen as ScreenId, 'write', (input, { actor, access, event }) =>
		saveBatch({ actor, access }, kindOf(event.params), input)
	)
};
