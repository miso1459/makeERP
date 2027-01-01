import { xlsxResponse } from '#lib/server/excel/export.ts';
import { buildTemplate } from '#lib/server/excel/template.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async () =>
	xlsxResponse(await buildTemplate(), 'MakeERP 기준정보 양식');
