import { screenAction } from '#lib/server/action.ts';
import { db } from '#lib/server/db/index.ts';
import { AppError } from '#lib/server/errors.ts';
import { today } from '#lib/server/input.ts';
import type { ScreenAccess } from '#lib/server/permissions.ts';
import { closeStock, listProblems, listStockClosings, nextMonth, reopenStock } from '#lib/server/stock/closing.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	const next = await nextMonth(db());
	const asked = url.searchParams.get('month') ?? '';
	const month = next ?? (/^20\d\d-(0[1-9]|1[0-2])$/.test(asked) ? asked : today().slice(0, 7));
	const access = locals.permissions!['stock-closing'];
	return {
		month,
		fixed: next !== null,
		rows: await listStockClosings(db()),
		problems: (await listProblems(db(), `${month}-01`)).map((p, id) => ({ id, ...p })),
		writable: access.scope === 'write' && access.approve
	};
};

const allowed = (access: ScreenAccess) => {
	if (!access.approve) throw new AppError('마감은 모듈 관리자만 할 수 있습니다.', {}, 403);
};
export const actions = {
	save: screenAction('stock-closing', 'write', async (input, { actor, access }) => {
		allowed(access);
		return closeStock(actor, input);
	}),
	cancel: screenAction('stock-closing', 'write', async (input, { actor, access }) => {
		allowed(access);
		return reopenStock(actor, input);
	})
};
