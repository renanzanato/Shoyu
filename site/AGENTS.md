## Development

When starting the dev server, use background mode:

```
astro dev --background
```

Manage the background server with `astro dev stop`, `astro dev status`, and `astro dev logs`.

## Documentation

Full documentation: https://docs.astro.build

Consult these guides before working on related tasks:

- [Adding pages, dynamic routes, or middleware](https://docs.astro.build/en/guides/routing/)
- [Working with Astro components](https://docs.astro.build/en/basics/astro-components/)
- [Using React, Vue, Svelte, or other framework components](https://docs.astro.build/en/guides/framework-components/)
- [Adding or managing content](https://docs.astro.build/en/guides/content-collections/)
- [Adding styles or using Tailwind](https://docs.astro.build/en/guides/styling/)
- [Supporting multiple languages](https://docs.astro.build/en/guides/internationalization/)

## Convenções deste repositório

- Leia o [README.md](README.md) antes de mexer: ele lista o que o site já faz para SEO e onde fica cada coisa.
- Use o MCP `astro-docs` para consultar a documentação do Astro 7 antes de escrever código; a API pode ser diferente da que você conhece.
- Posts publicados vêm de `getPublishedPosts()` em `src/lib/posts.ts`, nunca de `getCollection('blog')` direto.
- O domínio só existe em `src/consts.ts`.
- `npm run build` roda `astro check` antes do build: tem que terminar com 0 erros e 0 avisos.
- A Home (`src/pages/index.astro`) copia o visual da Home do Shoyu. Enquanto a Home do Next existir, mudança de CSS em `src/styles/home/` vale também para `public/css/` na raiz do repositório.
