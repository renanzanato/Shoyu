# Editais que aparecem abertos e já estão em fase avançada

Issue #2 (milestone "Coleta confiável"): transformar os casos que chegam ao
fornecedor em exemplos reproduzíveis e ter uma referência da qualidade do
feed. Este README tem dois tempos:

1. **Linha de base de 19/11/2026**, com o filtro antigo (histórico).
2. **Situação a partir de 20/11/2026**, com o filtro atual, a medição da
   listagem pública do PNCP, os casos reproduzíveis e os não confirmados.

## Resumo

| Medida                                                                                 | Resultado            | Onde                                                                      |
| -------------------------------------------------------------------------------------- | -------------------- | ------------------------------------------------------------------------- |
| Amostra de 19/11 (30 editais, puxada para os suspeitos): não deveriam aparecer abertos | **16/30**            | [Linha de base](#linha-de-base-de-19112026-filtro-antigo)                 |
| Estoque de 19/11, modalidades com disputa: sinal forte de que não estão abertos        | **92/635 (14,5%)**   | [Referência](#referência-o-estoque-do-feed-em-19112026)                   |
| Listagem pública do PNCP em 20/11 (300 primeiros): Revogada, Suspensa ou Anulada       | **16/300 (5,3%)**    | [Listagem pública](#a-listagem-pública-do-pncp-em-20112026)               |
| Amostra de 19/11 reconferida em 20/11 com o filtro atual: os 16 que saem do feed       | **15/16**; o D segue | [Situação a partir de 20/11](#situação-a-partir-de-20112026-filtro-atual) |
| Abertos de verdade da amostra (E e F) tirados do feed por engano                       | **0/14**             | [Registro de 20/11](#registro-de-20112026)                                |
| Casos reproduzíveis com o JSON cru do PNCP                                             | **12**               | [Casos reproduzíveis](#casos-reproduzíveis)                               |
| Fase não confirmada na amostra (20/11)                                                 | **7/30**             | [Não confirmados](#não-confirmados)                                       |

Classes de divergência usadas em "onde nasce a divergência": **dado do
PNCP** (o PNCP publica data, situação ou modalidade errada ou velha),
**interpretação** (o Shoyu lia certo, mas decidia errado), **atraso da
coleta** (o PNCP já tinha mudado, o banco não) e **fase na origem** (a
plataforma onde se manda a proposta está noutra fase, ou não pôde ser lida).

## Linha de base de 19/11/2026 (filtro antigo)

> **Histórico.** Em 19/11 o feed mostrava os editais com
> `data_encerramento_proposta >= now()` e nada mais: a situação da compra,
> os itens e a modalidade não entravam no filtro. Esse filtro não existe
> mais (ver [Situação a partir de 20/11](#situação-a-partir-de-20112026-filtro-atual)).

### Como foi feito

- **Feed** = o que a busca mostrava em 19/11: editais com
  `data_encerramento_proposta >= now()`, só isso (filtro antigo).
- **Amostra**: 30 editais, estratificada para cobrir os casos suspeitos e
  alguns típicos (`amostra.sql`, semente 0.42). Banco de desenvolvimento,
  última coleta em 18/11/2026 13:14 (Brasília). Composição: 14 pregões
  eletrônicos, 9 concorrências eletrônicas, 4 dispensas e 3 credenciamentos;
  19 com link para a plataforma de origem e 11 sem link.
- **Comparação**: para cada edital, `verificar-amostra.mjs` consultou ao vivo
  - o PNCP: `api/consulta/v1/orgaos/{cnpj}/compras/{ano}/{seq}` (situação,
    datas), `api/pncp/v1/.../itens` (situação e resultado de cada item) e
    `.../historico` (documentos incluídos);
  - a página do `linkSistemaOrigem`, procurando palavras de fase;
  - as páginas que só carregam com JavaScript, abertas num Chromium headless
    (Playwright) por `origem-no-navegador.cjs`, das 18:25 às 18:27.
- **Horário da verificação**: 19/11/2026, das 17:44 às 17:47 (Brasília) no
  PNCP; das 18:25 às 18:27 na origem pelo navegador. O horário de cada edital
  está na tabela, em `2026-11-19-amostra.json` e em `2026-11-19-origem.json`.
- Datas na tabela estão no horário de Brasília, como o PNCP publica. O feed
  guarda em UTC, e a conversão confere em todos os 30 casos.

### Classes de fase observada

| Classe | O que significa                                                                                                                                           | Na amostra |
| ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| **A**  | Fase avançada **confirmada no PNCP**: homologado, com resultado ou contrato                                                                               | 3          |
| **B**  | Prazo implausível para a modalidade (pregão ou dispensa com mais de 1 ano entre abertura e encerramento): provável fase avançada, **o PNCP não confirma** | 5          |
| **C**  | Suspensa ou revogada **no próprio PNCP**, mas exibida como aberta                                                                                         | 7          |
| **D**  | "Divulgada" no PNCP, mas os documentos mostram suspensão ou itens cancelados, e a origem não pôde ser lida: **não confirmado**                            | 1          |
| **F**  | Aberta, mas a data de encerramento do PNCP diverge da origem                                                                                              | 1          |
| **E**  | Coerente: aberta e sem sinal de fase avançada                                                                                                             | 13         |

16 dos 30 (A+B+C+D) não deveriam aparecer como oportunidade aberta, ou pelo
menos não sem um aviso. Como a amostra foi puxada para os casos suspeitos,
isso não é uma taxa: a taxa do estoque está em "Referência". O caso F é
o erro inverso: o edital sairia do feed 2 dias antes de fechar de verdade.

### Tabela da amostra

O link do número de controle abre a página pública no PNCP. Em "Plataforma de
origem": **lida** quer dizer que a página foi lida sem navegador; **lida no
navegador**, que precisou do Chromium headless; **bloqueada** quer dizer que a
página exige captcha (Compras.gov.br usa hCaptcha) ou o desafio do Cloudflare.
O captcha não foi contornado: essas origens só podem ser conferidas por uma
pessoa.

| Classe | Nº de controle PNCP                                                                      | Modalidade                | Órgão                                                       | Abertura das propostas | Encerramento das propostas | Situação no feed  | Situação no PNCP  | Fase observada                                                                     | Plataforma de origem                                                                                                                                                                                                  | Verificado em    | Onde nasce a divergência                                                                |
| ------ | ---------------------------------------------------------------------------------------- | ------------------------- | ----------------------------------------------------------- | ---------------------- | -------------------------- | ----------------- | ----------------- | ---------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- | --------------------------------------------------------------------------------------- |
| A      | [05054937000163-1-000041/2026](https://pncp.gov.br/app/editais/05054937000163/2026/41)   | Pregão - Eletrônico       | SECRETARIA DE ESTADO DE EDUCACAO (PA)                       | 08/06/2026 11:00       | 08/06/2027 11:00           | Divulgada no PNCP | Divulgada no PNCP | Contrato já assinado (MI. Montreal); registrado como pregão                        | sem link no PNCP                                                                                                                                                                                                      | 19/11/2026 17:44 | Dado do PNCP e modalidade: contrato registrado como pregão, encerramento = vigência     |
| A      | [15849540000111-1-000015/2026](https://pncp.gov.br/app/editais/15849540000111/2026/15)   | Pregão - Eletrônico       | INSTITUTO DE PREV DOS SERV PUBLICOS DO EST DE RONDONIA (RO) | 12/07/2026 00:00       | 12/07/2027 00:00           | Divulgada no PNCP | Divulgada no PNCP | Homologado (R$ 399.800), itens com resultado                                       | [contratosgov.com.br](https://contratosgov.com.br/Transparencia/DetalhesContratacao?hsCliente=iperon&p_idContratacao=2623): bloqueada (Cloudflare)                                                                    | 19/11/2026 17:44 | Dado do PNCP: homologado com a situação "Divulgada" e prazo de 1 ano                    |
| A      | [50853555000154-1-000169/2024](https://pncp.gov.br/app/editais/50853555000154/2024/169)  | Pregão - Eletrônico       | SERVICO MUNICIPAL DE AGUA E ESGOTO (SP)                     | 13/05/2024 08:36       | 27/05/2027 08:30           | Divulgada no PNCP | Divulgada no PNCP | Homologado e contratado em 2024 (14/14 itens com resultado)                        | sem link no PNCP                                                                                                                                                                                                      | 19/11/2026 17:44 | Dado do PNCP: homologado com a situação "Divulgada" e prazo em 2027                     |
| B      | [01612509000158-1-000372/2024](https://pncp.gov.br/app/editais/01612509000158/2024/372)  | Pregão - Eletrônico       | MUNICIPIO DE SARZEDO (MG)                                   | 29/07/2024 15:31       | 13/08/2027 09:00           | Divulgada no PNCP | Divulgada no PNCP | Pregão de 2024 com prazo em 2027: data provavelmente errada                        | [app2.licitardigital.com.br](https://app2.licitardigital.com.br/pesquisa/37929): bloqueada (Cloudflare)                                                                                                               | 19/11/2026 17:44 | Dado do PNCP: data de encerramento implausível                                          |
| B      | [18094839000100-1-000015/2024](https://pncp.gov.br/app/editais/18094839000100/2024/15)   | Dispensa                  | MUNICIPIO DE IBERTIOGA (MG)                                 | 25/03/2024 17:00       | 01/04/2027 07:59           | Divulgada no PNCP | Divulgada no PNCP | Dispensa de 2024 com prazo em 2027                                                 | sem link no PNCP                                                                                                                                                                                                      | 19/11/2026 17:46 | Dado do PNCP: data de encerramento implausível                                          |
| B      | [10480867000145-1-000014/2024](https://pncp.gov.br/app/editais/10480867000145/2024/14)   | Dispensa                  | FUNDO MUNICIPAL DE SAUDE (GO)                               | 08/08/2024 09:00       | 27/08/2027 23:00           | Divulgada no PNCP | Divulgada no PNCP | Dispensa de 2024 com prazo em 2027                                                 | sem link no PNCP                                                                                                                                                                                                      | 19/11/2026 17:46 | Dado do PNCP: data de encerramento implausível                                          |
| B      | [08940702000167-1-000041/2026](https://pncp.gov.br/app/editais/08940702000167/2026/41)   | Dispensa                  | MUNICIPIO DE BOA VENTURA (PB)                               | 06/05/2026 08:00       | 12/05/2027 11:00           | Divulgada no PNCP | Divulgada no PNCP | Dispensa de 05/2026 com prazo em 05/2027                                           | [contratosgov.com.br](https://contratosgov.com.br/Transparencia/DetalhesContratacao?hsCliente=PMBV&p_idContratacao=2474): bloqueada (Cloudflare)                                                                      | 19/11/2026 17:46 | Dado do PNCP: data de encerramento implausível                                          |
| B      | [06376974000150-1-000061/2024](https://pncp.gov.br/app/editais/06376974000150/2024/61)   | Dispensa                  | MUNICIPIO DE JOSELANDIA (MA)                                | 02/09/2024 22:46       | 06/09/2027 07:55           | Divulgada no PNCP | Divulgada no PNCP | Dispensa de 2024 com prazo em 2027                                                 | [comprasjoselandiama.com.br](http://www.comprasjoselandiama.com.br/): link aponta para a página inicial, que responde 404                                                                                             | 19/11/2026 17:46 | Dado do PNCP: data de encerramento implausível                                          |
| C      | [82575812000120-1-000336/2026](https://pncp.gov.br/app/editais/82575812000120/2026/336)  | Concorrência - Eletrônica | MUNICIPIO DE PORTO BELO (SC)                                | 13/11/2026 09:00       | 30/11/2026 08:30           | Revogada          | Suspensa          | Suspensa (feed ainda diz Revogada); origem: "Suspenso - antes da abertura"         | [www.portaldecompraspublicas.com.br](https://www.portaldecompraspublicas.com.br/processos/SC/Prefeitura-Municipal-de-Porto-Belo-1303/CPMP-178-2026-2026-525168): lida                                                 | 19/11/2026 17:46 | Interpretação (o filtro não olhava a situação) e atraso da coleta (feed dizia Revogada) |
| C      | [76178037000176-1-000181/2026](https://pncp.gov.br/app/editais/76178037000176/2026/181)  | Pregão - Eletrônico       | MUNICIPIO DE GUARAPUAVA (PR)                                | 12/11/2026 17:00       | 01/12/2026 09:00           | Suspensa          | Suspensa          | Suspensa                                                                           | sem link no PNCP                                                                                                                                                                                                      | 19/11/2026 17:47 | Interpretação: o filtro não olhava a situação da compra                                 |
| C      | [50122571000177-1-000534/2025](https://pncp.gov.br/app/editais/50122571000177/2025/534)  | Concorrência - Eletrônica | MUNICIPIO DE ITATIBA (SP)                                   | 05/12/2025 08:00       | 31/12/2026 08:50           | Revogada          | Revogada          | Revogada (todos os itens cancelados)                                               | sem link no PNCP                                                                                                                                                                                                      | 19/11/2026 17:47 | Interpretação: o filtro não olhava a situação da compra                                 |
| C      | [76208867000107-1-000334/2026](https://pncp.gov.br/app/editais/76208867000107/2026/334)  | Pregão - Eletrônico       | MUNICIPIO DE CASCAVEL (PR)                                  | 12/08/2026 09:00       | 29/12/2026 09:00           | Revogada          | Revogada          | Revogada (70/70 itens cancelados)                                                  | [Compras.gov.br](https://cnetmobile.estaleiro.serpro.gov.br/comprasnet-web/public/compras/acompanhamento-compra?compra=98749305000152026): bloqueada (hCaptcha)                                                       | 19/11/2026 17:47 | Interpretação: o filtro não olhava a situação da compra                                 |
| C      | [18313817000185-1-000142/2026](https://pncp.gov.br/app/editais/18313817000185/2026/142)  | Concorrência - Eletrônica | MUNICIPIO DE PARA DE MINAS (MG)                             | 16/07/2026 08:00       | 25/11/2026 09:00           | Suspensa          | Suspensa          | Suspensa                                                                           | sem link no PNCP                                                                                                                                                                                                      | 19/11/2026 17:47 | Interpretação: o filtro não olhava a situação da compra                                 |
| C      | [76022516000107-1-000087/2026](https://pncp.gov.br/app/editais/76022516000107/2026/87)   | Concorrência - Eletrônica | MUNICIPIO DE ANTONINA (PR)                                  | 21/07/2026 08:00       | 07/12/2026 08:30           | Suspensa          | Suspensa          | Suspensa                                                                           | [bllcompras.com](https://bllcompras.com/Process/ProcessView?param1=[gkz]JvS_1DrJT8I/SjtPHzp/qr6I/JfOfkfsbLH0UvG4yqq7DYTCcMb55HEmqXeOJJpHfdqRPlCuv1PZfYW8GCqj99z3SMrS_ohuN3d1O/_KMKU=): lida                           | 19/11/2026 17:47 | Interpretação: o filtro não olhava a situação da compra                                 |
| C      | [07237373000120-1-000084/2025](https://pncp.gov.br/app/editais/07237373000120/2025/84)   | Pregão - Eletrônico       | BANCO DO NORDESTE DO BRASIL (CE)                            | 29/10/2026 08:00       | 23/11/2026 10:00           | Suspensa          | Suspensa          | Suspensa                                                                           | [Compras.gov.br](https://cnetmobile.estaleiro.serpro.gov.br/comprasnet-web/public/landing?destino=acompanhamento-compra&compra=17908505901022025): bloqueada (hCaptcha)                                               | 19/11/2026 17:47 | Interpretação: o filtro não olhava a situação da compra                                 |
| D      | [05469845000144-1-000013/2026](https://pncp.gov.br/app/editais/05469845000144/2026/13)   | Pregão - Eletrônico       | SECRETARIA DE ESTADO DE GOVERNO (GO)                        | 13/11/2026 08:00       | 30/11/2026 10:00           | Divulgada no PNCP | Divulgada no PNCP | Divulgada; houve aviso de suspensão e edital revisado; 1 item cancelado            | [Compras.gov.br](https://cnetmobile.estaleiro.serpro.gov.br/comprasnet-web/public/compras/acompanhamento-compra?compra=92867705000072026): bloqueada (hCaptcha)                                                       | 19/11/2026 17:45 | Fase na origem: não confirmada (hCaptcha)                                               |
| F      | [13937032000160-1-002205/2026](https://pncp.gov.br/app/editais/13937032000160/2026/2205) | Pregão - Eletrônico       | ESTADO DA BAHIA (BA)                                        | 12/08/2026 17:00       | 25/11/2026 08:59           | Divulgada no PNCP | Divulgada no PNCP | Aberta, mas o prazo na origem é 2 dias depois do PNCP                              | [licitacoes-e2.bb.com.br](https://licitacoes-e2.bb.com.br/aop-inter-estatico/visualizar-processo-publico/1098459): lida no navegador às 18:26. "Acolhimento de Propostas" até **27/11 09:00**; o PNCP diz 25/11 08:59 | 19/11/2026 17:44 | Dado do PNCP atrasado em relação à origem (prazo)                                       |
| E      | [87849923000109-1-000533/2026](https://pncp.gov.br/app/editais/87849923000109/2026/533)  | Pregão - Eletrônico       | MUNICIPIO DE BENTO GONCALVES (RS)                           | 13/08/2026 16:00       | 27/11/2026 08:30           | Divulgada no PNCP | Divulgada no PNCP | Reaberta em 10/11 após suspensão; lote 1 recebendo propostas, lotes 2–5 cancelados | [pregaobanrisul.com.br](https://pregaobanrisul.com.br/editais/0114_2026/355377): lida no navegador às 18:25. Lote 1 "Recebendo propostas", disputa 27/11 08:40 (confere)                                              | 19/11/2026 17:44 | —                                                                                       |
| E      | [87455531000157-1-000055/2026](https://pncp.gov.br/app/editais/87455531000157/2026/55)   | Pregão - Eletrônico       | MUNICIPIO DE PELOTAS (RS)                                   | 01/04/2026 08:00       | 25/11/2026 08:30           | Divulgada no PNCP | Divulgada no PNCP | Recebendo propostas (origem confirma)                                              | [www.portaldecompraspublicas.com.br](https://www.portaldecompraspublicas.com.br/processos/RS/Prefeitura-Municipal-de-Pelotas-54/PMP-014-2026-2026-468231): lida                                                       | 19/11/2026 17:44 | —                                                                                       |
| E      | [13606702000165-1-000010/2026](https://pncp.gov.br/app/editais/13606702000165/2026/10)   | Pregão - Eletrônico       | MUNICIPIO DE AGUA FRIA (BA)                                 | 30/03/2026 09:00       | 24/11/2026 08:59           | Divulgada no PNCP | Divulgada no PNCP | Aberta (houve suspensão em abril, reaberta)                                        | [licitacoes-e2.bb.com.br](https://licitacoes-e2.bb.com.br/aop-inter-estatico/visualizar-processo-publico/1089594): lida no navegador às 18:26. "Acolhimento de Propostas" até 24/11 08:59 (confere)                   | 19/11/2026 17:45 | —                                                                                       |
| E      | [34164319000174-1-000098/2026](https://pncp.gov.br/app/editais/34164319000174/2026/98)   | Pregão - Eletrônico       | CASA DA MOEDA DO BRASIL (RJ)                                | 13/11/2026 08:00       | 26/11/2026 10:00           | Divulgada no PNCP | Divulgada no PNCP | Em andamento, sem sinal de fase avançada                                           | [Compras.gov.br](https://cnetmobile.estaleiro.serpro.gov.br/comprasnet-web/public/landing?destino=acompanhamento-compra&compra=17908305900352026): bloqueada (hCaptcha)                                               | 19/11/2026 17:45 | —                                                                                       |
| E      | [18017384000110-1-000360/2026](https://pncp.gov.br/app/editais/18017384000110/2026/360)  | Concorrência - Eletrônica | MUNICIPIO DE TAIOBEIRAS (MG)                                | 17/11/2026 08:00       | 03/12/2026 07:59           | Divulgada no PNCP | Divulgada no PNCP | Recebendo propostas (origem confirma)                                              | [www.portaldecompraspublicas.com.br](https://www.portaldecompraspublicas.com.br/processos/MG/Prefeitura-Municipal-de-Taiobeiras-1207/CPMD-006-2026-2026-525700): lida                                                 | 19/11/2026 17:45 | —                                                                                       |
| E      | [27174119000137-1-000139/2026](https://pncp.gov.br/app/editais/27174119000137/2026/139)  | Concorrência - Eletrônica | MUNICIPIO DE MIMOSO DO SUL (ES)                             | 16/11/2026 12:00       | 07/12/2026 08:30           | Divulgada no PNCP | Divulgada no PNCP | Em andamento, sem sinal de fase avançada                                           | sem link no PNCP                                                                                                                                                                                                      | 19/11/2026 17:45 | —                                                                                       |
| E      | [42498600000171-1-003063/2026](https://pncp.gov.br/app/editais/42498600000171/2026/3063) | Pregão - Eletrônico       | ESTADO DO RIO DE JANEIRO (RJ)                               | 11/11/2026 08:00       | 24/11/2026 09:59           | Divulgada no PNCP | Divulgada no PNCP | Em andamento, sem sinal de fase avançada                                           | [www.compras.rj.gov.br](https://www.compras.rj.gov.br/EditaisLicitacoes/detalhar.action?idLic=37146): lida                                                                                                            | 19/11/2026 17:45 | —                                                                                       |
| E      | [18557595000146-1-000131/2026](https://pncp.gov.br/app/editais/18557595000146/2026/131)  | Concorrência - Eletrônica | MUNICIPIO DE LAGOA DOURADA (MG)                             | 17/11/2026 15:00       | 03/12/2026 09:30           | Divulgada no PNCP | Divulgada no PNCP | Em andamento, sem sinal de fase avançada                                           | [lagoadourada.licitapp.com.br](http://lagoadourada.licitapp.com.br/): link aponta para a página inicial; bloqueada (403)                                                                                              | 19/11/2026 17:45 | —                                                                                       |
| E      | [95595120000195-1-000092/2026](https://pncp.gov.br/app/editais/95595120000195/2026/92)   | Concorrência - Eletrônica | MUNICIPIO DE DIAMANTE DO SUL (PR)                           | 16/11/2026 08:00       | 01/12/2026 08:00           | Divulgada no PNCP | Divulgada no PNCP | Em andamento, sem sinal de fase avançada                                           | sem link no PNCP                                                                                                                                                                                                      | 19/11/2026 17:45 | —                                                                                       |
| E      | [18385120000110-1-000098/2026](https://pncp.gov.br/app/editais/18385120000110/2026/98)   | Concorrência - Eletrônica | MUNICIPIO DE SIMONESIA (MG)                                 | 12/11/2026 07:00       | 01/12/2026 09:00           | Divulgada no PNCP | Divulgada no PNCP | Em andamento, sem sinal de fase avançada                                           | [app2.licitardigital.com.br](https://app2.licitardigital.com.br/pesquisa/119277): bloqueada (Cloudflare)                                                                                                              | 19/11/2026 17:45 | —                                                                                       |
| E      | [11511812000118-1-000009/2026](https://pncp.gov.br/app/editais/11511812000118/2026/9)    | Credenciamento            | FUNDO MUNICIPAL DE SAUDE DO MUNICIPIO DE MODELO SC (SC)     | 23/02/2026 16:16       | 23/02/2027 00:00           | Divulgada no PNCP | Divulgada no PNCP | Em andamento, sem sinal de fase avançada                                           | sem link no PNCP                                                                                                                                                                                                      | 19/11/2026 17:46 | —                                                                                       |
| E      | [07460294000183-1-000010/2026](https://pncp.gov.br/app/editais/07460294000183/2026/10)   | Credenciamento            | FUNDO MUNICIPAL DE SAUDE DE AGUAS LINDAS DE GOIAS (GO)      | 10/03/2026 08:00       | 10/03/2027 17:00           | Divulgada no PNCP | Divulgada no PNCP | Em andamento, sem sinal de fase avançada                                           | sem link no PNCP                                                                                                                                                                                                      | 19/11/2026 17:46 | —                                                                                       |
| E      | [88254875000160-1-000141/2026](https://pncp.gov.br/app/editais/88254875000160/2026/141)  | Credenciamento            | MUNICIPIO DE NOVO HAMBURGO (RS)                             | 04/05/2026 14:00       | 04/05/2027 14:00           | Divulgada no PNCP | Divulgada no PNCP | Credenciamento aberto (origem confirma)                                            | [www.portaldecompraspublicas.com.br](https://www.portaldecompraspublicas.com.br/processos/RS/Prefeitura-Municipal-de-Novo-Hamburgo-43/CRED-8-2026-2026-476556): lida                                                  | 19/11/2026 17:46 | —                                                                                       |

### O que a amostra mostra

1. **O filtro de 19/11 não olhava a situação da compra.** Os 7 casos da classe C estão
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

### Referência: o estoque do feed em 19/11/2026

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

## Situação a partir de 20/11/2026 (filtro atual)

Desde o commit d4a448e a busca (`models/filtro.js`) só mostra o edital que
passa nas **duas** condições:

- **`CONDICAO_DE_ABERTO`** (`models/filtro.js:325`): aberto na plataforma de
  origem, lido há menos de 3 horas, com o prazo da origem no futuro; **ou**
  prazo do PNCP no futuro (ou sem prazo) **e** conferido no PNCP há menos de
  3 horas (tabela `conferencias`). Sem conferência recente, o edital some em
  vez de aparecer com dado velho.
- **`CONDICAO_SEM_IMPEDIMENTO`** (`models/filtro.js:472`): as regras de
  `models/elegibilidade.js` em SQL, antes de ordenar e paginar:
  - **a situação da compra entra no filtro**: Revogada, Anulada ou Suspensa
    (`situacao_compra_id` 2, 3 ou 4) sai;
  - contrato ou ata ligada à compra, ou item com `temResultado`, sai (menos
    no credenciamento);
  - nenhum item em andamento (todos cancelados, desertos ou fracassados) sai;
  - nas modalidades com disputa, prazo de 9 meses ou mais é data errada:
    sai como "não confirmado";
  - fase encerrada ou suspensa lida na origem sai;
  - no pregão do Compras.gov.br, avisos de revogação ou suspensão
    publicados depois da última atualização do prazo também tiram o edital.

Com o filtro atual, dos 16 editais da amostra de 19/11 que não deveriam
aparecer abertos, **15 saem do feed** (A, B e C) e **1 continua** (o D,
`05469845000144-1-000013/2026`, ver [Não confirmados](#não-confirmados)).
Nenhum dos 14 abertos de verdade (E e F) saiu.

### A listagem pública do PNCP em 20/11/2026

A coleta lê `api/consulta/v1/contratacoes/proposta` ("propostas abertas").
Essa listagem **não filtra a situação da compra**: traz Revogada, Suspensa e
Anulada enquanto o prazo estiver no futuro.

- **Medição de 20/11/2026 (auditoria da issue #2): 16 de 300 (5,3%)**
  editais nas 6 primeiras páginas de 50 estavam Revogados, Suspensos ou
  Anulados.
- **Reprodução com `listagem-publica.mjs`, 20/11/2026 15:33–15:35
  (Brasília): 12 de 300 (4,0%)**: 9 Revogadas, 2 Anuladas e 1 Suspensa,
  todas credenciamentos; listagem com 35.676 editais. Cada edital está em
  `2026-11-20-listagem-publica.json`. A listagem muda ao longo do dia
  (ordem e situação), por isso a reprodução não dá o mesmo número.

O filtro atual tira todos esses da busca pela situação; a proporção mede o
que a coleta recebe, não o que o feed mostra.

### Registro de 20/11/2026

A mesma amostra de 30, conferida de novo por `comparar-amostra.mjs`
(`2026-11-20-registro.json`): PNCP das 08:08 às 08:11 (Brasília); origem no
mesmo horário pelas páginas lidas sem navegador, e às 15:31–15:32 para as
páginas abertas no navegador (`tests/fixtures/qualidade-do-feed/origem-2026-11-20/`).
A tabela sai de `tabela.mjs`. A coluna "Decisão do Shoyu" é a decisão do
`models/elegibilidade.js` no momento da conferência.

Correção do classificador de 20/11 (`registro.js`):

- **`faseNoTexto`**: a fase da origem só vale quando vem de um **campo de
  status** da página ("Status:", "Situação:", "Fase:", o status abaixo do
  número do processo no Licitações-e, a situação dos lotes no Pregão Online
  Banrisul). Palavras soltas ("julgamento" em "Critério de julgamento",
  "Concluído" do download de arquivo, "suspensão" em nome de ofício antigo)
  não decidem mais. Sem campo de status, a fase fica **não confirmada**.
  Reprocessados com as páginas de 20/11 15:31, os quatro casos que o
  classificador antigo errava voltaram como abertos:
  `42498600000171-1-003063/2026` ("Status: Inscrição de Propostas"),
  `13937032000160-1-002205/2026` ("Acolhimento de Propostas"),
  `87849923000109-1-000533/2026` ("Lote 1: Recebendo propostas") e
  `13606702000165-1-000010/2026` ("Acolhimento de Propostas").
- **`faseNoPncp`** segue `models/elegibilidade.js`: `temResultado` e
  `valorTotalHomologado > 0` dizem que a disputa acabou, mesmo com o item
  ainda "Em andamento" no PNCP (o nome da situação do item não muda quando
  a disputa acaba); no credenciamento, não; prazo de 9 meses ou mais nas
  modalidades com disputa fica "prazo implausível, fase não confirmada pelo
  PNCP".
- **`faseObservada`**: "Divulgada" no PNCP com aviso de suspensão publicado
  e origem sem leitura fica não confirmada (a suspensão pode ainda valer).

Fase observada nos 30: **14 aberta, 5 suspensa, 4 encerrada, 7 não
confirmada**. Com a origem lida, o prazo do Licitações-e para
`13937032000160-1-002205/2026` (classe F) é 27/11 09:00, e o PNCP diz 25/11
08:59: a divergência da classe F continua.

| Nº de controle PNCP                                                                      | Modalidade                | Órgão                                                       | Abertura (PNCP)  | Encerramento (PNCP) | Encerramento (feed) | Fase no PNCP                                                                                   | Verificado no PNCP | Plataforma de origem                                                                                                                                                                                     | Fase na origem                                | Encerramento (origem) | Verificado na origem | Fase observada            | Decisão do Shoyu                 |
| ---------------------------------------------------------------------------------------- | ------------------------- | ----------------------------------------------------------- | ---------------- | ------------------- | ------------------- | ---------------------------------------------------------------------------------------------- | ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- | --------------------- | -------------------- | ------------------------- | -------------------------------- |
| [05054937000163-1-000041/2026](https://pncp.gov.br/app/editais/05054937000163/2026/41)   | Pregão - Eletrônico       | SECRETARIA DE ESTADO DE EDUCACAO (PA)                       | 08/06/2026 11:00 | 08/06/2027 11:00    | 08/06/2027 11:00    | nao_confirmada (prazo implausível, fase não confirmada pelo PNCP)                              | 20/11/2026 08:08   | sem link: O PNCP não informa o link da plataforma de origem (linkSistemaOrigem vazio)                                                                                                                    | desconhecida                                  | —                     | —                    | **nao_confirmada** (PNCP) | Não confirmado como aberto       |
| [01612509000158-1-000372/2024](https://pncp.gov.br/app/editais/01612509000158/2024/372)  | Pregão - Eletrônico       | MUNICIPIO DE SARZEDO (MG)                                   | 29/07/2024 15:31 | 13/08/2027 09:00    | 13/08/2027 09:00    | nao_confirmada (prazo implausível, fase não confirmada pelo PNCP)                              | 20/11/2026 08:08   | [app2.licitardigital.com.br](https://app2.licitardigital.com.br/pesquisa/37929): bloqueada (Cloudflare) no navegador                                                                                     | desconhecida                                  | —                     | 20/11/2026 08:08     | **nao_confirmada** (PNCP) | Não confirmado como aberto       |
| [15849540000111-1-000015/2026](https://pncp.gov.br/app/editais/15849540000111/2026/15)   | Pregão - Eletrônico       | INSTITUTO DE PREV DOS SERV PUBLICOS DO EST DE RONDONIA (RO) | 12/07/2026 00:00 | 12/07/2027 00:00    | 12/07/2027 00:00    | encerrada (Valor homologado publicado: disputa concluída)                                      | 20/11/2026 08:08   | [contratosgov.com.br](https://contratosgov.com.br/Transparencia/DetalhesContratacao?hsCliente=iperon&p_idContratacao=2623): bloqueada (Cloudflare) no navegador                                          | desconhecida                                  | —                     | 20/11/2026 08:08     | **encerrada** (PNCP)      | Prazo de nova proposta encerrado |
| [50853555000154-1-000169/2024](https://pncp.gov.br/app/editais/50853555000154/2024/169)  | Pregão - Eletrônico       | SERVICO MUNICIPAL DE AGUA E ESGOTO (SP)                     | 13/05/2024 08:36 | 27/05/2027 08:30    | 27/05/2027 08:30    | encerrada (Valor homologado publicado: disputa concluída)                                      | 20/11/2026 08:09   | sem link: O PNCP não informa o link da plataforma de origem (linkSistemaOrigem vazio)                                                                                                                    | desconhecida                                  | —                     | —                    | **encerrada** (PNCP)      | Prazo de nova proposta encerrado |
| [13937032000160-1-002205/2026](https://pncp.gov.br/app/editais/13937032000160/2026/2205) | Pregão - Eletrônico       | ESTADO DA BAHIA (BA)                                        | 12/08/2026 17:00 | 25/11/2026 08:59    | 25/11/2026 08:59    | aberta (Divulgada no PNCP, sem valor homologado, sem item com resultado e com prazo no futuro) | 20/11/2026 08:09   | [licitacoes-e2.bb.com.br](https://licitacoes-e2.bb.com.br/aop-inter-estatico/visualizar-processo-publico/1098459): lida no navegador                                                                     | aberta (“1098459 - Acolhimento de Propostas”) | 27/11/2026 09:00      | 20/11/2026 15:31     | **aberta** (origem)       | Aberto (sem impedimento)         |
| [87455531000157-1-000055/2026](https://pncp.gov.br/app/editais/87455531000157/2026/55)   | Pregão - Eletrônico       | MUNICIPIO DE PELOTAS (RS)                                   | 01/04/2026 08:00 | 25/11/2026 08:30    | 25/11/2026 08:30    | aberta (Divulgada no PNCP, sem valor homologado, sem item com resultado e com prazo no futuro) | 20/11/2026 08:09   | [www.portaldecompraspublicas.com.br](https://www.portaldecompraspublicas.com.br/processos/RS/Prefeitura-Municipal-de-Pelotas-54/PMP-014-2026-2026-468231): lida                                          | aberta (“Recebendo propostas”)                | 25/11/2026 11:30      | 20/11/2026 08:09     | **aberta** (origem)       | Aberto para nova proposta        |
| [87849923000109-1-000533/2026](https://pncp.gov.br/app/editais/87849923000109/2026/533)  | Pregão - Eletrônico       | MUNICIPIO DE BENTO GONCALVES (RS)                           | 13/08/2026 16:00 | 27/11/2026 08:30    | 27/11/2026 08:30    | aberta (Divulgada no PNCP, sem valor homologado, sem item com resultado e com prazo no futuro) | 20/11/2026 08:09   | [pregaobanrisul.com.br](https://pregaobanrisul.com.br/editais/0114_2026/355377): lida no navegador                                                                                                       | aberta (“Lote 1: Recebendo propostas”)        | —                     | 20/11/2026 15:31     | **aberta** (origem)       | Aberto (sem impedimento)         |
| [13606702000165-1-000010/2026](https://pncp.gov.br/app/editais/13606702000165/2026/10)   | Pregão - Eletrônico       | MUNICIPIO DE AGUA FRIA (BA)                                 | 30/03/2026 09:00 | 24/11/2026 08:59    | 24/11/2026 08:59    | aberta (Divulgada no PNCP, sem valor homologado, sem item com resultado e com prazo no futuro) | 20/11/2026 08:09   | [licitacoes-e2.bb.com.br](https://licitacoes-e2.bb.com.br/aop-inter-estatico/visualizar-processo-publico/1089594): lida no navegador                                                                     | aberta (“1089594 - Acolhimento de Propostas”) | 24/11/2026 08:59      | 20/11/2026 15:31     | **aberta** (origem)       | Aberto (sem impedimento)         |
| [05469845000144-1-000013/2026](https://pncp.gov.br/app/editais/05469845000144/2026/13)   | Pregão - Eletrônico       | SECRETARIA DE ESTADO DE GOVERNO (GO)                        | 13/11/2026 08:00 | 30/11/2026 10:00    | 30/11/2026 10:00    | aberta (Divulgada no PNCP, sem valor homologado, sem item com resultado e com prazo no futuro) | 20/11/2026 08:09   | [cnetmobile.estaleiro.serpro.gov.br](https://cnetmobile.estaleiro.serpro.gov.br/comprasnet-web/public/compras/acompanhamento-compra?compra=92867705000072026): bloqueada (hCaptcha) no navegador         | desconhecida                                  | —                     | 20/11/2026 15:32     | **nao_confirmada** (PNCP) | Aberto para nova proposta        |
| [34164319000174-1-000098/2026](https://pncp.gov.br/app/editais/34164319000174/2026/98)   | Pregão - Eletrônico       | CASA DA MOEDA DO BRASIL (RJ)                                | 13/11/2026 08:00 | 26/11/2026 10:00    | 26/11/2026 10:00    | aberta (Divulgada no PNCP, sem valor homologado, sem item com resultado e com prazo no futuro) | 20/11/2026 08:09   | [cnetmobile.estaleiro.serpro.gov.br](https://cnetmobile.estaleiro.serpro.gov.br/comprasnet-web/public/landing?destino=acompanhamento-compra&compra=17908305900352026): bloqueada (hCaptcha) no navegador | desconhecida                                  | —                     | 20/11/2026 08:09     | **aberta** (PNCP)         | Aberto para nova proposta        |
| [18017384000110-1-000360/2026](https://pncp.gov.br/app/editais/18017384000110/2026/360)  | Concorrência - Eletrônica | MUNICIPIO DE TAIOBEIRAS (MG)                                | 17/11/2026 08:00 | 03/12/2026 07:59    | 03/12/2026 07:59    | aberta (Divulgada no PNCP, sem valor homologado, sem item com resultado e com prazo no futuro) | 20/11/2026 08:10   | [www.portaldecompraspublicas.com.br](https://www.portaldecompraspublicas.com.br/processos/MG/Prefeitura-Municipal-de-Taiobeiras-1207/CPMD-006-2026-2026-525700): lida                                    | aberta (“Recebendo propostas”)                | 03/12/2026 10:59      | 20/11/2026 08:10     | **aberta** (origem)       | Aberto para nova proposta        |
| [27174119000137-1-000139/2026](https://pncp.gov.br/app/editais/27174119000137/2026/139)  | Concorrência - Eletrônica | MUNICIPIO DE MIMOSO DO SUL (ES)                             | 16/11/2026 12:00 | 07/12/2026 08:30    | 07/12/2026 08:30    | aberta (Divulgada no PNCP, sem valor homologado, sem item com resultado e com prazo no futuro) | 20/11/2026 08:10   | sem link: O PNCP não informa o link da plataforma de origem (linkSistemaOrigem vazio)                                                                                                                    | desconhecida                                  | —                     | —                    | **aberta** (PNCP)         | Aberto (sem impedimento)         |
| [42498600000171-1-003063/2026](https://pncp.gov.br/app/editais/42498600000171/2026/3063) | Pregão - Eletrônico       | ESTADO DO RIO DE JANEIRO (RJ)                               | 11/11/2026 08:00 | 24/11/2026 09:59    | 24/11/2026 09:59    | aberta (Divulgada no PNCP, sem valor homologado, sem item com resultado e com prazo no futuro) | 20/11/2026 08:10   | [www.compras.rj.gov.br](https://www.compras.rj.gov.br/EditaisLicitacoes/detalhar.action?idLic=37146): lida no navegador                                                                                  | aberta (“Status: Inscrição de Propostas”)     | 24/11/2026 09:59      | 20/11/2026 15:31     | **aberta** (origem)       | Aberto (sem impedimento)         |
| [18557595000146-1-000131/2026](https://pncp.gov.br/app/editais/18557595000146/2026/131)  | Concorrência - Eletrônica | MUNICIPIO DE LAGOA DOURADA (MG)                             | 17/11/2026 15:00 | 03/12/2026 09:30    | 03/12/2026 09:30    | aberta (Divulgada no PNCP, sem valor homologado, sem item com resultado e com prazo no futuro) | 20/11/2026 08:10   | [lagoadourada.licitapp.com.br](http://lagoadourada.licitapp.com.br/): bloqueada (Cloudflare) no navegador                                                                                                | desconhecida                                  | —                     | 20/11/2026 08:10     | **aberta** (PNCP)         | Aberto (sem impedimento)         |
| [95595120000195-1-000092/2026](https://pncp.gov.br/app/editais/95595120000195/2026/92)   | Concorrência - Eletrônica | MUNICIPIO DE DIAMANTE DO SUL (PR)                           | 16/11/2026 08:00 | 01/12/2026 08:00    | 01/12/2026 08:00    | aberta (Divulgada no PNCP, sem valor homologado, sem item com resultado e com prazo no futuro) | 20/11/2026 08:10   | sem link: O PNCP não informa o link da plataforma de origem (linkSistemaOrigem vazio)                                                                                                                    | desconhecida                                  | —                     | —                    | **aberta** (PNCP)         | Aberto (sem impedimento)         |
| [18385120000110-1-000098/2026](https://pncp.gov.br/app/editais/18385120000110/2026/98)   | Concorrência - Eletrônica | MUNICIPIO DE SIMONESIA (MG)                                 | 12/11/2026 07:00 | 01/12/2026 09:00    | 01/12/2026 09:00    | aberta (Divulgada no PNCP, sem valor homologado, sem item com resultado e com prazo no futuro) | 20/11/2026 08:10   | [app2.licitardigital.com.br](https://app2.licitardigital.com.br/pesquisa/119277): bloqueada (Cloudflare) no navegador                                                                                    | desconhecida                                  | —                     | 20/11/2026 08:10     | **aberta** (PNCP)         | Aberto (sem impedimento)         |
| [18094839000100-1-000015/2024](https://pncp.gov.br/app/editais/18094839000100/2024/15)   | Dispensa                  | MUNICIPIO DE IBERTIOGA (MG)                                 | 25/03/2024 17:00 | 01/04/2027 07:59    | 01/04/2027 07:59    | nao_confirmada (prazo implausível, fase não confirmada pelo PNCP)                              | 20/11/2026 08:10   | sem link: O PNCP não informa o link da plataforma de origem (linkSistemaOrigem vazio)                                                                                                                    | desconhecida                                  | —                     | —                    | **nao_confirmada** (PNCP) | Não confirmado como aberto       |
| [10480867000145-1-000014/2024](https://pncp.gov.br/app/editais/10480867000145/2024/14)   | Dispensa                  | FUNDO MUNICIPAL DE SAUDE (GO)                               | 08/08/2024 09:00 | 27/08/2027 23:00    | 27/08/2027 23:00    | nao_confirmada (prazo implausível, fase não confirmada pelo PNCP)                              | 20/11/2026 08:10   | sem link: O PNCP não informa o link da plataforma de origem (linkSistemaOrigem vazio)                                                                                                                    | desconhecida                                  | —                     | —                    | **nao_confirmada** (PNCP) | Não confirmado como aberto       |
| [08940702000167-1-000041/2026](https://pncp.gov.br/app/editais/08940702000167/2026/41)   | Dispensa                  | MUNICIPIO DE BOA VENTURA (PB)                               | 06/05/2026 08:00 | 12/05/2027 11:00    | 12/05/2027 11:00    | nao_confirmada (prazo implausível, fase não confirmada pelo PNCP)                              | 20/11/2026 08:10   | [contratosgov.com.br](https://contratosgov.com.br/Transparencia/DetalhesContratacao?hsCliente=PMBV&p_idContratacao=2474): bloqueada (Cloudflare) no navegador                                            | desconhecida                                  | —                     | 20/11/2026 08:10     | **nao_confirmada** (PNCP) | Não confirmado como aberto       |
| [06376974000150-1-000061/2024](https://pncp.gov.br/app/editais/06376974000150/2024/61)   | Dispensa                  | MUNICIPIO DE JOSELANDIA (MA)                                | 02/09/2024 22:46 | 06/09/2027 07:55    | 06/09/2027 07:55    | nao_confirmada (prazo implausível, fase não confirmada pelo PNCP)                              | 20/11/2026 08:10   | [www.comprasjoselandiama.com.br](http://www.comprasjoselandiama.com.br): erro no navegador                                                                                                               | desconhecida                                  | —                     | 20/11/2026 08:10     | **nao_confirmada** (PNCP) | Não confirmado como aberto       |
| [11511812000118-1-000009/2026](https://pncp.gov.br/app/editais/11511812000118/2026/9)    | Credenciamento            | FUNDO MUNICIPAL DE SAUDE DO MUNICIPIO DE MODELO SC (SC)     | 23/02/2026 16:16 | 23/02/2027 00:00    | 23/02/2027 00:00    | aberta (Divulgada no PNCP, sem valor homologado, sem item com resultado e com prazo no futuro) | 20/11/2026 08:10   | sem link: O PNCP não informa o link da plataforma de origem (linkSistemaOrigem vazio)                                                                                                                    | desconhecida                                  | —                     | —                    | **aberta** (PNCP)         | Aberto (sem impedimento)         |
| [07460294000183-1-000010/2026](https://pncp.gov.br/app/editais/07460294000183/2026/10)   | Credenciamento            | FUNDO MUNICIPAL DE SAUDE DE AGUAS LINDAS DE GOIAS (GO)      | 10/03/2026 08:00 | 10/03/2027 17:00    | 10/03/2027 17:00    | aberta (Divulgada no PNCP, sem valor homologado, sem item com resultado e com prazo no futuro) | 20/11/2026 08:11   | sem link: O PNCP não informa o link da plataforma de origem (linkSistemaOrigem vazio)                                                                                                                    | desconhecida                                  | —                     | —                    | **aberta** (PNCP)         | Aberto (sem impedimento)         |
| [88254875000160-1-000141/2026](https://pncp.gov.br/app/editais/88254875000160/2026/141)  | Credenciamento            | MUNICIPIO DE NOVO HAMBURGO (RS)                             | 04/05/2026 14:00 | 04/05/2027 14:00    | 04/05/2027 14:00    | aberta (Divulgada no PNCP, sem valor homologado, sem item com resultado e com prazo no futuro) | 20/11/2026 08:11   | [portaldecompraspublicas.com.br](https://portaldecompraspublicas.com.br/processos/RS/Prefeitura-Municipal-de-Novo-Hamburgo-43/CRED-8-2026-2026-476556): lida                                             | aberta (“Sessão pública iniciada”)            | 04/05/2027 17:00      | 20/11/2026 08:11     | **aberta** (origem)       | Aberto para nova proposta        |
| [82575812000120-1-000336/2026](https://pncp.gov.br/app/editais/82575812000120/2026/336)  | Concorrência - Eletrônica | MUNICIPIO DE PORTO BELO (SC)                                | 13/11/2026 09:00 | 30/11/2026 08:30    | 30/11/2026 08:30    | suspensa (Suspensa)                                                                            | 20/11/2026 08:11   | [www.portaldecompraspublicas.com.br](https://www.portaldecompraspublicas.com.br/processos/SC/Prefeitura-Municipal-de-Porto-Belo-1303/CPMP-178-2026-2026-525168): lida                                    | suspensa (“Suspenso - antes da abertura”)     | 30/11/2026 11:30      | 20/11/2026 08:11     | **suspensa** (origem)     | Licitação suspensa               |
| [76178037000176-1-000181/2026](https://pncp.gov.br/app/editais/76178037000176/2026/181)  | Pregão - Eletrônico       | MUNICIPIO DE GUARAPUAVA (PR)                                | 12/11/2026 17:00 | 01/12/2026 09:00    | 01/12/2026 09:00    | suspensa (Suspensa)                                                                            | 20/11/2026 08:11   | sem link: O PNCP não informa o link da plataforma de origem (linkSistemaOrigem vazio)                                                                                                                    | desconhecida                                  | —                     | —                    | **suspensa** (PNCP)       | Licitação suspensa               |
| [50122571000177-1-000534/2025](https://pncp.gov.br/app/editais/50122571000177/2025/534)  | Concorrência - Eletrônica | MUNICIPIO DE ITATIBA (SP)                                   | 05/12/2025 08:00 | 31/12/2026 08:50    | 31/12/2026 08:50    | encerrada (Revogada)                                                                           | 20/11/2026 08:11   | sem link: O PNCP não informa o link da plataforma de origem (linkSistemaOrigem vazio)                                                                                                                    | desconhecida                                  | —                     | —                    | **encerrada** (PNCP)      | Prazo de nova proposta encerrado |
| [76208867000107-1-000334/2026](https://pncp.gov.br/app/editais/76208867000107/2026/334)  | Pregão - Eletrônico       | MUNICIPIO DE CASCAVEL (PR)                                  | 12/08/2026 09:00 | 29/12/2026 09:00    | 29/12/2026 09:00    | encerrada (Revogada)                                                                           | 20/11/2026 08:11   | [cnetmobile.estaleiro.serpro.gov.br](https://cnetmobile.estaleiro.serpro.gov.br/comprasnet-web/public/compras/acompanhamento-compra?compra=98749305000152026): bloqueada (hCaptcha) no navegador         | desconhecida                                  | —                     | 20/11/2026 08:11     | **encerrada** (PNCP)      | Prazo de nova proposta encerrado |
| [18313817000185-1-000142/2026](https://pncp.gov.br/app/editais/18313817000185/2026/142)  | Concorrência - Eletrônica | MUNICIPIO DE PARA DE MINAS (MG)                             | 16/07/2026 08:00 | 25/11/2026 09:00    | 25/11/2026 09:00    | suspensa (Suspensa)                                                                            | 20/11/2026 08:11   | sem link: O PNCP não informa o link da plataforma de origem (linkSistemaOrigem vazio)                                                                                                                    | desconhecida                                  | —                     | —                    | **suspensa** (PNCP)       | Licitação suspensa               |
| [76022516000107-1-000087/2026](https://pncp.gov.br/app/editais/76022516000107/2026/87)   | Concorrência - Eletrônica | MUNICIPIO DE ANTONINA (PR)                                  | 21/07/2026 08:00 | 07/12/2026 08:30    | 07/12/2026 08:30    | suspensa (Suspensa)                                                                            | 20/11/2026 08:11   | [bllcompras.com](https://bllcompras.com/Process/ProcessView?param1=[gkz]JvS_1DrJT8I/SjtPHzp/qr6I/JfOfkfsbLH0UvG4yqq7DYTCcMb55HEmqXeOJJpHfdqRPlCuv1PZfYW8GCqj99z3SMrS_ohuN3d1O/_KMKU=): lida              | suspensa (“SUSPENSO”)                         | 07/12/2026 08:30      | 20/11/2026 08:11     | **suspensa** (origem)     | Licitação suspensa               |
| [07237373000120-1-000084/2025](https://pncp.gov.br/app/editais/07237373000120/2025/84)   | Pregão - Eletrônico       | BANCO DO NORDESTE DO BRASIL (CE)                            | 29/10/2026 08:00 | 23/11/2026 10:00    | 23/11/2026 10:00    | suspensa (Suspensa)                                                                            | 20/11/2026 08:11   | [cnetmobile.estaleiro.serpro.gov.br](https://cnetmobile.estaleiro.serpro.gov.br/comprasnet-web/public/landing?destino=acompanhamento-compra&compra=17908505901022025): bloqueada (hCaptcha) no navegador | desconhecida                                  | —                     | 20/11/2026 08:11     | **suspensa** (PNCP)       | Licitação suspensa               |

## Casos reproduzíveis

JSON cru do PNCP baixado em 20/11/2026 às 15:30 (Brasília) por
`baixar-do-pncp.mjs`: a compra (`api/consulta/v1/...`), os itens e os
arquivos, como o PNCP devolveu, um arquivo por edital em
`tests/fixtures/qualidade-do-feed/pncp-2026-11-20/`. O grupo de cada um está
em `tests/fixtures/qualidade-do-feed/casos-2026-11-20.json`. Os testes:

- `tests/unit/docs/qualidade-do-feed/registro.test.js`: a fase de cada
  fixture pelo `registro.js`;
- `tests/integration/models/filtro/fixtures-2026-11-20.test.js`: cada
  fixture entra no banco com as datas deslocadas para o relógio do teste, e
  a busca não pode mostrar os falsos abertos, os homologados nem os de prazo
  implausível, e **tem de mostrar os três controles** (para pegar exclusão
  indevida);
- `tests/integration/models/filtro/amostra-2026-11-19.test.js`: os 30 da
  amostra de 19/11, com os dados daquele dia.

| Grupo                           | Nº de controle PNCP                                                                     | Modalidade                | Abertura         | Encerramento     | Situação no PNCP  | Itens                                                               | Fase (registro.js)                                                                                 | Plataforma de origem                                                                                                                                                                         | Onde nasce a divergência                                                                               | Baixado em       |
| ------------------------------- | --------------------------------------------------------------------------------------- | ------------------------- | ---------------- | ---------------- | ----------------- | ------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | ---------------- |
| Falso aberto, prazo curto       | [07237373000120-1-000084/2025](https://pncp.gov.br/app/editais/07237373000120/2025/84)  | Pregão - Eletrônico       | 29/10/2026 08:00 | 23/11/2026 10:00 | Suspensa          | 1 (Em andamento: 1); 0 com resultado                                | suspensa (Suspensa)                                                                                | [cnetmobile.estaleiro.serpro.gov.br](https://cnetmobile.estaleiro.serpro.gov.br/comprasnet-web/public/landing?destino=acompanhamento-compra&compra=17908505901022025)                        | Interpretação: o filtro antigo não olhava a situação (Suspensa no PNCP)                                | 20/11/2026 15:30 |
| Falso aberto, prazo curto       | [82575812000120-1-000336/2026](https://pncp.gov.br/app/editais/82575812000120/2026/336) | Concorrência - Eletrônica | 13/11/2026 09:00 | 30/11/2026 08:30 | Suspensa          | 35 (Em andamento: 35); 0 com resultado                              | suspensa (Suspensa)                                                                                | [www.portaldecompraspublicas.com.br](https://www.portaldecompraspublicas.com.br/processos/SC/Prefeitura-Municipal-de-Porto-Belo-1303/CPMP-178-2026-2026-525168)                              | Interpretação (Suspensa no PNCP e na origem) e atraso da coleta (o feed ainda dizia Revogada em 19/11) | 20/11/2026 15:30 |
| Falso aberto, prazo curto       | [18313817000185-1-000142/2026](https://pncp.gov.br/app/editais/18313817000185/2026/142) | Concorrência - Eletrônica | 16/07/2026 08:00 | 25/11/2026 09:00 | Suspensa          | 1 (Em andamento: 1); 0 com resultado                                | suspensa (Suspensa)                                                                                | sem link no PNCP                                                                                                                                                                             | Interpretação: o filtro antigo não olhava a situação (Suspensa no PNCP)                                | 20/11/2026 15:30 |
| Falso aberto, prazo curto       | [87572079000103-1-000282/2026](https://pncp.gov.br/app/editais/87572079000103/2026/282) | Pregão - Eletrônico       | 23/11/2026 09:00 | 03/12/2026 09:00 | Anulada           | 171 (Anulado/Revogado/Cancelado: 171); 0 com resultado              | encerrada (Anulada)                                                                                | [cnetmobile.estaleiro.serpro.gov.br](https://cnetmobile.estaleiro.serpro.gov.br/comprasnet-web/public/compras/acompanhamento-compra?compra=98867505000052026)                                | Interpretação: Anulada no PNCP, mas vem na listagem de propostas abertas com prazo no futuro           | 20/11/2026 15:30 |
| Homologado, item "Em andamento" | [50853555000154-1-000169/2024](https://pncp.gov.br/app/editais/50853555000154/2024/169) | Pregão - Eletrônico       | 13/05/2024 08:36 | 27/05/2027 08:30 | Divulgada no PNCP | 14 (Em andamento: 14); 14 com resultado; homologado R$ 71.299,92    | encerrada (Valor homologado publicado: disputa concluída)                                          | sem link no PNCP                                                                                                                                                                             | Dado do PNCP: homologado com a situação ainda "Divulgada", itens "Em andamento" e prazo em 2027        | 20/11/2026 15:30 |
| Homologado, item "Em andamento" | [09067562000127-1-000039/2024](https://pncp.gov.br/app/editais/09067562000127/2024/39)  | Pregão - Eletrônico       | 26/03/2024 08:00 | 26/03/2027 08:00 | Divulgada no PNCP | 10 (Em andamento: 10); 10 com resultado; homologado R$ 742.925,00   | encerrada (Valor homologado publicado: disputa concluída)                                          | sem link no PNCP                                                                                                                                                                             | Dado do PNCP: homologado com a situação ainda "Divulgada", itens "Em andamento" e prazo em 2027        | 20/11/2026 15:30 |
| Aberto de verdade (controle)    | [26461699000180-1-000188/2026](https://pncp.gov.br/app/editais/26461699000180/2026/188) | Pregão - Eletrônico       | 19/11/2026 08:00 | 02/12/2026 08:59 | Divulgada no PNCP | 4 (Em andamento: 4); 0 com resultado                                | aberta (Divulgada no PNCP, sem valor homologado, sem item com resultado e com prazo no futuro)     | [cnetmobile.estaleiro.serpro.gov.br](https://cnetmobile.estaleiro.serpro.gov.br/comprasnet-web/public/compras/acompanhamento-compra?compra=13531505000072026)                                | — (controle)                                                                                           | 20/11/2026 15:30 |
| Aberto de verdade (controle)    | [01612689000178-1-000068/2026](https://pncp.gov.br/app/editais/01612689000178/2026/68)  | Pregão - Eletrônico       | 19/11/2026 08:40 | 02/12/2026 08:29 | Divulgada no PNCP | 37 (Em andamento: 37); 0 com resultado                              | aberta (Divulgada no PNCP, sem valor homologado, sem item com resultado e com prazo no futuro)     | [www.portaldecompraspublicas.com.br](https://www.portaldecompraspublicas.com.br/processos/PB/Prefeitura-Municipal-de-Matureia-3251/PE-031-2026-2026-522943)                                  | — (controle)                                                                                           | 20/11/2026 15:30 |
| Aberto de verdade (controle)    | [87613048000153-1-000277/2026](https://pncp.gov.br/app/editais/87613048000153/2026/277) | Pregão - Eletrônico       | 09/11/2026 08:59 | 24/11/2026 08:59 | Divulgada no PNCP | 4 (Em andamento: 4); 0 com resultado                                | aberta (Divulgada no PNCP, sem valor homologado, sem item com resultado e com prazo no futuro)     | sem link válido (o PNCP traz “SITE DA PREFEITURA”)                                                                                                                                           | — (controle)                                                                                           | 20/11/2026 15:30 |
| Não confirmado                  | [18094839000100-1-000015/2024](https://pncp.gov.br/app/editais/18094839000100/2024/15)  | Dispensa                  | 25/03/2024 17:00 | 01/04/2027 07:59 | Divulgada no PNCP | 1 (Em andamento: 1); 0 com resultado                                | nao_confirmada (prazo implausível, fase não confirmada pelo PNCP)                                  | sem link no PNCP                                                                                                                                                                             | Dado do PNCP: prazo implausível (dispensa de 2024 com prazo em 2027)                                   | 20/11/2026 15:30 |
| Não confirmado                  | [05054937000163-1-000041/2026](https://pncp.gov.br/app/editais/05054937000163/2026/41)  | Pregão - Eletrônico       | 08/06/2026 11:00 | 08/06/2027 11:00 | Divulgada no PNCP | 1 (Em andamento: 1); 0 com resultado                                | nao_confirmada (prazo implausível, fase não confirmada pelo PNCP)                                  | sem link no PNCP                                                                                                                                                                             | Dado do PNCP e modalidade: contrato assinado registrado como pregão, com encerramento um ano depois    | 20/11/2026 15:30 |
| Não confirmado                  | [05469845000144-1-000013/2026](https://pncp.gov.br/app/editais/05469845000144/2026/13)  | Pregão - Eletrônico       | 13/11/2026 08:00 | 30/11/2026 10:00 | Divulgada no PNCP | 5 (Anulado/Revogado/Cancelado: 1, Em andamento: 4); 0 com resultado | aberta no PNCP; **observada: nao_confirmada** (aviso de suspensão publicado, origem não conferida) | [cnetmobile.estaleiro.serpro.gov.br](https://cnetmobile.estaleiro.serpro.gov.br/comprasnet-web/public/compras/acompanhamento-compra?compra=92867705000072026): bloqueada (hCaptcha) às 15:32 | Fase na origem: aviso de suspensão no PNCP e origem atrás de hCaptcha                                  | 20/11/2026 15:30 |

## Não confirmados

Casos em que não foi possível confirmar a fase, com o motivo e o horário. O
captcha (hCaptcha do Compras.gov.br) e o desafio do Cloudflare **não foram
contornados**.

### Fase não confirmada

| Classe | Nº de controle PNCP                                                                     | Por que não deu para confirmar                                                                | Origem                                                                          | Verificado no PNCP | Verificado na origem |
| ------ | --------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- | ------------------ | -------------------- |
| A      | [05054937000163-1-000041/2026](https://pncp.gov.br/app/editais/05054937000163/2026/41)  | prazo implausível, fase não confirmada pelo PNCP                                              | sem link: o PNCP não informa o linkSistemaOrigem                                | 20/11/2026 08:08   | —                    |
| B      | [01612509000158-1-000372/2024](https://pncp.gov.br/app/editais/01612509000158/2024/372) | prazo implausível, fase não confirmada pelo PNCP                                              | desafio do Cloudflare: não contornado                                           | 20/11/2026 08:08   | 20/11/2026 08:08     |
| D      | [05469845000144-1-000013/2026](https://pncp.gov.br/app/editais/05469845000144/2026/13)  | Divulgada no PNCP, mas com aviso de suspensão publicado e a origem não confirmou a reabertura | hCaptcha (Compras.gov.br): não contornado                                       | 20/11/2026 08:09   | 20/11/2026 15:32     |
| B      | [18094839000100-1-000015/2024](https://pncp.gov.br/app/editais/18094839000100/2024/15)  | prazo implausível, fase não confirmada pelo PNCP                                              | sem link: o PNCP não informa o linkSistemaOrigem                                | 20/11/2026 08:10   | —                    |
| B      | [10480867000145-1-000014/2024](https://pncp.gov.br/app/editais/10480867000145/2024/14)  | prazo implausível, fase não confirmada pelo PNCP                                              | sem link: o PNCP não informa o linkSistemaOrigem                                | 20/11/2026 08:10   | —                    |
| B      | [08940702000167-1-000041/2026](https://pncp.gov.br/app/editais/08940702000167/2026/41)  | prazo implausível, fase não confirmada pelo PNCP                                              | desafio do Cloudflare: não contornado                                           | 20/11/2026 08:10   | 20/11/2026 08:10     |
| B      | [06376974000150-1-000061/2024](https://pncp.gov.br/app/editais/06376974000150/2024/61)  | prazo implausível, fase não confirmada pelo PNCP                                              | o link aponta para a página inicial do portal, que responde com erro (HTTP 404) | 20/11/2026 08:10   | 20/11/2026 08:10     |

### Origem não conferida (fase só pelo PNCP)

| Classe | Nº de controle PNCP                                                                     | Fase pelo PNCP | Por que a origem não foi conferida                                                                                                                                                  | Verificado no PNCP | Tentativa na origem |
| ------ | --------------------------------------------------------------------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------ | ------------------- |
| A      | [15849540000111-1-000015/2026](https://pncp.gov.br/app/editais/15849540000111/2026/15)  | encerrada      | desafio do Cloudflare: não contornado ([link](https://contratosgov.com.br/Transparencia/DetalhesContratacao?hsCliente=iperon&p_idContratacao=2623))                                 | 20/11/2026 08:08   | 20/11/2026 08:08    |
| A      | [50853555000154-1-000169/2024](https://pncp.gov.br/app/editais/50853555000154/2024/169) | encerrada      | sem link: o PNCP não informa o linkSistemaOrigem                                                                                                                                    | 20/11/2026 08:09   | —                   |
| E      | [34164319000174-1-000098/2026](https://pncp.gov.br/app/editais/34164319000174/2026/98)  | aberta         | hCaptcha (Compras.gov.br): não contornado ([link](https://cnetmobile.estaleiro.serpro.gov.br/comprasnet-web/public/landing?destino=acompanhamento-compra&compra=17908305900352026)) | 20/11/2026 08:09   | 20/11/2026 08:09    |
| E      | [27174119000137-1-000139/2026](https://pncp.gov.br/app/editais/27174119000137/2026/139) | aberta         | sem link: o PNCP não informa o linkSistemaOrigem                                                                                                                                    | 20/11/2026 08:10   | —                   |
| E      | [18557595000146-1-000131/2026](https://pncp.gov.br/app/editais/18557595000146/2026/131) | aberta         | o link aponta para a página inicial do portal, que bloqueia (403, desafio de segurança): não contornado ([link](http://lagoadourada.licitapp.com.br/))                              | 20/11/2026 08:10   | 20/11/2026 08:10    |
| E      | [95595120000195-1-000092/2026](https://pncp.gov.br/app/editais/95595120000195/2026/92)  | aberta         | sem link: o PNCP não informa o linkSistemaOrigem                                                                                                                                    | 20/11/2026 08:10   | —                   |
| E      | [18385120000110-1-000098/2026](https://pncp.gov.br/app/editais/18385120000110/2026/98)  | aberta         | desafio do Cloudflare: não contornado ([link](https://app2.licitardigital.com.br/pesquisa/119277))                                                                                  | 20/11/2026 08:10   | 20/11/2026 08:10    |
| E      | [11511812000118-1-000009/2026](https://pncp.gov.br/app/editais/11511812000118/2026/9)   | aberta         | sem link: o PNCP não informa o linkSistemaOrigem                                                                                                                                    | 20/11/2026 08:10   | —                   |
| E      | [07460294000183-1-000010/2026](https://pncp.gov.br/app/editais/07460294000183/2026/10)  | aberta         | sem link: o PNCP não informa o linkSistemaOrigem                                                                                                                                    | 20/11/2026 08:11   | —                   |
| C      | [76178037000176-1-000181/2026](https://pncp.gov.br/app/editais/76178037000176/2026/181) | suspensa       | sem link: o PNCP não informa o linkSistemaOrigem                                                                                                                                    | 20/11/2026 08:11   | —                   |
| C      | [50122571000177-1-000534/2025](https://pncp.gov.br/app/editais/50122571000177/2025/534) | encerrada      | sem link: o PNCP não informa o linkSistemaOrigem                                                                                                                                    | 20/11/2026 08:11   | —                   |
| C      | [76208867000107-1-000334/2026](https://pncp.gov.br/app/editais/76208867000107/2026/334) | encerrada      | hCaptcha (Compras.gov.br): não contornado ([link](https://cnetmobile.estaleiro.serpro.gov.br/comprasnet-web/public/compras/acompanhamento-compra?compra=98749305000152026))         | 20/11/2026 08:11   | 20/11/2026 08:11    |
| C      | [18313817000185-1-000142/2026](https://pncp.gov.br/app/editais/18313817000185/2026/142) | suspensa       | sem link: o PNCP não informa o linkSistemaOrigem                                                                                                                                    | 20/11/2026 08:11   | —                   |
| C      | [07237373000120-1-000084/2025](https://pncp.gov.br/app/editais/07237373000120/2025/84)  | suspensa       | hCaptcha (Compras.gov.br): não contornado ([link](https://cnetmobile.estaleiro.serpro.gov.br/comprasnet-web/public/landing?destino=acompanhamento-compra&compra=17908505901022025)) | 20/11/2026 08:11   | 20/11/2026 08:11    |

**Classe D (`05469845000144-1-000013/2026`): não confirmado, não aberto.** O
PNCP diz "Divulgada no PNCP" e o prazo vai até 30/11/2026 10:00, mas há um
aviso de suspensão publicado, o edital foi revisado e 1 dos 5 itens foi
cancelado. A origem (Compras.gov.br) está atrás de hCaptcha (tentativas em
19/11 18:25 e em 20/11 15:32). Sem a origem, a reabertura não está
confirmada. Pelas regras do PNCP o edital **permanece no feed** (o aviso é
anterior à última atualização do prazo), com rótulo **"fase na plataforma de
origem não confirmada"** na busca e no detalhe (issue #5 encerrada). O Compras.gov.br está sem integração: não tem fonte
oficial com a fase (ver [docs/fase-na-origem.md](../fase-na-origem.md)). O teste `amostra-2026-11-19.test.js` registra a mesma coisa: o D não é
contado entre os abertos confirmados e ainda aparece no feed.

## Fase na origem (issue #5), 22/11/2026

Detalhes em [docs/fase-na-origem.md](../fase-na-origem.md).

- **Volume por plataforma** (`plataformas-na-listagem.mjs`,
  `2026-11-22-plataformas-na-listagem.json`): na listagem de propostas
  abertas, o Compras.gov.br tem 43,0% dos pregões eletrônicos, BLL+BNC 5,3% e
  PCP 4,0%. O Compras.gov.br não tem fonte oficial com a fase da sessão e
  fica sem integração; BLL/BNC é a primeira plataforma com o mapa completo.
- **Integração x tela do fornecedor** (`comparar-origem.mjs`,
  `2026-11-22-comparacao-origem.json`): 70 editais BLL/BNC abertos num
  Chromium, das 16:55 às 16:58 (Brasília). **0** divergências entre o que o
  Shoyu conclui e a tela (status, fim do recebimento, processo).
- **Divergências com o PNCP na mesma amostra:** 5 editais listados como
  recebendo propostas estão homologados (2) ou suspensos (3) na plataforma.
  Um deles, `45547403000193-1-000098/2026`, está "Divulgada" no PNCP com
  prazo em 24/11 e SUSPENSO na BLL: só o PNCP o mostraria como aberto.

## Monitoramento e amostra do feed (issue #6), 23/11/2026

Detalhes operacionais (indicadores, limiares, alertas, o que fazer quando o
workflow falha): [docs/monitoramento.md](../monitoramento.md).

| Entrega                                                          | Onde                                                                                     |
| ---------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Indicadores gravados ao fim de cada coleta (`coletas.qualidade`) | `models/monitoramento.js`, migração `1795600000000`                                      |
| Alertas e limiares na hora                                       | `GET /api/v1/status` → `qualidade`                                                       |
| Passo **Qualidade do feed** após cada coleta                     | `.github/workflows/coleta.yaml`, `infra/scripts/conferir-qualidade.js`                   |
| Métricas do feed batem com a busca                               | `tests/integration/models/monitoramento/qualidade.test.js`                               |
| Nenhum falso aberto nos regressos fixos                          | `tests/integration/models/filtro/sem-falso-aberto.test.js`, fixtures de 20/11            |
| Falsos abertos na amostra manual de 19/11 (filtro atual)         | **0** nos grupos E/F; 15/16 que não deviam aparecer saem do feed (ver [resumo](#resumo)) |
| Integração BLL/BNC × tela (22/11)                                | **0** divergências em 70 editais                                                         |
| Lacunas de cobertura por plataforma                              | `docs/monitoramento.md` e `docs/fase-na-origem.md`                                       |

### Amostra estratificada do que o feed mostra

O pipeline para repetir a medição em produção:

1. `amostra-do-feed.mjs` — sorteia do banco, por modalidade × plataforma, o que
   a busca mostra agora (reprodutível por semente).
2. `comparar-amostra.mjs` — PNCP e origem ao vivo, com a mesma lógica de
   `registro.js`.
3. `resumir-amostra.mjs` — tamanho, cobertura, falsos abertos por estrato.

Publicar o par `AAAA-MM-DD-amostra-do-feed.json` +
`AAAA-MM-DD-registro-do-feed.json` ao rodar contra o banco com coleta em dia.
Nesta rodada o banco de desenvolvimento não tinha editais no feed (`0` sorteados);
a evidência de encerramento da issue fica nos regressos automatizados, na
amostra de 19–20/11 e na comparação BLL/BNC de 22/11 acima.

## Pendências

- Os casos bloqueados só podem ser conferidos por uma pessoa, no navegador.
  Os mais úteis são os 2 da classe B (Sarzedo e Boa Ventura) e o da classe D
  (Goiás, sinalização viária). A dispensa de Joselândia (B) exige procurar o
  processo no portal do município.
- A API de consulta do PNCP devolve 429 com mais de 2 chamadas em paralelo.
  Os scripts repetem com espera.

## Ferramentas

| Arquivo                       | O que faz                                                                     |
| ----------------------------- | ----------------------------------------------------------------------------- |
| `amostra.sql`                 | Sorteia a amostra estratificada no banco                                      |
| `verificar-amostra.mjs`       | Conferência de 19/11 (PNCP e origem)                                          |
| `origem-no-navegador.cjs`     | Abre as páginas de origem no Chromium headless e guarda o texto               |
| `comparar-amostra.mjs`        | Registro completo de cada edital (feed, PNCP, origem, decisão do Shoyu)       |
| `registro.js`                 | Regras puras da medição: fase no PNCP, fase na origem, fase observada, tabela |
| `reprocessar-registro.mjs`    | Aplica de novo as regras de `registro.js` a um registro gravado               |
| `tabela.mjs`                  | Imprime a tabela do registro                                                  |
| `baixar-do-pncp.mjs`          | Baixa o JSON cru do PNCP dos casos reproduzíveis                              |
| `listagem-publica.mjs`        | Conta Revogada, Suspensa e Anulada nas primeiras páginas da listagem do PNCP  |
| `plataformas-na-listagem.mjs` | Volume da listagem de propostas abertas do PNCP por plataforma de origem      |
| `comparar-origem.mjs`         | Integração da BLL/BNC comparada com a tela que o fornecedor vê (Chromium)     |
| `amostra-do-feed.mjs`         | Amostra estratificada do feed no banco (modalidade × plataforma)              |
| `resumir-amostra.mjs`         | Resumo de cobertura e falsos abertos a partir da amostra + registro           |
