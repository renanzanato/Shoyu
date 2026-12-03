# Site do Shoyu

Site de conteúdo em [Astro](https://docs.astro.build) 7: a Home pública do Shoyu (`/`) e o blog (`/blog/`). Gera HTML estático; não tem servidor. O aplicativo (Entrar, Criar conta, painel e a API) fica na raiz deste repositório e é publicado em outro domínio (`docs/adr/0004-home-no-site-em-astro.md`). Na raiz, `npm run site:dev` e `npm run site:build` rodam os comandos daqui.

A pesquisa que levou a estas escolhas está em [docs/pesquisa-seo-astro.md](docs/pesquisa-seo-astro.md).

## Rodando

Precisa de Node 22.23.4 ou mais novo. Copie o `.env.example` para `.env`: `PUBLIC_SHOYU_APP_URL` é o endereço do aplicativo (padrão `http://localhost:3000`).

```bash
npm install
npm run dev       # http://localhost:4321 (mostra os rascunhos)
npm run build     # confere tipos (astro check) e gera dist/
npm run preview   # serve o dist/
```

## Publicação (Vercel)

Projeto da Vercel com **Root Directory** `site` (o `vercel.json` daqui já diz que é Astro e que as URLs terminam em barra). Variável de ambiente: `PUBLIC_SHOYU_APP_URL`, o endereço público do aplicativo. Sem ela, a consulta de CNPJ da Home aponta para `localhost:3000` e não funciona fora da sua máquina.

Pela linha de comando, de dentro de `site/`: `npx vercel login` (uma vez) e `npx vercel deploy --prod`.

## O visual

Tudo segue o design em `OPAH Design/prototipos/shoyu-landing` (`index.html` e `blog/index.html`). Toda página usa [src/layouts/Site.astro](src/layouts/Site.astro): o cabeçalho com o menu do celular e o rodapé ([src/components/site/](src/components/site/)). O CSS fica em [src/styles/shoyu/](src/styles/shoyu/): `tokens.css` (cores e fontes), `shoyu.css` (o `assets/shoyu.css` do design) e `conteudo.css` (blog, post, Sobre e 404). Para o post, o Sobre e o 404 não veio design: seguem as fontes e cores da landing.

## A Home

[src/pages/index.astro](src/pages/index.astro): hero com a consulta, como funciona, o que faz, planos, os 3 posts mais recentes (a seção some sem post publicado) e dúvidas. Os textos das seções e dos planos ficam em listas no topo da página.

- **Planos**: só o Mensal por enquanto; o botão Mensal/Anual volta quando o preço anual for definido. O plano Empresas fica sem botão até haver um canal de contato.
- **Dúvidas** saem também como JSON-LD `FAQPage`.

- **Consulta de CNPJ**: [src/scripts/consulta-cnpj.ts](src/scripts/consulta-cnpj.ts) chama `POST /api/v1/previa` do aplicativo e desenha a empresa e até 3 Oportunidades. O aplicativo limita a 5 consultas por IP por dia; depois, a Home mostra o convite para criar a conta.
- **CORS**: o aplicativo só responde às origens em `ORIGENS_DO_SITE` (`.env.development` da raiz). Em desenvolvimento, `http://localhost:4321`.
- **Entrar e Criar conta** levam ao aplicativo. O site não sabe quem já entrou: o aplicativo manda essa pessoa para o painel.
- **Fontes**: Fraunces, Source Serif 4 e Courier Prime, baixadas no build pela API de fontes do Astro (com o eixo de tamanho óptico, como no Shoyu) e servidas pelo próprio site.
- **Vídeo dos gatos**: só carrega e anda enquanto a faixa aparece na tela (`preload="none"`); com "reduzir movimento", fica parada.

## O blog

[src/pages/blog/index.astro](src/pages/blog/index.astro): filtros por categoria, o post em destaque e todos os artigos, de 6 em 6. Os cards vêm todos no HTML (o Google lê todos); [src/scripts/blog.ts](src/scripts/blog.ts) só filtra e pagina. As categorias ficam em [src/lib/categorias.ts](src/lib/categorias.ts). O tempo de leitura sai do texto do post (200 palavras por minuto).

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
| `categoria` | sim: `Guia`, `Documentos` ou `Lei de Licitações` | etiqueta do card e filtro do blog |
| `tema` | sim, até 14 caracteres | a palavra grande da capa do card |
| `capa` | não: `az`, `li` ou `ma` | a cor da capa (azul, limão, mata). Sem ela, as cores se alternam pela ordem de publicação |
| `destaque` | não | o mais recente com `true` vira o "Em destaque" do blog; sem nenhum, o mais recente |
| `draft` | não | `true` aparece no `npm run dev` e fica fora do build, RSS e sitemap |
| `canonical` | não | só para post republicado de outro site |

## O que o site já faz para SEO

- **URL canônica absoluta** em toda página, com barra no fim (`trailingSlash: 'always'`). A 404 leva `noindex` e não tem canonical.
- **Open Graph e Twitter**: `og:type=article` nos posts, com datas e autor.
- **JSON-LD `BlogPosting`** em cada post ([layout](src/layouts/BlogPost.astro)) e `Organization`, `WebSite` e `FAQPage` na Home.
- **Imagem de compartilhamento** gerada no build: `/og/<post>.png` para post sem capa e `/og-image.png` para as outras páginas ([src/lib/og.ts](src/lib/og.ts)).
- **Sitemap** em `/sitemap-index.xml` com `lastmod` tirado das datas do post, sem `changefreq`/`priority` (o Google ignora).
- **RSS** em `/rss.xml`.
- **robots.txt** gerado a partir do domínio, apontando o sitemap.
- **Imagens responsivas** (`layout: 'constrained'`), com a capa do post carregada com prioridade.
- **Página `/sobre/`** linkada no byline e no `author.url` (E-E-A-T).
- Nenhum JavaScript no navegador.

## Onde mexer

- Domínio, nome do site e do blog, descrições e autor padrão: [src/consts.ts](src/consts.ts). O domínio só existe ali.
- Endereço do aplicativo: [src/lib/app.ts](src/lib/app.ts), por `PUBLIC_SHOYU_APP_URL`.
- `<head>`: [src/components/BaseHead.astro](src/components/BaseHead.astro).
- Schema dos posts: [src/content.config.ts](src/content.config.ts).
- Busca de posts publicados: sempre por `getPublishedPosts()` ([src/lib/posts.ts](src/lib/posts.ts)), nunca `getCollection('blog')` direto, para os rascunhos não vazarem.

## Claude Code

O `.mcp.json` da raiz do repositório liga o MCP oficial da documentação do Astro (`astro-docs`).
