# Blog do Shoyu

Site de conteúdo em [Astro](https://docs.astro.build) 7, feito a partir do template oficial `blog`. Gera HTML estático; não tem servidor.

A pesquisa que levou a estas escolhas está em [docs/pesquisa-seo-astro.md](docs/pesquisa-seo-astro.md).

## Rodando

Precisa de Node 22.23.4 ou mais novo.

```bash
npm install
npm run dev       # http://localhost:4321 (mostra os rascunhos)
npm run build     # confere tipos (astro check) e gera dist/
npm run preview   # serve o dist/
```

## Escrevendo um post

Copie [src/content/blog/modelo-de-post.md](src/content/blog/modelo-de-post.md). O nome do arquivo vira a URL (`/blog/<nome>/`), então use kebab-case e não renomeie depois de publicar.

| Campo | Obrigatório | Para que serve |
|---|---|---|
| `title` | sim, até 70 caracteres | `<title>`, `og:title`, `headline` do JSON-LD e imagem de compartilhamento |
| `description` | sim, 50 a 160 caracteres | meta description e texto do card ao compartilhar |
| `pubDate` | sim | `datePublished` |
| `updatedDate` | não | `dateModified` e `<lastmod>` do sitemap. Só mude quando o conteúdo mudar |
| `heroImage` + `heroAlt` | não; se tiver capa, o alt é obrigatório | capa, `og:image` e `image` do JSON-LD. Mínimo de 1200x630, senão o build para |
| `author` | não (padrão: `DEFAULT_AUTHOR`) | byline, `author` do JSON-LD |
| `draft` | não | `true` aparece no `npm run dev` e fica fora do build, RSS e sitemap |
| `canonical` | não | só para post republicado de outro site |

## O que o site já faz para SEO

- **URL canônica absoluta** em toda página, com barra no fim (`trailingSlash: 'always'`). A 404 leva `noindex` e não tem canonical.
- **Open Graph e Twitter**: `og:type=article` nos posts, com datas e autor.
- **JSON-LD `BlogPosting`** em cada post ([layout](src/layouts/BlogPost.astro)) e `WebSite` na home.
- **Imagem de compartilhamento** gerada no build: `/og/<post>.png` para post sem capa e `/og-image.png` para as outras páginas ([src/lib/og.ts](src/lib/og.ts)).
- **Sitemap** em `/sitemap-index.xml` com `lastmod` tirado das datas do post, sem `changefreq`/`priority` (o Google ignora).
- **RSS** em `/rss.xml`.
- **robots.txt** gerado a partir do domínio, apontando o sitemap.
- **Imagens responsivas** (`layout: 'constrained'`), com a capa do post carregada com prioridade.
- **Página `/sobre/`** linkada no byline e no `author.url` (E-E-A-T).
- Nenhum JavaScript no navegador.

## Onde mexer

- Domínio, nome do site, descrição e autor padrão: [src/consts.ts](src/consts.ts). O domínio só existe ali.
- `<head>`: [src/components/BaseHead.astro](src/components/BaseHead.astro).
- Schema dos posts: [src/content.config.ts](src/content.config.ts).
- Busca de posts publicados: sempre por `getPublishedPosts()` ([src/lib/posts.ts](src/lib/posts.ts)), nunca `getCollection('blog')` direto, para os rascunhos não vazarem.

## Claude Code

O [.mcp.json](.mcp.json) liga o MCP oficial da documentação do Astro (`astro-docs`).
