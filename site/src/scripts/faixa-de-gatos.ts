// A faixa de gatos começa a andar (e os vídeos a tocar) na primeira rolagem.
// Com "reduzir movimento", fica parada no pôster.
export function ligarFaixaDeGatos() {
	const faixa = document.querySelector<HTMLElement>('[data-faixa]');
	if (!faixa || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

	function aoRolar() {
		if (window.scrollY <= 8) return;

		faixa!.classList.add('on');
		for (const video of faixa!.querySelectorAll('video')) {
			video.play()?.catch(() => {});
		}
		window.removeEventListener('scroll', aoRolar);
	}

	window.addEventListener('scroll', aoRolar, { passive: true });
	aoRolar();
}
