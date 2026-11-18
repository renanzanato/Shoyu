# Sanções da empresa: CEIS e CNEP no Portal da Transparência

Investigação feita em 18/11/2026 pela especificação da API e conferida no
mesmo dia com a chave, em respostas reais (ver "Conferido com a chave").

## Resumo

- O Portal da Transparência (CGU) tem uma API REST com os dois cadastros que
  importam para licitar:
  - **CEIS**: empresas inidôneas e impedidas de licitar e contratar;
  - **CNEP**: empresas punidas pela Lei Anticorrupção (Lei 12.846/2013).
- A API pede uma chave gratuita, no cabeçalho `chave-api-dados`. Sem chave,
  ela responde 401. A chave é pedida com e-mail em
  https://portaldatransparencia.gov.br/api-de-dados/cadastrar-email.
- A consulta é pelo CNPJ (`codigoSancionado`), uma página por vez
  (`pagina`, obrigatório, a partir de 1).

## De onde vieram as informações

| Fonte                                                                          | O que foi usado                |
| ------------------------------------------------------------------------------ | ------------------------------ |
| Especificação OpenAPI (`https://api.portaldatransparencia.gov.br/v3/api-docs`) | Endpoints, parâmetros e campos |
| Chamada sem chave a `/api-de-dados/ceis`                                       | Confirmou o 401 sem a chave    |

## Os endpoints

```
GET https://api.portaldatransparencia.gov.br/api-de-dados/ceis?codigoSancionado=<cnpj>&pagina=1
GET https://api.portaldatransparencia.gov.br/api-de-dados/cnep?codigoSancionado=<cnpj>&pagina=1
cabeçalho: chave-api-dados: <chave>
```

Os dois devolvem uma lista; a página depois da última vem vazia. Os campos
que usamos (`CeisDTO` e `CnepDTO` na especificação):

| Campo                                | Para quê                                         |
| ------------------------------------ | ------------------------------------------------ |
| `tipoSancao.descricaoPortal`         | O tipo da sanção (impedimento, inidoneidade...)  |
| `orgaoSancionador.nome`              | Quem aplicou                                     |
| `dataInicioSancao`, `dataFimSancao`  | Se ainda vale. Texto; os filtros usam DD/MM/AAAA |
| `abrangenciaDefinidaDecisaoJudicial` | Se vale só no órgão ou em toda a administração   |
| `pessoa.cnpjFormatado`               | Conferir que o registro é do mesmo CNPJ          |
| `linkPublicacao`                     | Onde a sanção foi publicada                      |

## Decisões no código

- `infra/transparencia.js` aceita data em DD/MM/AAAA ou AAAA-MM-DD e põe
  `null` no resto: a especificação diz só que é texto.
- Filtra pelo CNPJ do registro, para não mostrar sanção de outra filial caso
  a API devolva mais que o CNPJ pedido.
- `models/sancoes.js` guarda todas as sanções por 24 horas na tabela
  `empresas` e decide se cada uma ainda vale na hora de mostrar (sem fim, ou
  com fim hoje ou depois). Com o Portal fora do ar, mostra a última consulta.
- A sanção aparece como "problema" no checklist, com o tipo e o órgão, mas
  quem decide se ela impede o edital é a empresa: um impedimento pode valer
  só para o órgão que o aplicou.

## Conferido com a chave

- As datas vêm em DD/MM/AAAA (`"29/10/2026"`), como `infra/transparencia.js`
  espera.
- `codigoSancionado` aceita o CNPJ só com números: a consulta de uma empresa
  sancionada devolveu só os registros daquele CNPJ.
- Em registro de pessoa física, `pessoa.cnpjFormatado` vem como texto vazio,
  não ausente; o código cai no `sancionado.codigoFormatado`.
- `abrangenciaDefinidaDecisaoJudicial` vem preenchido com texto como "Em
  todos os Poderes da Esfera do órgão sancionador" ou "Sem Informação".
- Cada página traz até 15 registros.

Ainda não conferido: o limite de pedidos por minuto da chave.

A chave vai em `TRANSPARENCIA_API_KEY` só com os 32 caracteres. O Portal
mostra a chave num JSON (`[{"key":"chave-api-dados","value":"..."}]`): o
valor é só o que está em `value`.
