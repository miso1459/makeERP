import { CLOSING_SCREENS } from '#lib/doc-columns.ts';
import type { ScreenId } from '#lib/screens.ts';
import { screenAction } from '#lib/server/action.ts';
import { db } from '#lib/server/db/index.ts';
import { cancelClosing, lastClosing, listCandidates, listClosingLines, listClosings, listOpenPartners, saveClosing } from '#lib/server/docs/closing.ts';
import { AppError } from '#lib/server/errors.ts';
import { today } from '#lib/server/input.ts';
import type { ScreenAccess } from '#lib/server/permissions.ts';
import type { RequestEvent } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

type Id = keyof typeof CLOSING_SCREENS;
const screenOf = (event: RequestEvent) => event.params.screen as ScreenId;
const kindOf = (event: RequestEvent) => CLOSING_SCREENS[event.params.screen as Id].kind;

export const load: PageServerLoad = async ({ params, locals, url }) => {
	const screen = params.screen as Id;
	const { kind } = CLOSING_SCREENS[screen];
	const asked = url.searchParams.get('month') ?? '';
	const month = /^20\d\d-(0[1-9]|1[0-2])$/.test(asked) ? asked : today().slice(0, 7);
	const closings = await listClosings(db(), kind);
	const closing = closings.find((c) => c.id === Number(url.searchParams.get('id'))) ?? null;
	const partners = await listOpenPartners(db(), kind, `${month}-01`);
	const partner = closing ? null : (partners.find((p) => p.id === Number(url.searchParams.get('partner'))) ?? null);
	const access = locals.permissions![screen];
	return {
		screen,
		month,
		closings,
		closing,
		partners,
		partner,
		lines: closing
			? await listClosingLines(db(), closing.id)
			: partner
				? await listCandidates(db(), kind, partner.id as number, `${month}-01`)
				: [],
		carry_in: partner ? ((await lastClosing(db(), kind, partner.id as number))?.carry_out ?? '0') : '0',
		writable: access.scope === 'write' && access.approve
	};
};

const allowed = (access: ScreenAccess) => {
	if (!access.approve) throw new AppError('마감은 모듈 관리자만 할 수 있습니다.', {}, 403);
};
export const actions = {
	save: screenAction(screenOf, 'write', async (input, { actor, access, event }) => {
		allowed(access);
		return saveClosing(actor, kindOf(event), input);
	}),
	cancel: screenAction(screenOf, 'write', async (input, { actor, access, event }) => {
		allowed(access);
		return cancelClosing(actor, kindOf(event), input);
	})
};
