import { screenAction } from '#lib/server/action.ts';
import { db } from '#lib/server/db/index.ts';
import { AppError } from '#lib/server/errors.ts';
import { today } from '#lib/server/input.ts';
import type { ScreenAccess } from '#lib/server/permissions.ts';
import { closeStock, listMonthEnd, listProblems, listStockClosings, nextMonth, reopenStock } from '#lib/server/stock/closing.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	const next = await nextMonth(db());
	const asked = url.searchParams.get('month') ?? '';
	const month = next ?? (/^20\d\d-(0[1-9]|1[0-2])$/.test(asked) ? asked : today().slice(0, 7));
	const rows = await listStockClosings(db());
	const closing = rows.find((r) => r.id === Number(url.searchParams.get('id'))) ?? null;
	const access = locals.permissions!['stock-closing'];
	return {
		month,
		fixed: next !== null,
		rows,
		closing,
		ending: closing ? await listMonthEnd(db(), closing.id) : [],
		problems: (await listProblems(db(), `${month}-01`)).map((p, id) => ({ id, ...p })),
		writable: access.scope === 'write' && access.close
	};
};

const allowed = (access: ScreenAccess) => {
	if (!access.close) throw new AppError('마감할 권한이 없습니다.', {}, 403);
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
