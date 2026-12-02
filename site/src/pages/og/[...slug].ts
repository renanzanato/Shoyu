// Imagem de compartilhamento de cada post: /og/<id>.png.
import { OGImageRoute } from 'astro-og-canvas';
import { BLOG_TITLE } from '../../consts';
import { ogImageOptions } from '../../lib/og';
import { getPublishedPosts, type Post } from '../../lib/posts';

const posts = await getPublishedPosts();

export const { getStaticPaths, GET } = await OGImageRoute({
	pages: Object.fromEntries(posts.map((post) => [post.id, post.data])),
	getSlug: (id) => `${id}.png`,
	getImageOptions: (_id, data: Post['data']) => ogImageOptions(data.title, BLOG_TITLE),
});
