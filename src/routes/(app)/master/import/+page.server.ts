import { fail } from '@sveltejs/kit';
import { isAuto } from '#lib/doc-kinds.ts';
import { db } from '#lib/server/db/index.ts';
import { AppError } from '#lib/server/errors.ts';
import { importWorkbook, MAX_BYTES } from '#lib/server/excel/import.ts';
import { requireScreen } from '#lib/server/permissions.ts';
import { loadSettings } from '#lib/server/settings.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => ({
	writable: locals.permissions!.import.scope === 'write'
});

export const actions: Actions = {
	default: async (event) => {
		requireScreen(event, 'import', 'write');
		const file = (await event.request.formData()).get('file');
		if (!(file instanceof File) || file.size === 0)
			return fail(400, { message: '엑셀 파일을 고르세요.' });
		if (file.size > MAX_BYTES) return fail(400, { message: '파일은 5MB까지 올릴 수 있습니다.' });
		const auto = isAuto('stock_adjust', (await loadSettings(db())).auto_confirm);
		try {
			return await importWorkbook(
				{ userId: event.locals.user!.id, source: 'web' },
				Buffer.from(await file.arrayBuffer()),
				(screen) => {
					const access = event.locals.permissions![screen];
					// 기초재고는 확정된 재고 조정이 된다.
					return access.scope === 'write' && (screen !== 'adjust' || access.confirm || auto);
				}
			);
		} catch (problem) {
			if (problem instanceof AppError) return fail(problem.status, { message: problem.message });
			throw problem;
		}
	}
};
