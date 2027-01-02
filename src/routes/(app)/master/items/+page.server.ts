import { noted, screenAction } from '#lib/server/action.ts';
import { db } from '#lib/server/db/index.ts';
import { listItems, removeItem, saveItem } from '#lib/server/master/items.ts';
import { listStandards } from '#lib/server/master/routing.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => ({
	rows: await listItems(db()),
	standards: (await listStandards(db())).map(({ id, name, is_active }) => ({ id, name, is_active })),
	writable: locals.permissions!['items'].scope === 'write'
});

export const actions = {
	save: screenAction('items', 'write', (input, { actor }) => noted((notes) => saveItem(actor, input, notes))),
	remove: screenAction('items', 'write', (input, { actor }) => removeItem(actor, input))
};
