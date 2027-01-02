import { noted, screenAction } from '#lib/server/action.ts';
import { db } from '#lib/server/db/index.ts';
import { baseUnits, listConversions, removeConversion, saveConversion } from '#lib/server/master/units.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => ({
	rows: await listConversions(db()),
	bases: await baseUnits(db()),
	writable: locals.permissions!['unit-conversions'].scope === 'write'
});

export const actions = {
	save: screenAction('unit-conversions', 'write', (input, { actor }) => noted((notes) => saveConversion(actor, input, notes))),
	remove: screenAction('unit-conversions', 'write', (input, { actor }) => noted((notes) => removeConversion(actor, input, notes)))
};
