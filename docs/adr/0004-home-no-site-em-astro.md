---
status: accepted
---

# A Home pública sai do Next e vai para o site em Astro

A Home pública (`/`) passa a morar num site de conteúdo em Astro, na pasta `site/` deste repositório, junto com o blog. O site tem o próprio `package.json` e o próprio build, e o aplicativo e o site são publicados separados. O Next fica só com o aplicativo: `/entrar`, `/cadastro`, `/app` e as páginas que leem o banco (`/editais/<id>`, `/documentos/como-obter/<tipo>`). O motivo é SEO: o site em Astro é HTML estático, sem JavaScript de framework, e o blog e a Home dividem o mesmo domínio, sitemap e visual. Esta ADR substitui, na ADR 0001, o trecho que põe a Home na raiz do Next. A prévia de 3 Oportunidades continua como lá está.

## Decisões que vêm junto

- **Consulta pelo servidor**: o site chama `POST /api/v1/previa`, que devolve a Prévia pronta (empresa, até 3 Oportunidades e o total real). A regra de formato fica no Shoyu (`formatarPreviaDaHome`), e o site só desenha.
- **Limite**: 5 consultas por IP por dia de Brasília (`PREVIAS_POR_DIA`). Depois, 429 com o convite para criar a conta. CNPJ inválido não conta. O IP não é guardado, só o hash.
- **Domínios**: o site e o aplicativo ficam em endereços diferentes, por exemplo `shoyu.com.br` e `app.shoyu.com.br`. A rota responde ao CORS só das origens em `ORIGENS_DO_SITE`. O domínio ainda não foi contratado.
- **Quem já entrou**: o site estático não sabe. Ele mostra sempre "Entrar" e "Criar conta grátis", e o aplicativo leva para o painel quem já tem sessão.
- **Transição**: a Home do Next continua no ar até o site em Astro ser publicado no domínio. Depois disso, o `/` do aplicativo leva para `/app` ou `/entrar`.

## Opções consideradas

- **Copiar a lógica da prévia para o site**: rejeitada. A regra de Encaixe e Elegibilidade ficaria em dois lugares.
- **Site em Astro chamando as rotas atuais (`/api/v1/empresas` e `/oportunidades`)**: rejeitada. São duas chamadas, o limite ficaria espalhado e a resposta traria campos que a Home não mostra.
- **Manter a Home no Next**: rejeitada pelo SEO e para não manter dois visuais de vitrine.

## Consequências

- `POST /api/v1/empresas` continua aberto sem limite. Quem quiser contornar o limite da Home consegue chamá-lo direto. Um limite para quem não entrou ali é trabalho à parte.
- Atrás de um proxy, `CONFIAR_NO_PROXY=1` faz o limite ler o IP pelo `X-Forwarded-For`. Sem isso, todo mundo atrás do proxy conta como um IP só.
