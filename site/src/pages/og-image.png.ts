// Imagem de compartilhamento padrão do site (home, lista, sobre).
import type { APIRoute } from 'astro';
import { generateOpenGraphImage } from 'astro-og-canvas';
import { SITE_DESCRIPTION, SITE_TITLE } from '../consts';
import { ogImageOptions } from '../lib/og';

export const GET: APIRoute = async () =>
	new Response(await generateOpenGraphImage(ogImageOptions(SITE_TITLE, SITE_DESCRIPTION)), {
		headers: { 'Content-Type': 'image/png' },
	});
