import { error } from '@sveltejs/kit';
import { SCREENS } from '#lib/screens.ts';
import { db } from '#lib/server/db/index.ts';
import { exportScreen, xlsxResponse } from '#lib/server/excel/export.ts';
import type { RequestHandler } from './$types';

/** 조회 권한은 hooks.server.ts가 화면 경로로 검사한다. */
export const GET: RequestHandler = async ({ params, url, locals }) => {
	const screen = SCREENS.find((s) => s.module === params.module && s.id === params.screen);
	const body = screen && (await exportScreen(db(), screen.id, url, locals.permissions![screen.id].price));
	if (!body) error(404, '내보낼 수 없는 화면입니다.');
	return xlsxResponse(body, screen.name);
};
