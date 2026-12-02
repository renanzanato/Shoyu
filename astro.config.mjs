// @ts-check

import mdx from '@astrojs/mdx';
import sitemap from '@astrojs/sitemap';
import { defineConfig, fontProviders } from 'astro/config';
import { postLastmods } from './src/lib/post-dates.mjs';
import { SITE_URL } from './src/consts';

const lastmods = postLastmods();

// https://astro.build/config
export default defineConfig({
	site: SITE_URL,
	// Uma URL por página: /blog/post/ (com barra). Evita duplicata /blog/post vs /blog/post/.
	trailingSlash: 'always',
	image: {
		// Imagens responsivas com srcset e tamanho reservado (sem CLS).
		layout: 'constrained',
		responsiveStyles: true,
	},
	integrations: [
		mdx(),
		sitemap({
			// O Google ignora changefreq e priority; só usa lastmod quando é exato.
			filter: (page) => !page.endsWith('/404/'),
			serialize(item) {
				const lastmod = lastmods.get(new URL(item.url).pathname);
				if (lastmod) item.lastmod = lastmod.toISOString();
				return item;
			},
		}),
	],
	fonts: [
		{
			provider: fontProviders.local(),
			name: 'Atkinson',
			cssVariable: '--font-atkinson',
			fallbacks: ['sans-serif'],
			options: {
				variants: [
					{
						src: ['./src/assets/fonts/atkinson-regular.woff'],
						weight: 400,
						style: 'normal',
						display: 'swap',
					},
					{
						src: ['./src/assets/fonts/atkinson-bold.woff'],
						weight: 700,
						style: 'normal',
						display: 'swap',
					},
				],
			},
		},
	],
});
