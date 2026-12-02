import { type CollectionEntry, getCollection } from 'astro:content';

export type Post = CollectionEntry<'blog'>;

// Rascunhos aparecem no `astro dev` e somem do build: rotas, RSS, sitemap e
// imagens OG usam esta função, nunca `getCollection('blog')` direto.
export async function getPublishedPosts(): Promise<Post[]> {
	const posts = await getCollection('blog', ({ data }) => import.meta.env.DEV || !data.draft);
	return posts.sort((a, b) => b.data.pubDate.valueOf() - a.data.pubDate.valueOf());
}

export const postPath = (post: Post) => `/blog/${post.id}/`;
export const ogImagePath = (post: Post) => `/og/${post.id}.png`;
