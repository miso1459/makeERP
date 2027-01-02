import { error, json } from '@sveltejs/kit';
import { and, asc, eq, ilike, inArray, or, sql, type SQL } from 'drizzle-orm';
import { showNumber } from '#lib/formats.ts';
import { loadFormats } from '#lib/server/settings.ts';
import { db } from '#lib/server/db/index.ts';
import { items, partners, processes } from '#lib/server/db/schema.ts';
import type { RequestHandler } from './$types';

const LIMIT = 100;
const PARTNER_ROLE = {
	customer: partners.is_customer,
	supplier: partners.is_supplier,
	subcontractor: partners.is_subcontractor
};

/** 찾기 창 자료. 로그인한 사용자에게 코드, 이름, 규격, 단위만 준다. */
export const GET: RequestHandler = async ({ params, url }) => {
	const words = (url.searchParams.get('q') ?? '').trim().split(/\s+/).filter(Boolean).slice(0, 5);
	const filter = (url.searchParams.get('filter') ?? '').split(',').filter(Boolean);
	const match = (table: typeof items | typeof partners | typeof processes): SQL[] => [
		eq(table.is_active, true),
		...words.map((word) => {
			const like = `%${word.replace(/[\\%_]/g, '\\$&')}%`;
			return or(ilike(table.code, like), ilike(table.name, like))!;
		})
	];

	let rows;
	if (params.kind === 'items')
		rows = await db()
			.select({
				id: items.id,
				code: items.code,
				name: items.name,
				spec: items.spec,
				unit: items.unit,
				procurement: items.procurement,
				lot_mode: items.lot_mode
			})
			.from(items)
			.where(and(...match(items), filter.length ? inArray(items.procurement, filter) : undefined))
			.orderBy(asc(items.code))
			.limit(LIMIT + 1);
	else if (params.kind === 'partners') {
		const roles = filter.filter((f): f is keyof typeof PARTNER_ROLE => f in PARTNER_ROLE);
		rows = await db()
			.select({ id: partners.id, code: partners.code, name: partners.name })
			.from(partners)
			.where(
				and(
					...match(partners),
					roles.length ? or(...roles.map((r) => eq(PARTNER_ROLE[r], true))) : undefined
				)
			)
			.orderBy(asc(partners.code))
			.limit(LIMIT + 1);
	} else if (params.kind === 'processes')
		rows = await db()
			.select({ id: processes.id, code: processes.code, name: processes.name })
			.from(processes)
			.where(and(...match(processes)))
			.orderBy(asc(processes.code))
			.limit(LIMIT + 1);
	else if (params.kind === 'lots') {
		// 조건은 "품목번호,창고번호"다. 창고가 없으면 그 품목의 모든 로트를 찾는다.
		const [item, warehouse] = filter.map(Number);
		if (!Number.isSafeInteger(item) || (warehouse !== undefined && !Number.isSafeInteger(warehouse))) error(400, '품목을 먼저 고르세요.');
		const like = `%${words.join(' ').replace(/[\\%_]/g, '\\$&')}%`;
		rows = (await db().execute(sql`
			select t.id::int as id, t.lot_no as code, '생성 ' || t.made_date || coalesce(', 기한 ' || t.expiry, '') as name,
				trim_scale(coalesce(sum(s.qty) filter (where s.state = 'ok'), 0))::text as spec,
				trim_scale(coalesce(sum(s.qty) filter (where s.state = 'bad'), 0))::text as unit
			from lots t left join stock s on s.lot_id = t.id ${warehouse ? sql`and s.warehouse_id = ${warehouse}` : sql``}
			where t.item_id = ${item} and t.lot_no ilike ${like}
			group by t.id ${warehouse ? sql`having sum(s.qty) <> 0` : sql``} order by t.made_date desc, t.lot_no desc limit ${LIMIT + 1}
		`)) as unknown as { id: number; code: string; name: string; spec: string; unit: string }[];
		const { qty } = await loadFormats(db());
		rows = (rows as { id: number; code: string; name: string; spec: string; unit: string }[]).map((r) => ({ ...r, spec: showNumber(r.spec, qty), unit: showNumber(r.unit, qty) }));
	} else error(404, '없는 자료입니다.');

	return json({ rows: rows.slice(0, LIMIT), more: rows.length > LIMIT });
};
