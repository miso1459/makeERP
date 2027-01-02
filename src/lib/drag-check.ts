/** 체크 칸에서 누른 채 끌면 지나가는 칸을 첫 칸의 새 값으로 맞춘다. */
let drag: { group: Element; value: boolean } | null = null;

export function dragCheck(input: HTMLInputElement) {
	const cell = input.closest('td') ?? input;
	const group = () => input.closest('table') ?? input;
	const down = (event: Event) => {
		if ((event as PointerEvent).button !== 0 || input.disabled) return;
		event.preventDefault();
		event.stopPropagation();
		drag = { group: group(), value: !input.checked };
		window.addEventListener('pointerup', () => (drag = null), { once: true });
		input.click();
	};
	const over = () => {
		if (drag?.group === group() && !input.disabled && input.checked !== drag.value) input.click();
	};
	// 누를 때 이미 바꿨으므로 마우스를 뗄 때의 누름은 버린다. 키보드와 코드의 누름(detail 0)은 그대로 둔다.
	const click = (event: MouseEvent) => {
		if (event.detail > 0) {
			event.preventDefault();
			event.stopPropagation();
		}
	};
	cell.addEventListener('pointerdown', down);
	cell.addEventListener('pointerover', over);
	input.addEventListener('click', click, true);
	return () => {
		cell.removeEventListener('pointerdown', down);
		cell.removeEventListener('pointerover', over);
		input.removeEventListener('click', click, true);
	};
}
