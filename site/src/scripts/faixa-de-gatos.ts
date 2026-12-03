// A faixa de gatos anda (e os vídeos tocam) só enquanto aparece na tela.
// Com "reduzir movimento", fica parada no pôster.
export function ligarFaixaDeGatos() {
	const faixa = document.querySelector<HTMLElement>('[data-faixa]');
	if (!faixa || !('IntersectionObserver' in window)) return;
	if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

	new IntersectionObserver(([entrada]) => {
		faixa.classList.toggle('on', entrada.isIntersecting);
		for (const video of faixa.querySelectorAll('video')) {
			if (entrada.isIntersecting) video.play()?.catch(() => {});
			else video.pause();
		}
	}).observe(faixa);
}
