import { screenAction } from '#lib/server/action.ts';
import { db } from '#lib/server/db/index.ts';
import { listItems, removeItem, saveItem } from '#lib/server/master/items.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => ({
	rows: await listItems(db()),
	writable: locals.permissions!['items'].scope === 'write'
});

export const actions = {
	save: screenAction('items', 'write', (input, { actor }) => saveItem(actor, input)),
	remove: screenAction('items', 'write', (input, { actor }) => removeItem(actor, input))
};
