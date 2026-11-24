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

### Fase 2 — Issue #5 (origem e Compras.gov) — concluída

Decisão e detalhes em `docs/fase-na-origem.md`. Issue fechada após integração BLL/BNC, testes E2E e comparação com a tela do fornecedor.

- Volume medido na listagem do PNCP
  (`docs/qualidade-do-feed/plataformas-na-listagem.mjs`): Compras.gov.br
  ~43% dos pregões abertos; BLL+BNC ~5%; PCP ~4%.
- Compras.gov.br: a API oficial de dados abertos espelha o PNCP (sem fase
  da sessão) e a página exige hCaptcha. Fica "sem integração".
- BLL/BNC: primeira plataforma com o mapa completo de estados (aceitando,
  não aceitando, não confirmado) e conferência do processo.
- Confirmação com validade por estado (`models/confirmacao-na-origem.js`):
  aceitando e suspensa 3 h, encerrada 7 dias, invalidada por republicação
  no PNCP. Tentativa que falha não apaga confirmação.
- Comparação com a tela do fornecedor
  (`docs/qualidade-do-feed/comparar-origem.mjs`): 70 editais em 22/11/2026,
  0 divergências.
- Status: `GET /api/v1/status` → `editais.origem` (divergências e motivos
  por plataforma).

### Fase 3 — Issue #6 (monitoramento) — concluída

Detalhes, limiares e procedimentos em `docs/monitoramento.md`. Evidência de
qualidade do feed em `docs/qualidade-do-feed/README.md` (seção issue #6).

- Indicadores por execução: `models/monitoramento.js`
  (`indicadoresDeQualidade`), gravados em `coletas.qualidade` ao fim de
  cada coleta: atraso da última coleta íntegra, páginas e editais com erro,
  páginas pendentes, execuções seguidas com falha, editais fora do feed por
  motivo (os mesmos fragmentos SQL de `models/filtro.js`,
  `MOTIVOS_DE_EXCLUSAO`), divergências PNCP × origem e cobertura da
  verificação por plataforma, com as lacunas explícitas.
- Alertas: `avaliarAlertas` (função pura) contra `LIMIARES`; expostos em
  `GET /api/v1/status` → `qualidade`. O passo "Qualidade do feed" do
  workflow (`infra/scripts/conferir-qualidade.js`) falha com alerta
  crítico.
- Amostra real: `docs/qualidade-do-feed/amostra-do-feed.mjs` (estratos
  modalidade × plataforma do que o feed mostra) →
  `comparar-amostra.mjs` → `resumir-amostra.mjs`. Resultado em
  `docs/qualidade-do-feed/README.md`.

## Critério de encerramento

- Zero falso aberto na amostra verificada (recomendação).
- Testes passando; issues #4–#6 fechadas no GitHub.

## Fora do escopo deste marco

- Persistir elegibilidade no banco (reduzir SQL duplicado em `filtro.js`).
- Parsers para portais atrás de Cloudflare sem API estável.
