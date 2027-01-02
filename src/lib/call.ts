import { deserialize } from '$app/forms';
import { invalidateAll } from '$app/navigation';

/** 저장한 번호와, 저장하면서 알릴 내용 */
export type Noted = { id: number; note: string };

export type CallResult<T = unknown> =
	| { ok: true; result: T }
	| { ok: false; message: string; fields: Record<string, string> };

/** 지금 화면의 form action을 부른다. 성공하면 화면 자료를 다시 읽는다. */
export async function call<T = unknown>(
	action: string,
	input: object,
	{ refresh = true } = {}
): Promise<CallResult<T>> {
	const body = new FormData();
	body.set('json', JSON.stringify(input));
	try {
		const response = await fetch(`?/${action}`, {
			method: 'POST',
			body,
			headers: { 'x-sveltekit-action': 'true' }
		});
		const answer = deserialize<{ result: T }, { message: string; fields: Record<string, string> }>(
			await response.text()
		);
		if (answer.type === 'success') {
			if (refresh) await invalidateAll();
			return { ok: true, result: answer.data!.result };
		}
		if (answer.type === 'failure') return { ok: false, ...answer.data! };
		if (answer.type === 'error')
			return { ok: false, message: answer.error.message, fields: {} };
		location.reload();
	} catch {
		// 아래에서 알린다.
	}
	return { ok: false, message: '서버에 연결할 수 없습니다. 잠시 뒤에 다시 시도하세요.', fields: {} };
}
