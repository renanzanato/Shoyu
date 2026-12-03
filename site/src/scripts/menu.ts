// O menu do celular: abre e fecha pelo botão, fecha ao escolher um link, com
// Esc ou quando a tela fica larga.
export function ligarMenu() {
	const burger = document.querySelector<HTMLButtonElement>('[data-burger]');
	if (!burger) return;

	function marcar(aberto: boolean) {
		document.body.classList.toggle('menu-on', aberto);
		burger!.setAttribute('aria-expanded', String(aberto));
		burger!.setAttribute('aria-label', aberto ? 'Fechar menu' : 'Abrir menu');
	}

	burger.addEventListener('click', () => marcar(!document.body.classList.contains('menu-on')));
	for (const link of document.querySelectorAll('.menu a')) link.addEventListener('click', () => marcar(false));
	document.addEventListener('keydown', (e) => e.key === 'Escape' && marcar(false));
	window.matchMedia('(min-width: 901px)').addEventListener('change', () => marcar(false));
}
