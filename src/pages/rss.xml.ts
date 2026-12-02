import rss from '@astrojs/rss';
import type { APIRoute } from 'astro';
import { SITE_DESCRIPTION, SITE_LANG, SITE_TITLE } from '../consts';
import { getPublishedPosts, postPath } from '../lib/posts';

export const GET: APIRoute = async ({ site }) => {
	const posts = await getPublishedPosts();
	return rss({
		title: SITE_TITLE,
		description: SITE_DESCRIPTION,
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
