// Visual das imagens de compartilhamento (1200x630) geradas no build.
// As fontes ficam no repositório para o build não depender de rede.
import type { OGImageOptions } from 'astro-og-canvas';

export function ogImageOptions(title: string, description: string): OGImageOptions {
	return {
		title,
		description,
		bgGradient: [[15, 18, 25]],
		border: { color: [35, 55, 255], width: 16, side: 'inline-start' },
		padding: 80,
		fonts: ['./src/assets/og-fonts/noto-sans-400.ttf', './src/assets/og-fonts/noto-sans-700.ttf'],
		font: {
			title: { families: ['Noto Sans'], weight: 'Bold', size: 68, lineHeight: 1.15 },
			description: { families: ['Noto Sans'], size: 36, color: [180, 190, 210] },
		},
	};
}
