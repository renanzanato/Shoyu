# Fase na plataforma de origem

Issue #5. O PNCP atrasa em relação à plataforma onde o fornecedor envia a
proposta: um edital pode ter prazo no futuro no PNCP e já estar em disputa,
habilitação, homologado ou suspenso na origem. O Shoyu lê a fase na origem
e, quando a plataforma confirma que não aceita proposta nova, tira o edital
das oportunidades mesmo com a data do PNCP no futuro.

Princípio: **o Shoyu só diz que a plataforma confirmou o que ela confirmou
há pouco.** Tudo o que não deu para ler fica "não confirmado", com o motivo,
e nunca vira confirmação.

## Qual plataforma primeiro

Medido em 22/11/2026 na listagem "propostas abertas" do PNCP, a mesma que a
coleta lê (`docs/qualidade-do-feed/plataformas-na-listagem.mjs`, resultado em
`2026-11-22-plataformas-na-listagem.json`):

| Plataforma                 | Pregão eletrônico (300 de 18.275) | Concorrência eletrônica (300 de 4.118) | Dispensa (300 de 3.696) |
| -------------------------- | --------------------------------- | -------------------------------------- | ----------------------- |
| Compras.gov.br             | **43,0%**                         | **41,0%**                              | 17,0%                   |
| sem link no PNCP           | 28,0%                             | 23,7%                                  | 49,7%                   |
| BLL + BNC (mesmo sistema)  | **5,3%**                          | **6,7%**                               | 3,0%                    |
| Licitanet                  | 4,7%                              | 5,0%                                   | 0,7%                    |
| Portal de Compras Públicas | 4,0%                              | 4,7%                                   | 2,0%                    |

**Compras.gov.br: sem integração.** É a plataforma com mais editais, mas
não há fonte oficial com a fase da sessão:

- A API oficial de dados abertos (`dadosabertos.compras.gov.br`, módulo de
  contratações da Lei 14.133) espelha o PNCP. Os campos são
  `situacaoCompraIdPncp`, `dataEncerramentoPropostaPncp` e
  `existeResultado`; não há fase da sessão (disputa, julgamento,
  habilitação). Conferido com a compra `17908305900352026` em 22/11/2026.
- O módulo legado de pregões (`ds_situacao_pregao`) vem vazio para as
  compras da 14.133.
- A página pública de acompanhamento exige hCaptcha, e o Shoyu não contorna
  captcha.

Atenuante: o próprio Compras.gov.br alimenta o PNCP, então o prazo do PNCP
é o do sistema. Se surgir uma fonte oficial com a fase (um pedido à
SEGES/Serpro, por exemplo), ela entra em `infra/` como as outras.

**BLL/BNC: a primeira com o mapa completo.** É a maior plataforma em que a
fase é confirmável: página pública que o fornecedor vê, sem login nem
captcha. A página mostra também o número do processo, o que permite
conferir que ela é do edital certo. O Portal de Compras Públicas continua
lido com os mesmos estados, validade e falhas, mas a classificação dele
ainda é por palavras e sem conferência de identidade.

## Estados

`models/fase-na-origem.js` lê a página e devolve o estado:

| Estado           | Quando                                                                                                     | Efeito                                                                       |
| ---------------- | ---------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `aceitando`      | A plataforma mostra a recepção de propostas e o prazo dela não passou                                      | Aberto, com a plataforma como fonte e o prazo dela                           |
| `nao_aceitando`  | Fase depois da recepção (fase `encerrada`), suspensão (fase `suspensa`), ou prazo da plataforma já passado | Sai das oportunidades, mesmo com o prazo do PNCP no futuro                   |
| `nao_confirmado` | Qualquer outra coisa (ver motivos)                                                                         | Não decide nada: valem as regras do PNCP, com o rótulo "fase não confirmada" |

Mapa da BLL/BNC, pelo campo STATUS da página (lista exata; texto fora dela
fica `nao_confirmado`, com o texto guardado):

- **aceitando:** RECEPÇÃO DE PROPOSTAS.
- **não aceitando, suspensa:** SUSPENSO.
- **não aceitando, encerrada:** ANÁLISE DE PROPOSTAS, (AGUARDANDO / EM)
  DISPUTA, HABILITAÇÃO, JULGAMENTO, RECURSO, ADJUDICADO, HOMOLOGADO, EM
  FINALIZAÇÃO, FINALIZADO, ENCERRADO, DESERTO, FRACASSADO, CANCELADO,
  REVOGADO, ANULADO.
- **ainda não mapeado:** PUBLICADO (visto em 22/11/2026 com o fim do
  recebimento no futuro). Fica `nao_confirmado` até se saber se a recepção
  já abriu.

**A página é deste edital?** Na BLL/BNC, o PROCESSO da página
(`AdmNumber`) precisa bater com o `processo` do PNCP; sem processo, decide
o número da compra. Em 44 de 44 editais conferidos em 22/11/2026, os dois
eram iguais. Se não batem, o resultado é `nao_confirmado` com o motivo
`pagina_de_outro_processo`.

## Validade

`models/confirmacao-na-origem.js`:

| Confirmação                                    | Vale por       | Por quê                                                                                         |
| ---------------------------------------------- | -------------- | ----------------------------------------------------------------------------------------------- |
| `aceitando`                                    | 3 horas        | A plataforma pode suspender ou fechar a qualquer momento; é a janela da garantia do PNCP        |
| `nao_aceitando`, suspensa                      | 3 horas        | Pode reabrir                                                                                    |
| `nao_aceitando`, encerrada                     | 7 dias         | Não volta para a recepção sem republicação; uma consulta que falhe não devolve o edital ao feed |
| qualquer uma, se o PNCP republicar depois dela | deixa de valer | O edital vai para o começo da fila da próxima rodada                                            |

O `aceitando` vale as 3 horas inteiras mesmo que o prazo da plataforma
acabe antes: é esse prazo, ainda confirmado, que fecha o edital. Se a
validade acabasse no prazo, o edital cairia nas regras do PNCP, cujo prazo
pode ser mais tarde.

## Falhas

A tentativa fica separada da confirmação (`conferencias_na_origem`):
`conferido_em`, `tentativa_resultado` e `erro` são a última tentativa;
`estado`, `confirmado_em` e `valido_ate` são a última confirmação.

| Motivo                                        | O que é                                                    | O que acontece                                                                                   |
| --------------------------------------------- | ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `timeout`                                     | A plataforma não respondeu em 30 s                         | Registra a tentativa; a confirmação anterior continua valendo até vencer                         |
| `link_indisponivel`                           | 404, 410, 5xx, DNS, conexão recusada                       | Idem                                                                                             |
| `bloqueado`                                   | 403, captcha ou desafio do Cloudflare                      | Idem; nada é contornado                                                                          |
| `limite_de_consulta`                          | 429, ou 503 com `Retry-After`                              | Idem, e a plataforma fica fora do resto da rodada (contada em `adiados`)                         |
| `formato_desconhecido`                        | A página abriu sem o campo da fase                         | Derruba um `aceitando` anterior (a recepção não aparece mais); `nao_aceitando` anterior continua |
| `fase_desconhecida`                           | Texto da fase fora da lista                                | Idem, e o texto fica guardado para ampliar a lista                                               |
| `pagina_de_outro_processo`                    | O processo da página não é o do PNCP                       | Idem                                                                                             |
| `identidade_nao_conferida`                    | O PNCP não informa o número para comparar                  | Idem                                                                                             |
| `sem_integracao`, `sem_link`, `link_invalido` | Plataforma que o Shoyu não lê, ou link ausente ou inválido | Nem abre a página; o edital fica `nao_confirmado` com o motivo                                   |

A pausa entre páginas é de 1 s; a rodada roda a cada hora, depois da coleta
do PNCP (`GET /api/v1/cron?modo=origem`).

## Comparação com a tela do fornecedor

`docs/qualidade-do-feed/comparar-origem.mjs` pega editais BLL/BNC da
listagem de propostas abertas do PNCP. Para cada um, compara o que a
integração conclui com o que a tela mostra, aberta num Chromium com os
scripts da página rodando: campos STATUS, FIM REC. PROPOSTA e PROCESSO.

**22/11/2026, 16:55–16:58 (Brasília), 70 editais**
(`2026-11-22-comparacao-origem.json`):

- **0** divergências entre a integração e a tela.
- 69 confirmados (64 aceitando, 5 não aceitando) e 1 não confirmado
  (PUBLICADO).
- **5** que o PNCP lista como recebendo propostas e a plataforma confirma
  que não:
  - 2 homologados, "Divulgada" no PNCP com prazo em 2027:
    `14105704000133-1-000001/2026` e `02215275000178-1-000738/2026`;
  - 1 suspenso na BLL com o PNCP dizendo "Divulgada" e prazo em 24/11:
    `45547403000193-1-000098/2026`;
  - 2 suspensos também no PNCP.

## Acompanhamento

`GET /api/v1/status` → `editais.origem`, por plataforma:

- `aceitando` e `naoAceitando`: confirmações que valem;
- `naoConfirmado`: conferências sem confirmação que valha;
- `divergencias`: não aceitando na origem com o PNCP ainda recebendo propostas;
- `motivos24h`: por que as tentativas das últimas 24 horas não confirmaram.

## Onde está cada parte

| Parte                                              | Arquivo                                 |
| -------------------------------------------------- | --------------------------------------- |
| Baixar a página, com o motivo da falha             | `infra/origem.js`                       |
| Ler a fase, mapear o estado, conferir a identidade | `models/fase-na-origem.js`              |
| Validade e estado que vale agora                   | `models/confirmacao-na-origem.js`       |
| Rodada de conferência (tentativa ≠ confirmação)    | `models/conferencia-na-origem.js`       |
| Decisão de elegibilidade e frase para a tela       | `models/elegibilidade.js`               |
| Mesmas regras em SQL, na busca                     | `models/filtro.js` (`VALIDA_NA_ORIGEM`) |
| Indicadores                                        | `models/monitoramento.js`               |
