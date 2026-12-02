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
	// Fontes baixadas no build e servidas pelo próprio site (sem pedir ao
	// Google no navegador), com fallback ajustado às métricas (menos CLS).
	fonts: [
		{
			provider: fontProviders.google(),
			name: 'Fraunces',
			// Com o eixo de tamanho óptico, como no Shoyu: muda a largura das letras.
			options: { experimental: { variableAxis: { opsz: [[9, 144]] } } },
			cssVariable: '--font-fraunces',
			weights: [600, 700],
			styles: ['normal', 'italic'],
			subsets: ['latin'],
			fallbacks: ['Georgia', 'serif'],
		},
		{
			provider: fontProviders.google(),
			name: 'Source Serif 4',
			options: { experimental: { variableAxis: { opsz: [[8, 60]] } } },
			cssVariable: '--font-source-serif',
			weights: [400, 600],
			subsets: ['latin'],
			fallbacks: ['Georgia', 'serif'],
		},
		{
			provider: fontProviders.google(),
			name: 'Courier Prime',
			cssVariable: '--font-courier-prime',
			weights: [400, 700],
			subsets: ['latin'],
			fallbacks: ['Courier New', 'monospace'],
		},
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
