import { db } from '#lib/server/db/index.ts';
import { homeCounts } from '#lib/server/queries/home.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => ({
	counts: await homeCounts(db(), (screen) => !!locals.permissions![screen].scope)
});
