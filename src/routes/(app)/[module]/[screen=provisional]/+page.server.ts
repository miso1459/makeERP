import { PROVISIONAL_SCREENS } from '#lib/doc-columns.ts';
import type { ScreenId } from '#lib/screens.ts';
import { screenAction } from '#lib/server/action.ts';
import { db } from '#lib/server/db/index.ts';
import { listProvisional, settleProvisional } from '#lib/server/docs/pricing.ts';
import { AppError } from '#lib/server/errors.ts';
import type { RequestEvent } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

type Id = keyof typeof PROVISIONAL_SCREENS;
export const load: PageServerLoad = async ({ params, locals }) => {
	const screen = params.screen as Id;
	const access = locals.permissions![screen];
	return {
		screen,
		rows: await listProvisional(db(), PROVISIONAL_SCREENS[screen]),
		writable: access.scope === 'write' && access.confirm
	};
};
export const actions = {
	save: screenAction((event: RequestEvent) => event.params.screen as ScreenId, 'write', async (input, { actor, access, event }) => {
		if (!access.confirm) throw new AppError('확정할 권한이 없습니다.', {}, 403);
		return settleProvisional(actor, PROVISIONAL_SCREENS[event.params.screen as Id], input);
	})
};
