import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';
import { DEFAULT_AUTHOR } from './consts';

const blog = defineCollection({
	loader: glob({ base: './src/content/blog', pattern: '**/*.{md,mdx}' }),
	// O schema obriga o que a busca usa. Os limites de tamanho são convenção
	// (o Google corta pela largura da tela), servem de lembrete na escrita.
	schema: ({ image }) =>
		z
			.object({
				title: z.string().max(70),
				description: z.string().min(50).max(160),
				pubDate: z.coerce.date(),
				// Só mude quando o conteúdo mudar: vira dateModified e <lastmod>.
				updatedDate: z.coerce.date().optional(),
				// Capa: ao menos 1200x630 (o layout do post confere e falha o build).
				heroImage: image().optional(),
				heroAlt: z.string().optional(),
				author: z.string().default(DEFAULT_AUTHOR),
				draft: z.boolean().default(false),
				// Só para post republicado de outro lugar.
				canonical: z.url().optional(),
			})
			.refine((d) => !d.heroImage || d.heroAlt, {
				message: 'heroImage precisa de heroAlt (texto alternativo)',
				path: ['heroAlt'],
			}),
});

export const collections = { blog };
