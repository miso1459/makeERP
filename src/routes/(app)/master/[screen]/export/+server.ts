import { error } from '@sveltejs/kit';
import { db } from '#lib/server/db/index.ts';
import { canExport, exportScreen, xlsxResponse } from '#lib/server/excel/export.ts';
import { screenOfPath } from '#lib/screens.ts';
import type { RequestHandler } from './$types';

/** 조회 권한은 hooks.server.ts가 화면 경로로 검사한다. */
export const GET: RequestHandler = async ({ url }) => {
	const screen = screenOfPath(url.pathname);
	if (!screen || !canExport(screen.id)) error(404, '내보낼 수 없는 화면입니다.');
	return xlsxResponse(await exportScreen(db(), screen.id), screen.name);
};
