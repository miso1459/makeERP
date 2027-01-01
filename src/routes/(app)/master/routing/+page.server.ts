import { screenAction } from '#lib/server/action.ts';
import { db } from '#lib/server/db/index.ts';
import { processCodes } from '#lib/server/master/codes.ts';
import { findItem } from '#lib/server/master/items.ts';
import { listRouting, saveRouting } from '#lib/server/master/routing.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	const item = await findItem(db(), Number(url.searchParams.get('item')));
	return {
		item,
		lines: item ? await listRouting(db(), item.id) : [],
		processes: await processCodes.list(db()),
		writable: locals.permissions!.routing.scope === 'write'
	};
};

export const actions = {
	save: screenAction('routing', 'write', (input, { actor }) => saveRouting(actor, input))
};
