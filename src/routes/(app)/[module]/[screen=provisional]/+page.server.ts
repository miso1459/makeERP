import { PROVISIONAL_SCREENS } from '#lib/doc-columns.ts';
import type { ScreenId } from '#lib/screens.ts';
import { screenAction } from '#lib/server/action.ts';
import { db } from '#lib/server/db/index.ts';
import { listProvisional, settleProvisional } from '#lib/server/docs/pricing.ts';
import type { RequestEvent } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

type Id = keyof typeof PROVISIONAL_SCREENS;
export const load: PageServerLoad = async ({ params, locals }) => {
	const screen = params.screen as Id;
	const access = locals.permissions![screen];
	return {
		screen,
		rows: await listProvisional(db(), PROVISIONAL_SCREENS[screen]),
		writable: access.scope === 'write'
	};
};
export const actions = {
	save: screenAction((event: RequestEvent) => event.params.screen as ScreenId, 'write', (input, { actor, event }) =>
		settleProvisional(actor, PROVISIONAL_SCREENS[event.params.screen as Id], input)
	)
};
