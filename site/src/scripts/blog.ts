// O blog: os filtros por categoria e o "Carregar mais". Os cards já vêm todos
// no HTML; aqui só se mostra e esconde. Em "Todos", o post em destaque não se
// repete na lista; numa categoria, ele entra.
export function ligarBlog() {
	const lista = document.querySelector<HTMLElement>('[data-lista]');
	if (!lista) return;

	const filtros = document.querySelector<HTMLElement>('[data-filtros]');
	const contagem = document.querySelector<HTMLElement>('[data-contagem]')!;
	const vazio = document.querySelector<HTMLElement>('[data-vazio]')!;
	const mais = document.querySelector<HTMLElement>('[data-mais]')!;
	const porPagina = Number(lista.dataset.porPagina);
	const itens = [...lista.querySelectorAll<HTMLElement>('li')];

	let categoria = 'Todos';
	let limite = porPagina;

	function mostrar() {
		const daCategoria =
			categoria === 'Todos'
				? itens.filter((item) => !('destaque' in item.dataset))
				: itens.filter((item) => item.dataset.categoria === categoria);
		const visiveis = new Set(daCategoria.slice(0, limite));

		for (const item of itens) item.hidden = !visiveis.has(item);

		const total = categoria === 'Todos' ? itens.length : daCategoria.length;
		contagem.textContent = `${total} ${total === 1 ? 'artigo' : 'artigos'}`;
		vazio.textContent = 'Ainda não há artigos nesta categoria.';
		vazio.hidden = daCategoria.length > 0;
		mais.hidden = daCategoria.length <= limite;
	}

	filtros?.addEventListener('click', (evento) => {
		const botao = (evento.target as HTMLElement).closest('button');
		if (!botao) return;

		categoria = botao.dataset.categoria!;
		limite = porPagina;
		for (const outro of filtros.querySelectorAll('button')) {
			outro.setAttribute('aria-pressed', String(outro === botao));
		}
		mostrar();
	});

	mais.querySelector('button')!.addEventListener('click', () => {
		limite += porPagina;
		mostrar();
	});
}
