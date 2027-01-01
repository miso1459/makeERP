import { screenAction } from '#lib/server/action.ts';
import { db } from '#lib/server/db/index.ts';
import { listPartners, removePartner, savePartner } from '#lib/server/master/partners.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => ({
	rows: await listPartners(db()),
	writable: locals.permissions!['partners'].scope === 'write'
});

export const actions = {
	save: screenAction('partners', 'write', (input, { actor }) => savePartner(actor, input)),
	remove: screenAction('partners', 'write', (input, { actor }) => removePartner(actor, input))
};
