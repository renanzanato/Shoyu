# Seams da spec mãe: o que bate com o código

Conferência, em 25/11/2026, da proposta de issue que junta 5 candidatos a
refatoração e a "Leitura em 2 ondas" em torno de três seams de teste. Só
fontes primárias: o código, os testes, as configurações, o histórico do git
e as issues #1 a #15. Sem mudança de código.

## Resumo

| Seam                                              | Veredito               | Em uma linha                                                                                                                                                                                                                                                                                  |
| ------------------------------------------------- | ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. HTTP da aplicação + navegador real             | **Bate com ressalvas** | As rotas existem e as divergências citadas são reais. Mas a lista de adaptadores externos simulados ficou de fora, o E2E não simula nada do lado do servidor, e três itens (SSR de `/app`, pendências depois do PDF, migração das marcações) são correção de defeito, não refatoração.        |
| 2. Coleta horária (`/api/v1/cron` + orquestrador) | **Bate com ressalvas** | Os adaptadores PNCP e origem bastam. Mas "cursor uniforme", "2 ondas", "fila priorizada", "ritmo adaptativo" e "medição após a origem" não existem: são comportamento novo. Atomicidade e 429 não se veem bem só pelo cron. Os testes rodam no banco de desenvolvimento, que é compartilhado. |
| 3. Guarda estrutural de alcance                   | **Bate com ressalvas** | As duas guardas existem. "Exports órfãos" é regra nova, com filtro novo: precisa da autoverificação. Apagar testes unitários tira cobertura de regras que os seams de cima não alcançam sem relógio injetável.                                                                                |

Recomendação: publicar a spec mãe como **issue-mãe de acompanhamento**, com
sub-issues de 2 mil caracteres cada (o tamanho de sempre, #9 a #15). Não
publicar como uma issue `ready-for-agent` só. Ver "Tamanho e divisão", no fim.

---

## Como os testes rodam hoje

- **Jest** (`npm test`): `tests/unit` e `tests/integration` juntos, um de cada vez
  (`jest.config.js:22`, `package.json` `"test": "jest --runInBand"`). O banco é
  **o mesmo do desenvolvimento**: o `.env.development` é carregado em
  `jest.config.js:4-6`. Cada teste roda `npm run migrations:up` no `beforeAll`
  (ex.: `tests/integration/api/v1/cron/get.test.js:11-13`) e apaga o que criou
  pelo prefixo (ex.: `get.test.js:108-120`).
- **Servidor obrigatório**: o `globalSetup` para tudo se `localhost:3000` não
  responder, a menos que só se rode `unit` (`tests/global-setup.js:17-38`).
  Alguns testes de integração chamam o servidor de verdade
  (`grep localhost:3000`: `status/get`, `editais/get`, `editais/[id]/get`,
  `cron/get`, `pages/index`, `pages/editais/[id]`). O resto chama a rota no
  mesmo processo, por `tests/rota.js:8-60` (req/res falsos). Só nessas
  chamadas o `jest.spyOn` vale.
- **Postgres**: localmente é o do `infra/compose.yaml`. No CI é um serviço
  `postgres:17.6-alpine3.22` vazio (`.github/workflows/qualidade.yaml`, job
  `check`), com `next dev:teste` sem chaves pagas.
- **Chaves**: `tests/sem-ia-de-verdade.js` apaga as chaves de IA,
  Transparência, Infosimples, Google e WhatsApp antes de cada arquivo.
- **E2E** (`npm run test:e2e`): Playwright contra o `npm run dev`, que é outro
  processo (`playwright.config.js:27-32`), com o banco de desenvolvimento e um
  worker. Os dados entram direto no banco (`tests/e2e/dados.js:1-12`). As rotas
  que custam são respondidas **no navegador** (`tests/e2e/sem-gasto.js:9-23`;
  `busca.spec.js:59,140,188,200` faz o mesmo com `/api/v1/empresas`). O código
  do servidor dessas rotas não roda no E2E.
- **O que se simula hoje na coleta**: as funções de `infra/pncp.js`, por
  `jest.spyOn` (`cron/get.test.js:28-39`; `tests/integration/models/coleta/*`;
  `atos-da-compra/coletar.test.js`), e `infra/origem.baixar`
  (`conferencia-na-origem/conferir.test.js`). No teste do cron, os modos
  `origem`, `atos`, `atos-antigos` e `revalidacao` são simulados no **model
  inteiro** (`cron/get.test.js:461-604`). Ali o seam é só o roteamento.

---

## Seam 1: HTTP da aplicação + navegador real

### As superfícies existem?

| Superfície       | Onde                                                                                                                          | Teste hoje                                                                                                   |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Busca            | `pages/api/v1/editais/index.js` → `models/filtro.js` (`buscar`, l. 869)                                                       | `tests/integration/api/v1/editais/get.test.js`, `models/filtro/*`                                            |
| Detalhe          | `pages/api/v1/editais/[id]/index.js` e SSR `pages/editais/[id].js:68-101` → `edital.buscarPorId` (`models/edital.js:459-529`) | `api/v1/editais/[id]/get.test.js`, `pages/editais/[id].test.js`, `e2e/checklist.spec.js`                     |
| Oportunidades    | `pages/api/v1/empresas/[cnpj]/oportunidades.js` → `models/oportunidade.js`, `busca-por-cnpj.js`                               | `api/v1/empresas/[cnpj]/oportunidades/get.test.js`, `e2e/oportunidades.spec.js`                              |
| `/api/v1/status` | `pages/api/v1/status/index.js:5-28` (indicadores, última coleta, `monitoramento.qualidade()`)                                 | `api/v1/status/get.test.js`, `models/monitoramento/qualidade.test.js`                                        |
| `/app` (SSR)     | `pages/app.js:28-46`                                                                                                          | `tests/integration/pages/app.test.js` (chama `getServerSideProps`), E2E `funil`/`oportunidades`/`documentos` |

Tudo existe e é coerente com a ADR 0001 (`/app` autenticado,
`/editais/[id]` SSR compartilhável). Nada na proposta contradiz a ADR.

### Onde moram os conceitos e se estão espalhados

**Elegibilidade: duplicada de propósito, JS e SQL.** A regra está em
`models/elegibilidade.js` e tem um espelho em SQL em `models/filtro.js:392-560`
(modalidades, situações, credenciamento, avisos, prazo impossível). O
próprio repositório admite as três portas: o comentário de
`tests/integration/elegibilidade/busca-oportunidades-e-detalhe.test.js:9-16`
diz "A mesma regra de elegibilidade aparece em três lugares: a busca (SQL em
models/filtro.js), Novas oportunidades (models/oportunidade.js, em JS) e o
detalhe (models/edital.js)". Esse teste e o `consistencia.test.js` chamam os
**models** (`filtro`, `oportunidade`, `edital`), não as rotas. Levar esse
teste para o HTTP é o caso mais limpo do seam 1.

**Garantia.** `HORAS_DE_GARANTIA = 3` (`models/filtro.js:253`) entra no
`CONDICAO_DE_ABERTO` (`filtro.js:351-360`). Também é usada em
`models/coleta.js:885`, em `monitoramento.js:33,154`, em
`edital.contarComGarantia` (`edital.js:324`) e na janela de
`confirmacao-na-origem.js:20`. Pelo HTTP ela aparece **na busca e em
Oportunidades** (o edital entra ou não) e nas contagens de `/status`. O
**detalhe não tem Garantia**: `buscarPorId` faz `SELECT * FROM editais`
sem `conferencias` (`edital.js:459-529`). A spec precisa dizer se o
detalhe passa a expor a Garantia ou se ela só se confere na lista.

Choque de termos: "garantia" também é um documento do catálogo,
`garantia: { nome: "Garantia da proposta" }` (`models/documentos.js:94`). Na
mesma spec, a Garantia do glossário fica ao lado do "catálogo único de
documentos". Vale nomear o documento como "garantia da proposta" no texto.

**Confirmação na origem: a validade está escrita três vezes.** Em JS:
`estadoNaOrigem` (`models/confirmacao-na-origem.js:82-145`). Em SQL:
`VALIDA_NA_ORIGEM` (`models/filtro.js:260`) e a coluna `valida` de
`monitoramento.confirmacoesNaOrigem` (`models/monitoramento.js:65-80`).

**Desempate do arquivo principal: diverge de verdade.**

- Lista/busca (`arquivo_principal`): `models/filtro.js:776-793` ordena por
  tipo (`TIPOS_DO_ARQUIVO_PRINCIPAL`), depois `data_publicacao_pncp DESC`,
  depois `sequencial_documento DESC`. **Não olha o nome.**
- Leitura das exigências: `arquivo.candidatos` (`models/arquivo.js:75-103`)
  ordena por tipo, depois **pelo nome** (`prioridadeDoNome`,
  `infra/documento.js:247-263`: "edital" antes de "TR", "minuta/planilha" por
  último), depois pela data.
- O comentário de `arquivo.js:105-106` diz "É o mesmo que a lista de editais
  mostra (models/filtro.js)", e isso é falso. `arquivo.principal`
  (`arquivo.js:107-109,112`) **não tem chamador nenhum**, nem nos testes.

Pelo HTTP, o desempate da lista aparece em `GET /api/v1/editais`
(`arquivo_principal`, `filtro.js:855`). O da leitura só aparece em
`POST /api/v1/editais/[id]/exigencias` (o `arquivo` de cada exigência), que
precisa da IA simulada. O detalhe não expõe o principal: devolve `arquivos`
por `sequencial_documento` (`edital.js:490-499`). Para comparar os dois pelo
seam, o contrato do detalhe precisa ganhar `arquivo_principal`, ou o teste
precisa passar pela rota de exigências com a IA simulada.

**Cobertura por plataforma: a divergência bll.org / bnc.org / licitanet /
bb_licitacoes é real.** Quatro listas de domínios, que não concordam:

| Domínio                   | `fase-na-origem.js` (lê a fase; l. 249-284)                   | `participacao.js` (como participar; l. 45-70) | `monitoramento.js` SQL (cobertura; l. 8-28)  | `elegibilidade.js` (l. 37-41) |
| ------------------------- | ------------------------------------------------------------- | --------------------------------------------- | -------------------------------------------- | ----------------------------- |
| `bll.org.br`              | não lê: `sem_integracao`, plataforma "bll.org.br"             | "BLL Compras"                                 | `bll` (**conta como integrada**)             | —                             |
| `bnc.org.br`              | não lê: `sem_integracao`, "bnc.org.br"                        | "BNC - Bolsa Nacional de Compras"             | `bnc` (**integrada**)                        | —                             |
| `licitanet.com.br`        | `sem_integracao` "Licitanet"                                  | "Licitanet"                                   | `outros` ("Portais diversos sem integração") | —                             |
| `licitacoes-e.bb.com.br`  | `sem_integracao` "Licitações-e (BB)" (regex `licitacoes-e2?`) | sem nome (null)                               | `outros` (a regex é só `licitacoes-e2\.bb`)  | —                             |
| `licitacoes-e2.bb.com.br` | `sem_integracao` "Licitações-e (BB)"                          | sem nome (null)                               | `bb_licitacoes`                              | —                             |

Conferido rodando os dois models JS com essas URLs. Consequências:

- Um edital em `bll.org.br` entra no denominador da cobertura da BLL
  (`PLATAFORMAS_INTEGRADAS`, `monitoramento.js:180-182`), mas a conferência
  nunca o pega. O filtro `NA_PLATAFORMA_LIDA` sai de `faseNaOrigem.DOMINIOS`
  (`conferencia-na-origem.js:35-38`), que só tem `bllcompras.com` e
  `bnccompras.com`. A cobertura da BLL/BNC aparece **menor do que é** no
  `/status`.
- Na mesma página `/editais/[id]`, "Como participar" diz "BLL Compras"
  (`participacao`) e a origem diz "Sem integração: bll.org.br".
- A regra de domínio também é diferente: `fase-na-origem` e `elegibilidade`
  comparam o sufixo do host. O SQL de `monitoramento` procura uma substring
  sem âncora (`~* 'bll\\.org'`).

Pelo HTTP isso se vê no detalhe (`como_participar` × `fase_na_origem`) e em
`/status` (`qualidade…cobertura`). A busca e Oportunidades só mostram a
confirmação de cada edital, não a cobertura. Pôr "Cobertura" nas rotas de
busca e Oportunidades, como diz a proposta, **não bate**: a Cobertura de
verificação é um indicador por plataforma e só existe em `/status`
(`monitoramento.exclusoesECobertura`, `monitoramento.js:346-417`).

A spec também precisa **decidir**, não só unificar: `bll.org.br` e
`bnc.org.br` são lidos como a BLL (a mesma `lerBll`) ou ficam declarados
como lacuna? Hoje há dados para as duas leituras.

**Prontidão e catálogo de documentos: dois catálogos.**
`models/documentos.js:12` (`DOCUMENTOS`, 21 tipos, o checklist do edital) e
`models/lista-de-documentos.js:11` (`DOCUMENTOS_DA_EMPRESA`, 9 tipos, os
PDFs guardados). Os 9 estão contidos nos 21; 12 tipos só existem no
checklist. Os dois rodam no navegador. Pelo `CODING_STANDARDS.md` ("Código
que vai para o navegador"), o catálogo único precisa continuar num model
sem `infra/`.

**SSR de `/app`: há um defeito.** A API junta os PDFs enviados às
marcações: `marcados: { ...marcados, ...enviados }`
(`pages/api/v1/minha-empresa/index.js:19-31`, com
`documentosDaEmpresa.marcacoes`, `models/documentos-da-empresa.js:157-169`).
O SSR de `/app` usa `usuario.empresaDoUsuario` direto
(`pages/app.js:36-44`) e **não junta os enviados**. A primeira tela do
`/app` conta pendências sem os PDFs; o GET da API conta com eles.
`tests/integration/pages/app.test.js:84-104` não cobre esse caso.

**Pendências depois do envio do PDF: há um defeito.** Depois do envio,
`enviarDocumento` (`pages/app.js:313-331`) troca só a linha da tabela de
documentos. As pendências dos cartões saem de `painel.pendencias`
(`models/painel.js:84-96`), que lê `marcados`, e `marcados` não muda. A
conta dos cartões só se acerta ao recarregar (e, pelo item acima, nem
assim no SSR). A correção precisa seguir "Atualização otimista" do
`CODING_STANDARDS.md` (`setState` funcional).

**Migração das marcações anônimas: o código existe, mas ninguém chama.**
`minhaEmpresa.acompanhar(cnpj, { marcadosDoNavegador })`
(`models/minha-empresa.js:63-76`) leva as marcações do navegador para o
servidor. **Nenhuma página nem componente a chama.** O `/app` acompanha
por `api.acompanharEmpresa` (`pages/app.js:290-296`,
`models/api-do-painel.js:39`), sem migrar nada. `ChecklistDaEmpresa` só usa
`carregar`/`lerMarcados`/`situacao` (`components/ChecklistDaEmpresa.js:229-233,335`).
Só o teste unitário `tests/unit/models/minha-empresa.test.js` exercita essa
função. É o melhor exemplo para o item 3 (export órfão). Também é
**comportamento novo**, não refatoração.

### Dá para observar pelo seam?

- Elegibilidade, Garantia e Confirmação na origem: **sim**, com o edital
  gravado no banco e as rotas chamadas em processo (`tests/rota.js`).
- Desempate do arquivo principal: **em parte**. Depende de expor o principal
  no detalhe ou de simular a IA na rota de exigências.
- Cobertura por plataforma: **sim**, mas **só em `/status`** e, de forma
  indireta, no detalhe.
- SSR de `/app` e as marcações juntadas: **sim**, por `getServerSideProps` ou
  pelo E2E.
- Pendências logo depois do PDF e migração ao entrar: **só pelo E2E**.
  O estado é do React e do `localStorage`.

### Lacunas do seam 1

1. **Faltam adaptadores externos.** As rotas do seam 1 alcançam
   (conferido seguindo os imports de `tests/importados.js`):
   - `/editais/[id]`: IA, Infosimples, `documento` (baixa o PDF **do
     PNCP**), OCR, BrasilAPI (`infra/cnpj.js`) e Transparência (sanções).
   - Oportunidades: Infosimples, `documento`, BrasilAPI e IA.
   - `/app` e `minha-empresa`: BrasilAPI e Infosimples.
   - Login: Google (`infra/google.js`) e WhatsApp (`infra/whatsapp.js`).

   O comentário de fechamento da #15 registra que
   `pages/editais/[id].test.js` estoura o tempo quando há
   `TRANSPARENCIA_API_KEY`: a página consulta a API real de sanções. A spec
   precisa listar esses adaptadores.

2. **O E2E não simula nada do lado do servidor.** O servidor do E2E é outro
   processo, então o `jest.spyOn` não chega lá, e o Playwright responde a
   rota inteira no navegador (`sem-gasto.js`). "Navegador real + Postgres
   real" dá uma superfície só para o que **não** depende de serviço
   externo. Para o resto, fica a integração em processo.
3. Termos fora do `GLOSSARY.md`: "catálogo de documentos", "arquivo
   principal", "marcações". Ou entram no glossário, ou a issue explica o
   que são.

---

## Seam 2: coleta horária (`/api/v1/cron` + orquestrador de lotes)

### As superfícies existem?

- **`/api/v1/cron`**: `pages/api/v1/cron/index.js`. Seis modos
  (`l. 25-32`): `completa`, `incremental`, `atos`, `atos-antigos`, `origem`
  e `revalidacao`. Teste: `tests/integration/api/v1/cron/get.test.js` (o
  handler chamado em processo, `l. 43-70`).
- **Orquestrador de lotes**: `infra/scripts/disparar-coleta.js` chama o
  cron por `fetch` até acabar. `infra/scripts/agendar-coletas.js` monta a
  rodada da hora: coleta → `atos` → `atos-antigos` → `revalidacao` →
  `origem` (`l. 89-115`). Quem roda é o GitHub Actions self-hosted
  (`.github/workflows/coleta.yaml`). Testes: só unitários, com `fetch` e
  `esperar` falsos (`tests/unit/infra/scripts/disparar-coleta.test.js`,
  `agendar-coletas.test.js`).
- **Cliente do PNCP**: `infra/pncp.js`. Faz o `fetch` com timeout
  (`l. 20-24`) e põe o `status` no erro (`l. 10-18`). **Não repete nada.**

### Adaptadores externos: PNCP e origem bastam?

**Sim, para a coleta.** Do `models/coleta.js` saem só `infra/database`,
`infra/pncp` e `infra/documento`/`ocr`. Estes dois só entram pelo
`prioridadeDoNome` de `models/arquivo.js` e não fazem `fetch` na coleta. A
conferência usa `infra/origem.js`. A IA saiu da coleta (commit `296ba5f`,
teste `models/coleta/resumos.test.js`). Os scripts do orquestrador não
importam nada do projeto.

O cuidado é o lugar onde se simula. Hoje se faz `jest.spyOn(pncp,
"buscarX")`, que troca a função inteira. Se a repetição e o 429 entrarem
no cliente, como a proposta quer, esse jeito de simular **pula a lógica que
se quer testar**. Para ver repetição e 429 pelo cron, o falso precisa ficar
no `fetch` (ou no transporte do cliente), não nas funções `buscarX`.

O orquestrador também não cabe no mesmo seam do `jest.spyOn`: ele chama o
cron por HTTP. Para um teste só, `dispararColeta` precisa receber o
`fetch` por parâmetro (hoje ele usa o global, `disparar-coleta.js:24`), e
o teste o liga ao handler em processo (como `tests/rota.js`).

### Onde moram os conceitos

**Agregado de Edital: não existe e não há transação.** Não há `BEGIN` em
`models/` (só `infra/database.js:15`, o `connect`). A gravação passa por
estes comandos separados:

1. `edital.salvar`: o `INSERT … ON CONFLICT`, que zera
   `detalhes_coletados_em`; depois `conferirAgora`, que já conta para a
   Garantia; depois `atualizarBusca` (`models/edital.js:234-289`).
2. `salvarDetalhes`: busca os itens e os arquivos, depois
   `item.substituirDoEdital`, `arquivo.substituirDoEdital`,
   `atualizarBusca` e `marcarDetalhesColetados` (`models/coleta.js:225-256`).
3. `ramo.classificarEdital`, que roda mesmo quando os itens falham
   (`coleta.js:623-633`), e de novo na revalidação (`coleta.js:947-955`).

Pelo cron se vê um descolamento: o cabeçalho novo com os itens e arquivos
antigos, quando a busca dos detalhes falha. Basta simular
`buscarItens` falhando no PNCP e ler `GET /api/v1/editais/[id]`. Uma falha
**do banco** entre dois comandos não se provoca com falsos de PNCP e origem.
Atomicidade de verdade pede um teste num seam mais baixo, ou injeção de
falha no banco, que a proposta não lista. A spec também precisa definir
"sem descolamento": hoje o descolamento acontece **de propósito**. O
edital fica pendente e a próxima coleta refaz (`coleta.js:251-253`).

**"Varredura em 2 ondas" e "fila priorizada de detalhes": não existem.**
Hoje os detalhes são buscados na mesma passada, página por página
(`edital.pendentesDeDetalhes` + `coletarDetalhes`, `coleta.js:608-634`).
Não há "onda", "fila priorizada" nem "Leitura em 2 ondas" no código, em
`docs/` nem nas issues. É funcionalidade nova. A spec precisa dizer se um
edital só com o cabeçalho (onda 1) já entra no feed: o `conferirAgora` de
`edital.salvar` já dá a Garantia antes dos itens.

**Cursor de lotes: não é uniforme, e três modos nem usam cursor.**

| Modo                                    | Entrada                                        | Saída                                                                  |
| --------------------------------------- | ---------------------------------------------- | ---------------------------------------------------------------------- |
| `completa`                              | `paginaInicial`, `coletaId`, `limiteDePaginas` | `coleta_id`, `proxima_pagina`                                          |
| `incremental`                           | os mesmos e `modalidade`                       | e `proxima_modalidade` (`coleta.js:662-669`)                           |
| `atos`                                  | `coletaId`, `limiteDePaginas`                  | `coleta_id`, `proxima: { tipo, pagina }` (`atos-da-compra.js:227-231`) |
| `atos-antigos`, `origem`, `revalidacao` | `limite` (e `horas`)                           | `restantes`: uma fila tirada do banco, sem cursor                      |

Fontes: `cron/index.js:76-150,163-236` e as condições de parada de cada
modo em `disparar-coleta.js:91,145,211,249,310-363`. O comentário de
`cron/index.js:73` diz "origem" sobre a função `revalidarEstoque`: está
trocado.

Recomendação: pedir um **contrato de lote uniforme**
(`{ proximo: <opaco> | null, restantes }`) em vez de um "cursor uniforme".
Nos modos de fila, o `proximo` é só "ainda há".

**Repetição, 429 e ritmo: três políticas, nenhuma no cliente.**

- `coleta.comRepeticao` (`coleta.js:44-71`): 3 repetições com espera
  dobrando; para o 429, começa em 10 s (`l. 28-32`). Conta `chamadas`,
  `recusas429` e `temposEsgotados`. Também serve a revalidação
  (`coleta.js:925-930`).
- `atosDaCompra.coletarAtualizados` (`atos-da-compra.js:177-198`): **não
  repete**. Grava o erro e lança. Quem repete é o orquestrador, por HTTP:
  3 vezes, 5 s × tentativa (`disparar-coleta.js:16-55`).
- `atosDaCompra.carregarOrgaos` (`atos-da-compra.js:328-340`): uma
  repetição, sem espera maior e sem tratar o 429.
- Origem: pausa por plataforma quando vem `limite_de_consulta`
  (`conferencia-na-origem.js:242-280`, `infra/origem.js:60`).

**"Ritmo adaptativo" não existe.** A pausa é fixa (`pausaMs`; na coleta,
`COLETA_PAUSA_MS`, `coleta.js:21-24`). É comportamento novo.

Pelo cron, a repetição se vê nas contagens (`recusas_429`, `chamadas`). As
**esperas** não: no handler não dá para injetar `esperar`, e o 429 espera
10 + 20 + 40 s de verdade. Para testar a repetição, o cliente do PNCP vira
um seam próprio, com relógio injetável. Isso contradiz a ideia de apagar
os testes unitários que já fazem isso (`tests/unit/models/coleta.test.js:103-171`).

**Medição de qualidade: hoje é gravada antes da origem.**
`monitoramento.registrarNaColeta(id)` roda no fim do `executar`
(`coleta.js:779-784`). A rodada só faz `atos`, `revalidacao` e `origem`
depois (`agendar-coletas.js:89-115`). A divergência e a cobertura gravadas
em `coletas.qualidade`, a base do `historico`
(`monitoramento.js:451-482`, gravado por `registrarNaColeta`, l. 467), refletem a origem **da hora anterior**. O
alerta do CI lê o `/status` na hora (`infra/scripts/conferir-qualidade.js`).
Gravar depois da origem é mudança de comportamento. O modo `origem` não
recebe `coletaId` (`cron/index.js:95-105`), então o contrato precisa dizer
em qual coleta a medição fica.

### Lacunas do seam 2

1. **Banco compartilhado.** Uma `completa` íntegra no teste roda
   `edital.marcarSumidos` (`edital.js:577-594`) sobre **todos** os editais
   abertos do banco de desenvolvimento, não só os do teste. É o que já
   acontece em `cron/get.test.js:187-231` (`sumidos: expect.any(Number)`).
   A `incremental` íntegra renova `conferencias` em bloco
   (`coleta.js:743-760`). Com a varredura inteira no seam, isso piora. A
   spec deveria pedir um banco só para os testes (outro `POSTGRES_DB`),
   como o CI já tem.
2. **"Pipeline"** é termo a evitar no `GLOSSARY.md` (l. 6 e 9), e
   `tests/unit/copy.test.js:53-54` reprova a palavra em `pages/` e
   `components/`. Melhor "coleta horária" ou "rodada da hora" (o nome de
   `agendar-coletas.js`).
3. Termos fora do glossário: "Agregado de Edital", "onda", "fila
   priorizada", "cursor de lotes", "ritmo adaptativo", "atos da compra".
   "Leitura" já está no glossário (l. 22): "Leitura em 2 ondas" combina com
   ele.

---

## Seam 3: guarda estrutural de alcance

### As guardas existem?

- `tests/unit/codigo-do-navegador.test.js:28-42`: parte de `components/`,
  segue `import` e `require` (`tests/importados.js`) e reprova quem
  alcança `infra/`. Tem autoverificação (`l. 28-32`). As páginas não são
  ponto de partida (`pages/app.js` também roda no navegador). Isso fica
  fora do que a proposta diz.
- `tests/unit/models-usados.test.js:26-40`: o **arquivo** de model precisa
  ser alcançado a partir de `pages/`, `infra/scripts/` e `docs/`. Tem
  autoverificação (`l. 26-32`). Não olha exports.

### "Exports órfãos" é regra nova

Exemplos reais de hoje:

- `arquivo.principal` (`models/arquivo.js:107-112`): nenhum chamador.
- `minhaEmpresa.acompanhar` (`models/minha-empresa.js:65,110`): só o
  teste.
- `apresentacao.mascararCnpj` (`apresentacao.js:150`) e
  `monitoramento.motivosDeExclusao` (`monitoramento.js:721`): só os
  testes.
- `painel.diasAte` (`painel.js:53`): usado dentro do próprio arquivo e
  exportado para o teste.

Uma varredura rápida por nome acha esses casos, mas também dá falso
positivo e falso negativo: nomes comuns como `principal` e `acompanhar`
escapam. Os models misturam CJS (`exports.x`, usado como `modelo.x`) e ESM
(`export function`, `painel.js`). A guarda precisa resolver import por
módulo, não só por nome.

O `CODING_STANDARDS.md` ("Guardas") pede, para filtro novo, uma
autoverificação ("a varredura enxerga os exports") e ver a guarda falhar
antes do commit. A issue deve pedir as duas coisas. Também precisa decidir
se um export que só os testes usam conta como órfão. Se contar, testes
como `painel.test.js` (diasAte) e `apresentacao.test.js` (mascararCnpj)
quebram, ou passam a testar pela interface pública.

### Que testes unitários sairiam, e o que fica sem cobertura

Os candidatos (models que viram internos dos módulos fundos):

| Teste                                                                                  | Casos   | O que só ele cobre hoje                                                                                   | Dá para ver pelo seam de cima?                                                                    |
| -------------------------------------------------------------------------------------- | ------- | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `tests/unit/models/elegibilidade.test.js`                                              | 63      | a tabela de casos da regra (modalidade, situação, avisos, convocados...)                                  | Sim, mas cada caso vira edital no banco + HTTP (um de cada vez, servidor no ar): muito mais lento |
| `tests/unit/models/fase-na-origem.test.js`                                             | 28      | a leitura das páginas da BLL e do PCP com `tests/fixtures/origem/*.html`, identidade, prazo da plataforma | Sim, pelo modo `origem` com `origem.baixar` simulado, mas caro                                    |
| `tests/unit/models/confirmacao-na-origem.test.js`                                      | 15      | a validade (`validoAte`) por estado, com horário injetado                                                 | Só com relógio controlável; pelo HTTP o `now()` é do Postgres                                     |
| `tests/unit/models/participacao.test.js`                                               | 22      | o "como participar" por plataforma e modalidade                                                           | Sim, pelo detalhe                                                                                 |
| `tests/unit/models/documentos.test.js`, `lista-de-documentos`, `situacao-do-documento` | 31+7+13 | o checklist, o vencimento pelos dias de Brasília, `DIAS_DE_AVISO`                                         | Em parte. O E2E de documentos já avança o relógio (`documentos.spec.js:86`)                       |
| `tests/unit/models/painel.test.js`                                                     | 41      | cartões, KPIs, Prontidão, `comoEstava`                                                                    | Em parte, pelo E2E                                                                                |
| `tests/unit/models/minha-empresa.test.js`, `marcacoes`                                 | 14+4    | a migração (código morto) e o `localStorage` quebrado                                                     | Só pelo E2E                                                                                       |
| `tests/unit/models/coleta.test.js`                                                     | 20      | a repetição com espera dobrando, o 429, o tempo do lote (2 min), "interrompida"                           | **Não** sem `esperar`/`agora` injetáveis no cliente                                               |
| `tests/unit/infra/scripts/disparar-coleta.test.js`, `agendar-coletas.test.js`          | 17+18   | as tentativas por HTTP, o modo da hora (domingo 06:00 em Brasília), 409 → completa                        | **Não** sem relógio injetável                                                                     |

Regra prática: apague quando o seam de cima cobre **o mesmo caso** e
consegue injetar o tempo. Mantenha os testes de tabela das regras puras
(Elegibilidade, a leitura da origem, a validade da confirmação). Eles são a
interface dos módulos fundos, não de módulos rasos.

---

## Tamanho e divisão

- As issues até aqui são fatias verticais de 1,5 a 2,6 mil caracteres
  (#9 a #15), cada uma com um critério de aceite testável e ligadas por
  `blocked-by`. A única maior, a #7 (8,2 mil), era uma referência de
  qualidade, não uma implementação. Os milestones "Coleta confiável" e
  "Interface unificada na raiz — Camada 1" estão com tudo fechado.
- A spec mãe mistura três tipos de trabalho:
  - refatoração sem mudar comportamento: uma lista de plataformas, uma
    regra de Elegibilidade, um desempate, um catálogo, o cliente do PNCP;
  - correção de defeito: SSR de `/app`, pendências depois do PDF,
    migração das marcações, cobertura da BLL/BNC subestimada;
  - funcionalidade nova: 2 ondas, fila priorizada, ritmo adaptativo, a
    medição gravada depois da origem.

  Num PR só, a revisão "Spec" do `code-review` não tem como dizer o que
  devia mudar de comportamento.

**Recomendação.** Uma issue-mãe com o desenho dos seams e as decisões
(este documento). Os filhos saem como sub-issues, em `ready-for-agent`,
cada um com o seu seam e os testes que apaga:

1. Uma lista de plataformas (decidir `bll.org.br`/`bnc.org.br`,
   Licitanet, Licitações-e). Seam: o detalhe e `/status`.
2. Elegibilidade, Garantia e Confirmação na origem numa regra só (JS e SQL
   juntos ou gerados da mesma fonte). Seam: busca, Oportunidades e
   detalhe, levando para o HTTP o teste "três portas".
3. O desempate do arquivo principal, um só (e expor o principal no
   detalhe). Seam: busca e detalhe.
4. Um catálogo de documentos e a Prontidão. Correções: o SSR de `/app` com
   os PDFs enviados, as pendências logo depois do PDF, a migração das
   marcações ao acompanhar. Seam: `getServerSideProps` + E2E.
5. O cliente do PNCP com repetição e 429 (incluindo os atos), com o falso
   no `fetch` e o relógio injetável.
6. O contrato de lote uniforme no cron e no orquestrador, com `fetch`
   injetável no `dispararColeta`. Depende de 5.
7. O Agregado de Edital numa transação. Depende de 5.
8. A Leitura em 2 ondas, com a fila priorizada. Funcionalidade, depende de
   5, 6 e 7.
9. A qualidade gravada depois da Confirmação na origem. Depende de 6.
10. A guarda de exports órfãos, com autoverificação e falha vista. Pode ir
    primeiro: ela acha `arquivo.principal` e `minhaEmpresa.acompanhar`.

Antes de 1, um passo pequeno: banco separado para os testes (por causa do
`marcarSumidos`).

## Ajustes sugeridos ao texto da issue

- Trocar "pipeline horária" por "coleta horária" (o glossário evita
  "pipeline").
- No seam 1, listar os adaptadores simulados: PNCP (download de arquivos),
  IA, BrasilAPI, Transparência, Infosimples, Google e WhatsApp. Dizer que
  o E2E só cobre o que não depende deles, porque responde as rotas no
  navegador.
- Tirar "Cobertura de verificação" da busca e de Oportunidades: ela fica em
  `/status`. Pedir a coerência entre `como_participar` e `fase_na_origem`
  no detalhe.
- Separar o que é correção (SSR de `/app`, pendências depois do PDF,
  migração das marcações, cobertura da BLL/BNC) e o que é funcionalidade
  (2 ondas, fila, ritmo adaptativo, medição depois da origem) do que é
  refatoração.
- Trocar "cursor uniforme" por "contrato de lote uniforme"
  (`proximo` + `restantes`).
- Dizer que o falso do PNCP fica no `fetch` (ou no transporte) e que o
  cliente aceita `esperar`/`agora`. Sem isso, a repetição e o 429 não se
  testam pelo cron.
- Dizer como se testa a atomicidade: falha do PNCP no meio, pelo cron;
  falha do banco, num seam mais baixo.
- Pedir um banco de testes separado.
- No item 3: autoverificação do filtro de exports, falha vista antes do
  commit, e decidir se "só os testes usam" conta como órfão. Trocar "apagar
  os testes unitários" por "apagar os que o seam de cima cobre caso a caso".
  Ficam os testes de tabela das regras puras e os de tempo.
- Escrever "garantia da proposta" quando for o documento, para não
  confundir com a Garantia do glossário.
