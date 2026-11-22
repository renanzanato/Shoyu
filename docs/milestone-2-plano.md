# Milestone 2 — Plano de execução

Marco: [Coleta confiável — editais aptos a receber propostas](https://github.com/renanzanato/Shoyu/milestone/2).

**Norte:** pipeline B2G confiável — só recomendar edital em que ainda dá para **mandar proposta nova**, com fonte rastreável.

## Fases

### Fase 1 — Issue #4 (coleta e estoque)

- Coleta incremental/completa com itens e arquivos (`models/coleta.js`).
- **Revalidação:** `GET /api/v1/cron?modo=revalidacao&limite=N` — consulta
  `api/consulta/v1/orgaos/.../compras/...` para abertos sem conferência
  recente (`models/edital.js` `candidatosARevalidacao`).
- Agendador: revalidação após coleta (`infra/scripts/agendar-coletas.js`).
- Reconciliação: versão mais velha não sobrescreve (`obsoletos`), sumiço só
  em completa íntegra (`sumidos`, `conferencias.sumiu_da_listagem_em`),
  atraso de atualização na coleta, revalidação registrada em `revalidacoes`
  com `mudaram_de_situacao`. Testes em
  `tests/integration/models/coleta/reconciliacao.test.js`.

### Fase 2 — Issue #5 (origem e Compras.gov)

- Inventário: `docs/qualidade-do-feed/plataformas-no-feed.sql` e
  `GET /api/v1/status` → `editais.plataformas`.
- Manter PCP/BLL/BNC; aprofundar sinais PNCP para pregão federal antes de
  novos parsers.
- Spike: API oficial Serpro/Compras (documentar em issue #5).

### Fase 3 — Issue #6 (monitoramento)

- `models/monitoramento.js` → status: `semGarantia`, `semDetalhes`,
  `plataformas`.
- Gate: scripts em `docs/qualidade-do-feed/` + testes de regressão.

## Critério de encerramento

- Zero falso aberto na amostra verificada (recomendação).
- Testes passando; issues #4–#6 fechadas no GitHub.

## Fora do escopo deste marco

- Persistir elegibilidade no banco (reduzir SQL duplicado em `filtro.js`).
- Parsers para portais atrás de Cloudflare sem API estável.
