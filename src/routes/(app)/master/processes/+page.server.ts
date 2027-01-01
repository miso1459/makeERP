import { screenAction } from '#lib/server/action.ts';
import { db } from '#lib/server/db/index.ts';
import { processCodes } from '#lib/server/master/codes.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => ({
	rows: await processCodes.list(db()),
	writable: locals.permissions!['processes'].scope === 'write'
});

export const actions = {
	save: screenAction('processes', 'write', (input, { actor }) => processCodes.save(actor, input)),
	remove: screenAction('processes', 'write', (input, { actor }) => processCodes.remove(actor, input))
};
