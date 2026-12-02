import rss from '@astrojs/rss';
import type { APIRoute } from 'astro';
import { BLOG_DESCRIPTION, BLOG_TITLE, SITE_LANG } from '../consts';
import { getPublishedPosts, postPath } from '../lib/posts';

export const GET: APIRoute = async ({ site }) => {
	const posts = await getPublishedPosts();
	return rss({
		title: BLOG_TITLE,
		description: BLOG_DESCRIPTION,
		site: site!,
		trailingSlash: true,
		customData: `<language>${SITE_LANG.toLowerCase()}</language>`,
		items: posts.map((post) => ({
			title: post.data.title,
			description: post.data.description,
			pubDate: post.data.pubDate,
			link: postPath(post),
		})),
	});
};
