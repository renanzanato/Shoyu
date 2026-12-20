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
conferir que ela é do edital certo. O Portal de Compras Públicas mantém o
formato antigo e também lê o selo atual "Recebendo propostas": reconhece o
texto exato em um elemento isolado, sem depender de classes CSS ou tags de
campo. Ícone/SVG junto ao texto do selo é permitido; o limite é lido após o
rótulo "Limite p/ Recebimento das Propostas", e a identidade pelo valor após
"Nº do Processo:", inclusive quando o rótulo e o valor aparecem juntos no
breadcrumb. O núcleo número/ano precisa corresponder aos identificadores
`numeroCompra` e `processo` disponíveis no PNCP; prefixos de modalidade e
zeros à esquerda não alteram a comparação. Um número sem ano só é comparável
quando o PNCP também fornece `anoCompra`. Frase em parágrafo, mais de um selo,
identidade ausente ou divergente e limite não legível ficam
`nao_confirmado`.

A fixture atual é mínima e sintética, baseada na estrutura relatada no
navegador; não é uma cópia do HTML real. O acesso à página pública de exemplo
não resolveu DNS neste ambiente. A fixture cobre o selo, breadcrumb e seção
Datas com elementos `div`/`span` e classes utilitárias arbitrárias, sem
depender dessas classes ou tags para reconhecer os dados. Na primeira
verificação de produção, comparar o texto servido com a página real; se os
rótulos ou o texto isolado do selo mudarem, o leitor falha fechado como
`formato_desconhecido`.

**Causa raiz da baixa cobertura do Portal (rodada de origem paralela,
20/12/2026, evidência operacional reportada):** o leitor só comparava o
processo da página com `processo` do PNCP e fazia isso com igualdade do texto
normalizado, que preservava prefixos de modalidade. Não conferia
`numeroCompra`, e um `processo` administrativo divergente podia reprovar uma
compra cujo número e ano exibidos eram os mesmos. A rodada encontrou BNC em
94,2% e BLL em 95,8%, mas o Portal em 11 aceitando / 11 verificados de 2.776
(0,4%); em 24 h, `pagina_de_outro_processo` ocorreu 407 vezes e
`formato_desconhecido` 3.560 vezes, degradando o feed somente pelo Portal.
O ajuste compara número/ano extraídos do breadcrumb contra os dois campos do
PNCP, normaliza modalidade e zeros, e usa `anoCompra` como evidência quando
`numeroCompra` não contém ano. Não reduz limiar nem relaxa falha fechada.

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

## Capacidade e execução agendada

A coleta do GitHub Actions roda `coleta-no-processo.js`: o handler do cron é
invocado no mesmo processo, sem o corte de 300 s da Vercel. O workflow mantém
seu timeout atual de 330 min. Cada chamada de origem tem limite de API 1.000;
o disparo usa 750 no máximo por chamada, selecionando até 250 de cada portal
(PCP, BNC e BLL). Executa até 4 páginas simultâneas por portal e 12 no total.
Na intercalação de rodadas longas (#168), segue valendo um único lote de
origem antes de voltar à coleta principal; a rodada horária completa pode
continuar drenando lotes de 750 até acabar a fila.

Com rodadas horárias e validade de 3 h, há três oportunidades por janela:
250 × 3 = 750 conferências por portal. Para 20% da cobertura observada, os
alvos são PCP 556/2.776, BNC 224/1.118 e BLL 216/1.080. Mesmo com rendimento
de 75% em páginas confirmáveis, cada portal alcança 562 confirmações em 3 h;
para o PCP, o maior alvo, isso deixa margem de 6 confirmações. O limiar de
20% e a prova de identidade não mudam.

Na amostra operacional anterior, 100 conferências seriais levavam cerca de
4 min. Com 750 itens em 12 posições de trabalho, a mesma latência média
implica aproximadamente 2,5 min para esse lote, antes do tempo de gravação
no banco; é uma estimativa, não uma garantia de duração. Cada leitura ainda
pode esperar até 30 s. Um bloqueio ou 429 abre o freio imediatamente naquela
plataforma; três erros temporários consecutivos (timeout/5xx) também param
novos envios. Até quatro leituras já em voo podem terminar, e PCP/BNC/BLL
continuam independentes. Cada tentativa gravada mantém o intervalo de uma
hora antes de nova conferência; as páginas adiadas voltam a entrar na fila
na rodada seguinte.

Risco remanescente: páginas lentas sem falhas repetidas ou rendimento abaixo
de 75% podem impedir a meta dentro de 3 h; rodadas completas e lotes grandes
continuam sujeitos ao timeout de 330 min do workflow. Não se contorna captcha
nem bloqueio e não se reduz o limiar para compensar cobertura insuficiente.
Após publicar, verificar `/api/v1/status` → `editais.origem` em cada uma das
três plataformas: a cobertura deve crescer, `motivos24h` deve mostrar o
resultado do leitor e as confirmações `aceitando` devem ter até 3 h.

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

`GET /api/v1/status`:

- `qualidade.indicadores.cobertura[]`, por plataforma: comparar
  `verificadosNaOrigem` com `abertos` e acompanhar o percentual `cobertura`.
- `editais.origem`, por plataforma:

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
