import { fail, type RequestEvent } from '@sveltejs/kit';
import type { ScreenId } from '../screens.ts';
import type { Actor } from './audit.ts';
import { AppError, translateDbError } from './errors.ts';
import { requireScreen, type ScreenAccess, type Scope } from './permissions.ts';

/**
 * 모든 화면의 form action. 화면 권한을 검사하고 `json` 입력을 읽어 일을 시킨다.
 * 사용자에게 알릴 오류는 { message, fields }로 돌려준다.
 */
export function screenAction<R>(
	/** 여러 화면이 나누어 쓰는 경로는 주소에서 화면을 정한다. */
	where: ScreenId | ((event: RequestEvent) => ScreenId),
	scope: Scope,
	work: (
		input: Record<string, unknown>,
		context: { actor: Actor; access: ScreenAccess; event: RequestEvent }
	) => Promise<R>
) {
	return async (event: RequestEvent) => {
		const access = requireScreen(event, typeof where === 'function' ? where(event) : where, scope);
		const actor: Actor = { userId: event.locals.user!.id, source: 'web' };
		try {
			const input = parseJson((await event.request.formData()).get('json'));
			return { result: await work(input, { actor, access, event }) };
		} catch (problem) {
			const error = translateDbError(problem);
			if (!(error instanceof AppError)) throw problem;
			return fail(error.status, { message: error.message, fields: error.fields });
		}
	};
}

/** notes에 알릴 내용을 모으는 저장 함수의 결과를 화면에 맞게 바꾼다. */
export async function noted<T>(work: (notes: string[]) => Promise<T>): Promise<{ id: T; note: string }> {
	const notes: string[] = [];
	const id = await work(notes);
	return { id, note: notes.join(' ') };
}

function parseJson(text: unknown): Record<string, unknown> {
	try {
		const value = JSON.parse(String(text));
		if (value && typeof value === 'object' && !Array.isArray(value)) return value;
	} catch {
		// 아래에서 알린다.
	}
	throw new AppError('보낸 내용을 읽을 수 없습니다.');
}
