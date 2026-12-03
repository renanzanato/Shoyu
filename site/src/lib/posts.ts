import { type CollectionEntry, getCollection } from 'astro:content';
import { CAPAS } from './categorias';

export type Post = CollectionEntry<'blog'>;

// Rascunhos aparecem no `astro dev` e somem do build: rotas, RSS, sitemap e
// imagens OG usam esta função, nunca `getCollection('blog')` direto.
export async function getPublishedPosts(): Promise<Post[]> {
	const posts = await getCollection('blog', ({ data }) => import.meta.env.DEV || !data.draft);
	return posts.sort((a, b) => b.data.pubDate.valueOf() - a.data.pubDate.valueOf());
}

export const postPath = (post: Post) => `/blog/${post.id}/`;
export const ogImagePath = (post: Post) => `/og/${post.id}.png`;

const PALAVRAS_POR_MINUTO = 200;

export function minutosDeLeitura(post: Post): number {
	const palavras = (post.body ?? '').split(/\s+/).filter(Boolean).length;
	return Math.max(1, Math.ceil(palavras / PALAVRAS_POR_MINUTO));
}

// A cor da capa: a escolhida no post ou, sem ela, alternando pela ordem de
// publicação (do mais antigo), para um post novo não mudar a cor dos outros.
export function capaDe(post: Post, posts: Post[]): (typeof CAPAS)[number] {
	if (post.data.capa) return post.data.capa;
	const doMaisAntigo = [...posts].reverse();
	return CAPAS[doMaisAntigo.indexOf(post) % CAPAS.length];
}

// O "Em destaque": o mais recente marcado com `destaque`; sem nenhum, o mais recente.
export function postEmDestaque(posts: Post[]): Post | undefined {
	return posts.find((post) => post.data.destaque) ?? posts[0];
}
