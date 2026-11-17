# Fonte de dados de CNPJ

Investigação feita em 17/11/2026. Sem código de produção: só leitura da
documentação de cada fonte, chamadas reais e as conclusões abaixo.

## Decisão

**Usar o formato da BrasilAPI, mas chamar direto a Minha Receita
(`https://minhareceita.org/{cnpj}`), com a BrasilAPI como reserva.**

- A BrasilAPI não tem base própria de CNPJ: ela repassa a consulta para a
  Minha Receita. As respostas das duas foram idênticas, byte a byte, nos 4
  CNPJs comparados. A própria documentação da BrasilAPI diz "Busca por CNPJ
  na API Minha Receita".
- Chamar a Minha Receita direto tira um intermediário: metade do tempo
  (mediana de 0,22 s contra 0,43 s) e um ponto de falha a menos. A BrasilAPI
  desiste depois de 5 s de espera pela Minha Receita e responde 503.
- A Minha Receita diz, por escrito, que nenhuma consulta é recusada por
  limite de uso. A BrasilAPI pede que o volume tenha "a natureza de uma
  pessoa real" e proíbe "crawling".
- Como o JSON é o mesmo, o mesmo código lê as duas. Se a Minha Receita cair,
  basta trocar o endereço.
- Se um dia for preciso consultar CNPJs em massa (dezenas de milhares por
  dia), o caminho é baixar os arquivos da Receita e rodar a Minha Receita na
  nossa infraestrutura: é código aberto e foi feita para isso.

As outras APIs gratuitas ficam de fora: três delas aceitam só 3 a 5 consultas
por minuto, e duas expõem o CPF inteiro do MEI (ver "Dados pessoais").

## Fontes comparadas

| Fonte                   | Endereço                                  | Limite de chamadas                                                        | Garantia e termos                                                                      | Atualização observada                                    |
| ----------------------- | ----------------------------------------- | ------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| BrasilAPI               | `brasilapi.com.br/api/cnpj/v1/{cnpj}`     | Nenhum publicado; nenhum cabeçalho de limite                              | Termos "em elaboração": proíbe crawling e volume automatizado alto. Sem garantia       | A mesma da Minha Receita                                 |
| Minha Receita           | `minhareceita.org/{cnpj}`                 | Nenhum, por princípio: "nenhuma consulta por CNPJ é ou será recusada"     | Sem garantia de serviço. Disponibilidade publicada: 99,99% em 90 dias, 100% em 30 dias | Base de 2026-11 (endpoint `/updated`)                    |
| ReceitaWS               | `receitaws.com.br/v1/cnpj/{cnpj}`         | 3 por minuto (cabeçalho `x-ratelimit-limit: 3`)                           | Plano gratuito; termos de uso comercial não encontrados                                | Cada CNPJ tem a sua data: de 13/10/2026 a 15/11/2026     |
| CNPJ.ws (pública)       | `publica.cnpj.ws/cnpj/{cnpj}`             | 3 por minuto por IP; quem passar de 360 erros 429 em 1 hora fica 1 h fora | Respondeu 504 nas 3 consultas de teste; a primeira, que deu certo, levou 5,4 s         | 14/11/2026                                               |
| CNPJá (pública)         | `open.cnpja.com/office/{cnpj}`            | 5 por minuto por IP                                                       | Termos de uso existem, mas a página respondeu 429 e não foi lida                       | 14/11/2026; promete no máximo 45 dias para empresa ativa |
| OpenCNPJ                | `api.opencnpj.org/{cnpj}`                 | Nenhum publicado encontrado                                               | Sem garantia publicada                                                                 | 17/11/2026                                               |
| Receita Federal (bruto) | `arquivos.receitafederal.gov.br` (WebDAV) | Nenhum: são arquivos para baixar                                          | Fonte oficial. Não é API: 37 arquivos ZIP, 7,9 GB por mês                              | Publicados em 16/11/2026                                 |

A API oficial do Serpro (Consulta CNPJ) é paga e não foi testada.

Tempo de resposta, medido em 30 CNPJs que ainda não estavam em cache,
consultados em sequência:

| Fonte         | Mediana | Pior caso | Erros |
| ------------- | ------- | --------- | ----- |
| BrasilAPI     | 0,43 s  | 3,35 s    | 0     |
| Minha Receita | 0,22 s  | 0,52 s    | 0     |

Nas outras fontes houve só as 4 consultas de comparação: ReceitaWS de 0,06 a
0,52 s, CNPJá de 0,10 a 0,32 s, OpenCNPJ de 0,60 a 1,54 s.

Não foi feito teste de carga: nenhuma das cerca de 70 chamadas à BrasilAPI e
à Minha Receita deu 429, mas isso não prova que um volume grande passa.

## Campos

Todas as fontes trazem o básico: razão social, nome fantasia, situação
cadastral e data, CNAE principal e secundários, natureza jurídica, porte,
endereço, capital social, sócios e opção pelo Simples e pelo MEI. As
diferenças:

| Ponto                           | BrasilAPI / Minha Receita             | ReceitaWS             | CNPJá                            | OpenCNPJ                            |
| ------------------------------- | ------------------------------------- | --------------------- | -------------------------------- | ----------------------------------- |
| E-mail                          | Sempre `null`                         | Sim                   | Sim, marcado pessoal/corporativo | Sim                                 |
| Situação                        | Código (`2`) e texto (`"ATIVA"`)      | Só texto              | Código e texto                   | Só texto                            |
| Código IBGE do município        | Sim (`codigo_municipio_ibge`)         | Não                   | Sim                              | Não (só o código SIAFI)             |
| Simples e MEI                   | `true`, `false` ou `null`, com datas  | Objeto com datas      | Objeto com histórico             | `"S"`, `"N"` ou `""`                |
| Regime tributário (Lucro Real…) | Sim, por ano (`regime_tributario`)    | Não                   | Não                              | Não                                 |
| Números                         | Número (`capital_social: 100000`)     | Texto (`"100000.00"`) | Número                           | Texto com vírgula (`"100000,00"`)   |
| Datas                           | `AAAA-MM-DD` ou `null`                | `DD/MM/AAAA`          | `AAAA-MM-DD`                     | `AAAA-MM-DD`, às vezes `0000-00-00` |
| Data da informação              | Não vem na resposta; só em `/updated` | `ultima_atualizacao`  | `updated`                        | `updated_at`                        |

Para o Shoyu, o que importa está todo na BrasilAPI/Minha Receita: situação
(a empresa pode participar?), porte e MEI (tem direito ao benefício ME/EPP
dos editais?), CNAEs (em que ramos ela atua?) e município pelo código IBGE (o
mesmo que já usamos nos editais). O e-mail é o único campo que falta, e não é
necessário.

## Fixtures

Respostas reais da BrasilAPI salvas em `tests/fixtures/brasilapi/`, só com a
indentação ajustada. Como a Minha Receita responde exatamente o mesmo JSON,
servem para as duas.

| Arquivo                       | O que é                                                  | Por que foi escolhido                                                                                    |
| ----------------------------- | -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `ativa-26546841000192.json`   | LTDA ativa, empresa de pequeno porte, optante do Simples | Caso comum de fornecedor: 2 sócios, 5 CNAEs secundários, `opcao_pelo_mei: false`                         |
| `baixada-67112284000189.json` | LTDA de materiais de construção, baixada em 2013         | `situacao_cadastral: 8`, motivo preenchido, e `opcao_pelo_simples`/`opcao_pelo_mei` `null` (não `false`) |
| `mei-27960132000111.json`     | MEI ativo de instalação elétrica                         | `opcao_pelo_mei: true`, sem sócios, CPF e endereço mascarados                                            |

Os três foram achados pela busca paginada da Minha Receita, em empresas de São
Paulo (`?natureza_juridica=2062&municipio=3550308` para LTDA e
`?natureza_juridica=2135&municipio=3550308` para empresário individual).

## Pegadinhas

- **`null` não é `false`.** Na empresa baixada, `opcao_pelo_simples` e
  `opcao_pelo_mei` vêm `null`. Tratar como "não informado".
- **Situação é código.** `1` nula, `2` ativa, `3` suspensa, `4` inapta,
  `8` baixada. Usar o código, não o texto.
- **Capital social grande perde os centavos.** O da Petrobras vem
  `205431960000` na BrasilAPI/Minha Receita; nas outras fontes,
  `205431960490.52`. Não usar esse campo para conta exata.
- **Não há data da informação na resposta.** Para saber de quando é a base,
  `GET https://minhareceita.org/updated` devolve `{"message":"2026-11"}`.
- **CNPJ com letras.** A especificação da BrasilAPI já aceita CNPJ de 14
  caracteres com letras de A a Z, o novo formato alfanumérico da Receita.
  Não validar o CNPJ como "só números".
- **Erros.** CNPJ com dígito errado: 400 (`"CNPJ 11.222.333/0001-80
inválido."`). CNPJ válido que não existe: 404. Minha Receita lenta: 503 na
  BrasilAPI, que pede para não guardar essa resposta em cache.

## Dados pessoais

A razão social de um MEI é o nome da pessoa seguido do CPF dela. A
BrasilAPI/Minha Receita mascara o CPF (`RAIMUNDO NONATO RIBEIRO ***92689***`)
e apaga logradouro e número do MEI. A ReceitaWS e a CNPJá devolvem o CPF
inteiro na razão social; a OpenCNPJ tira o CPF.

Isso pesa a favor da Minha Receita: não guardamos CPF sem querer. Ainda
assim, o nome do MEI e o nome dos sócios são dados pessoais (LGPD), mesmo
sendo públicos. Na implementação, guardar só o que for usado.
