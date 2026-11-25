---
name: run
description: Subir o Shoyu e ver uma página no navegador. Use para tirar foto (screenshot) de uma rota no desktop e no celular, conferir uma mudança de visual com dados realistas, comparar antes e depois de mexer no CSS, ou consultar o banco de desenvolvimento.
---

# Ver o Shoyu rodando

## Subir

1. Banco: `npm run services:up` (container `shoyu-postgres-dev`).
2. Servidor de desenvolvimento: `npm run dev` em segundo plano, em `http://localhost:3000` (usa o banco `shoyu`). Está no ar quando `curl -s localhost:3000/api/v1/status` responde 200.
3. Servidor de testes: `npm run dev:teste` em segundo plano, em `http://localhost:3001` (usa o banco dedicado `shoyu_teste` e `.next-teste-3001`, sem chaves pagas). Roda em paralelo ao `dev` sem disputa; pare com `npm run dev:teste:stop`. Para `npm test`, `npm run test:e2e`, `foto.js` e `fotos.js`, suba o `npm run dev:teste`.

## Foto de uma página

O banco de testes (`shoyu_teste`) é isolado do desenvolvimento. Use os dados dos testes de ponta a ponta, que o script grava e apaga sozinho:

```sh
node tests/e2e/foto.js "/editais/{jaLido}?cnpj={cnpj}" <pasta> [--logado]
```

- `{jaLido}`: edital com exigências lidas (checklist completo). `{semLeitura}`: edital ainda não lido. `{cnpj}`: a empresa E2E.
- `--logado`: abre com a sessão de uma conta que acompanha a empresa (volta para `/app#oportunidades`, marcações na conta).
- Tira `desktop.png` (1280px) e `celular.png` (390px), página inteira, e imprime os caminhos. Abra com Read.
- IA e Infosimples são respondidas pelo script: nada custa.

Rode da raiz do repo: um script fora dele não acha o `@playwright/test`. Para outro estado, crie o dado em `tests/e2e/dados.js` (vale também para os testes) em vez de mexer no script.

## Comparar antes e depois de mexer no CSS

Teste não vê regressão de visual. Ao mexer em folha de estilos, layout ou
componente compartilhado, compare todas as páginas oficiais
(`tests/e2e/paginas-oficiais.js`) pixel a pixel:

```sh
B=<commit base>; T=<pasta temporária>
git worktree add --detach "$T/antes" "$B"
cp .env.development "$T/antes/"
(cd "$T/antes" && npm ci --prefer-offline --ignore-scripts)  # link simbólico para node_modules não serve: o Turbopack recusa
(cd "$T/antes" && PORTA_DE_TESTE=3002 npm run dev:teste)   # em segundo plano; o atual fica no npm run dev:teste (3001)
URL_DE_TESTE=http://localhost:3002 node tests/e2e/fotos.js "$T/fotos/antes"
node tests/e2e/fotos.js "$T/fotos/depois"
node tests/e2e/comparar-fotos.js "$T/fotos/antes" "$T/fotos/depois"
```

- O comparador lista cada página e largura como `igual` ou com a faixa da
  altura que mudou, e grava o recorte lado a lado (antes em cima). Abra cada
  recorte com Read.
- Ruído conhecido: o prazo do edital (os dados de teste levam o horário da
  foto) e poucas dezenas de pixels nos cantos arredondados e nas bordas de
  texto. Ruído some ou muda de lugar de uma rodada para outra; regressão
  fica.
- No fim: pare o servidor da 3002 (`PORTA_DE_TESTE=3002 npm run dev:teste:stop`) e rode `git worktree remove --force "$T/antes"`.

## Banco de desenvolvimento

Usuário e banco em `.env.development` (`POSTGRES_USER`, `POSTGRES_DB`):

```sh
docker exec shoyu-postgres-dev psql -U shoyu -d shoyu -c "<sql>"
```
