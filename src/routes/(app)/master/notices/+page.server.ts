import { screenAction } from '#lib/server/action.ts';
import { db } from '#lib/server/db/index.ts';
import { today } from '#lib/server/input.ts';
import { listNotices, removeNotice, saveNotice } from '#lib/server/queries/notices.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => ({
	rows: await listNotices(db()),
	today: today(),
	writable: locals.permissions!.notices.scope === 'write'
});

export const actions = {
	save: screenAction('notices', 'write', (input, { actor }) => saveNotice(actor, input)),
	remove: screenAction('notices', 'write', (input, { actor }) => removeNotice(actor, input))
};
