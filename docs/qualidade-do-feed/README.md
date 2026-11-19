# Editais que aparecem abertos e já estão em fase avançada — amostra de 19/11/2026

Objetivo: transformar os casos que chegam ao fornecedor em exemplos
reproduzíveis e ter uma referência da qualidade atual do feed.

## Como foi feito

- **Feed** = o que a busca mostra hoje: editais com
  `data_encerramento_proposta >= now()` (`models/filtro.js`, `CONDICAO_DE_ABERTO`).
  A situação da compra não entra no filtro.
- **Amostra**: 30 editais, estratificada para cobrir os casos suspeitos e
  alguns típicos (`amostra.sql`, semente 0.42). Banco de desenvolvimento,
  última coleta em 18/11/2026 13:14 (Brasília).
- **Comparação**: para cada edital, `verificar-amostra.mjs` consultou ao vivo
  - o PNCP: `api/consulta/v1/orgaos/{cnpj}/compras/{ano}/{seq}` (situação,
    datas), `api/pncp/v1/.../itens` (situação e resultado de cada item) e
    `.../historico` (documentos incluídos);
  - a página do `linkSistemaOrigem`, procurando palavras de fase
    ("recebendo propostas", "suspenso", "homologado"…);
  - as páginas que só carregam com JavaScript, abertas num Chromium headless
    (Playwright) por `origem-no-navegador.cjs`, das 18:25 às 18:27.
- **Horário da verificação**: 19/11/2026, das 17:44 às 17:47 (Brasília) no
  PNCP; das 18:25 às 18:27 na origem pelo navegador. O horário de cada edital
  está na tabela, em `2026-11-19-amostra.json` e em `2026-11-19-origem.json`.
- Datas na tabela estão no horário de Brasília, como o PNCP publica. O feed
  guarda em UTC, e a conversão confere em todos os 30 casos.

## Classes de fase observada

| Classe | O que significa                                                                                                                                           | Na amostra |
| ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| **A**  | Fase avançada **confirmada no PNCP**: homologado, com resultado ou contrato                                                                               | 3          |
| **B**  | Prazo implausível para a modalidade (pregão ou dispensa com mais de 1 ano entre abertura e encerramento): provável fase avançada, **o PNCP não confirma** | 5          |
| **C**  | Suspensa ou revogada **no próprio PNCP**, mas exibida como aberta                                                                                         | 7          |
| **D**  | "Divulgada" no PNCP, mas os documentos mostram suspensão ou itens cancelados, e a origem não pôde ser lida                                                | 1          |
| **F**  | Aberta, mas a data de encerramento do PNCP diverge da origem                                                                                              | 1          |
| **E**  | Coerente: aberta e sem sinal de fase avançada                                                                                                             | 13         |

16 dos 30 (A+B+C+D) não deveriam aparecer como oportunidade aberta, ou pelo
menos não sem um aviso. Como a amostra foi puxada para os casos suspeitos,
isso não é uma taxa: a taxa do feed inteiro está em "Referência". O caso F é
o erro inverso: o edital sairia do feed 2 dias antes de fechar de verdade.

## Tabela da amostra

O link do número de controle abre a página pública no PNCP. Em "Plataforma de
origem": **lida** quer dizer que a página foi lida sem navegador; **lida no
navegador**, que precisou do Chromium headless; **bloqueada** quer dizer que a
página exige captcha (Compras.gov.br usa hCaptcha) ou o desafio do Cloudflare.
O captcha não foi contornado: essas origens só podem ser conferidas por uma
pessoa.

| Classe | Nº de controle PNCP                                                                      | Modalidade                | Órgão                                                       | Abertura das propostas | Encerramento das propostas | Situação no feed  | Situação no PNCP  | Fase observada                                                                     | Plataforma de origem                                                                                                                                                                                                  | Verificado em    |
| ------ | ---------------------------------------------------------------------------------------- | ------------------------- | ----------------------------------------------------------- | ---------------------- | -------------------------- | ----------------- | ----------------- | ---------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- |
| A      | [05054937000163-1-000041/2026](https://pncp.gov.br/app/editais/05054937000163/2026/41)   | Pregão - Eletrônico       | SECRETARIA DE ESTADO DE EDUCACAO (PA)                       | 08/06/2026 11:00       | 08/06/2027 11:00           | Divulgada no PNCP | Divulgada no PNCP | Contrato já assinado (MI. Montreal); registrado como pregão                        | sem link no PNCP                                                                                                                                                                                                      | 19/11/2026 17:44 |
| A      | [15849540000111-1-000015/2026](https://pncp.gov.br/app/editais/15849540000111/2026/15)   | Pregão - Eletrônico       | INSTITUTO DE PREV DOS SERV PUBLICOS DO EST DE RONDONIA (RO) | 12/07/2026 00:00       | 12/07/2027 00:00           | Divulgada no PNCP | Divulgada no PNCP | Homologado (R$ 399.800), itens com resultado                                       | [contratosgov.com.br](https://contratosgov.com.br/Transparencia/DetalhesContratacao?hsCliente=iperon&p_idContratacao=2623): bloqueada (Cloudflare)                                                                    | 19/11/2026 17:44 |
| A      | [50853555000154-1-000169/2024](https://pncp.gov.br/app/editais/50853555000154/2024/169)  | Pregão - Eletrônico       | SERVICO MUNICIPAL DE AGUA E ESGOTO (SP)                     | 13/05/2024 08:36       | 27/05/2027 08:30           | Divulgada no PNCP | Divulgada no PNCP | Homologado e contratado em 2024 (14/14 itens com resultado)                        | sem link no PNCP                                                                                                                                                                                                      | 19/11/2026 17:44 |
| B      | [01612509000158-1-000372/2024](https://pncp.gov.br/app/editais/01612509000158/2024/372)  | Pregão - Eletrônico       | MUNICIPIO DE SARZEDO (MG)                                   | 29/07/2024 15:31       | 13/08/2027 09:00           | Divulgada no PNCP | Divulgada no PNCP | Pregão de 2024 com prazo em 2027: data provavelmente errada                        | [app2.licitardigital.com.br](https://app2.licitardigital.com.br/pesquisa/37929): bloqueada (Cloudflare)                                                                                                               | 19/11/2026 17:44 |
| B      | [18094839000100-1-000015/2024](https://pncp.gov.br/app/editais/18094839000100/2024/15)   | Dispensa                  | MUNICIPIO DE IBERTIOGA (MG)                                 | 25/03/2024 17:00       | 01/04/2027 07:59           | Divulgada no PNCP | Divulgada no PNCP | Dispensa de 2024 com prazo em 2027                                                 | sem link no PNCP                                                                                                                                                                                                      | 19/11/2026 17:46 |
| B      | [10480867000145-1-000014/2024](https://pncp.gov.br/app/editais/10480867000145/2024/14)   | Dispensa                  | FUNDO MUNICIPAL DE SAUDE (GO)                               | 08/08/2024 09:00       | 27/08/2027 23:00           | Divulgada no PNCP | Divulgada no PNCP | Dispensa de 2024 com prazo em 2027                                                 | sem link no PNCP                                                                                                                                                                                                      | 19/11/2026 17:46 |
| B      | [08940702000167-1-000041/2026](https://pncp.gov.br/app/editais/08940702000167/2026/41)   | Dispensa                  | MUNICIPIO DE BOA VENTURA (PB)                               | 06/05/2026 08:00       | 12/05/2027 11:00           | Divulgada no PNCP | Divulgada no PNCP | Dispensa de 05/2026 com prazo em 05/2027                                           | [contratosgov.com.br](https://contratosgov.com.br/Transparencia/DetalhesContratacao?hsCliente=PMBV&p_idContratacao=2474): bloqueada (Cloudflare)                                                                      | 19/11/2026 17:46 |
| B      | [06376974000150-1-000061/2024](https://pncp.gov.br/app/editais/06376974000150/2024/61)   | Dispensa                  | MUNICIPIO DE JOSELANDIA (MA)                                | 02/09/2024 22:46       | 06/09/2027 07:55           | Divulgada no PNCP | Divulgada no PNCP | Dispensa de 2024 com prazo em 2027                                                 | [comprasjoselandiama.com.br](http://www.comprasjoselandiama.com.br/): link aponta para a página inicial, que responde 404                                                                                             | 19/11/2026 17:46 |
| C      | [82575812000120-1-000336/2026](https://pncp.gov.br/app/editais/82575812000120/2026/336)  | Concorrência - Eletrônica | MUNICIPIO DE PORTO BELO (SC)                                | 13/11/2026 09:00       | 30/11/2026 08:30           | Revogada          | Suspensa          | Suspensa (feed ainda diz Revogada); origem: "Suspenso - antes da abertura"         | [www.portaldecompraspublicas.com.br](https://www.portaldecompraspublicas.com.br/processos/SC/Prefeitura-Municipal-de-Porto-Belo-1303/CPMP-178-2026-2026-525168): lida                                                 | 19/11/2026 17:46 |
| C      | [76178037000176-1-000181/2026](https://pncp.gov.br/app/editais/76178037000176/2026/181)  | Pregão - Eletrônico       | MUNICIPIO DE GUARAPUAVA (PR)                                | 12/11/2026 17:00       | 01/12/2026 09:00           | Suspensa          | Suspensa          | Suspensa                                                                           | sem link no PNCP                                                                                                                                                                                                      | 19/11/2026 17:47 |
| C      | [50122571000177-1-000534/2025](https://pncp.gov.br/app/editais/50122571000177/2025/534)  | Concorrência - Eletrônica | MUNICIPIO DE ITATIBA (SP)                                   | 05/12/2025 08:00       | 31/12/2026 08:50           | Revogada          | Revogada          | Revogada (todos os itens cancelados)                                               | sem link no PNCP                                                                                                                                                                                                      | 19/11/2026 17:47 |
| C      | [76208867000107-1-000334/2026](https://pncp.gov.br/app/editais/76208867000107/2026/334)  | Pregão - Eletrônico       | MUNICIPIO DE CASCAVEL (PR)                                  | 12/08/2026 09:00       | 29/12/2026 09:00           | Revogada          | Revogada          | Revogada (70/70 itens cancelados)                                                  | [Compras.gov.br](https://cnetmobile.estaleiro.serpro.gov.br/comprasnet-web/public/compras/acompanhamento-compra?compra=98749305000152026): bloqueada (hCaptcha)                                                       | 19/11/2026 17:47 |
| C      | [18313817000185-1-000142/2026](https://pncp.gov.br/app/editais/18313817000185/2026/142)  | Concorrência - Eletrônica | MUNICIPIO DE PARA DE MINAS (MG)                             | 16/07/2026 08:00       | 25/11/2026 09:00           | Suspensa          | Suspensa          | Suspensa                                                                           | sem link no PNCP                                                                                                                                                                                                      | 19/11/2026 17:47 |
| C      | [76022516000107-1-000087/2026](https://pncp.gov.br/app/editais/76022516000107/2026/87)   | Concorrência - Eletrônica | MUNICIPIO DE ANTONINA (PR)                                  | 21/07/2026 08:00       | 07/12/2026 08:30           | Suspensa          | Suspensa          | Suspensa                                                                           | [bllcompras.com](https://bllcompras.com/Process/ProcessView?param1=[gkz]JvS_1DrJT8I/SjtPHzp/qr6I/JfOfkfsbLH0UvG4yqq7DYTCcMb55HEmqXeOJJpHfdqRPlCuv1PZfYW8GCqj99z3SMrS_ohuN3d1O/_KMKU=): lida                           | 19/11/2026 17:47 |
| C      | [07237373000120-1-000084/2025](https://pncp.gov.br/app/editais/07237373000120/2025/84)   | Pregão - Eletrônico       | BANCO DO NORDESTE DO BRASIL (CE)                            | 29/10/2026 08:00       | 23/11/2026 10:00           | Suspensa          | Suspensa          | Suspensa                                                                           | [Compras.gov.br](https://cnetmobile.estaleiro.serpro.gov.br/comprasnet-web/public/landing?destino=acompanhamento-compra&compra=17908505901022025): bloqueada (hCaptcha)                                               | 19/11/2026 17:47 |
| D      | [05469845000144-1-000013/2026](https://pncp.gov.br/app/editais/05469845000144/2026/13)   | Pregão - Eletrônico       | SECRETARIA DE ESTADO DE GOVERNO (GO)                        | 13/11/2026 08:00       | 30/11/2026 10:00           | Divulgada no PNCP | Divulgada no PNCP | Divulgada; houve aviso de suspensão e edital revisado; 1 item cancelado            | [Compras.gov.br](https://cnetmobile.estaleiro.serpro.gov.br/comprasnet-web/public/compras/acompanhamento-compra?compra=92867705000072026): bloqueada (hCaptcha)                                                       | 19/11/2026 17:45 |
| F      | [13937032000160-1-002205/2026](https://pncp.gov.br/app/editais/13937032000160/2026/2205) | Pregão - Eletrônico       | ESTADO DA BAHIA (BA)                                        | 12/08/2026 17:00       | 25/11/2026 08:59           | Divulgada no PNCP | Divulgada no PNCP | Aberta, mas o prazo na origem é 2 dias depois do PNCP                              | [licitacoes-e2.bb.com.br](https://licitacoes-e2.bb.com.br/aop-inter-estatico/visualizar-processo-publico/1098459): lida no navegador às 18:26. "Acolhimento de Propostas" até **27/11 09:00**; o PNCP diz 25/11 08:59 | 19/11/2026 17:44 |
| E      | [87849923000109-1-000533/2026](https://pncp.gov.br/app/editais/87849923000109/2026/533)  | Pregão - Eletrônico       | MUNICIPIO DE BENTO GONCALVES (RS)                           | 13/08/2026 16:00       | 27/11/2026 08:30           | Divulgada no PNCP | Divulgada no PNCP | Reaberta em 10/11 após suspensão; lote 1 recebendo propostas, lotes 2–5 cancelados | [pregaobanrisul.com.br](https://pregaobanrisul.com.br/editais/0114_2026/355377): lida no navegador às 18:25. Lote 1 "Recebendo propostas", disputa 27/11 08:40 (confere)                                              | 19/11/2026 17:44 |
| E      | [87455531000157-1-000055/2026](https://pncp.gov.br/app/editais/87455531000157/2026/55)   | Pregão - Eletrônico       | MUNICIPIO DE PELOTAS (RS)                                   | 01/04/2026 08:00       | 25/11/2026 08:30           | Divulgada no PNCP | Divulgada no PNCP | Recebendo propostas (origem confirma)                                              | [www.portaldecompraspublicas.com.br](https://www.portaldecompraspublicas.com.br/processos/RS/Prefeitura-Municipal-de-Pelotas-54/PMP-014-2026-2026-468231): lida                                                       | 19/11/2026 17:44 |
| E      | [13606702000165-1-000010/2026](https://pncp.gov.br/app/editais/13606702000165/2026/10)   | Pregão - Eletrônico       | MUNICIPIO DE AGUA FRIA (BA)                                 | 30/03/2026 09:00       | 24/11/2026 08:59           | Divulgada no PNCP | Divulgada no PNCP | Aberta (houve suspensão em abril, reaberta)                                        | [licitacoes-e2.bb.com.br](https://licitacoes-e2.bb.com.br/aop-inter-estatico/visualizar-processo-publico/1089594): lida no navegador às 18:26. "Acolhimento de Propostas" até 24/11 08:59 (confere)                   | 19/11/2026 17:45 |
| E      | [34164319000174-1-000098/2026](https://pncp.gov.br/app/editais/34164319000174/2026/98)   | Pregão - Eletrônico       | CASA DA MOEDA DO BRASIL (RJ)                                | 13/11/2026 08:00       | 26/11/2026 10:00           | Divulgada no PNCP | Divulgada no PNCP | Em andamento, sem sinal de fase avançada                                           | [Compras.gov.br](https://cnetmobile.estaleiro.serpro.gov.br/comprasnet-web/public/landing?destino=acompanhamento-compra&compra=17908305900352026): bloqueada (hCaptcha)                                               | 19/11/2026 17:45 |
| E      | [18017384000110-1-000360/2026](https://pncp.gov.br/app/editais/18017384000110/2026/360)  | Concorrência - Eletrônica | MUNICIPIO DE TAIOBEIRAS (MG)                                | 17/11/2026 08:00       | 03/12/2026 07:59           | Divulgada no PNCP | Divulgada no PNCP | Recebendo propostas (origem confirma)                                              | [www.portaldecompraspublicas.com.br](https://www.portaldecompraspublicas.com.br/processos/MG/Prefeitura-Municipal-de-Taiobeiras-1207/CPMD-006-2026-2026-525700): lida                                                 | 19/11/2026 17:45 |
| E      | [27174119000137-1-000139/2026](https://pncp.gov.br/app/editais/27174119000137/2026/139)  | Concorrência - Eletrônica | MUNICIPIO DE MIMOSO DO SUL (ES)                             | 16/11/2026 12:00       | 07/12/2026 08:30           | Divulgada no PNCP | Divulgada no PNCP | Em andamento, sem sinal de fase avançada                                           | sem link no PNCP                                                                                                                                                                                                      | 19/11/2026 17:45 |
| E      | [42498600000171-1-003063/2026](https://pncp.gov.br/app/editais/42498600000171/2026/3063) | Pregão - Eletrônico       | ESTADO DO RIO DE JANEIRO (RJ)                               | 11/11/2026 08:00       | 24/11/2026 09:59           | Divulgada no PNCP | Divulgada no PNCP | Em andamento, sem sinal de fase avançada                                           | [www.compras.rj.gov.br](https://www.compras.rj.gov.br/EditaisLicitacoes/detalhar.action?idLic=37146): lida                                                                                                            | 19/11/2026 17:45 |
| E      | [18557595000146-1-000131/2026](https://pncp.gov.br/app/editais/18557595000146/2026/131)  | Concorrência - Eletrônica | MUNICIPIO DE LAGOA DOURADA (MG)                             | 17/11/2026 15:00       | 03/12/2026 09:30           | Divulgada no PNCP | Divulgada no PNCP | Em andamento, sem sinal de fase avançada                                           | [lagoadourada.licitapp.com.br](http://lagoadourada.licitapp.com.br/): link aponta para a página inicial; bloqueada (403)                                                                                              | 19/11/2026 17:45 |
| E      | [95595120000195-1-000092/2026](https://pncp.gov.br/app/editais/95595120000195/2026/92)   | Concorrência - Eletrônica | MUNICIPIO DE DIAMANTE DO SUL (PR)                           | 16/11/2026 08:00       | 01/12/2026 08:00           | Divulgada no PNCP | Divulgada no PNCP | Em andamento, sem sinal de fase avançada                                           | sem link no PNCP                                                                                                                                                                                                      | 19/11/2026 17:45 |
| E      | [18385120000110-1-000098/2026](https://pncp.gov.br/app/editais/18385120000110/2026/98)   | Concorrência - Eletrônica | MUNICIPIO DE SIMONESIA (MG)                                 | 12/11/2026 07:00       | 01/12/2026 09:00           | Divulgada no PNCP | Divulgada no PNCP | Em andamento, sem sinal de fase avançada                                           | [app2.licitardigital.com.br](https://app2.licitardigital.com.br/pesquisa/119277): bloqueada (Cloudflare)                                                                                                              | 19/11/2026 17:45 |
| E      | [11511812000118-1-000009/2026](https://pncp.gov.br/app/editais/11511812000118/2026/9)    | Credenciamento            | FUNDO MUNICIPAL DE SAUDE DO MUNICIPIO DE MODELO SC (SC)     | 23/02/2026 16:16       | 23/02/2027 00:00           | Divulgada no PNCP | Divulgada no PNCP | Em andamento, sem sinal de fase avançada                                           | sem link no PNCP                                                                                                                                                                                                      | 19/11/2026 17:46 |
| E      | [07460294000183-1-000010/2026](https://pncp.gov.br/app/editais/07460294000183/2026/10)   | Credenciamento            | FUNDO MUNICIPAL DE SAUDE DE AGUAS LINDAS DE GOIAS (GO)      | 10/03/2026 08:00       | 10/03/2027 17:00           | Divulgada no PNCP | Divulgada no PNCP | Em andamento, sem sinal de fase avançada                                           | sem link no PNCP                                                                                                                                                                                                      | 19/11/2026 17:46 |
| E      | [88254875000160-1-000141/2026](https://pncp.gov.br/app/editais/88254875000160/2026/141)  | Credenciamento            | MUNICIPIO DE NOVO HAMBURGO (RS)                             | 04/05/2026 14:00       | 04/05/2027 14:00           | Divulgada no PNCP | Divulgada no PNCP | Credenciamento aberto (origem confirma)                                            | [www.portaldecompraspublicas.com.br](https://www.portaldecompraspublicas.com.br/processos/RS/Prefeitura-Municipal-de-Novo-Hamburgo-43/CRED-8-2026-2026-476556): lida                                                  | 19/11/2026 17:46 |

## O que a amostra mostra

1. **O feed não olha a situação da compra.** Os 7 casos da classe C estão
   Revogados ou Suspensos no PNCP e no registro que nós mesmos guardamos
   (`situacao_compra_id` 2, 3 ou 4), mas aparecem porque o prazo ainda não
   venceu.
2. **A data de encerramento do PNCP não é confiável para pregão e dispensa
   antigos.** Há órgãos que preenchem o encerramento com a vigência, ou com
   uma data de 1 a 3 anos depois. As classes A e B são isso: 3 dos 4 pregões
   com prazo acima de 180 dias já estavam homologados ou contratados.
3. **Contrato publicado como contratação.**
   `05054937000163-1-000041/2026` é um contrato assinado (a informação
   complementar traz o nome da contratada) registrado como pregão, com
   encerramento um ano depois da abertura.
4. **O feed fica até um dia atrás do PNCP.** Em 3 casos a
   `dataAtualizacaoGlobal` do PNCP é mais nova que a nossa. Em um deles
   (`82575812000120-1-000336/2026`) a situação mudou de Revogada para Suspensa
   depois da última coleta.
5. **O PNCP também atrasa em relação à origem.** Suspensões aparecem só como
   documento ("OFICIO-DE-SUSPENSAO", "AVISO DE SUSPENSAO") e a situação
   continua "Divulgada". Nos dois casos que a origem confirmou (Bento
   Gonçalves e Água Fria) o edital tinha sido reaberto, então "Divulgada" estava
   certo. Só o PNCP não basta para saber se uma suspensão ainda vale.
6. **A data do PNCP pode estar velha.** Em `13937032000160-1-002205/2026`
   (Bahia) o Licitações-e diz que o acolhimento de propostas vai até 27/11
   09:00, e o PNCP diz 25/11 08:59. O edital atualizado foi publicado na origem
   em 11/11, depois da última atualização no PNCP (09/11).
7. Datas e horários de abertura e encerramento **conferem** entre o feed e o
   PNCP nos 30 casos. O problema não está na conversão de fuso.
8. **A origem é difícil de verificar automaticamente.** Dos 30 casos, 11 não
   têm `linkSistemaOrigem`, 2 apontam só para a página inicial do portal e 8
   estão atrás de captcha ou Cloudflare. Só 9 puderam ser comparados com a
   origem.

## Referência: o feed inteiro em 19/11/2026

Total no feed: **6.681** editais (5.825 são credenciamentos). Os números vêm
do banco: situação, `valor_total_homologado` e o `temResultado` e
`situacaoCompraItem` dos itens já coletados.

| Sinal                                              | Feed inteiro | Pregão (177) | Concorrência eletrônica (328) | Dispensa (113) |
| -------------------------------------------------- | ------------ | ------------ | ----------------------------- | -------------- |
| Situação ≠ "Divulgada no PNCP"                     | 234 (3,5%)   | 12           | 14                            | 1              |
| Algum item com resultado                           | 1.714        | 32           | 2                             | 27             |
| Todos os itens cancelados, desertos ou fracassados | 160          | 4            | 8                             | 2              |
| Mais de 90 dias entre abertura e encerramento      | —            | 79           | 52                            | 103            |

Nas modalidades competitivas (concorrência, pregão e dispensa, eletrônicas e
presenciais: **635** editais):

- **92 (14,5%)** têm um sinal forte de que não estão abertos (situação, item
  com resultado ou todos os itens cancelados). Esta é a referência a acompanhar.
- **263 (41,4%)** têm algum sinal, contando a janela acima de 90 dias.

Em credenciamento, item com resultado é esperado (o órgão credencia enquanto o
edital segue aberto), por isso ele fica fora da referência.

## Pendências

- Os casos marcados **bloqueada** só podem ser conferidos por uma pessoa, no
  navegador. Os mais úteis são os 2 da classe B (Sarzedo e Boa Ventura) e o
  da classe D (Goiás, sinalização viária). A dispensa de Joselândia (B) exige
  procurar o processo no portal do município.
- A API de consulta do PNCP devolve 429 com mais de 2 chamadas em paralelo. O
  script repete com espera.
