// Datas dos posts para o <lastmod> do sitemap. A integração de sitemap roda
// fora das content collections, então lemos o frontmatter direto do disco.
// Só olha três campos simples (pubDate, updatedDate, draft) e o nome do
// arquivo, que vira o id do post: mantenha os arquivos em kebab-case.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const field = (frontmatter, name) =>
	frontmatter.match(new RegExp(`^${name}:\\s*['"]?([^'"\\n]+?)['"]?\\s*$`, 'm'))?.[1];

/** @returns {Map<string, Date>} caminho da página (`/blog/<id>/`) → data da última mudança */
export function postLastmods(dir = './src/content/blog') {
	const dates = new Map();
	for (const file of readdirSync(dir, { recursive: true, encoding: 'utf8' })) {
		if (!/\.mdx?$/.test(file)) continue;
		const frontmatter = readFileSync(join(dir, file), 'utf8').match(/^---\n([\s\S]*?)\n---/)?.[1];
		if (!frontmatter || field(frontmatter, 'draft') === 'true') continue;
		const date = new Date(field(frontmatter, 'updatedDate') ?? field(frontmatter, 'pubDate'));
		if (Number.isNaN(date.valueOf())) continue;
		const id = file.replace(/\.mdx?$/, '').replace(/\/index$/, '');
		dates.set(`/blog/${id}/`, date);
	}
	return dates;
}
