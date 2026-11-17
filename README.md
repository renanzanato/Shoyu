# Shoyu

Coleta os editais com propostas abertas no [PNCP](https://pncp.gov.br) (Portal
Nacional de Contratações Públicas) e guarda em um banco Postgres.

## Rodando no seu computador

Precisa de Node (versão do `.nvmrc`) e Docker.

```bash
npm install
cp .env.development.example .env.development   # troque a senha e o CRON_SECRET
npm run services:up                            # sobe o Postgres
npm run migrations:up                          # cria as tabelas
npm run dev                                    # sobe o servidor em localhost:3000
```

## Testes

```bash
npm test
```

Os testes de integração usam o banco de desenvolvimento e o servidor, então o
`services:up` e o `dev` precisam estar rodando. Nenhum teste chama o PNCP de
verdade: ele é simulado.

## Coleta de editais

`/api/v1/cron` busca as páginas de propostas abertas no PNCP, salva cada edital
na tabela `editais` (sem duplicar) e registra a execução na tabela `coletas`.

O endpoint exige o segredo `CRON_SECRET` no cabeçalho `Authorization`. Sem ele
a resposta é 401: assim ninguém de fora consegue disparar a coleta.

```bash
curl -H "Authorization: Bearer $CRON_SECRET" \
  "http://localhost:3000/api/v1/cron?limiteDePaginas=2"
```

Resposta:

```json
{
  "novos": 50,
  "atualizados": 3,
  "inalterados": 47,
  "erros": 0,
  "duracao_ms": 12873,
  "coleta_id": "0b9c…",
  "proxima_pagina": 3,
  "interrompida": false
}
```

Parâmetros opcionais na URL:

| Parâmetro         | Para que serve                                           |
| ----------------- | -------------------------------------------------------- |
| `limiteDePaginas` | Quantas páginas coletar nesta chamada. Sem ele, todas.   |
| `paginaInicial`   | Página por onde começar (padrão 1).                      |
| `coletaId`        | Continua uma coleta já registrada em vez de criar outra. |

### Coleta em lotes

O PNCP tem centenas de páginas e cada uma leva vários segundos, então a coleta
completa não cabe em uma requisição só. Ela é feita em lotes: cada chamada
coleta `limiteDePaginas` páginas e devolve `coleta_id` e `proxima_pagina`; a
chamada seguinte manda esses valores em `coletaId` e `paginaInicial`. Quando
`proxima_pagina` vem `null`, a coleta acabou.

O script `infra/scripts/disparar-coleta.js` faz esse vai e volta sozinho:

```bash
CRON_URL=http://localhost:3000/api/v1/cron CRON_SECRET=... \
  node infra/scripts/disparar-coleta.js
```

Variáveis opcionais do script: `PAGINAS_POR_CHAMADA` (padrão 5) e
`LIMITE_DE_CHAMADAS` (padrão 1000).

### Agendamento diário

O workflow `.github/workflows/coleta-diaria.yaml` roda o script todo dia às
06:00 de Brasília. Também dá para disparar à mão na aba **Actions** do GitHub.

Para ele funcionar, configure no repositório, em **Settings > Secrets and
variables > Actions**:

- **Variables** > `CRON_URL`: endereço completo do endpoint em produção, por
  exemplo `https://seu-dominio/api/v1/cron`.
- **Secrets** > `CRON_SECRET`: o mesmo valor configurado no servidor.

O servidor em produção também precisa da variável de ambiente `CRON_SECRET`.
Gere um valor com `openssl rand -hex 32`.

Se a hospedagem corta requisições longas, diminua o `PAGINAS_POR_CHAMADA` no
workflow para cada chamada terminar dentro do limite.

### Itens, arquivos e ramos

Para cada edital novo ou atualizado, a coleta também busca os itens e os
arquivos no PNCP, monta o texto da busca e classifica o edital em ramos. Os
editais que não mudaram não são buscados de novo. Se os itens de um edital não
vierem, ele fica pendente e a coleta seguinte tenta outra vez.

A pausa entre as chamadas ao PNCP é de 500 ms; a variável de ambiente
`COLETA_PAUSA_MS` troca esse valor.

Os ramos e as palavras-chave de cada um ficam em `config/ramos.json`. Edital
que não bate com nenhuma palavra-chave fica como `nao_classificado`.

Uma palavra-chave pode ter exceções, para a palavra com mais de um sentido:
`{ "palavra": "luva", "exceto": ["pvc", "esgoto", ...] }`. Se uma exceção
aparece no mesmo trecho (o objeto ou o nome de um item), a palavra não vale
ali. Depois de mudar o `config/ramos.json`, rode `npm run ramos:reclassificar`
para refazer os ramos dos editais já salvos.

## Consulta de editais

`GET /api/v1/editais` lista os editais abertos, do prazo mais próximo para o
mais distante. Não exige segredo.

```bash
curl "http://localhost:3000/api/v1/editais?uf=SP&palavra=luva&prazo_dias=7"
```

| Parâmetro           | O que filtra                                                        |
| ------------------- | ------------------------------------------------------------------- |
| `palavra`           | Texto no objeto ou nos itens, sem diferenciar acento, caixa, plural |
| `uf`                | Sigla do estado                                                     |
| `codigo_ibge`       | Município, pelo código IBGE de 7 dígitos                            |
| `valor_min`         | Valor estimado mínimo                                               |
| `valor_max`         | Valor estimado máximo                                               |
| `incluir_sem_valor` | `false` esconde os editais sem valor informado (padrão: `true`)     |
| `prazo_dias`        | Só os que fecham nos próximos N dias (1 a 365)                      |
| `modalidade`        | Código da modalidade no PNCP (6 = Pregão - Eletrônico)              |
| `esfera`            | `F`, `E`, `M` ou `N`                                                |
| `ramo`              | Id de um ramo de `config/ramos.json`, ou `nao_classificado`         |
| `pagina`            | Página (padrão 1)                                                   |
| `por_pagina`        | Editais por página (padrão 20, máximo 50)                           |

A resposta traz `total`, `pagina`, `por_pagina`, `total_paginas`, `filtros` (os
filtros como foram entendidos) e `editais`. Filtro inválido responde 400, com a
explicação de cada problema em `detalhes`.

Cada edital da lista traz, além do resumo, o que é preciso para avisar alguém
dele sem abrir o edital inteiro:

- `link_original` e `link_pncp`.
- `arquivo_principal` (`titulo`, `tipo_documento_nome`, `url`): o Edital; sem
  ele, o Aviso de Contratação Direta; sem ele, o Termo de Referência; senão, o
  arquivo mais recente. Dentro do tipo, vale a versão mais recente. `null` se
  não há arquivos.
- `itens_encontrados`: até 3 itens com a `palavra` buscada (os com mais
  palavras primeiro), e `total_itens_encontrados`. Vazio sem `palavra`. Com
  `ramo`, saem os itens que contradizem o ramo: com `ramo=epi`, a "luva 100 mm
  de pvc" de uma obra não aparece.
- `detalhes_coletados_em`: `null` enquanto a coleta ainda não buscou os itens e
  arquivos do edital. Nesse caso, lista vazia e `arquivo_principal: null` não
  querem dizer que o edital não tem itens ou arquivos.

`GET /api/v1/editais/<id>` devolve um edital completo, com `itens`, `arquivos`,
`ramos`, `link_original` e `link_pncp`. Edital inexistente responde 404.

## Consulta de CNPJ

`buscarEmpresa(cnpj)`, em `infra/cnpj.js`, busca uma empresa na Receita
Federal pela [Minha Receita](https://minhareceita.org) e, se ela estiver fora
do ar ou recusar por limite, pela [BrasilAPI](https://brasilapi.com.br). O
porquê dessa escolha está em `docs/fonte-de-cnpj.md`.

```js
const { buscarEmpresa } = require("infra/cnpj.js");

await buscarEmpresa("26.546.841/0001-92");
// {
//   cnpj: "26546841000192",
//   razaoSocial: "REI ASSISTENCIA LTDA",
//   nomeFantasia: "REI ASSISTENCIA",          // null se não tiver
//   cnaePrincipalCodigo: "4752100",           // null se não informado
//   cnaePrincipalDescricao: "...",
//   cnaesSecundarios: [{ codigo: "4757100", descricao: "..." }],
//   ufSigla: "SP",
//   municipioNome: "SAO PAULO",
//   codigoIbge: "3550308",
//   situacaoCadastralId: 2,
//   situacaoCadastralNome: "ATIVA",
//   porteId: 3,
//   porteNome: "EMPRESA DE PEQUENO PORTE",
//   podeLicitar: true,
// }
```

O formato vem de `converter(dados)`, que segue os outros converters: objeto
plano e todo campo sempre presente (o que a fonte não mandar vira `null`).

**Empresa que não está ativa** (nula, suspensa, inapta ou baixada) volta
normalmente, com `podeLicitar: false`: ela não pode licitar. A decisão é
pelo código da situação, não pelo texto.

`validarCnpj(cnpj)` aceita o CNPJ com ou sem pontuação, inclusive o
alfanumérico, confere os dígitos verificadores e devolve os 14 caracteres em
maiúsculas. `buscarEmpresa` valida antes de consultar: CNPJ inválido não
chega na fonte. Os erros:

| Erro                    | Quando                                                                                                           |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `ErroCnpjInvalido`      | Formato errado, todos os caracteres iguais ou dígito verificador errado. A mensagem diz o motivo                 |
| `ErroCnpjNaoEncontrado` | O CNPJ não existe na Receita                                                                                     |
| `ErroLimiteDeUso`       | As fontes recusaram por excesso de consultas. `segundosParaTentarDeNovo` diz quanto esperar, se a fonte informar |
| `Error` com `status`    | As duas fontes fora do ar                                                                                        |

Situação cadastral: `1` nula, `2` ativa, `3` suspensa, `4` inapta, `8`
baixada. Porte: `1` micro empresa, `3` pequeno porte, `5` demais.

### Ramos da empresa

`ramo.classificarEmpresa(empresa)`, em `models/ramo.js`, diz em que ramos a
empresa atua pelo CNAE principal e pelos secundários:

```js
ramo.classificarEmpresa(await buscarEmpresa("26546841000192"));
// {
//   ramos: ["ti", "alimentacao"],          // ordem de config/ramos.json
//   cnaesSemRamo: ["4757100", "9521500"],  // CNAEs que não estão no mapa
//   perguntarOQueVende: false,
// }
```

O mapa fica em `config/cnaes.json`. Cada linha é um prefixo do CNAE (2 a 7
dígitos: divisão, grupo, classe ou subclasse) com os ramos dele:

```json
{
  "cnae": "4773",
  "descricao": "Comércio varejista de artigos médicos e ortopédicos",
  "ramos": ["saude"]
}
```

Quando mais de uma linha casa, vale o prefixo mais longo. Assim uma subclasse
pode fugir da regra da classe: `4771` (farmácia) é saúde, mas `4771704`
(medicamentos veterinários) tem `"ramos": []`.

CNAE fora do mapa não dá erro: só não conta. Se nenhum CNAE da empresa der
ramo, ela fica com `ramos: []` e `perguntarOQueVende: true`, e a Shoyu precisa
perguntar ao usuário o que ele vende. `cnaesSemRamo` mostra o que vale a pena
acrescentar ao mapa.

## Empresas e contatos

Duas tabelas guardam quem usa a Shoyu:

- `empresas`: o CNPJ (único, sem pontuação), os dados públicos que saem do
  `converter` de `infra/cnpj.js`, a data da consulta (`dados_publicos_em`) e
  o que a empresa quer receber: `ramos`, `ufs_de_interesse` e
  `palavras_chave` próprias.
- `contatos`: o telefone (único, no formato `+5511999998888`), a empresa, a
  data do consentimento, o status (`ativo` ou `saiu`, com `saiu_em`) e o
  passo em que a conversa está (`estado_conversa`). Um contato pode existir
  sem empresa enquanto não disse o CNPJ; uma empresa pode ter vários
  contatos.

**LGPD: só o necessário.** O telefone é o único dado pessoal guardado: nada
de nome do contato, foto ou mensagens. A resposta inteira da Receita também
não é guardada, porque traz os sócios. O contato só é criado depois do
consentimento, e quem sai continua na tabela com `status = 'saiu'`, para a
Shoyu não mandar mais nada. Os testes da migration conferem a lista exata de
colunas das duas tabelas: coluna nova precisa passar por eles.

### Editais para uma empresa

`filtro.buscarParaEmpresa(empresa, { contatoId, pagina, porPagina })`, em
`models/filtro.js`, lista os editais abertos que interessam a uma empresa
(uma linha da tabela `empresas`), com os mesmos filtros e o mesmo formato da
consulta de editais:

- **Interesse:** o edital tem algum dos `ramos` da empresa **ou** alguma das
  `palavras_chave` dela. Cada palavra-chave funciona como o filtro `palavra`:
  todas as palavras dela precisam aparecer.
- **UF:** uma das `ufs_de_interesse`. Sem nenhuma, vale o Brasil todo.
- **Ordem:** prazo mais próximo primeiro; sem prazo por último.
- **Já recebido:** com `contatoId`, fica de fora o que esse contato já
  recebeu. Depois de mandar, registre com `envio.registrar(contatoId,
editalIds)` (`models/envio.js`); registrar de novo não duplica.

Empresa sem ramo e sem palavra-chave não recebe nada, em vez de receber
todos os editais.

A tabela `envios` guarda só qual edital foi para qual contato e quando, não
a mensagem. Apagar o contato apaga os envios dele.

## Saúde

`GET /api/v1/status` (sem segredo) mostra se está tudo de pé:

```json
{
  "atualizadoEm": "2026-11-16T21:12:23.109Z",
  "dependencias": {
    "banco": { "versao": "17.6", "conexoesMaximas": 100, "conexoesAbertas": 1 }
  },
  "editais": { "abertos": 34120 },
  "ultimaColeta": {
    "iniciadaEm": "2026-11-16T09:00:04.512Z",
    "finalizadaEm": "2026-11-16T10:21:40.170Z",
    "situacao": "finalizada",
    "duracaoMs": 4861033,
    "totalPaginas": 692,
    "paginasColetadas": 692,
    "novos": 412,
    "atualizados": 96,
    "inalterados": 34092,
    "erros": 0
  }
}
```

- `editais.abertos`: editais salvos cujo prazo de proposta ainda não venceu
  (edital sem prazo conta como aberto).
- `ultimaColeta`: a coleta mais recente, ou `null` se nenhuma rodou.
  `situacao` é `em_andamento` (ainda há lotes por vir, ou a coleta foi cortada
  no meio), `finalizada` ou `interrompida` (desistiu por muitas páginas
  seguidas com erro). `erros` soma páginas que não vieram do PNCP e editais
  que não foram salvos; o detalhe fica na coluna `detalhes_dos_erros` da
  tabela `coletas`.

## Comandos

| Comando                             | O que faz                          |
| ----------------------------------- | ---------------------------------- |
| `npm run dev`                       | Sobe o servidor de desenvolvimento |
| `npm test`                          | Roda todos os testes               |
| `npm run services:up` / `:stop`     | Sobe / para o Postgres local       |
| `npm run migrations:up`             | Aplica as migrations pendentes     |
| `npm run migrations:create -- nome` | Cria um arquivo de migration       |
| `npm run lint:check` / `lint:fix`   | Confere / corrige a formatação     |
| `npm run ramos:reclassificar`       | Refaz os ramos dos editais salvos  |
