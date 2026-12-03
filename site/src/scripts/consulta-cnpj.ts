// A consulta de CNPJ da Home: pontua o CNPJ enquanto a pessoa digita, chama
// POST /api/v1/previa do aplicativo e desenha a Prévia com a mesma marcação
// de components/Landing.js na raiz do repositório. O texto vem sempre da API
// e entra por textContent, nunca como HTML.

type Fonte = { nome: string; link: string | null };
type Oportunidade = {
	id: string;
	titulo: string;
	orgao: string;
	valor: string;
	prazo: string;
	encaixe: { nota: number; classe: string };
	elegibilidade: { status: string; texto: string; motivo: string; fonte: Fonte };
};
type Previa = {
	estado: 'encontrou' | 'sem_editais';
	empresa: { cnpj: string; nome: string; atividade: string };
	aviso: string | null;
	total: number;
	oportunidades: Oportunidade[];
	mensagem?: string;
};
type Links = { entrar: string; cadastro: string };

// Só para quando a API nem responde (rede, CORS). Os outros textos vêm dela.
const ERRO_DE_REDE = 'A consulta está com problema agora. Tente de novo em alguns minutos.';

// Os 14 caracteres do CNPJ: letras e números nos 12 primeiros (CNPJ
// alfanumérico), só números nos 2 dígitos verificadores. Igual a
// cnpjSemPontuacao e formatarCnpj de models/apresentacao.js no Shoyu.
export function formatarCnpj(valor: string): string {
	let cnpj = '';
	for (const caractere of valor.toUpperCase()) {
		if (cnpj.length === 14) break;
		if ((cnpj.length < 12 ? /[A-Z0-9]/ : /\d/).test(caractere)) cnpj += caractere;
	}

	const partes = [cnpj.slice(0, 2), cnpj.slice(2, 5), cnpj.slice(5, 8), cnpj.slice(8, 12), cnpj.slice(12, 14)];
	const separadores = ['', '.', '.', '/', '-'];

	return partes.map((parte, i) => (parte ? separadores[i] + parte : '')).join('');
}

function el<K extends keyof HTMLElementTagNameMap>(
	tag: K,
	atributos: Record<string, string> = {},
	...filhos: (Node | string | null | false)[]
): HTMLElementTagNameMap[K] {
	const elemento = document.createElement(tag);
	for (const [nome, valor] of Object.entries(atributos)) elemento.setAttribute(nome, valor);
	for (const filho of filhos) if (filho) elemento.append(filho);
	return elemento;
}

const contar = (n: number, singular: string, plural: string) => `${n} ${n === 1 ? singular : plural}`;

function alerta(classe: string, texto: string) {
	return el('div', { class: `alert ${classe} on`, role: 'alert' }, texto);
}

// Toda Elegibilidade mostrada vem com o motivo e a fonte.
function elegibilidade({ motivo, fonte }: Oportunidade['elegibilidade']) {
	const nomeDaFonte = fonte.link
		? el('a', { href: fonte.link, target: '_blank', rel: 'noopener noreferrer' }, fonte.nome)
		: fonte.nome;
	return el('p', { class: 'motivo' }, `${motivo} Fonte: `, nomeDaFonte);
}

function oportunidade(item: Oportunidade) {
	const { encaixe, elegibilidade: decisao } = item;
	return el(
		'li',
		{ class: 'ed' },
		el('b', {}, item.titulo),
		el('span', { class: 'm' }, `${item.orgao} · ${item.valor} · ${item.prazo}`),
		el(
			'div',
			{ class: 'tags' },
			el('span', { class: `tag ${encaixe.classe}` }, `Encaixe ${encaixe.nota}/100`),
			el('span', { class: `tag ${decisao.status === 'aberto' ? 't-ok' : 't-y'}` }, decisao.texto),
		),
		elegibilidade(decisao),
	);
}

// O aplicativo leva para o painel quem já entrou: o site não sabe quem é.
function convite(titulo: string, links: Links) {
	return el(
		'div',
		{ class: 'convite' },
		el('b', {}, titulo),
		el(
			'p',
			{},
			'No painel ficam a lista completa, o funil, as certidões automáticas e o checklist de documentos de cada edital.',
		),
		el(
			'div',
			{ class: 'acoes' },
			el('a', { class: 'btn b1', href: links.cadastro }, 'Criar conta grátis'),
			el('a', { class: 'btn b3', href: links.entrar }, 'Entrar'),
		),
	);
}

function resultado(previa: Previa, links: Links) {
	const mostradas = previa.oportunidades.length;
	const temMais = previa.total > mostradas;

	return el(
		'div',
		{ class: 'res on', 'aria-label': 'Resultado da consulta' },
		el(
			'div',
			{ class: 'emp' },
			el('div', {}, el('b', {}, previa.empresa.nome), el('br'), el('span', {}, previa.empresa.atividade)),
		),
		previa.aviso && alerta('a-limit', previa.aviso),
		previa.estado === 'sem_editais'
			? el('p', { class: 'vazio' }, previa.mensagem ?? '')
			: el(
					'div',
					{},
					el(
						'p',
						{ class: 'eyebrow' },
						`${contar(previa.total, 'oportunidade aberta', 'oportunidades abertas')} para esta empresa`,
						temMais && `, as ${mostradas} que mais combinam:`,
					),
					el('ul', { class: 'previa', 'aria-label': 'Oportunidades' }, ...previa.oportunidades.map(oportunidade)),
				),
		convite(temMais ? `Veja as ${previa.total} oportunidades no painel` : 'Acompanhe a empresa no painel', links),
	);
}

export function ligarConsulta() {
	const consulta = document.querySelector<HTMLElement>('[data-consulta]');
	if (!consulta) return;

	const form = consulta.querySelector('form')!;
	const campo = form.querySelector('input')!;
	const botao = form.querySelector('button')!;
	const saida = consulta.querySelector<HTMLElement>('[data-saida]')!;
	// A linha embaixo do campo: "Grátis e sem cadastro", ou o aviso de CNPJ incompleto.
	const aviso = consulta.querySelector<HTMLElement>('[data-aviso]')!;
	const textoDoAviso = aviso.textContent;
	const api = consulta.dataset.api!;
	const links = { entrar: consulta.dataset.entrar!, cadastro: consulta.dataset.cadastro! };
	// Só a resposta da última busca entra na tela.
	let ultimaBusca = 0;

	function avisar(texto: string | null, erro = false) {
		aviso.textContent = texto;
		aviso.classList.toggle('erro', erro);
	}

	campo.addEventListener('input', () => {
		campo.value = formatarCnpj(campo.value);
		avisar(textoDoAviso);
	});

	form.addEventListener('submit', async (evento) => {
		evento.preventDefault();

		// Incompleto nem vai para a API: não gasta uma das consultas do dia.
		if (campo.value.replace(/[^0-9A-Z]/g, '').length !== 14) {
			avisar('Confira o CNPJ: são 14 caracteres.', true);
			campo.focus();
			return;
		}

		const busca = ++ultimaBusca;

		botao.disabled = true;
		saida.replaceChildren(el('p', { class: 'aguarde' }, 'Consultando a empresa e os editais...'));

		let tela: Node[];
		try {
			const resposta = await fetch(api, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ cnpj: campo.value }),
			});
			const corpo = await resposta.json().catch(() => null);

			if (resposta.ok && corpo?.empresa) {
				tela = [resultado(corpo as Previa, links)];
			} else if (resposta.status === 429) {
				// Passou das consultas grátis do dia: o convite para a conta.
				tela = [alerta('a-limit', corpo?.erro ?? ERRO_DE_REDE), convite('Veja todas as oportunidades no painel', links)];
			} else {
				tela = [alerta('a-err', corpo?.erro ?? ERRO_DE_REDE)];
			}
		} catch {
			tela = [alerta('a-err', ERRO_DE_REDE)];
		}

		if (busca !== ultimaBusca) return;
		saida.replaceChildren(...tela);
		botao.disabled = false;
	});

	botao.disabled = false;
}
