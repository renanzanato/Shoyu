// O que mexe na landing além da consulta e da faixa: o menu do celular, a
// chamada final que volta ao campo de CNPJ e as dúvidas (uma aberta por
// vez).

const reduzMovimento = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function ligarMenu() {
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

function ligarChamadaFinal() {
	const chamada = document.querySelector<HTMLAnchorElement>('[data-volta-ao-cnpj]');
	const campo = document.querySelector<HTMLInputElement>('#cnpj');
	if (!chamada || !campo) return;

	chamada.addEventListener('click', (e) => {
		e.preventDefault();
		const instantaneo = reduzMovimento();
		window.scrollTo({ top: 0, behavior: instantaneo ? 'auto' : 'smooth' });
		setTimeout(() => campo.focus({ preventScroll: true }), instantaneo ? 0 : 450);
	});
}

function ligarDuvidas() {
	const itens = [...document.querySelectorAll<HTMLElement>('.qa')];

	function marcar(item: HTMLElement, aberto: boolean) {
		item.classList.toggle('open', aberto);
		item.querySelector('.q')!.setAttribute('aria-expanded', String(aberto));
		item.querySelector('.s')!.textContent = aberto ? '−' : '+';
	}

	for (const item of itens) {
		item.querySelector('.q')!.addEventListener('click', () => {
			const abrir = !item.classList.contains('open');
			for (const outro of itens) marcar(outro, false);
			if (abrir) marcar(item, true);
		});
	}
}

export function ligarLanding() {
	ligarMenu();
	ligarChamadaFinal();
	ligarDuvidas();
}
