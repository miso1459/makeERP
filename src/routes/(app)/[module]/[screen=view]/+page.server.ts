import { db } from '#lib/server/db/index.ts';
import { readView } from '#lib/server/queries/views.ts';
import type { ViewId } from '#lib/views.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params, locals, url }) => {
	const id = params.screen as ViewId;
	const { price } = locals.permissions![id];
	return { id, price, ...(await readView(db(), id, url, price)) };
};
