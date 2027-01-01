import type { Notice } from './components/Screen.svelte';
import { call } from './call.ts';

/** 입력 카드의 값. 고쳤는지 알아내고, 저장 결과와 입력별 오류를 보관한다. */
export class EditForm<T extends object> {
	value = $state() as T;
	errors = $state<Record<string, string>>({});
	notice = $state<Notice>(null);
	busy = $state(false);
	#base = $state('');
	dirty = $derived.by(() => JSON.stringify(this.value) !== this.#base);

	constructor(value: T) {
		this.load(value);
	}

	load(value: T) {
		this.value = $state.snapshot(value) as T;
		this.#base = JSON.stringify(this.value);
		this.errors = {};
	}

	reset() {
		this.load(JSON.parse(this.#base));
		this.notice = null;
	}

	/** 고친 내용이 있으면 버려도 되는지 묻는다. */
	canLeave(): boolean {
		return !this.dirty || confirm('저장하지 않은 내용이 있습니다. 버리고 계속할까요?');
	}

	/** form action을 부르고 결과를 알린다. 실패하면 null. */
	async run<R>(action: string, input: object, done: string): Promise<R | null> {
		this.busy = true;
		this.notice = null;
		const answer = await call<R>(action, input);
		this.busy = false;
		this.errors = answer.ok ? {} : answer.fields;
		this.notice = answer.ok ? { tone: 'ok', text: done } : { tone: 'bad', text: answer.message };
		return answer.ok ? answer.result : null;
	}
}
