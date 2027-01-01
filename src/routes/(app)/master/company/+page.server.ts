import { screenAction } from '#lib/server/action.ts';
import { db } from '#lib/server/db/index.ts';
import { readCompany, saveCompany } from '#lib/server/master/company.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => ({
	company: await readCompany(db()),
	writable: locals.permissions!.company.scope === 'write'
});

export const actions = {
	save: screenAction('company', 'write', (input, { actor }) => saveCompany(actor, input))
};
