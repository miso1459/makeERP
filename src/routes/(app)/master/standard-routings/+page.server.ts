import { noted, screenAction } from '#lib/server/action.ts';
import { db } from '#lib/server/db/index.ts';
import { processCodes } from '#lib/server/master/codes.ts';
import { listStandardLines, listStandards, removeStandard, saveStandard } from '#lib/server/master/routing.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	const lists = await listStandards(db());
	const list = lists.find((l) => l.id === Number(url.searchParams.get('id'))) ?? null;
	return {
		lists,
		list,
		lines: list ? await listStandardLines(db(), list.id) : [],
		processes: await processCodes.list(db()),
		writable: locals.permissions!['standard-routings'].scope === 'write'
	};
};

export const actions = {
	save: screenAction('standard-routings', 'write', (input, { actor }) => noted((notes) => saveStandard(actor, input, notes))),
	remove: screenAction('standard-routings', 'write', (input, { actor }) => removeStandard(actor, input))
};
