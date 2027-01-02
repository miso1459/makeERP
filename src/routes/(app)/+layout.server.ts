import { SCREENS } from '#lib/screens.ts';
import { db } from '#lib/server/db/index.ts';
import { loadFormats } from '#lib/server/settings.ts';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async ({ locals }) => ({
	formats: await loadFormats(db()),
	me: { name: locals.user!.name, email: locals.user!.email, isTest: locals.user!.is_test },
	/** 메뉴에 보일 화면. 권한과 접속 주소 때문에 열 수 없는 화면은 뺀다. */
	screens: SCREENS.filter(
		(s) => locals.permissions![s.id].scope && (s.module !== 'system' || locals.systemAllowed)
	).map((s) => s.id),
	systemHidden:
		!locals.systemAllowed &&
		SCREENS.some((s) => s.module === 'system' && locals.permissions![s.id].scope)
});
