# PNCP: itens e arquivos de uma contratação

Investigação feita em 16/11/2026. Sem código de produção: só leitura da API,
chamadas reais e as conclusões abaixo.

## Resumo

- Dá para buscar itens e arquivos de qualquer edital sem login, com duas
  chamadas rápidas (cerca de 0,15 s cada) por edital.
- Para 24 mil editais são cerca de **48 mil chamadas**. Em sequência e sem
  pausa levam por volta de **2 horas**; com 5 em paralelo, cerca de
  **40 minutos**. Isso só precisa acontecer inteiro uma vez: no dia a dia
  basta buscar os editais novos e atualizados.
- Os campos pedidos existem, mas três deles vêm vazios com frequência:
  código de catálogo (8% dos itens), valor unitário (zerado em 12% dos itens,
  por orçamento sigiloso) e a unidade, que é texto livre.
- Os arquivos vêm como lista de links com o tipo do documento. Não vale a
  pena baixar: cada arquivo tem perto de 1 MB.

## De onde vieram as informações

| Fonte                                                                      | O que foi usado                                |
| -------------------------------------------------------------------------- | ---------------------------------------------- |
| Especificação OpenAPI do PNCP (`https://pncp.gov.br/api/pncp/v3/api-docs`) | Lista de endpoints, parâmetros e campos        |
| Chamadas reais para 3 editais                                              | Fixtures em `tests/fixtures/pncp/`             |
| Amostra de 150 editais abertos                                             | Tempos, quantidades e preenchimento dos campos |

O manual em PDF não foi lido: a especificação OpenAPI é a versão que a própria
API publica e foi conferida contra as respostas reais. Onde as duas
discordam, vale a resposta real (ver "Diferenças entre a especificação e a
resposta").

A amostra são as páginas 173, 346 e 519 da listagem de propostas abertas
(50 editais cada): 83 pregões eletrônicos, 27 concorrências eletrônicas,
21 credenciamentos, 13 dispensas e 6 presenciais. Não é um sorteio: são três
trechos da listagem, então as porcentagens deste documento são ordem de
grandeza, não medida exata.

## Os endpoints

Ficam em outra base, diferente da listagem que já usamos
(`/api/consulta/v1`):

```
https://pncp.gov.br/api/pncp/v1/orgaos/{cnpj}/compras/{ano}/{sequencial}/itens
https://pncp.gov.br/api/pncp/v1/orgaos/{cnpj}/compras/{ano}/{sequencial}/arquivos
```

`cnpj`, `ano` e `sequencial` já estão salvos na tabela `editais`:
`orgao_cnpj`, `ano_compra` e `sequencial_compra`.

Comportamento observado nos dois:

| Situação                                       | Resposta                                                                                                            |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Sem login nem token                            | 200: a consulta é pública                                                                                           |
| Sem `tamanhoPagina`                            | Vêm só 10 registros por página                                                                                      |
| `tamanhoPagina=500`                            | Aceito; devolveu os 500 itens de um edital de uma vez                                                               |
| `tamanhoPagina` acima de 500 (501, 1000, 5000) | Aceito sem erro. Não deu para ver se devolve mais de 500, porque o maior edital da amostra tem exatamente 500 itens |
| Página depois da última                        | 200 com lista vazia `[]`                                                                                            |
| Contratação que não existe                     | 404 com `"Compra não encontrada"`                                                                                   |

A resposta é a lista pura, sem `totalPaginas`: para saber se há mais páginas é
preciso pedir a seguinte até vir `[]`, ou consultar antes o total em
`/itens/quantidade` e `/arquivos/quantidade` (devolvem só um número).

Outros endpoints da mesma família que existem, mas não foram explorados:
`/itens/{numeroItem}`, `/itens/{numeroItem}/resultados` (quem ganhou o item),
`/itens/{numeroItem}/imagem` e `/arquivos/{sequencialDocumento}` (baixa o
arquivo).

## Fixtures

Respostas reais salvas em `tests/fixtures/pncp/`, só com a indentação
ajustada. Itens pedidos com `?pagina=1&tamanhoPagina=500`; arquivos sem
parâmetros.

| Edital                     | O que é                                           | Itens | Arquivos | Por que foi escolhido                                                            |
| -------------------------- | ------------------------------------------------- | ----- | -------- | -------------------------------------------------------------------------------- |
| `13937149000143-2024-2078` | Pregão eletrônico municipal, compra de alimentos  | 14    | 1        | Vários itens de material, com participação exclusiva para ME/EPP, já homologados |
| `46634044000174-2024-166`  | Dispensa municipal, locação de banheiros químicos | 2     | 4        | Serviço; vários arquivos de tipos diferentes                                     |
| `46374500000194-2026-9448` | Pregão eletrônico estadual, material hospitalar   | 1     | 1        | Tem código de catálogo e NCM; orçamento sigiloso (valor zerado)                  |

Os arquivos se chamam `itens-<edital>.json` e `arquivos-<edital>.json`.

## Campos úteis dos itens

Total da amostra: 2.915 itens em 150 editais.

| O que queremos         | Campo no PNCP                                   | Exemplo                                      | Observações                                                                                                                                                                 |
| ---------------------- | ----------------------------------------------- | -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Descrição              | `descricao`                                     | `"BATATA, do reino, inglesa, de primeira"`   | Sempre preenchido. Texto livre, às vezes longo ou repetido                                                                                                                  |
| Quantidade             | `quantidade`                                    | `60.0`                                       | Número, pode ter casas decimais                                                                                                                                             |
| Valor unitário         | `valorUnitarioEstimado`                         | `8.23`                                       | Vem `0` quando `orcamentoSigiloso` é `true` (12% dos itens). Tratar como "não informado", igual ao valor total do edital                                                    |
| Valor total do item    | `valorTotal`                                    | `493.8`                                      | Também `0` quando sigiloso                                                                                                                                                  |
| Unidade                | `unidadeMedida`                                 | `"Kg"`                                       | Texto livre sem padrão: `KG`, `KILOG`, `UN`, `Unidade`, `UNIDADE`, `Unid.` aparecem para a mesma coisa                                                                      |
| Material ou serviço    | `materialOuServico` e `materialOuServicoNome`   | `"M"` / `"Material"`                         | Sempre preenchido. `M` em 79% dos itens, `S` em 21%                                                                                                                         |
| Código de catálogo     | `catalogoCodigoItem`                            | `"619223"`                                   | Preenchido em só 8% dos itens (27 dos 150 editais). Quando vem, o catálogo foi sempre o do Compras.gov.br (`catalogo.nome`). Aparece em todas as esferas, não só na federal |
| NCM/NBS                | `ncmNbsCodigo`                                  | `"90183999"`                                 | Preenchido em 7% dos itens. `ncmNbsDescricao` veio vazio no exemplo                                                                                                         |
| Benefício ME/EPP       | `tipoBeneficio` e `tipoBeneficioNome`           | `1` / `"Participação exclusiva para ME/EPP"` | Sempre preenchido. Ver a tabela abaixo                                                                                                                                      |
| Número do item         | `numeroItem`                                    | `1`                                          | Identifica o item dentro do edital. Nem sempre é 1, 2, 3: um edital real usa `212776`                                                                                       |
| Situação do item       | `situacaoCompraItem` e `situacaoCompraItemNome` | `1` / `"Em andamento"`                       | Na amostra: 98% em andamento, 1% anulado/revogado/cancelado, 0,5% homologado                                                                                                |
| Critério de julgamento | `criterioJulgamentoNome`                        | `"Menor preço"`                              |                                                                                                                                                                             |
| Última alteração       | `dataAtualizacao`                               | `"2026-11-11T10:43:41"`                      | Horário de Brasília sem fuso, como na listagem                                                                                                                              |

Valores de `tipoBeneficio` vistos na amostra:

| Código | Nome                               | Itens |
| ------ | ---------------------------------- | ----- |
| 1      | Participação exclusiva para ME/EPP | 20,5% |
| 3      | Cota reservada para ME/EPP         | 0,5%  |
| 4      | Sem benefício                      | 28%   |
| 5      | Não se aplica                      | 51%   |

O código 2 existe na especificação, mas não apareceu em nenhum item.

Campos que vieram sempre vazios ou iguais e podem ser ignorados por enquanto:
`categoriaItemCatalogo` (sempre `null`), `itemCategoriaNome` (sempre
`"Não se aplica"`), `patrimonio`, `codigoRegistroImobiliario` e os de margem
de preferência.

## Campos úteis dos arquivos

Total da amostra: 510 arquivos em 150 editais. Todo edital tinha pelo menos
um.

| O que queremos | Campo no PNCP                           | Exemplo                                                                             | Observações                                                                                                                       |
| -------------- | --------------------------------------- | ----------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Tipo           | `tipoDocumentoId` e `tipoDocumentoNome` | `2` / `"Edital"`                                                                    | Sempre preenchido. É o tipo do documento, não o formato do arquivo                                                                |
| Link           | `url`                                   | `https://pncp.gov.br/pncp-api/v1/orgaos/46634044000174/compras/2024/166/arquivos/1` | Baixa o arquivo direto, sem login. `uri` veio sempre igual a `url`                                                                |
| Nome           | `titulo`                                | `"Edital e anexos.pdf"`                                                             | Costuma ser o nome do arquivo, mas é texto livre: 35% não têm extensão e alguns vêm com aspas dentro do texto (`"\"12.tr.pdf\""`) |
| Ordem          | `sequencialDocumento`                   | `1`                                                                                 | Identifica o arquivo dentro do edital                                                                                             |
| Publicação     | `dataPublicacaoPncp`                    | `"2024-08-19T15:48:17"`                                                             | Um edital pode ter versões novas do mesmo tipo, com datas diferentes                                                              |
| Ativo          | `statusAtivo`                           | `true`                                                                              | Sempre `true` na amostra                                                                                                          |

Tipos de documento na amostra:

| Tipo                                                      | Arquivos |
| --------------------------------------------------------- | -------- |
| Edital                                                    | 198      |
| Outros Documentos                                         | 177      |
| Estudo Técnico Preliminar                                 | 32       |
| Termo de Referência                                       | 32       |
| Aviso de Contratação Direta                               | 18       |
| Minuta do Contrato                                        | 15       |
| Documento de Formalização da Demanda - DFD                | 11       |
| Ato que autoriza a Contratação Direta                     | 10       |
| Projeto Básico                                            | 9        |
| Outros (Mapa de Riscos, Minuta de Ata, Projeto Executivo) | 8        |

O formato do arquivo (PDF, ZIP, DOCX) não vem na lista. Pelo `titulo`, 57%
são PDF e 4% ZIP; o resto não dá para saber sem baixar. O download responde
sempre `application/octet-stream`, com o nome real no cabeçalho
`Content-Disposition`. Os dois arquivos conferidos tinham 0,65 MB e 1 MB.

## Diferenças entre a especificação e a resposta

- `situacaoCompraItem` e `tipoBeneficio` estão como texto na especificação,
  mas chegam como número.
- A especificação não diz o máximo de `tamanhoPagina` desses endpoints (na
  listagem ela diz: 50).
- Os links devolvidos usam `https://pncp.gov.br/pncp-api/v1/...`; as chamadas
  deste documento usaram `https://pncp.gov.br/api/pncp/v1/...`. Os dois
  endereços funcionaram.

## Volume

Medido na amostra:

| Medida                           | Itens     | Arquivos |
| -------------------------------- | --------- | -------- |
| Tempo por chamada (mediana)      | 137 ms    | 141 ms   |
| Tempo por chamada (pior caso)    | 985 ms    | 170 ms   |
| Registros por edital (mediana)   | 2,5       | 2        |
| Registros por edital (média)     | 19,4      | 3,4      |
| Registros por edital (máximo)    | 500       | 20       |
| Editais com mais de 10 registros | 43 de 150 | 9 de 150 |

A chamada dos 500 itens levou 1,2 s e trouxe 640 KB.

Com `tamanhoPagina=500`, quase todo edital se resolve em uma chamada de itens
e uma de arquivos. Com o padrão de 10 por página, a amostra precisaria de
2,6 chamadas de itens por edital.

Estimativa para 24 mil editais:

| Cenário                                                              | Chamadas        | Tempo               |
| -------------------------------------------------------------------- | --------------- | ------------------- |
| Em sequência, sem pausa (0,15 s por chamada, medido em 150 chamadas) | 48 mil          | cerca de 2 h        |
| 5 em paralelo (medido: 75 editais em 7,1 s)                          | 48 mil          | cerca de 40 min     |
| Em sequência, com pausa de 0,5 s entre chamadas                      | 48 mil          | cerca de 8 h 40 min |
| Em sequência, sem `tamanhoPagina` (10 por página)                    | cerca de 88 mil | cerca de 3 h 40 min |

O que isso gera no banco, pela média da amostra: perto de **470 mil itens** e
**80 mil arquivos**. A média de itens é puxada por poucos editais enormes (a
mediana é 2,5), então esse total pode variar bastante.

Ressalvas:

- **Limite de chamadas desconhecido.** Nenhuma das cerca de 320 chamadas deu
  erro ou 429, e a API não manda cabeçalhos de limite. O teste em paralelo
  foi curto (75 editais); não prova que 48 mil chamadas seguidas passam.
- **Hoje são 34,6 mil editais, não 24 mil.** A listagem de propostas abertas
  devolveu 34.583 registros em 16/11/2026. Com esse número, as contas sobem
  44%: cerca de 69 mil chamadas e 2 h 50 min em sequência.
- **A carga completa é só a primeira.** Depois, basta buscar itens e arquivos
  dos editais que a coleta diária marcar como novos ou atualizados. Não
  medimos quantos são por dia.
- **Baixar os arquivos é outra escala.** 80 mil arquivos de perto de 1 MB dão
  na casa de 80 GB. Guardar só o link resolve.

## Conclusões para a implementação

1. Usar sempre `tamanhoPagina=500` e continuar pedindo páginas até vir uma
   lista com menos de 500 registros.
2. Disparar a busca de itens e arquivos a partir do resultado de
   `edital.salvar`: só para `novo` e `atualizado`.
3. Tratar `valorUnitarioEstimado` e `valorTotal` iguais a `0` como "não
   informado".
4. Não contar com código de catálogo nem com unidade padronizada para
   comparar itens: a busca vai ter que se apoiar na `descricao`.
5. Guardar dos arquivos o tipo, o título e o link; não baixar.
6. Identificar o item por edital + `numeroItem` e o arquivo por edital +
   `sequencialDocumento`.
