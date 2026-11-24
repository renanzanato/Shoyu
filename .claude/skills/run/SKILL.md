---
name: run
description: Subir o Shoyu e ver uma página no navegador. Use para tirar foto (screenshot) de uma rota no desktop e no celular, conferir uma mudança de visual com dados realistas, ou consultar o banco de desenvolvimento.
---

# Ver o Shoyu rodando

## Subir

1. Banco: `npm run services:up` (container `shoyu-postgres-dev`).
2. Servidor: `npm run dev` em segundo plano, em `http://localhost:3000`. Está no ar quando `curl -s localhost:3000/api/v1/status` responde 200.

## Foto de uma página

O banco de desenvolvimento quase nunca tem o estado que interessa (edital com exigências lidas, empresa com checklist). Use os dados dos testes de ponta a ponta, que o script grava e apaga sozinho:

```sh
node tests/e2e/foto.js "/editais/{jaLido}?cnpj={cnpj}" <pasta> [--logado]
```

- `{jaLido}`: edital com exigências lidas (checklist completo). `{semLeitura}`: edital ainda não lido. `{cnpj}`: a empresa E2E.
- `--logado`: abre com a sessão de uma conta que acompanha a empresa (volta para `/app#oportunidades`, marcações na conta).
- Tira `desktop.png` (1280px) e `celular.png` (390px), página inteira, e imprime os caminhos. Abra com Read.
- IA e Infosimples são respondidas pelo script: nada custa.

Rode da raiz do repo: um script fora dele não acha o `@playwright/test`. Para outro estado, crie o dado em `tests/e2e/dados.js` (vale também para os testes) em vez de mexer no script.

## Banco de desenvolvimento

Usuário e banco em `.env.development` (`POSTGRES_USER`, `POSTGRES_DB`):

```sh
docker exec shoyu-postgres-dev psql -U shoyu -d shoyu -c "<sql>"
```
