import { screenAction } from '#lib/server/action.ts';
import { db } from '#lib/server/db/index.ts';
import { listRequirements } from '#lib/server/queries/production.ts';

export const actions = {
	query: screenAction('requirements', 'read', (input) => listRequirements(db(), input))
};
