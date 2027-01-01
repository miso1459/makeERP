import { asc } from 'drizzle-orm';
import { screenAction } from '#lib/server/action.ts';
import { lockRow, save } from '#lib/server/crud.ts';
import { db } from '#lib/server/db/index.ts';
import { partners, users } from '#lib/server/db/schema.ts';
import { listUsers, removeUser, resetMfa, roleChoices, saveUser } from '#lib/server/system/users.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => ({
	rows: await listUsers(db()),
	roles: await roleChoices(db()),
	partners: await db()
		.select({ id: partners.id, name: partners.name })
		.from(partners)
		.orderBy(asc(partners.name)),
	writable: locals.permissions!.users.scope === 'write'
});

export const actions = {
	save: screenAction('users', 'write', (input, { actor }) => saveUser(actor, input)),
	remove: screenAction('users', 'write', (input, { actor }) => removeUser(actor, input)),
	resetMfa: screenAction('users', 'write', (input, { actor }) =>
		save(async (tx) => {
			const user = await lockRow(tx, users, Number(input.id), Number(input.version));
			await resetMfa(tx, actor, user.id);
		})
	)
};
