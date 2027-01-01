import { screenAction } from '#lib/server/action.ts';
import { db } from '#lib/server/db/index.ts';
import { listRoles, removeRole, saveRole } from '#lib/server/system/roles.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => ({
	rows: await listRoles(db()),
	writable: locals.permissions!.roles.scope === 'write'
});

export const actions = {
	save: screenAction('roles', 'write', (input, { actor }) => saveRole(actor, input)),
	remove: screenAction('roles', 'write', (input, { actor }) => removeRole(actor, input))
};
