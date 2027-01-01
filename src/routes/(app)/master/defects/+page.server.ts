import { screenAction } from '#lib/server/action.ts';
import { db } from '#lib/server/db/index.ts';
import { defectCodes } from '#lib/server/master/codes.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => ({
	rows: await defectCodes.list(db()),
	writable: locals.permissions!['defects'].scope === 'write'
});

export const actions = {
	save: screenAction('defects', 'write', (input, { actor }) => defectCodes.save(actor, input)),
	remove: screenAction('defects', 'write', (input, { actor }) => defectCodes.remove(actor, input))
};
