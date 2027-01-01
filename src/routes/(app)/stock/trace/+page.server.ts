import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { items, lots } from '#lib/server/db/schema.ts';
import { traceLot } from '#lib/server/stock/trace.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url }) => {
	const id = Number(url.searchParams.get('lot'));
	const [lot] = Number.isSafeInteger(id) && id > 0
		? await db()
				.select({ id: lots.id, lot_no: lots.lot_no, made_date: lots.made_date, expiry: lots.expiry, item_id: items.id, item_code: items.code, item_name: items.name })
				.from(lots)
				.innerJoin(items, eq(items.id, lots.item_id))
				.where(eq(lots.id, id))
		: [];
	return { lot: lot ?? null, rows: lot ? await traceLot(db(), lot.id) : [] };
};
