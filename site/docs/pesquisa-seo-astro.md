# Blog/site de conteúdo em Astro com o melhor SEO possível

Pesquisa feita em 02/12/2026. Datas e versões vêm do registro npm (`npm view`) e da API do GitHub (`gh api`) consultados nesse dia. Quando algo não pôde ser confirmado na fonte, aparece como **não verificado**.

## Resumo

1. Astro está na **7.4.14** (major 7 lançada em 22/06/2026). Sitemap, RSS, MDX, imagens (`astro:assets`) e fontes (API `fonts`, estável desde a 6.0) são oficiais e acompanham cada release.
2. O SEO técnico de um blog Astro se resolve com pouco: `site` no config, sitemap, RSS, um `<head>` próprio com canonical/OG, JSON-LD `BlogPosting` e `robots.txt` como endpoint. Não precisa de `astro-seo` nem de `astro-robots-txt`, que está abandonado.
3. O Google diz que **llms.txt não ajuda nem atrapalha** na Busca. Ignora `priority`/`changefreq` no sitemap e só usa `lastmod` quando ele é exato.
4. **AstroPaper** (v7.2.1, Astro 7.4, commit em 21/11/2026) é o template mais completo e o mais atualizado: canonical, OG, JSON-LD, imagem OG dinâmica, robots, sitemap e RSS. O template oficial `blog` é a base mínima e limpa, mas não tem JSON-LD nem robots.
5. Para o Claude Code: instalar o **MCP oficial da documentação do Astro**. Skills de SEO só com revisão (veja a seção 3). `claude-seo` é grande e executa scripts e hooks. `marketingskills` é mais leve, só prompts.

## Versão atual do Astro

| Item | Valor | Fonte |
|---|---|---|
| Versão atual | `astro@7.4.14` (publicada em 01/12/2026) | npm `npm view astro` |
| Lançamento da 7.0.0 | 22/06/2026 | npm `time["7.0.0"]` |
| 6.0.0 / 5.0.0 | 10/03/2026 / 03/12/2024 | npm |
| Destaques da 7.0 | Vite 8 (Rolldown), compilador em Rust, Markdown/MDX em Rust via **Sätteri**, Advanced Routing, cache de rota, dev server em background para agentes de IA | [astro.build/blog/astro-7](https://astro.build/blog/astro-7/) |
| Releases 7.x | 7.1 (16/07), 7.2 (06/08), 7.3 (03/09), 7.4 (15/10/2026) | npm |

O post do blog não mostra a data de publicação na página. A data acima é a do npm.

---

## 1. Integrações e configurações

### Tabela-resumo

| Pacote / recurso | Versão | Último publish | Compatível com Astro 7? | Mantido? | Usar? |
|---|---|---|---|---|---|
| `@astrojs/sitemap` | 3.7.7 | 01/12/2026 | Sim (monorepo oficial, sem peerDep) | Sim | **Sim** |
| `@astrojs/rss` | 4.0.20 | 01/12/2026 | Sim (monorepo oficial) | Sim | **Sim** |
| `@astrojs/mdx` | 8.1.6 | 13/11/2026 | Sim (`peer astro ^7.2.10`) | Sim | Só se for usar componentes no post |
| Content collections (Content Layer) | core | — | Sim | Sim | **Sim** |
| `astro:assets` (`<Image>`, `<Picture>`) + `sharp` | core / sharp 0.35.6 | — | Sim | Sim | **Sim** |
| Fonts API (`fonts` + `<Font>`) | core, estável desde 6.0 | — | Sim | Sim | **Sim** |
| `astro-seo` | 1.2.0 | 28/08/2026 | Sem peerDeps (componente `.astro`). Não testei com o 7, **não verificado** | Sim (pouca atividade) | Dispensável |
| `astro-seo-schema` | 7.0.2 | 11/11/2026 | Sim (`peer astro ^7.0.0`, `schema-dts ^1.1.0`) | Sim | Opcional |
| `schema-dts` | 2.1.0 | 02/10/2026 | n/a (só tipos) | Sim (Google) | Opcional, como devDep |
| `astro-robots-txt` | 1.0.0 | **08/09/2023** | Sem peerDeps. Depende de `zod ^3` | **Não** (repo sem push desde 12/2023) | **Não** |
| `astro-og-canvas` | 0.13.3 | 02/11/2026 | Sim (`peer astro ^5 \|\| ^6 \|\| ^7`) | Sim (commit em 02/12/2026) | Opção A para OG |
| `satori` | 0.64.3 | 01/12/2026 | n/a | Sim | Opção B para OG (AstroPaper) |
| `@resvg/resvg-js` | 2.6.2 | 28/01/2026 | n/a | Pouca atividade | Dispensável (AstroPaper usa `sharp`) |
| `@vercel/og` | 1.0.3 | 22/09/2026 | Feito para funções da Vercel | Sim | Não, em site estático |
| `@4hse/astro-llms-txt` | 1.0.5 | 21/04/2026 | **Não** (`peer astro ^5.1.6 \|\| ^6`) | Pouco (26 estrelas) | Não |
| `astro-llms-txt` (codiume) | 0.0.1-beta | 22/02/2025 | **Não** (`peer ^5`) | Não | Não |
| `astro-llms-generate` | 1.3.3 | 29/07/2025 | **Não** (`peer ^5.1.6`) | Não | Não |
| `astro-llms-md` | 3.0.3 | 05/11/2026 | Sim (`peer ^4…^7`) | Sim | Só se quiser llms.txt mesmo assim |

### 1.1 `@astrojs/sitemap`

- Exige `site` no config. Gera `sitemap-index.xml` e `sitemap-0.xml`. Opções: `filter`, `customPages`, `changefreq`/`lastmod`/`priority`, `i18n`, `serialize`, `entryLimit` (padrão 45000), `namespaces`, `chunks`. Não gera entradas para rotas dinâmicas em SSR. A doc recomenda declarar o sitemap com `<link rel="sitemap">` no `<head>` e no `robots.txt`. ([docs](https://docs.astro.build/en/guides/integrations-guide/sitemap/))
- O Google **ignora** `<priority>` e `<changefreq>` e usa `<lastmod>` só quando ele é "consistente e verificavelmente exato". O limite é de 50 MB ou 50.000 URLs por arquivo, e as URLs devem ser absolutas e canônicas. ([Google: Build and submit a sitemap](https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap))
- **Config recomendada:** não preencher `changefreq`/`priority`. Usar `serialize` para pôr `lastmod` a partir do `updatedDate ?? pubDate` do post. Usar `filter` para tirar páginas sem valor de busca (`/tags/*` paginadas, `/404`, rascunhos).

```js
// astro.config.mjs (trecho)
sitemap({
  filter: (page) => !page.includes('/tags/') && !page.endsWith('/404/'),
  serialize: (item) => { /* item.lastmod = mapaDeDatas.get(item.url) */ return item; },
})
```

O mapa de datas é escrito à mão. A integração não tem acesso direto às collections, então o mapa sai de um script/arquivo gerado. Montar isso com `getCollection` dentro do config **não foi verificado**.

### 1.2 `@astrojs/rss`

- Um endpoint `src/pages/rss.xml.js` com `rss({ title, description, site: context.site, items })`. Campos de item: `title`, `description`, `link`, `pubDate`, `content`. Para o post completo, a doc mostra `sanitize-html` + `markdown-it` (que não processa componentes MDX). Autodescoberta com `<link rel="alternate" type="application/rss+xml" href={new URL('rss.xml', Astro.site)}>`. ([docs: RSS recipe](https://docs.astro.build/en/recipes/rss/))
- O RSS não é fator de ranqueamento. Serve para distribuição e assinatura.

### 1.3 `@astrojs/mdx`

- 8.1.6, `peer astro ^7.2.10` e `@astrojs/markdown-satteri ^0.4.0` (pipeline Rust da 7.0). Use só se o post precisar de componentes. Para texto puro, `.md` basta. Em si, o MDX não muda nada no SEO.

### 1.4 Content collections (Content Layer API)

- Config em `src/content.config.ts`, loaders `glob()`/`file()`, `z` vindo de `astro/zod` (Zod 4), `image()` no schema, `reference()`, `render(entry)`, rotas com `entry.id`. Rascunhos se filtram com `getCollection('blog', ({ data }) => data.draft !== true)`. ([docs](https://docs.astro.build/en/guides/content-collections/))
- O template oficial já traz `title`, `description`, `pubDate` (`z.coerce.date()`), `updatedDate?` e `heroImage: image()?`. ([examples/blog/src/content.config.ts](https://github.com/withastro/astro/blob/main/examples/blog/src/content.config.ts))
- **Schema recomendado para SEO.** A ideia é o próprio schema obrigar o que o Google usa:

```ts
// src/content.config.ts
import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

const blog = defineCollection({
  loader: glob({ base: './src/content/blog', pattern: '**/*.{md,mdx}' }),
  schema: ({ image }) => z.object({
    title: z.string().max(70),              // <title> e headline
    description: z.string().min(50).max(160), // meta description (o Cactus usa 50–160)
    pubDate: z.coerce.date(),               // datePublished
    updatedDate: z.coerce.date().optional(),// dateModified e lastmod. Só mude quando o conteúdo mudar
    heroImage: image().optional(),          // og:image e image do JSON-LD
    heroAlt: z.string().optional(),
    author: z.string().default('Nome Real'),// byline e author.name
    draft: z.boolean().default(false),
    canonical: z.string().url().optional(), // para posts republicados
  }),
});
export const collections = { blog };
```

Os limites de 70 e 160 caracteres são convenção, não regra do Google. O Google diz que não há limite: o texto é truncado conforme a largura da tela ([title links](https://developers.google.com/search/docs/appearance/title-link), [snippets](https://developers.google.com/search/docs/appearance/snippet)).

### 1.5 Imagens com `astro:assets`

- `<Image>` gera `<img>` otimizado e infere largura e altura pela proporção, o que **evita CLS**. `<Picture>` gera `<picture>` com vários formatos (`formats={['avif','webp']}`) e um fallback. `alt` é **obrigatório** (`alt=""` para imagem decorativa). Há os layouts responsivos `constrained`, `full-width` e `fixed`, via prop `layout` ou `image.layout` global (desde 5.10). Props `priority`, `loading` e `fetchpriority`. Imagens remotas precisam de `image.domains`/`remotePatterns`. O serviço padrão é o Sharp. ([docs](https://docs.astro.build/en/guides/images/))
- `image.layout` tem padrão `undefined` e `image.responsiveStyles` tem padrão `false`. ([config reference](https://docs.astro.build/en/reference/configuration-reference/))
- O que o Google pede: usar `<img>` e não imagem de fundo em CSS (essas não são indexadas), `alt` descritivo sem empilhar palavras-chave, nome de arquivo descritivo e um `src` de fallback em `srcset`/`picture`. Formatos aceitos incluem **WebP e AVIF**. ([Image SEO](https://developers.google.com/search/docs/appearance/google-images))
- **Config recomendada:** `image: { layout: 'constrained', responsiveStyles: true }`. Hero do post com `<Picture formats={['avif','webp']} priority />`, porque é o candidato a LCP. As demais imagens ficam com o lazy padrão.

### 1.6 Meta tags: `astro-seo` × `<head>` escrito à mão

| | `astro-seo` 1.2.0 | `<head>` próprio (como `BaseHead.astro` do template oficial) |
|---|---|---|
| O que faz | Componente `<SEO title description openGraph twitter extend …/>` ([README](https://github.com/jonasmerlin/astro-seo)) | ~30 linhas: `<title>`, description, canonical, OG, Twitter e `link rel=sitemap/alternate` ([BaseHead.astro](https://github.com/withastro/astro/blob/main/examples/blog/src/components/BaseHead.astro)) |
| Manutenção | 1.4k estrelas, último commit em 28/08/2026 | Você |
| Dependências | +1 pacote, sem peerDeps declarados | 0 |
| Recomendação | Dispensável. Só abstrai tags que são triviais de escrever | **Preferido**: transparente, tipado pelas props e fácil de auditar |

Pelo Google, `og:title` é uma das fontes que ele usa para gerar o title link, junto com `<title>`, `<h1>` e outras ([title links](https://developers.google.com/search/docs/appearance/title-link)). O `<h1>` deve bater com o `<title>`.

### 1.7 JSON-LD `Article`/`BlogPosting`

- O Google aceita `Article`, `NewsArticle` e `BlogPosting`. **Nenhuma propriedade é obrigatória.** As recomendadas são `author` (com `author.name` e `author.url`), `datePublished`, `dateModified`, `headline` e `image`. Para imagem: rastreável, com pelo menos 50 mil pixels (largura × altura), de preferência nas proporções 16:9, 4:3 e 1:1. O formato recomendado é JSON-LD. Inclua todos os autores e ponha só o nome em `author.name`. ([Google: Article](https://developers.google.com/search/docs/appearance/structured-data/article))
- **Pacotes:**
  - `astro-seo-schema` 7.0.2 (codiume/orbit, 627 estrelas, commit em 11/11/2026, `peer astro ^7`). Componente `<Schema item={…}/>` tipado com `schema-dts`, que escapa o JSON. ([README](https://github.com/codiume/orbit/tree/main/packages/astro-seo-schema))
  - `schema-dts` 2.1.0 (google/schema-dts, 1.3k estrelas, commit em 01/11/2026). Só tipos TypeScript.
- **Recomendação:** escrever à mão, como o AstroPaper. Ele monta o objeto e faz `JSON.stringify(...)` trocando `<` por `<`, para que nenhum `</script>` dentro do texto feche o bloco antes da hora ([PostLayout.astro](https://github.com/satnaing/astro-paper/blob/main/src/layouts/PostLayout.astro)). `schema-dts` como devDependency para tipar é um bônus barato.

```astro
---
import type { WithContext, BlogPosting } from 'schema-dts';
const ld: WithContext<BlogPosting> = {
  '@context': 'https://schema.org', '@type': 'BlogPosting',
  headline: title, description,
  datePublished: pubDate.toISOString(),
  dateModified: (updatedDate ?? pubDate).toISOString(),
  image: [ogImageURL.href],
  author: [{ '@type': 'Person', name: author, url: new URL('/sobre/', Astro.site).href }],
  mainEntityOfPage: canonicalURL.href,
};
const json = JSON.stringify(ld).replace(/</g, '\\u003c');
---
<script type="application/ld+json" set:html={json} />
```

### 1.8 URL canônica (`Astro.site`, `Astro.url`, `trailingSlash`)

- `site` é a URL final do site, usada para gerar o sitemap e as URLs canônicas. `trailingSlash` aceita `'ignore'` (padrão), `'always'` ou `'never'` e controla o casamento de rotas no dev e no SSR. `build.format` tem padrão `'directory'`, ou seja, `/post/index.html`. ([config reference](https://docs.astro.build/en/reference/configuration-reference/))
- O Google ([consolidar URLs duplicadas](https://developers.google.com/search/docs/crawling-indexing/consolidate-duplicate-urls)): redirect e `rel=canonical` são sinais fortes, o sitemap é sinal fraco. Use URL absoluta, canonical autorreferente, HTTPS, e nunca `robots.txt` para canonicalizar. Sitemap só com URLs canônicas.
- **Config recomendada:** `trailingSlash: 'always'` combinado com `build.format: 'directory'`. Assim a URL servida, o canonical e o sitemap ficam iguais. Canonical: `new URL(Astro.url.pathname, Astro.site)`, como nos templates oficial, AstroPaper e Cactus. Atenção: o template oficial e o Astro Micro usam `Astro.url` em `og:url`, enquanto AstroPaper e Cactus usam o canonical. Use o canonical. Confirme também que o host (Netlify/Vercel/Cloudflare) redireciona a variante sem barra. Isso depende do host e **não foi verificado**.

### 1.9 `robots.txt`

- A doc do sitemap sugere `robots.txt` estático em `public/` ou dinâmico em `src/pages/robots.txt.ts` ([docs](https://docs.astro.build/en/guides/integrations-guide/sitemap/)). O Google aceita a linha `Sitemap: https://…/sitemap-index.xml` em qualquer lugar do arquivo ([sitemaps](https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap)).
- `astro-robots-txt`: última versão de 09/2023, repositório `alextim/astro-lib` sem push desde 12/2023, ainda com `zod ^3`. **Abandonado.** O Cactus ainda o usa.
- **Recomendação:** um endpoint de 10 linhas, como o do AstroPaper ([robots.txt.ts](https://github.com/satnaing/astro-paper/blob/main/src/pages/robots.txt.ts)), que já monta a URL do sitemap a partir de `site`.

### 1.10 Imagem OG por post

| Opção | Como funciona | Manutenção | Custo de build |
|---|---|---|---|
| `astro-og-canvas` 0.13.3 | Helper `OGImageRoute` gera PNG por entrada de collection com CanvasKit (WASM). Usuários de pnpm precisam instalar `canvaskit-wasm` ([README](https://github.com/delucis/astro-og-canvas/tree/main/packages/astro-og-canvas)) | Ativo, do Chris Swithinbank, do core team do Astro | Uma imagem por post, a cada build. Sem número publicado |
| `satori` + `sharp` (AstroPaper ≥ v6) | Satori renderiza JSX para SVG e o Sharp converte em PNG. Fontes vêm da Fonts API via `experimental_getFontFileURL()` ([post do AstroPaper](https://github.com/satnaing/astro-paper/blob/main/src/content/posts/dynamic-og-images.md)) | satori 0.64.3, de 01/12/2026 | O AstroPaper avisa que "o build cresce com o volume de conteúdo" e dá a opção `features.dynamicOgImage: false` |
| `satori` + `@resvg/resvg-js` | Mesma ideia, com o resvg fazendo SVG→PNG | resvg-js 2.6.2, de 01/2026, pouca atividade | Idem |
| `@vercel/og` 1.0.3 | Satori + resvg empacotados para Edge/Functions da Vercel | Ativo | Faz sentido só com SSR na Vercel. Num blog estático, não |

**Recomendação:** um blog pequeno pode usar um OG padrão e, quando houver, o `heroImage` em 1200×630. Se quiser imagem por post, a do AstroPaper (satori + sharp) já vem pronta. Para quem parte do template oficial, `astro-og-canvas` é o caminho de menor código.

### 1.11 llms.txt

- A especificação ([llmstxt.org](https://llmstxt.org/)) é uma **proposta** (v2.1), não um padrão. Ela pede um H1 obrigatório, um blockquote de resumo e seções H2 com listas de links, e sugere versões `.md` das páginas.
- **O Google, textualmente:** "You don't need to create new machine readable files, AI text files, markup, or Markdown to appear in Google Search (including its generative AI capabilities), as Google Search itself doesn't use them." ([AI optimization guide](https://developers.google.com/search/docs/fundamentals/ai-optimization-guide)). O changelog de junho de 2026 registra "Clarifying guidance on llms.txt files", dizendo que eles não têm impacto positivo nem negativo ([updates](https://developers.google.com/search/updates)).
- **Valor de SEO comprovado: nenhum** no Google. Para outros buscadores e assistentes de IA, o uso real **não foi verificado**.
- Integrações: as três "clássicas" (`@4hse/astro-llms-txt`, `astro-llms-txt`, `astro-llms-generate`) **não declaram suporte ao Astro 7**. A única compatível que achei é `astro-llms-md` 3.0.3 (peer até ^7). `@waldheimdev/astro-ai-llms-txt` promete um "resumo otimizado por IA". Se ele chama um LLM no build, **não foi verificado**.
- O `https://docs.astro.build/llms.txt` devolveu **404** em 02/12/2026.

### 1.12 Outros pontos rápidos

| Tema | O que a fonte diz | Impacto em SEO |
|---|---|---|
| Prefetch | `prefetch: true` ou `{ prefetchAll, defaultStrategy: 'hover'\|'tap'\|'viewport'\|'load' }`. `<ClientRouter />` liga `prefetchAll: true` por padrão. `clientPrerender` (Speculation Rules) ainda é **experimental** ([docs](https://docs.astro.build/en/guides/prefetch/)) | Melhora a navegação interna. Não afeta o crawl |
| View transitions | As nativas de CSS entre documentos **não adicionam JS**. `<ClientRouter />` transforma o site em SPA (scripts precisam ser reinicializados, anuncia a rota via `aria-live` e tem fallback) ([docs](https://docs.astro.build/en/guides/view-transitions/)). A doc não fala de SEO | Para blog, prefira as nativas de CSS ou nenhuma. O ClientRouter adiciona JS e complexidade |
| Fonts API | Config `fonts` estável e top-level **desde astro@6.0.0** ([config reference](https://docs.astro.build/en/reference/configuration-reference/)). Hospeda as fontes no próprio site, gera fallback otimizado (menos CLS) e faz `preload` via `<Font preload>` ([docs](https://docs.astro.build/en/guides/fonts/)). O template oficial já usa ([astro.config.mjs](https://github.com/withastro/astro/blob/main/examples/blog/astro.config.mjs)) | Ajuda LCP e CLS |
| i18n / hreflang | A doc de i18n **não menciona hreflang** e oferece `getRelativeLocaleUrl`/`getAbsoluteLocaleUrl(List)` ([docs](https://docs.astro.build/en/guides/internationalization/)). O sitemap tem a opção `i18n` | Só relevante se houver mais de um idioma. Os `<link rel="alternate" hreflang>` saem à mão |
| Core Web Vitals | LCP ≤ 2,5 s, INP < 200 ms, CLS < 0,1. São recomendados e se alinham ao que os sistemas de ranking recompensam, mas não garantem posição ([Google](https://developers.google.com/search/docs/appearance/core-web-vitals)) | O Astro estático sai na frente, porque manda zero JS por padrão |
| Title links | Um `<title>` único e descritivo por página, sem keyword stuffing, marca concisa no início ou no fim, `<h1>` visível e coerente. Não há limite de tamanho ([Google](https://developers.google.com/search/docs/appearance/title-link)) | Direto |
| Meta description | Única por página. O snippet sai sobretudo do conteúdo, e a description é usada quando descreve melhor a página. Não há limite de tamanho. Existem `nosnippet`, `max-snippet` e `data-nosnippet` ([Google](https://developers.google.com/search/docs/appearance/snippet)) | Indireto (CTR) |
| E-E-A-T e conteúdo útil | A confiança é o mais importante. Byline com link para a bio do autor. Não fabricar autores. **Não trocar a data para parecer fresco**. Sem contagem de palavras ideal. Ser transparente sobre o uso de IA. IA para manipular ranking é spam ([Google](https://developers.google.com/search/docs/fundamentals/creating-helpful-content)) | O fator que mais pesa. `updatedDate` só muda com mudança real |

---

## 2. Templates

| Template | Astro | Último commit | Estrelas | Sitemap | RSS | Canonical | OG | JSON-LD | OG dinâmica | robots.txt | Lighthouse (autodeclarado) | Stack | Licença |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Oficial `examples/blog` ([repo](https://github.com/withastro/astro/tree/main/examples/blog)) | ^7.4.14 | 01/12/2026 (monorepo) | 64,4k (monorepo) | Sim | Sim | Sim | Sim (hero/fallback) | **Não** | Não | **Não** | README: "100/100 Lighthouse performance" (autodeclarado; não medi) | Sem Tailwind, TS leve, MDX, Fonts API | MIT (monorepo: NOASSERTION na API) |
| **AstroPaper** ([repo](https://github.com/satnaing/astro-paper)) | ^7.4.12 (v7.2.1, 21/11/2026) | 21/11/2026 | 5,2k | Sim | Sim | Sim | Sim | **Sim** (`BlogPosting`) | **Sim** (satori + sharp) | **Sim** (endpoint) | Imagem de Lighthouse no README (autodeclarado) | Tailwind 4, TS 6, Pagefind, MDX | MIT |
| Astro Cactus ([repo](https://github.com/chrismwilliams/astro-theme-cactus)) | 7.3.2 | 01/11/2026 | 1,8k | Sim | Sim (posts e notes) | Sim | Sim (`og:type=article`, 1200×630) | Não encontrado | **Sim** (satori) | Sim, mas via `astro-robots-txt` (abandonado) | Não publica | Tailwind 4, TS 6, Pagefind, webmentions. Schema exige description de 50–160 caracteres | MIT |
| Astro Micro ([repo](https://github.com/trevortylerlee/astro-micro)) | ^6.1.3 (ainda não está no 7) | 13/08/2026 | 541 | Sim | Sim | Sim | Sim (`og:url` = `Astro.url`) | Não | Não | Não | Não publica | Tailwind 4, TS, Pagefind, MDX | MIT |
| Fuwari ([repo](https://github.com/saicaca/fuwari)) | **5.13.10** (fixo) | 11/12/2025 | 5,2k | Sim | Sim | Não encontrado no layout | Sim (`og:type` article/website) | **Sim** | Não | Sim (endpoint) | Não publica | Svelte, Tailwind 3, TS. Visual opinativo (anime/widgets) | MIT |
| Astrofy ([repo](https://github.com/manuelernestog/astrofy)) | ^4.0.2 | **08/01/2024** | 1,5k | Sim | Sim | não verificado | não verificado | não verificado | Não | Estático em `public/` | — | Tailwind 3, DaisyUI | MIT |

Fonte dos dados: `package.json` e a árvore de cada repositório via `gh api` em 02/12/2026. A presença de recursos foi checada com grep nos arquivos de layout e head. "Não encontrado" quer dizer que não achei nos arquivos principais, não que seja impossível.

**Notas por template**

- **Oficial `blog`**: a base mais limpa. 5 componentes, schema pronto, Fonts API e `sharp`. Para chegar ao "SEO completo" faltam JSON-LD, robots.txt, `og:type=article` e datas `article:*`, além de `og:url` com o canonical.
- **AstroPaper**: o mais completo em SEO e o primeiro a acompanhar o Astro 7. Vem com config própria (`astro-paper.config.ts`), tags, arquivo, busca com Pagefind e OG dinâmica que se desliga por flag. É mais opinativo e o visual é minimalista.
- **Cactus**: bom e atual, com webmentions e notas. Pontos fracos: depende de `astro-robots-txt` e não tem JSON-LD.
- **Astro Micro**: leve, mas está um major atrás (Astro 6). Pouco SEO além do básico.
- **Fuwari**: popular, mas está **parado no Astro 5** e o último commit é de 12/2025. Evitar para começar agora.
- **Astrofy**: **abandonado** (Astro 4, sem commit desde 01/2024).

---

## 3. Skills e configs para o Claude Code

| Item | Estrelas | Última atualização | O que faz | Alertas |
|---|---|---|---|---|
| **Astro Docs MCP** (oficial) ([docs](https://docs.astro.build/en/guides/build-with-ai/), [repo](https://github.com/withastro/docs-mcp)) | 68 | repo 25/10/2025 (o servidor é remoto) | Busca na doc atual do Astro (`search_astro_docs`). Instalação: `claude mcp add --transport http astro-docs https://mcp.docs.astro.build/mcp` | Usa a API da kapa.ai, um terceiro. Gratuito. **Recomendado** |
| `anthropics/skills` ([repo](https://github.com/anthropics/skills)) | 203,5k | 01/12/2026 | Skills oficiais (docx, pdf, frontend-design, skill-creator…) | **Não tem skill de SEO** |
| `anthropics/claude-plugins-official` ([repo](https://github.com/anthropics/claude-plugins-official)) | 49,0k | 02/12/2026 | Diretório oficial de plugins | Busca por "seo", "astro" e "content" nos caminhos não achou nada |
| `coreyhaines31/marketingskills` ([repo](https://github.com/coreyhaines31/marketingskills)) | 63,9k | 01/12/2026 | Skills `seo-audit`, `ai-seo`, `schema`, `programmatic-seo`, `site-architecture`, `content-strategy`, `copywriting`, `copy-editing` etc. Instala via `/plugin marketplace add` ou `npx skills add … --skill seo-audit schema` | Em geral são prompts em Markdown. A `seo-audit` já instrui a tratar páginas buscadas como dados não confiáveis (anti prompt injection). Há scripts Python em `conversion-tracking`, que não interessam aqui. Baixo risco: instale só as skills de que precisa |
| `AgriciDaniel/claude-seo` ([repo](https://github.com/AgriciDaniel/claude-seo)) | 34,1k | 01/12/2026 (release v2.7.1) | 29 skills e 20 subagentes: auditoria técnica, schema, E-E-A-T, GEO, sitemap, hreflang, imagens, conteúdo e relatórios | **Pesado e executa código**: dezenas de scripts Python, `install.sh`/`install.ps1` e **hooks** PreToolUse/PostToolUse em toda chamada de `Read/Write/Edit/Grep/Glob` (o hook diz ser uma guarda de credenciais e custos). Extensões pagas (DataForSEO, Ahrefs). Exige Python 3.11+ e Node. Ler `hooks/` e `install.sh` antes de instalar. Não auditei por exfiltração: **não verificado** |
| `huifer/claude-code-seo` ([repo](https://github.com/huifer/claude-code-seo)) | 111 | 04/01/2026 | Plugin de SEO focado em **Next.js** | Pouca manutenção e outro framework. Não usar |
| `cognyai/claude-code-marketing-skills` ([repo](https://github.com/cognyai/claude-code-marketing-skills)) | 119 | 12/10/2026 | Auditoria de SEO, com dados do Search Console pagos (US$ 9/mês) | Vende serviço pago. Não auditado |
| Repos `r18-anthropics-claude-code-seo`, `r05-…`, `r12-…` | 39–48 | 28/04/2026 | "Derivados" de repositórios conhecidos | **Alerta vermelho**: nomes gerados, contas genéricas e o mesmo padrão em vários repos. Parece spam ou typosquatting. Não instalar |

---

## Recomendação

**Template:** começar pelo **AstroPaper v7.2.1** se quiser tudo pronto (JSON-LD, OG dinâmica, robots, tags e busca). Se preferir controle total e o mínimo de código opinativo, use o **template oficial `blog`** (`npm create astro@latest -- --template blog`) e escreva à mão os 4 itens da lista "Escrever à mão". Para um site de conteúdo novo, a minha escolha é o **oficial + itens à mão**: menos código para manter, e cada linha de SEO fica visível.

**Pacotes (versões de 02/12/2026):**

| Pacote | Versão | Por quê |
|---|---|---|
| `astro` | 7.4.14 | Core |
| `@astrojs/sitemap` | 3.7.7 | Sitemap |
| `@astrojs/rss` | 4.0.20 | Feed |
| `@astrojs/mdx` | 8.1.6 | Só se usar componentes em posts |
| `sharp` | 0.35.x (o template oficial usa ^0.35.0) | Otimização de imagens e conversão de OG para PNG |
| `schema-dts` (dev) | 2.1.0 | Tipar o JSON-LD |
| `astro-og-canvas` **ou** `satori` | 0.13.3 / 0.64.3 | Só se quiser OG por post |
| `@astrojs/check` (dev) | 0.9.12 | Checar tipos de schema e props no CI |

**Escrever à mão:**
1. `astro.config.mjs`: `site`, `trailingSlash: 'always'`, `image: { layout: 'constrained', responsiveStyles: true }`, `fonts: [...]` e `sitemap({ filter, serialize })` sem `priority`/`changefreq`.
2. `src/content.config.ts` com o schema da seção 1.4 (`description` obrigatória, `updatedDate`, `heroImage` + `heroAlt`, `author`, `draft`).
3. `BaseHead.astro`: `<title>`, description, canonical absoluto, OG (`og:type=article`, `og:url` = canonical, `og:image` absoluto em 1200×630, `article:published_time`/`modified_time`), `twitter:card`, `<link rel=sitemap>` e `<link rel=alternate type=application/rss+xml>`.
4. JSON-LD `BlogPosting` no layout do post (seção 1.7), escapando `<`.
5. `src/pages/robots.txt.ts`, com a linha `Sitemap:` gerada a partir de `site`.
6. Página `/sobre/` (ou `/autor/x/`) com bio real, linkada no byline e no `author.url` (E-E-A-T).
7. Filtrar `draft` em **todas** as `getCollection` (rotas, RSS, sitemap e OG).

**Pular, e por quê:**
- `astro-seo`: só abstrai tags triviais.
- `astro-robots-txt`: abandonado desde 2023.
- `astro-seo-schema`: funciona e é mantido, mas `schema-dts` + `JSON.stringify` resolve sem dependência de runtime. Opcional.
- `@vercel/og` e `@resvg/resvg-js`: desnecessários em site estático com `sharp`.
- `llms.txt` e suas integrações: o Google diz que não usa, e a maioria das integrações não suporta Astro 7.
- `<ClientRouter />`: adiciona JS e reinicialização de scripts sem ganho de SEO. Se quiser animação, use a view transition nativa de CSS.
- `changefreq`/`priority` no sitemap: o Google ignora.
- Templates Fuwari e Astrofy: presos no Astro 5 e 4.

**Claude Code:** instalar o Astro Docs MCP. Opcionalmente, só as skills `seo-audit` e `schema` de `coreyhaines31/marketingskills` (via `npx skills add coreyhaines31/marketingskills -a claude-code --skill seo-audit schema`). `claude-seo` só depois de ler os hooks e scripts.

---

## Fontes

**Astro**
- npm: https://www.npmjs.com/package/astro · https://www.npmjs.com/package/@astrojs/sitemap · https://www.npmjs.com/package/@astrojs/rss · https://www.npmjs.com/package/@astrojs/mdx · https://www.npmjs.com/package/@astrojs/check
- Astro 7.0: https://astro.build/blog/astro-7/
- Sitemap: https://docs.astro.build/en/guides/integrations-guide/sitemap/
- RSS: https://docs.astro.build/en/recipes/rss/
- Content collections: https://docs.astro.build/en/guides/content-collections/
- Imagens: https://docs.astro.build/en/guides/images/
- Fontes: https://docs.astro.build/en/guides/fonts/
- Configuration reference: https://docs.astro.build/en/reference/configuration-reference/
- Prefetch: https://docs.astro.build/en/guides/prefetch/
- View transitions: https://docs.astro.build/en/guides/view-transitions/
- i18n: https://docs.astro.build/en/guides/internationalization/
- Build with AI / Docs MCP: https://docs.astro.build/en/guides/build-with-ai/ · https://github.com/withastro/docs-mcp
- Template oficial: https://github.com/withastro/astro/tree/main/examples/blog

**Pacotes de terceiros**
- astro-seo: https://github.com/jonasmerlin/astro-seo · https://www.npmjs.com/package/astro-seo
- astro-seo-schema: https://github.com/codiume/orbit/tree/main/packages/astro-seo-schema · https://www.npmjs.com/package/astro-seo-schema
- schema-dts: https://github.com/google/schema-dts
- astro-robots-txt: https://github.com/alextim/astro-lib · https://www.npmjs.com/package/astro-robots-txt
- astro-og-canvas: https://github.com/delucis/astro-og-canvas
- satori: https://github.com/vercel/satori · @resvg/resvg-js: https://github.com/yisibl/resvg-js · @vercel/og: https://www.npmjs.com/package/@vercel/og
- llms.txt: https://www.npmjs.com/package/@4hse/astro-llms-txt · https://www.npmjs.com/package/astro-llms-txt · https://www.npmjs.com/package/astro-llms-generate · https://www.npmjs.com/package/astro-llms-md · https://www.npmjs.com/package/@waldheimdev/astro-ai-llms-txt

**Google Search Central**
- Article: https://developers.google.com/search/docs/appearance/structured-data/article
- Canonical: https://developers.google.com/search/docs/crawling-indexing/consolidate-duplicate-urls
- Sitemaps: https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap
- Core Web Vitals: https://developers.google.com/search/docs/appearance/core-web-vitals
- Title links: https://developers.google.com/search/docs/appearance/title-link
- Meta description / snippets: https://developers.google.com/search/docs/appearance/snippet
- Image SEO: https://developers.google.com/search/docs/appearance/google-images
- Helpful content / E-E-A-T: https://developers.google.com/search/docs/fundamentals/creating-helpful-content
- IA e llms.txt: https://developers.google.com/search/docs/fundamentals/ai-optimization-guide · https://developers.google.com/search/updates

**llms.txt**
- https://llmstxt.org/

**Templates**
- https://github.com/satnaing/astro-paper · https://github.com/chrismwilliams/astro-theme-cactus · https://github.com/trevortylerlee/astro-micro · https://github.com/saicaca/fuwari · https://github.com/manuelernestog/astrofy

**Claude Code**
- https://github.com/anthropics/skills · https://github.com/anthropics/claude-plugins-official · https://github.com/coreyhaines31/marketingskills · https://github.com/AgriciDaniel/claude-seo · https://github.com/huifer/claude-code-seo · https://github.com/cognyai/claude-code-marketing-skills
