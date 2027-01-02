import { screenAction } from '#lib/server/action.ts';
import { db } from '#lib/server/db/index.ts';
import { listWarehouses, removeWarehouse, saveWarehouse } from '#lib/server/master/warehouses.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => ({
	rows: await listWarehouses(db()),
	writable: locals.permissions!['warehouses'].scope === 'write'
});

export const actions = {
	save: screenAction('warehouses', 'write', (input, { actor }) => saveWarehouse(actor, input)),
	remove: screenAction('warehouses', 'write', (input, { actor }) => removeWarehouse(actor, input))
};
