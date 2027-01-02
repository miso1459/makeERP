import { noted, screenAction } from '#lib/server/action.ts';
import { db } from '#lib/server/db/index.ts';
import { listItemUnits, removeItemUnit, saveItemUnit } from '#lib/server/master/units.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => ({
	rows: await listItemUnits(db()),
	writable: locals.permissions!['item-units'].scope === 'write'
});

export const actions = {
	save: screenAction('item-units', 'write', (input, { actor }) => noted((notes) => saveItemUnit(actor, input, notes))),
	remove: screenAction('item-units', 'write', (input, { actor }) => noted((notes) => removeItemUnit(actor, input, notes)))
};
