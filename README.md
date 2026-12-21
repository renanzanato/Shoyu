# Shoyu

Coleta os editais com propostas abertas no [PNCP](https://pncp.gov.br) (Portal
Nacional de Contratações Públicas) e guarda em um banco Postgres.

## Rodando no seu computador

Precisa de Node (versão do `.nvmrc`), Docker e, para ler edital escaneado,
o OCR em português (Ubuntu/Debian; também na máquina de produção):

```bash
# Debian/Ubuntu
sudo apt install ocrmypdf tesseract-ocr-por
# macOS (Homebrew)
brew install ocrmypdf tesseract tesseract-lang
```

Sem ele o Shoyu funciona, mas trata o PDF escaneado como ilegível.

```bash
npm install
cp .env.development.example .env.development   # troque a senha e o CRON_SECRET
npm run services:up                            # sobe o Postgres
npm run migrations:up                          # cria as tabelas
npm run dev                                    # sobe o servidor em localhost:3000
npm run coleta:agendar                         # mantém a coleta rodando, se o workflow não estiver
```

Se `npm run dev` acusar que já há outro servidor na porta 3000, abra
http://localhost:3000 (já está no ar) ou rode `npm run dev:restart` (para
o antigo e sobe de novo). Só parar: `npm run dev:stop`.

A busca só mostra editais conferidos no PNCP nas últimas 3 horas (ver
"Garantia de que o edital está aberto"). Sem a coleta rodando de hora em
hora, pelo workflow do GitHub ("Coleta pelo GitHub Actions") ou pelo
`coleta:agendar`, ela esvazia.

## Testes

```bash
npm run dev:teste   # em outro terminal: servidor de teste na porta 3001 e banco shoyu_teste
npm test
npm run test:e2e
```

Os testes de integração e ponta a ponta são isolados do ambiente de
desenvolvimento:

- **Banco dedicado (`shoyu_teste`)**: criado e migrado automaticamente a
  partir do Postgres local (`services:up`), sem tocar no catálogo de
  desenvolvimento (`shoyu`). Comandos de teste têm trava explícita contra
  alterar o banco de desenvolvimento.
- **Servidor dedicado (`http://localhost:3001`)**: `npm run dev:teste` sobe o
  Next.js na porta `3001` com diretório de build próprio (`.next-teste-3001`),
  rodando em paralelo com o `npm run dev` da porta `3000`, sem chaves pagas
  (`TRANSPARENCIA_API_KEY`, `INFOSIMPLES_TOKEN`, Google e WhatsApp zeradas e
  IA falsa para `lerSozinho`). Para parar: `npm run dev:teste:stop`.
- **Execuções paralelas isoladas**: sobrescreva com `POSTGRES_DB_TESTE`,
  `PORTA_DE_TESTE` e `URL_DE_TESTE` (ou `PLAYWRIGHT_BASE_URL`).

Nenhum teste chama o PNCP de verdade: ele é simulado.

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

### Coleta pelo GitHub Actions

O workflow `.github/workflows/coleta.yaml` roda a coleta a cada hora cheia:
incremental, e completa aos domingos às 06:00 de Brasília (o mesmo
`agendar-coletas.js`, com `--uma-vez`). Também dá para disparar à mão na aba
**Actions**, escolhendo o modo.

Ele roda na nuvem do GitHub e grava direto no banco de produção, sem passar
pelo aplicativo publicado: `infra/scripts/coleta-no-processo.js` carrega o
handler do cron (`pages/api/v1/cron`) no próprio processo e entrega ao
agendador um `fetch` que chama esse handler. Assim a coleta não esbarra no
limite de 300 segundos por chamada da Vercel. O repositório é público, e
nele os minutos do GitHub Actions não têm limite.

Para ele funcionar, em **Settings > Secrets and variables > Actions**:

1. **Secrets**: `POSTGRES_HOST`, `POSTGRES_USER`, `POSTGRES_PASSWORD` e
   `POSTGRES_DB`, os do banco de produção.
2. **Variables**: `SHOYU_URL`, o endereço do aplicativo publicado (os links
   dos avisos).

Para rodar a mesma coisa na sua máquina contra outro banco, com as
variáveis `POSTGRES_*` dele: `node infra/scripts/coleta-no-processo.js
rodada` (ou `modo <modo>`, ou `qualidade`).

O banco de desenvolvimento não recebe esta coleta: para ele, rode o
`npm run coleta:agendar` com o servidor local no ar.

### Migrations em produção

O `npm run migrations:up` lê o `.env.development` e mexe só no banco local.
O CI (Qualidade) migra o `shoyu_teste`. Nenhum dos dois alcança a produção.

Quem publica é a main, nos dois lugares ao mesmo tempo:

1. O workflow `.github/workflows/migrar.yaml` roda a cada push na main, com
   os secrets `POSTGRES_HOST`, `POSTGRES_USER`, `POSTGRES_PASSWORD` e
   `POSTGRES_DB` (os mesmos da coleta; ela segura a conexão por horas, então
   o host não é o pooler). Se existir o secret `DATABASE_URL_UNPOOLED`, ele
   tem prioridade. `POSTGRES_PORT` é opcional (padrão 5432).
2. O build da Vercel (`vercel.json`) chama `npm run migrations:producao`
   antes do `next build`. Se a migration falha, o deploy falha e a versão
   anterior continua no ar. Preview não migra. Deploy de produção fora da
   `main` não migra, e o build para.

Os dois usam `infra/scripts/migrar.js`. Ele não apaga linha de
`pgmigrations`. Recusa migration pendente mais velha que a última já
aplicada. As exceções são `1796500000000_cria-as-assinaturas` e
`1796600000000_limita-a-previa-da-home`: já estavam em produção (vindas de
branches que não são a main) e só criam tabela. Em 07/12/2026 as migrations
da main que faltavam entraram à mão com `--no-check-order`, então a ordem
de `run_on` não bate com o nome do arquivo e o `up` puro do node-pg-migrate
recusa o banco. O script não usa esse check.

Para o domínio de produção só trocar depois que a migration passar: no
projeto `shoyu-app`, em **Deployment Checks**, adicione o check do GitHub
**Migrar produção / migrar**. Sem isso, a Vercel pode aliasar o deploy
enquanto o workflow ainda roda; o build, se enxergar o banco, já migrou
antes.

No banco local que já passou de `179670` sem as duas de cima, o
`npm run migrations:up` aplica as duas (só `CREATE TABLE`).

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

### Garantia de que o edital está aberto

O Shoyu ajuda empresas B2G a montar **pipeline**: CNPJ → editais com
**encaixe** (probabilidade) que ainda **aceitam proposta nova**
(**elegibilidade**), com prazo para agir, documentos e como participar.
A confiança vem de **fontes públicas rastreáveis** (API do PNCP primeiro;
plataforma de origem quando há leitura estável).

**Pilha de sinais** (do mais barato ao mais específico):

1. Coleta recente (`conferencias`, últimas 3 horas — `HORAS_DE_GARANTIA`).
2. Situação e prazos do PNCP (revogada, suspensa, prazo vencido).
3. Itens (`temResultado`, cancelados, em andamento).
4. Avisos e arquivos no PNCP (regras extras no pregão Compras.gov).
5. Contratos e atas ligados à compra (`atos_da_compra`).
6. Fase lida na plataforma de origem (PCP, BLL, BNC hoje; demais em ondas).

`/api/v1/cron?modo=revalidacao&limite=50` consulta no PNCP editais que
ainda parecem abertos no banco mas **sumiram da listagem** de propostas
abertas ou **não foram conferidos** nas últimas horas, nesta ordem. O
agendador roda isso depois da coleta (`infra/scripts/agendar-coletas.js`).
Cada execução fica na tabela `revalidacoes`, com quantos editais **mudaram
de situação** (outra situação no PNCP, ou o prazo passou de aberto para
encerrado, ou o contrário) e o que mudou em cada um; a última aparece em
`/api/v1/status` → `ultimaRevalidacao`.

**Reconciliação da coleta** (issue #4):

- **Versão mais velha não sobrescreve a mais nova.** `edital.salvar` só
  atualiza quando a `dataAtualizacaoGlobal` do PNCP é mais nova que a do
  banco. A mais velha (página repetida, listagem atrasada, lote fora de
  ordem) conta como `obsoletos` na coleta.
- **Sumiço só em coleta íntegra.** No fim de uma completa sem erro e sem
  interrupção (somando todos os lotes), o edital aberto que não veio na
  listagem ganha `conferencias.sumiu_da_listagem_em` e entra primeiro na
  revalidação; a coleta registra `sumidos`. Com página com erro ou
  interrompida, `sumidos` fica null e nada é marcado: a ausência pode ser só
  a página que falhou. A incremental não renova em bloco a conferência de
  quem sumiu; o edital volta ao normal quando o PNCP o manda de novo.
- **Retomar lotes.** Cada lote devolve `coleta_id` e `proxima_pagina` (e
  `proxima_modalidade` na incremental); o seguinte passa esses valores e
  soma ao mesmo registro. Repetir um lote é seguro: o edital é único pelo
  `numeroControlePNCP` e o repetido conta como inalterado. Coleta com erro
  não vira ponto de partida da incremental seguinte.
- **Completa pela metade.** A completa chamada sem `proximo` continua a
  última completa que ficou sem terminar (a rodada foi cortada no limite de
  tempo), se ela começou há menos de 2 dias; senão, começa outra. A página
  seguinte é a soma das páginas coletadas e das páginas com erro. Com o PNCP
  lento, a completa leva várias rodadas e, recomeçando da página 1, nunca
  terminaria.
- **Atraso de atualização.** A coleta registra `atraso_total_s` e
  `atraso_maximo_s`: o tempo entre o PNCP atualizar o edital e a coleta
  trazer a mudança (só dos atualizados). O status mostra `atrasoMedioS` e
  `atrasoMaximoS`.

O Shoyu só apresenta como aberto o que conferiu. Uma busca ou uma
oportunidade nunca mostra:

- **edital sem conferência recente**: a tabela `conferencias` guarda quando
  cada edital foi conferido no PNCP pela última vez. A busca só mostra o que
  foi conferido nas últimas 3 horas (`HORAS_DE_GARANTIA` em
  `models/filtro.js`). A coleta confere o edital que o PNCP manda, mesmo sem
  mudança. Uma incremental que termina sem nenhum erro também renova a
  conferência dos editais que a janela dela cobre: se o PNCP tivesse mudado
  algum, ele viria nela. Se a coleta parar ou falhar, os editais saem da
  busca em vez de aparecer com dado velho.
- **edital que o PNCP diz que não recebe proposta nova**: revogado, anulado,
  suspenso, com item que já tem resultado (a disputa já aconteceu; no
  credenciamento, não) ou sem nenhum item em andamento, mesmo com o prazo no
  futuro.
- **edital que o Shoyu não consegue garantir que está aberto**: prazo de 9
  meses ou mais numa modalidade com disputa (a data está errada no PNCP),
  sem prazo numa modalidade com disputa e, no pregão do Compras.gov.br,
  aviso de revogação, pré-análise ou aviso novo depois da última
  atualização do prazo.
- **edital que a plataforma de origem confirma que não aceita proposta
  nova**: a cada hora, depois da coleta, o Shoyu abre a página pública do
  edital nas plataformas que entregam a fase sem captcha (BLL e BNC com o
  mapa completo e a conferência do processo; Portal de Compras Públicas;
  `models/fase-na-origem.js`). Ele guarda a tentativa e a confirmação na
  tabela `conferencias_na_origem`. Os estados são "aceitando", "não
  aceitando" e "não confirmado". "Não aceitando" (disputa, habilitação,
  homologado, suspenso...) tira o edital mesmo com o prazo do PNCP no
  futuro. "Aceitando" confirma que está aberto, com o prazo da plataforma.
  A confirmação vale 3 horas (aceitando, suspensa) ou 7 dias (encerrada) e
  deixa de valer se o PNCP republicar o edital
  (`models/confirmacao-na-origem.js`). Timeout, link fora do ar, limite de
  consulta e fase desconhecida nunca viram confirmação, nem apagam a que
  ainda vale. Só não desfaz o que o próprio PNCP já diz que fechou.
  Decisão e mapa em `docs/fase-na-origem.md`.

O Shoyu nunca manda a pessoa "confirmar no portal": o que ele não garante
sai do feed. As regras estão em `models/elegibilidade.js` e, iguais, em SQL
em `models/filtro.js` (para sair também do total e da paginação). Cada
edital da busca traz a `elegibilidade`, a mesma das oportunidades.

Onde a fase na origem não é legível automaticamente (Compras.gov.br, cuja
API oficial espelha o PNCP e cuja página exige hCaptcha; Cloudflare em
alguns portais), valem os sinais do PNCP. A decisão mostra "fase na
plataforma de origem não confirmada", com o motivo. Ver
`docs/fase-na-origem.md`.

`/api/v1/cron?modo=origem&limite=750` confere até 250 páginas por portal,
com até 4 leituras simultâneas por portal e 12 no total, e devolve
`{ modo, conferidos, estados, motivos, adiados, restantes }`. `adiados` são
as páginas não iniciadas depois que o freio abre numa plataforma. O
`agendar-coletas.js` repete até não restar nenhum. Dimensionamento, freio e
acompanhamento em produção: `docs/fase-na-origem.md`.

A amostra que mediu o problema está em `docs/qualidade-do-feed/`.

### Agendador local

Para quando o workflow do GitHub não estiver funcionando. Use um ou outro,
nunca os dois juntos.

`npm run coleta:agendar` roda uma incremental já ao começar e depois a cada
hora cheia; aos domingos às 06:00 (Brasília), a completa. Depois de cada
coleta, confere a fase nas plataformas de origem. Se não houver
coleta anterior terminada sem erro, ou se ela começou há mais de 2 dias, a
incremental vira completa. Uma coleta
que falha não derruba o agendador: a hora seguinte tenta de novo. Ele chama
o servidor local (`CRON_URL`, padrão `http://localhost:3000/api/v1/cron`)
com o `CRON_SECRET` do `.env.development`.

A janela da incremental começa no dia da última coleta que terminou sem
interrupção e sem erro: depois de uma coleta com erro, a seguinte cobre o
mesmo período de novo. Se essa coleta começou há mais de 2 dias, a cron da
incremental responde 409 e o agendador faz a completa: com a janela de uma
semana, a incremental passa de mil páginas, não termina numa rodada e nunca
vira o novo ponto de partida.

## Consulta de editais

`GET /api/v1/editais` lista os editais abertos e conferidos no PNCP nas
últimas 3 horas, do prazo mais próximo para o mais distante. O que não está
aberto, ou que o Shoyu não consegue garantir que está, fica de fora (ver
"Garantia de que o edital está aberto"). Não exige segredo.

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
Atenção: ali `exigencias` vem como está guardada (`{ situacao, versao,
exigencias: [...] }`); em `/oportunidades` é só a lista, já filtrada por
`paraLista` (`models/exigencias-lidas.js`).

## Consulta de CNPJ

`buscarEmpresa(cnpj)`, em `infra/cnpj.js`, busca uma empresa na Receita
Federal pela [Minha Receita](https://minhareceita.org) e, se ela estiver fora
do ar ou recusar por limite, pela [BrasilAPI](https://brasilapi.com.br), e
devolve a resposta da fonte como veio. O porquê dessa escolha está em
`docs/fonte-de-cnpj.md`. O arquivo não tem regra de negócio: validar o CNPJ,
converter e decidir se a empresa está ativa fica em `models/empresa.js`.

`empresa.consultar(cnpj)` faz o caminho inteiro: valida, busca e converte.

```js
const empresa = require("models/empresa.js");

await empresa.consultar("26.546.841/0001-92");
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
normalmente, com `podeLicitar: false`: ela não pode licitar.
`empresa.estaAtiva(convertida)` decide pelo código da situação, não pelo
texto.

**LGPD:** o `converter` não leva o quadro de sócios (nomes e CPFs de pessoas
físicas), que a Shoyu não usa.

`empresa.validarCnpj(cnpj)` aceita o CNPJ com ou sem pontuação, inclusive o
alfanumérico, confere os dígitos verificadores e devolve os 14 caracteres em
maiúsculas. `consultar` valida antes de buscar: CNPJ inválido não chega na
fonte. Os erros:

| Erro                    | Quando                                                                                                           |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `ErroCnpjInvalido`      | Formato errado, todos os caracteres iguais ou dígito verificador errado. A mensagem diz o motivo                 |
| `ErroCnpjNaoEncontrado` | O CNPJ não existe na Receita                                                                                     |
| `ErroLimiteDeUso`       | As fontes recusaram por excesso de consultas. `segundosParaTentarDeNovo` diz quanto esperar, se a fonte informar |
| `ErroFonteIndisponivel` | As duas fontes fora do ar. `status` é o da última resposta, ou `null` se nenhuma respondeu                       |

`empresa.salvar(convertida)` grava na tabela `empresas` sem duplicar pelo
CNPJ. Empresa nova ganha os ramos dos CNAEs; empresa já cadastrada tem os
dados públicos atualizados, sem mexer no que ela escolheu (ramos, UFs e
palavras-chave). Devolve `{ empresa, criada }`.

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

**LGPD: só o necessário.** Nestas duas tabelas, o telefone é o único dado
pessoal guardado: nada de nome do contato, foto ou mensagens. O nome e o
CPF do representante legal e os dados bancários, que o Usuário entrega no
painel para a Proposta, ficam à parte (ver "Configurações da Empresa"). A resposta inteira da Receita também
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
  recebeu (tabela `envios`).

Empresa sem ramo e sem palavra-chave não recebe nada, em vez de receber
todos os editais.

A tabela `envios` guarda só qual edital foi para qual contato e quando, não
a mensagem. Apagar o contato apaga os envios dele.

### Oportunidades

`oportunidade.listar(empresa, { filtros, pagina, porPagina })`, em
`models/oportunidade.js`, pega os editais que interessam à empresa (as
condições do `buscarParaEmpresa`), dá uma nota a cada um e devolve do mais
ao menos aderente; no empate, o prazo mais próximo.

- **UF padrão:** sem `ufs_de_interesse`, vale a UF da empresa (e não o Brasil
  todo). O filtro `uf` troca as duas.
- **Motivos:** cada edital traz `motivos`, em linguagem simples, sem
  repetir:

  | `tipo`          | Exemplo de `descricao`                            |
  | --------------- | ------------------------------------------------- |
  | `ramo`          | Seu ramo (saúde) combina com o objeto do edital   |
  | `palavra_chave` | O objeto menciona ‘luva’                          |
  | `item`          | O item 3 pede ‘luva de procedimento’              |
  | `localizacao`   | Edital no seu estado (SP), ou na sua cidade (...) |

  A localização sozinha não é motivo: edital sem ramo nem palavra-chave da
  empresa não aparece.

- **Sem interesse:** empresa sem ramo e sem palavra-chave recebe a lista
  vazia e `motivoDaListaVazia`, que diz o que falta.
- **Limite:** a nota é calculada para até 3.000 editais por empresa (os de
  prazo mais próximo); passado isso, os mais distantes ficam de fora.

### Nota de encaixe

`encaixe.calcularEncaixe(empresa, edital)`, em `models/encaixe.js`, é uma
função pura (sem banco nem HTTP) que devolve `{ nota, detalhamento }`, com
a nota inteira de 0 a 100 e os pontos de cada critério somando exatamente a
nota:

| Critério                                                     | Pontos |
| ------------------------------------------------------------ | ------ |
| Algum ramo da empresa é ramo do edital                       | até 40 |
| Palavras-chave da empresa no objeto ou nos itens (proporção) | até 30 |
| Mesmo município 20, mesma UF 15, outra UF 0                  | até 20 |
| 5 dias ou mais até o encerramento 10, menos de 5 dias 5      | até 10 |

Os pesos ficam em `config/encaixe.json`; mudar um peso muda a nota sem mexer
no código. O arquivo é conferido ao carregar: peso negativo ou soma acima de
100 dão erro. Se nem o ramo nem as palavras batem, a nota é 0 e o edital não
aparece. Edital sem prazo conta como prazo viável; edital encerrado não
recebe nota.

## API de empresas

`POST /api/v1/empresas` com `{ "cnpj": "12.345.678/0001-90" }` valida o
CNPJ, consulta a Receita, converte e salva.

| Resposta | Quando                                                                  |
| -------- | ----------------------------------------------------------------------- |
| 201      | Empresa nova                                                            |
| 200      | Já cadastrada: dados públicos atualizados, sem duplicar                 |
| 400      | CNPJ inválido (a fonte nem é chamada)                                   |
| 404      | CNPJ não existe na Receita                                              |
| 502      | Consulta de CNPJ fora do ar                                             |
| 503      | Limite de consultas estourado; `Retry-After` diz quanto esperar, se der |

A resposta traz `empresa` (a linha da tabela, com `ramos` como
`[{ id, nome }]`) e `aviso`: `null`, ou o texto dizendo que a empresa não
está ativa e não pode licitar. Ela é cadastrada mesmo assim.

`GET /api/v1/empresas/<cnpj>/oportunidades` lista os editais da empresa
cadastrada (ver Oportunidades). Aceita os filtros e a paginação de
`/api/v1/editais` (`?uf=SP&prazo_dias=15&pagina=2&por_pagina=50`, no máximo
50 por página). CNPJ inválido ou filtro inválido: 400. Empresa não
cadastrada: 404. A resposta traz `empresa`, `total`, `pagina`, `por_pagina`,
`total_paginas`, `filtros` (os da URL mais `ramos`, `ufs` e `palavras_chave`
da empresa), `motivo_da_lista_vazia` e `editais`, cada um com `nota`,
`detalhamento`, `motivos` e `resumo` (o da IA, ou `null`).

## Páginas

- `/`: a Home pública, no visual do Shoyu (`components/Landing.js`,
  `public/css/landing.css`). O campo aceita CNPJ numérico ou alfanumérico
  (`models/campos.js`) e consulta as rotas de verdade (`POST
/api/v1/empresas` e `GET /api/v1/empresas/<cnpj>/oportunidades?por_pagina=3`,
  em `models/previa-da-home.js`): nome e atividade da empresa, o aviso da
  situação cadastral quando houver, o total real de oportunidades abertas e
  uma prévia de até 3, cada uma com órgão, valor, prazo, nota de Encaixe e
  Elegibilidade com motivo e fonte (fora do escopo das regras, "Prazo aberto
  no PNCP"). CNPJ inválido, não encontrado ou consulta fora do ar ganham uma mensagem. Logo
  abaixo, o convite para criar a conta (`/cadastro`) ou entrar (`/entrar`);
  quem já entrou vê "Ir para o painel" (`/app`) no cabeçalho e no convite, e
  continua na Home. A prévia não chama a IA nem as certidões; a lista
  completa fica no `/app` (ADR 0001).
- `/editais/<id>`: o edital completo, com itens, documentos e o botão para o
  original. Prazo vencido mostra "Proposta encerrada"; edital inexistente
  cai na página 404. Tem também:
  - **Como participar** (`models/participacao.js`, sem IA): onde enviar a
    proposta (a plataforma, pelo link do sistema de origem, e o que ela pede
    para entrar), as datas, a modalidade e o modo de disputa em português
    simples, os itens exclusivos ou com cota para ME/EPP e o registro de
    preços. Leilão, inexigibilidade e manifestação de interesse ganham um
    aviso: não são chance de venda. Link do sistema de origem que não é
    endereço ("CONFORME EDITAL") cai no link do PNCP.
  - **O que o edital exige**: botão que lê o arquivo do edital com IA (ver
    "Exigências do edital com IA").
  - **Checklist da empresa** (com `?cnpj=`, pelo botão "Ver o que falta"
    dos cards): ver "Checklist da empresa".
  - **Montar proposta** (só para quem entrou, com o prazo aberto): leva a
    `/editais/<id>/proposta`.
  - **Sessão pública** (só para quem entrou, quando o Shoyu já leu algo):
    o chat do pregoeiro e as convocações e janelas de recurso, com o
    estado de cada uma (ver "Sessão pública").

- `/editais/<id>/proposta`: a proposta de preço e as declarações padrão da
  Lei 14.133 (a de ME/EPP só para ME e EPP), já com os dados da empresa de
  quem entrou, o órgão e os itens do PNCP. A pessoa digita os preços (o
  total soma na hora) e o que falta, e salva em PDF pela impressão do
  navegador, uma folha por documento. Endereço, representante legal e dados
  bancários já vêm da aba **Configurações** (ver "Configurações da
  Empresa"), e a pessoa ainda pode mudar na proposta; o que não foi
  guardado vem em branco. O que se digita fica no rascunho da Proposta, no
  servidor (ver "Rascunho da Proposta"), e só os itens com preço saem no
  PDF. O botão "Baixar documentos da
  empresa (ZIP)" chama `GET /api/v1/minha-empresa/kit`: os PDFs enviados na
  aba Documentos e, para as certidões sem PDF enviado, o comprovante da
  certidão automática enquanto a Infosimples guarda (7 dias), numerados na
  ordem da lista (`arquivosDoKit` em `models/empresa-do-usuario.js`). Sem
  sessão vai para `/entrar`; sem empresa, para `/app#inicio`.
- `/documentos/como-obter/<tipo>`: o passo a passo para tirar cada
  documento, aberto a todos (botão "Como obter" da aba Documentos).

- `/entrar` e `/cadastro`, no visual do Shoyu (`public/css/`,
  `public/assets/`), usam o login de verdade (Google e WhatsApp, sem senha;
  ver `docs/login.md`) e levam ao painel `/app`.
- `/app` é o painel de quem entrou (sem sessão, o servidor manda para
  `/entrar`). No **Início** (`#inicio`), quem ainda não tem empresa informa o
  CNPJ (numérico ou alfanumérico, `models/campos.js`) e confirma; quem já tem
  vê o resumo da empresa (situação cadastral e alertas), as certidões
  automáticas (o painel consulta sozinho, `POST
/api/v1/empresas/<cnpj>/certidoes`, quando a API de oportunidades devolve
  `consultar_certidoes`) e os contadores de Oportunidades, Funil e
  Documentos, com atalho para cada aba (`models/painel.js`,
  `resumoDoInicio`). A aba **Oportunidades** (`#oportunidades`; `#editais`
  ainda funciona) lista os editais da empresa; "Quero participar" e "Não me
  interessa" vão para o **Funil** (`GET /api/v1/minha-empresa/funil` e
  `PUT`/`DELETE /api/v1/minha-empresa/funil/<edital_id>`), com as etapas
  Analisando, Documentos, Proposta enviada, Disputa, Habilitação e Resultado.
  Cada cartão diz quem o moveu por último (a pessoa ou o Shoyu, com a fonte)
  e o resultado que o Shoyu achou no PNCP (ver "Resultado pelo PNCP e
  avisos"); a aba **Avisos** (`#avisos`, ou `#aviso-<id>` pelo link do
  e-mail) mostra os avisos do Shoyu, com a contagem de não lidos, o prazo
  em destaque e, na convocação e na janela de recurso, a ordem da pessoa
  (ver "Sessão pública"); a aba
  **Documentos** mostra os documentos da empresa (`GET
/api/v1/minha-empresa/documentos`) e guarda ou baixa o PDF de cada um
  (`PUT`/`GET /api/v1/minha-empresa/documentos/<tipo>`); a aba **Acesso**
  (`#acesso`) guarda e apaga a credencial do Compras.gov.br no cofre e
  mostra a Sessão na plataforma (ver "Credencial no cofre" e "Sessão na
  plataforma"); a aba **Configurações** (`#configuracoes`) guarda o
  endereço, o representante legal e os dados bancários da empresa (ver
  "Configurações da Empresa").

Os testes das páginas (`tests/integration/pages`) pedem o HTML ao servidor de
teste (`localhost:3001`), então o `npm run dev:teste` precisa estar no ar.

## Configurações da Empresa

O endereço, o representante legal (nome e CPF) e os dados bancários que se
repetem em toda Proposta (issue #53), na tabela `configuracoes_da_empresa`,
lidos e guardados por `models/configuracoes-da-empresa.js`:

- `GET /api/v1/minha-empresa/configuracoes`: `{ configuracoes: null }`
  antes de guardar, ou `{ endereco: { logradouro, numero, complemento,
bairro, cep }, representante: { nome, cpf }, banco: { banco, agencia,
conta } }`.
- `PUT /api/v1/minha-empresa/configuracoes`, no mesmo formato: guarda tudo
  de uma vez, e o que não vem fica em branco. Cidade e UF não entram: vêm
  da Receita.

Tudo é opcional, mas o que vem preenchido é conferido, e a recusa (400) diz
o motivo: CEP com 8 números, CPF com os dígitos verificadores certos,
banco com o código de 3 números, agência e conta só com números (o dígito
depois do traço), e banco, agência e conta juntos. CEP e CPF ficam só com
os números. Sem sessão, 401; sem empresa escolhida, 409.

**De quem é:** do Usuário para a empresa que ele acompanha (`usuario_id` +
`empresa_id`). Outro Usuário que escolha o mesmo CNPJ não vê nem muda. Os
dados saem quando ele troca de empresa ou deixa de acompanhar, como a
credencial: o painel só alcança a empresa atual, e de outra forma ficariam
guardados sem como apagar.

**LGPD:** são dados pessoais do representante (nome e CPF) e da conta da
empresa, entregues por quem usa o painel para preencher a Proposta. Só
servem para isso: não vão para o e-mail, para os avisos nem para a IA.
Para apagar, a pessoa guarda os campos em branco, troca de empresa ou deixa
de acompanhar; apagar o Usuário também apaga.

## Rascunho da Proposta

O que a pessoa preenche na página de proposta (issue #57), um rascunho por
Usuário e edital, na tabela `rascunhos_da_proposta`, lido e guardado por
`models/rascunho-da-proposta.js`. A página abre com ele; sem rascunho,
começa com as Configurações da Empresa. Guarda sozinha, um pouco depois de
cada mudança, e mostra "Rascunho guardado" ou o motivo da recusa.

- `GET /api/v1/minha-empresa/propostas/<edital_id>`: `{ rascunho: null }`
  antes de guardar, ou `{ rascunho: { itens: [{ numero_item, preco, marca,
piso }], dados: { endereco, email, telefone, representante, cpf, banco },
aprovacao } }` (ver "Aprovação da Proposta").
- `PUT /api/v1/minha-empresa/propostas/<edital_id>`, no mesmo formato:
  guarda tudo de uma vez. O preço e o Piso vêm como número ou como a pessoa
  digitou (`"R$ 1.234,50"`); item sem preço, marca nem Piso sai.

As validações ficam no servidor, para quem mais montar a Proposta
reaproveitar, e a recusa (400) diz o motivo: o item existe no edital, o
preço e o Piso são maiores que zero, o Piso não passa do preço, item
exclusivo ou com cota de ME/EPP só para ME e
EPP, e o prazo de propostas do edital não venceu. Sem sessão, 401; sem
empresa escolhida, 409; guardar para edital que não existe, 404.

**Piso** (issue #89): o menor preço que a empresa aceita por item, na
coluna "Piso" da página, que não sai no PDF (`so-na-tela`). Antes do
"aprovo", a página lista os itens com preço e sem Piso como "Sem lance
automático".

**De quem é:** como as Configurações da Empresa, do Usuário para a empresa
que ele acompanha: outro Usuário não vê nem muda, e o rascunho sai quando
ele troca de empresa ou deixa de acompanhar. Leva o CPF do representante e
a conta, com o mesmo cuidado de LGPD das Configurações.

## Aprovação da Proposta

O "aprovo" da empresa a uma versão da Proposta (issue #88), na página de
proposta, botão "Aprovo esta proposta". A versão são os itens com preço,
marca e Piso, os dados da empresa (com a razão social e o CNPJ), as declarações
(`models/declaracoes.js`) e a versão do edital no PNCP
(`data_atualizacao_global`). Fica guardada nas colunas `aprovacao` e
`aprovado_em` do rascunho.

- `POST /api/v1/minha-empresa/propostas/<edital_id>`, no formato do `PUT`
  e mais `versao_do_edital` (a `data_atualizacao_global` com que a página
  abriu): guarda o rascunho e aprova essa versão, de uma vez. Recusa (400)
  com as validações do rascunho, sem nenhum item com preço e quando o
  edital mudou no PNCP depois de a página abrir.
- Toda resposta do rascunho traz `aprovacao`: `null` sem "aprovo", ou
  `{ aprovada, aprovado_em, mudancas }`. Mudar um preço, uma marca, um dado,
  a razão social ou as declarações, ou o edital mudar no PNCP (retificação
  ou outra atualização), deixa `aprovada: false` e lista o que mudou ("o
  preço do item 1", "o edital, que mudou no PNCP"); a página mostra e pede
  um novo "aprovo". Desfazer a mudança volta a valer.

Cada Usuário aprova o próprio rascunho: a Aprovação sai com ele.

## Envio da Proposta

Para quem guardou a credencial, o "aprovo" dispara o envio (issue #90, ADR
0003, `models/envio-da-proposta.js`). Logo depois do `POST` do "aprovo",
o Shoyu cadastra a versão aprovada no Compras.gov.br, na tela Cadastrar
propostas da compra (`COMPRAS_GOV_CADASTRO_DE_PROPOSTAS`, com o `compra=`
do link do edital). Ele aceita o Termo e as declarações que vieram na versão
aprovada, preenche o valor unitário e a marca de cada item cotado, anexa os
documentos em dia do kit e salva uma vez só (`infra/compras-gov.js`). O
Piso de cada item vira o valor final mínimo do lance automático oficial
(IN SEGES/ME 73/2022, art. 19, II; issue #92); item sem Piso fica com o
campo em branco, sem lance automático. Depois de salvar, o Shoyu confere o
que ficou e grava o cadastro do lance automático no histórico, com a tela
(`cadastrou_o_lance_automatico`). Cada
passo vai para o histórico com a tela, e o comprovante da plataforma vai na
última ação (`enviou_a_proposta`). O edital vai para _Proposta enviada_ no
Funil, com quem moveu = Shoyu. Sem credencial, nada muda: é o envio guiado
da página de proposta.

- Só envia com a Aprovação da versão atual, e uma vez por versão: o mesmo
  "aprovo" de novo não reenvia.
- **Nova Aprovação** (issue #91): até a abertura da sessão (o fim do prazo
  de propostas no PNCP), a versão nova substitui a enviada na plataforma.
  Os itens que saíram da versão ficam em branco, e o histórico guarda as
  duas (`enviou_a_proposta` e `substituiu_a_proposta`). Com o prazo vencido,
  o "aprovo" já é recusado (400). Depois da abertura (o Funil viu a sessão
  em disputa ou habilitação, ou a plataforma não aceita mais mudança),
  nada sai: vale a enviada, e a pessoa recebe um Aviso
  (`proposta_nao_enviada`). A resposta marca `desatualizada: true` e a
  página diz que a plataforma ficou com a versão anterior.
- **Sem envio pela metade**: tudo é preenchido e conferido antes do clique
  em salvar. Se o Shoyu parar antes do clique, nada sai e a pessoa pode
  aprovar de novo. Se parar depois (a plataforma não confirmou, ou guardou
  algo diferente do aprovado), o envio fica como `falhou` e o Shoyu não
  repete. Nos dois casos a Sessão na plataforma para e chama a pessoa com
  um Aviso.
- A resposta do rascunho traz `envio`: `null` (nada enviado pelo Shoyu), ou
  `{ estado, mensagem, desatualizada, enviado_em, comprovante }`, com o estado `enviada`,
  `falhou` ou `enviando`. Logo depois do "aprovo", pode vir também
  `nao_enviada`, com o motivo: sessão não pronta, plataforma ocupada,
  edital fora do Compras.gov.br, sessão já aberta ou parada antes do
  clique.

## Disputa

Na fase de lances (issue #93), a leitura da sessão pública lê também, em
cada item, o melhor lance, o lance da empresa, a posição dela e o valor
final mínimo do lance automático (`models/disputa.js`, tabela
`lances_na_disputa`). A página de proposta mostra uma seção Disputa com isso,
e a pessoa pode mudar o Piso de um item ali. O Shoyu troca na hora o valor
final mínimo na plataforma, confere na tela e grava no histórico com a
tela (`mudou_o_piso`). A versão aprovada e a enviada passam a ter o Piso
novo, sem outro "aprovo". O Shoyu nunca dá lance próprio: quem dá os lances
é a plataforma, até o Piso.

- `GET /api/v1/minha-empresa/disputa/<edital_id>`: `{ disputa: null }`
  antes de o Shoyu ler lances, ou `{ disputa: { itens: [{ numero_item,
melhor_lance, meu_lance, posicao, piso, lido_em }] } }`.
- `PUT /api/v1/minha-empresa/disputa/<edital_id>` com `{ numero_item, piso }`:
  muda o Piso do item na plataforma e devolve a disputa. 400 com o motivo
  quando o item não está na disputa, quando o Shoyu não enviou a Proposta,
  quando o Piso não é maior que zero ou quando é maior que o lance atual
  da empresa (pela última leitura e, de novo, pela tela antes de mexer).
  409 quando a plataforma não deixou (sessão não pronta, ocupada, parou).

A tabela de lances e o campo do valor final mínimo na sala de disputa são
supostos até a sala ser mapeada (issue #114).

As telas depois do Termo de Aceitação ainda não foram mapeadas (issue #114):
o simulado dos testes e os seletores supõem os campos de valor, marca e
valor final mínimo no item aberto, os anexos e um botão "Salvar propostas" para tudo.

## Resultado pelo PNCP e avisos

Grátis e sem credencial (ADR 0003): o Shoyu descobre sozinho se a empresa
ganhou ou perdeu os editais que ela segue no Funil.

- **Quais editais**: só os que estão no Funil de alguma empresa fora de
  Analisando e Descartados. Edital fora do Funil não gera chamada nova ao
  PNCP. `/api/v1/cron?modo=resultados&limite=20` pede ao PNCP os itens da
  compra e, dos que têm resultado, quem ganhou (`/itens/{n}/resultados`),
  pelo mesmo cliente do PNCP da coleta (ritmo, repetição e 429). Guarda em
  `resultados_dos_itens`; a página `/editais/<id>` mostra o fornecedor e os
  valores de cada item, com o link do PNCP, e o resultado cancelado como
  cancelado. Cada edital é consultado uma vez por rodada, até o resultado
  ficar completo (`models/resultado-no-pncp.js`).
- **Completo**: todo item tem um resultado informado ou acabou cancelado,
  deserto ou fracassado, e algum item tem vencedor. Resultado parcial não
  move nada. "Ganhou" se o fornecedor de algum item é o CNPJ da empresa,
  ou se há um contrato publicado no PNCP com o CNPJ dela (`atos_da_compra`,
  com o link do contrato); senão, "perdeu". Com o resultado parcial, o edital não se move, nem com o contrato. As atas não trazem o
  fornecedor, então não decidem.
- **No Funil**: o edital vai para Resultado, marcado como ganhou ou perdeu,
  com quem moveu = o Shoyu e a fonte. Se a pessoa já tinha posto em
  Resultado, ele só ganha a marcação. O resultado move o edital uma vez só:
  se a pessoa tirar o edital de Resultado (um recurso, por exemplo), ele
  fica onde ela pôs, e o cartão mostra a divergência com a fonte e o botão
  "Ir para Resultado". As etapas Disputa e Habilitação andam sozinhas pela
  sessão pública (ver "Sessão pública"), ou à mão.
- **Avisos**: cada resultado gera um aviso, uma vez só por edital
  (`models/avisos.js`). `GET /api/v1/minha-empresa/avisos` devolve
  `{ avisos, nao_lidos }` da empresa de quem entrou, e
  `PATCH /api/v1/minha-empresa/avisos/<aviso_id>` com `{ "lido": true }`
  marca como lido. É o primeiro aviso que o Shoyu manda por conta própria:
  só eventos com prazo ou resultado, nunca marketing. Os outros tipos são
  o da Sessão na plataforma que parou ou precisa da pessoa (`tipo:
"sessao"`, com `estado` e `motivo`, ver "Sessão na plataforma"), que leva
  à aba Acesso, e o da sessão pública (`tipo: "sessao_publica"`, ver
  "Sessão pública").
- **E-mail**: `/api/v1/cron?modo=avisos` manda cada aviso por e-mail ao
  Usuário que tem e-mail (o que entrou pelo Google), com o link
  `<SHOYU_URL>/app#aviso-<id>`. O provedor é o Resend (`infra/email.js`),
  com `RESEND_API_KEY` e `EMAIL_REMETENTE`; sem eles, nada sai e o aviso
  fica no painel. A falha é tentada de novo na rodada seguinte (até 5
  vezes), com o id do aviso como chave de idempotência, para não duplicar.

O agendador roda `resultados` e `avisos` depois da hidratação de detalhes e
antes da conferência na origem (`infra/scripts/agendar-coletas.js`).

## Credencial no cofre

Primeira parte do Shoyu operar no Compras.gov.br em nome da empresa (issue
#69, ADR 0003): o Shoyu guarda a credencial, e a Sessão na plataforma (a
seguir) entra com ela. Detalhes em `docs/cofre.md`.

- `GET /api/v1/minha-empresa/credencial` devolve `{ credencial }`: `null`,
  ou o tipo, o CPF mascarado (`***.982.247-**`) e as datas. A senha nunca
  volta.
- `GET /api/v1/minha-empresa/termos` devolve `{ termos }`: a versão
  publicada, se a empresa já aceitou e quando. `POST` no mesmo endereço
  registra o aceite dessa versão. A página pública é `/termos`.
- `PUT /api/v1/minha-empresa/credencial` com
  `{ tipo: "govbr" | "colaborador", cpf, senha, aviso_aceito: true }` guarda
  ou troca. Sem aceitar o aviso de acesso, ou sem o aceite dos Termos de
  Uso da versão publicada para a empresa, não guarda (400). O padrão é o
  gov.br do próprio Usuário. O CPF colaborador da empresa, que só abre o
  CNPJ, é a opção mais segura. Nunca o CPF de alguém da equipe do Shoyu.
- `DELETE /api/v1/minha-empresa/credencial` revoga: o cofre esquece na hora,
  e a Sessão na plataforma acaba junto. Deixar de acompanhar a empresa, ou
  trocar de empresa, também apaga. Trocar a credencial apaga a sessão da
  anterior.
- O CPF e a senha só existem cifrados (AES-256-GCM, `infra/cofre.js`), com
  a chave em `COFRE_CHAVE`, fora do banco. Sem a chave, nada se guarda
  (503). A credencial é de quem a entregou, para a empresa que ele
  acompanha.

## Sessão na plataforma

O Shoyu logado no Compras.gov.br como a empresa, com a credencial do cofre
(issue #96, ADR 0003). Detalhes em `docs/cofre.md`, "A sessão".

- `GET /api/v1/minha-empresa/sessao-na-plataforma` devolve `{ sessao }`:
  `null` antes da primeira entrada, ou `{ estado, motivo, pronta_em,
atualizada_em }`. Estados: `entrando`, `aguardando_aprovacao`,
  `aguardando_codigo`, `pronta` e `parou` (com o motivo para a pessoa).
- `POST /api/v1/minha-empresa/sessao-na-plataforma` entra, ou continua a
  entrada. Na primeira vez, o gov.br pede o segundo fator: a aba Acesso pede
  para aprovar no app gov.br e pergunta de novo a cada 5 segundos, ou, se o
  gov.br pede o código do app, a pessoa digita e o painel manda
  `{ codigo: "123456" }` (usado uma vez, nunca guardado). O Shoyu marca "não
  pedir de novo neste navegador", e o perfil do navegador da empresa vira
  dispositivo confiável. Com o login caído, a mesma chamada entra de novo
  sozinha, sem o celular.
- **Parar e chamar a pessoa** (issue #98): com CPF ou senha recusados,
  código recusado, CPF que não representa a empresa no Compras.gov.br, tela
  desconhecida, navegador fora do ar ou espera de mais de 9 minutos, o
  Shoyu para, desliga o navegador e não repete nada sozinho. Com o captcha
  (nunca contornado) ou o código pedido de novo, o navegador fica ligado
  (`aguardando_pessoa`, `aguardando_codigo`): a resposta traz
  `tela_ao_vivo`, o endereço da tela ao vivo do Browserbase, e a aba Acesso
  mostra o navegador num iframe para a pessoa resolver. Enquanto o desafio
  está na tela, o Shoyu não mexe em nada; quando a tela anda, ele continua
  de onde a pessoa deixou. Cada vez que a sessão para ou passa a precisar
  da pessoa, sai um Aviso (`tipo: "sessao"`), no painel e por e-mail. Esperar
  a aprovação no celular, na primeira entrada, não avisa: a pessoa está no
  painel. No Chromium local não há tela ao vivo (`tela_ao_vivo: null`).
- O navegador (`infra/navegador.js`) roda no Browserbase
  (`NAVEGADOR_PROVEDOR=browserbase`), ou num Chromium local só no
  desenvolvimento e nos testes. O caminho do login, tela a tela, fica em
  `infra/compras-gov.js`. Sem navegador configurado, responde 503.
- `/api/v1/cron?modo=perfis` apaga no provedor os perfis revogados que ele
  recusou na hora (provedor fora do ar). Roda todo dia, depois dos e-mails
  dos avisos (`infra/scripts/agendar-coletas.js`).

- **Histórico** (issue #97): cada passo do Shoyu na plataforma fica
  registrado com a foto da tela (`models/acoes-na-plataforma.js`). A foto
  sai com os campos de senha, CPF e código e o texto do CPF cobertos, e o
  endereço sem a consulta. `GET /api/v1/minha-empresa/acoes-na-plataforma`
  devolve `{ acoes }`, as 50 mais novas e todas as feitas por ordem da
  pessoa, como anexar ou registrar a intenção de recurso (`{ id, acao,
descricao, detalhe, endereco, tem_tela, feita_em }`), e
  `GET /api/v1/minha-empresa/acoes-na-plataforma/<acao_id>` devolve a foto
  (JPEG). Só quem entregou a credencial vê; de outro Usuário, 404. A aba
  Acesso mostra a lista, e a foto só carrega quando a pessoa abre. Ficam as
  200 mais novas por Usuário e empresa, fora as feitas por ordem da pessoa,
  que não saem. O histórico fica depois de apagar a
  credencial e sai quando o Usuário troca de empresa ou deixa de acompanhar.

Os testes rodam num Chromium de verdade contra um gov.br e um
Compras.gov.br de mentira (`tests/integration/plataforma-simulada.js`,
preparados por `tests/integration/sessao-simulada.js`). Na foto da tela, os
campos de credencial da simulação são verdes, e o teste confere que nenhum
verde sobra. Nos testes, o Chromium só abre endereços desta máquina: o
Compras.gov.br e o gov.br de verdade são barrados antes de sair
(`infra/navegador.js`, issue #79), e o servidor de teste sobe sem navegador
nem endereços da plataforma.

## Sessão pública

Logado como a empresa, o Shoyu acompanha a sessão pública de cada edital do
Funil antes do Resultado (fora os Descartados) em que ela participa no
Compras.gov.br (issue #70, ADR 0003). Vale também para a proposta que a
empresa mandou à mão, com o edital ainda em Analisando ou Documentos: só as
compras que aparecem nas participações dela são abertas. O
código fica em `models/sessao-publica.js`, e as telas em
`infra/compras-gov.js`. Detalhes em `docs/cofre.md`, "A sessão pública".

- **Leitura**: `/api/v1/cron?modo=sessao-publica&limite=10` usa a Sessão
  na plataforma pronta de cada empresa: abre as participações
  (`COMPRAS_GOV_PARTICIPACOES`) e, das compras que batem com o `compra=`
  do link do PNCP, a fase, a situação da empresa, o chat do pregoeiro, a
  convocação de anexo e a janela de intenção de recurso. Cada tela vai
  para o histórico, com a foto. Roda a cada 5 minutos
  (`.github/workflows/sessao-publica.yaml`), na nuvem do GitHub, no mesmo
  processo da coleta, porque a janela de recurso pode durar só 10 minutos
  (IN 73/2022, art. 40). O navegador é o Browserbase: o perfil fica lá, e
  não faz falta uma máquina ligada. A mesma empresa não é lida de novo em
  menos de 3 minutos. Sem `COMPRAS_GOV_PARTICIPACOES`, o workflow falha em
  vez de passar calado.

  Em **Settings > Secrets and variables > Actions**, além dos `POSTGRES_*`
  e de `SHOYU_URL` da coleta: secrets `COFRE_CHAVE`, `BROWSERBASE_API_KEY`,
  `RESEND_API_KEY` e `EMAIL_REMETENTE`; variables `COMPRAS_GOV_ENTRADA` e
  `COMPRAS_GOV_PARTICIPACOES`. `BROWSERBASE_PROJECT_ID` só se a chave servir
  a mais de um projeto. `IA_PROVEDOR`, `IA_MODELO` (variables) e
  `ANTHROPIC_API_KEY` ou `GEMINI_API_KEY` (secrets) são opcionais: sem eles
  o rascunho de resposta ao pregoeiro fica vazio.

- **Funil**: a fase de disputa leva o edital a Disputa, e a de julgamento,
  habilitação ou recurso o leva a Habilitação, com quem moveu = o Shoyu e a
  fonte (o link do edital no Compras.gov.br). Como no Resultado, cada fase
  move o edital uma vez só: se a pessoa tirar de lá, ele fica onde ela pôs.
  O Shoyu nunca volta etapa nem tira o edital de Resultado.
- **Chat**: as mensagens do pregoeiro aparecem na página do edital
  (`/editais/<id>`, para quem entrou), sem repetir, marcadas quando são
  para a empresa. `GET /api/v1/minha-empresa/sessao-publica/<edital_id>`
  devolve `{ mensagens, pendencias }`.
- **Resposta ao pregoeiro** (#85): a mensagem nova do pregoeiro para a
  empresa vira um aviso (`evento: "mensagem"`) com um rascunho de resposta
  da IA (`models/resposta-ao-pregoeiro.js`), que recebe só o que é público:
  a mensagem, o objeto e o órgão do edital e o nome da empresa. Sem a IA
  configurada, o campo vem vazio. A mensagem para todos não vira aviso: o
  fornecedor não responde a ela. O campo de resposta da plataforma só abre
  enquanto o pregoeiro está com a empresa selecionada, nas fases de
  aceitação, habilitação e admissibilidade
  ([FAQ do Pregão Eletrônico, fornecedor](https://www.gov.br/compras/pt-br/acesso-a-informacao/perguntas-frequentes/perguntas-frequentes/pregao-eletronico-fornecedor)): se estiver fechado no
  envio, nada sai (409), o histórico guarda a tela e o texto aprovado fica
  no aviso para mandar de novo com um clique.
- **Avisos com prazo** (`tipo: "sessao_publica"`, com `evento`): a
  convocação de anexo, com o prazo que a tela mostra e os documentos
  pedidos que a empresa tem em dia no Shoyu (`emDiaParaAnexar` em
  `models/kit.js`), o que falta aparecendo como faltando; a janela de
  intenção de recurso, com o prazo e o tempo que falta; a inabilitação; e
  o prazo que venceu sem envio, inclusive a janela que abriu e fechou entre
  duas leituras. O painel e o e-mail põem o prazo em destaque. Se a plataforma
  prorrogar o prazo, a pendência reabre e sai outro aviso.
- **Só com a ordem da pessoa**: `POST
/api/v1/minha-empresa/pendencias/<pendencia_id>` com
  `{ documentos: [tipos] }` anexa na convocação só os documentos aprovados
  (o "aprovo" de um clique no aviso), com `{ motivo }` registra a
  intenção de recurso com o motivo escrito pela pessoa, e com `{ texto }`
  escreve no chat a resposta ao pregoeiro, exatamente o texto aprovado. Cada envio sai uma
  vez só e entra no histórico com a tela. Prazo vencido (no Shoyu ou na
  plataforma) bloqueia o envio e avisa (409). Sem a Sessão na plataforma
  pronta, ou se o relogin parar antes do envio (captcha, código), nada sai e
  a pessoa pode aprovar de novo depois de resolver na aba Acesso (409). Se a tela fugir do esperado no meio, a sessão para e chama a
  pessoa, e a pendência fica `falhou`: o Shoyu não repete no escuro.

As telas da sessão pública do lado do fornecedor não estão em nenhum
manual: os seletores (`TELAS_DA_SESSAO`) seguem a plataforma simulada dos
testes e precisam ser conferidos na primeira sessão de verdade.

## Login

Sem cadastro e sem senha: `/entrar` tem "Continuar com Google" e
"Continuar com WhatsApp". Pelo WhatsApp, o botão abre a conversa com o Shoyu
já com um código escrito; a pessoa só envia e a página entra sozinha. É de
graça, porque quem manda a mensagem é a pessoa (a Meta só cobra as que a
empresa inicia). A primeira entrada cria a conta. A sessão fica num cookie
`httpOnly` e dura 30 dias desde a última visita. O topo da página inicial
mostra "Entrar" e "Criar conta grátis", ou "Ir para o painel" para quem já
entrou. Quem entra vai para o painel (`/app`),
que exige login; a busca, os editais e os guias continuam abertos.

Sem as variáveis do Google ou do WhatsApp no `.env.development`, o botão
correspondente não aparece. Como criar as credenciais, o fluxo e as rotas:
[docs/login.md](docs/login.md).

## Resumo dos editais com IA

A coleta só coleta e organiza: não chama a IA. O resumo é feito quando
alguém busca um CNPJ, só para os editais que aparecem na tela: a página
chama `POST /api/v1/editais/resumos` com os ids (até 20 por pedido), e
`resumo.resumirEditais` (`models/resumo.js`) resume os que ainda não têm
resumo, 5 por vez. A lista aparece antes, com o objeto original, e cada card
troca pelo resumo quando ele chega. O resumo fica guardado na tabela
`editais` (`resumo`, `resumo_gerado_em`, `resumo_modelo` e `resumo_hash`):
o próximo que vir o mesmo edital não gasta a IA de novo.

Configure no `.env`:

| Variável            | Para que serve                            |
| ------------------- | ----------------------------------------- |
| `IA_PROVEDOR`       | `anthropic` ou `gemini` (padrão)          |
| `IA_MODELO`         | O nome do modelo; não fica fixo no código |
| `ANTHROPIC_API_KEY` | A chave, com `IA_PROVEDOR=anthropic`      |
| `GEMINI_API_KEY`    | A chave, com `IA_PROVEDOR=gemini`         |

Sem a chave, os cards ficam com o objeto original. Com a Anthropic, o pedido
usa a Messages API com saída em JSON Schema e esforço baixo
(`effort: "low"`): resumir é tarefa simples. Resposta recusada ou cortada
conta como fora do formato.

- **Só dados públicos:** a IA (`infra/ia.js`) recebe o objeto, o órgão, o
  local e até 30 itens do edital. Nada da empresa ou do usuário: no plano
  gratuito do Gemini o conteúdo pode ser usado para treinar modelos.
- **A IA não escreve números de valor nem datas:** ela devolve só
  `o_que_compra` e `quantidade_principal`; `valor`, `prazo` e `onde` são
  colocados pelo código, do PNCP. Resposta fora do formato (campos errados,
  longa demais, mais de 3 frases, ou com número que não está no edital) é
  recusada. A IA recebe o motivo da recusa e tem uma segunda chance; se
  errar de novo, a resposta é descartada e o card mostra o objeto original.
- **Uma vez só:** `resumo_hash` é o hash do objeto e dos itens usados. O
  resumo é refeito só se o edital mudar. Resposta descartada também guarda o
  hash, para não gastar a IA de novo com o mesmo edital.
- **Limite de uso:** se a IA recusa por excesso de pedidos (429), a página
  não espera: o edital fica com o objeto original e é resumido numa próxima
  busca.

Nenhum teste chama a IA de verdade: `tests/sem-ia-de-verdade.js` tira a
chave antes de cada teste.

## Exigências do edital com IA

Ao abrir o checklist de uma empresa ("Ver o que falta"), a página já lê as
exigências do edital sozinha, se ninguém leu ainda. Sem CNPJ, a página do
edital mostra o botão "Ler as exigências com IA". Os dois chamam
`POST /api/v1/editais/<id>/exigencias`, que baixa o arquivo principal do
edital (o mesmo da lista), tira o texto e pede à IA o que a empresa precisa
apresentar: documentos, certidões, capacidade técnica, situação financeira e
exigências da proposta. Usa a mesma configuração do resumo (`IA_PROVEDOR`,
`IA_MODELO` e a chave). A investigação dos arquivos está em
`docs/exigencias-do-edital-em-pdf.md`.

- **Só quando alguém olha, e uma vez só:** lê ao abrir o checklist (ou no
  botão) e guarda em
  `editais.exigencias`. Depois devolve o guardado, sem baixar nem chamar a
  IA, até o arquivo principal mudar (edital retificado). Leva de 10 a 30 s
  num edital típico.
- **A IA não inventa exigência:** cada exigência traz o trecho copiado do
  edital, e o código confere que o trecho está mesmo no texto (ignorando
  acento, pontuação e quebra de linha). A que não está é descartada, a IA
  recebe o motivo e tem uma segunda chance. A página mostra a página do PDF
  de onde saiu cada exigência, com link.
- **Até 3 arquivos:** se o primeiro (Edital, Aviso de Contratação Direta,
  Termo de Referência, nessa ordem) não serve (minuta, ilegível, sem a
  lista), tenta o próximo. O guardado traz as `tentativas`: cada arquivo
  que não serviu, com a etapa (download, leitura, ocr ou ia) e o motivo.
- **PDF e ZIP:** `infra/documento.js` lê PDF direto ou dentro de ZIP (pelo
  nome: o edital, depois termo de referência ou aviso; minuta, projeto e
  planilha por último). Word e arquivo acima de 40 MB viram aviso na
  página, nunca exigência inventada. O PDF é lido numa worker thread
  (`infra/pdf-em-texto.js`), para não travar o servidor.
- **PDF escaneado:** as páginas que são só imagem passam pelo OCR em
  português (`infra/ocr.js`, OCRmyPDF + Tesseract, de 1 a 3 s por página);
  as que têm texto ficam como estão. O guardado diz quais páginas vieram do
  OCR (`arquivo.paginas_com_ocr`). OCR de mais de 5 minutos desiste.
- **Erros:** sem a IA configurada, com limite de uso ou fora do ar, a API
  responde 503 com uma mensagem para a pessoa, e nada é guardado. Falha
  temporária (download, leitura que passou do tempo) também não é
  guardada, para tentar de novo.

## Checklist da empresa

O Shoyu é proativo: mostra o que falta sem a empresa precisar pedir.

- **No card da busca:** os editais já lidos mostram "Faltam X de Y
  documentos", com a mesma conta do checklist (as marcações do navegador e
  as certidões já consultadas entram na conta).
- **Em "Ver o que falta"** (`/editais/<id>?cnpj=<cnpj>`, só de CNPJ já
  consultado na página inicial): a página já lê as exigências do edital, se
  ninguém leu ainda (ou se a leitura é de uma versão antiga), e já consulta
  as certidões que faltam, sem esperar clique.

O checklist mostra:

- **O que o Shoyu confere sozinho pelo CNPJ** (`models/documentos.js`,
  `verificar`): sanções ativas no CEIS e no CNEP (`models/sancoes.js`),
  se o ramo da empresa (pelo CNAE) combina com o do edital e se ela é ME/EPP
  quando há itens exclusivos ou com cota.
- **Os documentos que o edital pede** (`montarChecklist`): cada exigência
  lida pela IA diz a qual documento de um catálogo se refere (certidão
  federal, FGTS, CNDT, balanço, atestados, alvarás, declarações...). A
  empresa marca "tenho" e, nas certidões, a validade; certidão que vence
  antes do prazo da proposta aparece como vencida. O CNPJ ativo o Shoyu
  confere sozinho. O resumo diz quantos faltam.
- **As marcações ficam só no navegador** (`localStorage`, por CNPJ) e valem
  para todos os editais da empresa. O Shoyu ainda não tem login: no banco,
  qualquer pessoa que digitasse o CNPJ veria e mudaria a lista.

As sanções vêm da API do Portal da Transparência e precisam da chave
gratuita em `TRANSPARENCIA_API_KEY` (pedida com e-mail em
https://portaldatransparencia.gov.br/api-de-dados/cadastrar-email). Sem ela,
aparecem como "não conferido". A consulta fica guardada por 24 horas em
`empresas.sancoes`. Detalhes em `docs/sancoes-ceis-cnep.md`.

### Certidões automáticas

Com `INFOSIMPLES_TOKEN` configurado, a página inicial consulta as certidões
federal, FGTS e trabalhista assim que acha a empresa pelo CNPJ, quando falta
alguma válida (`consultar_certidoes` nas oportunidades, de
`certidoes.aConsultar`): os editais aparecem antes, e as certidões entram no
cartão da empresa (e na conta dos documentos que faltam) quando chegam. O
checklist do edital também consulta sozinho ao abrir, se ainda faltar, e tem
o botão "Consultar certidões federal, FGTS e trabalhista". Todos chamam
`POST /api/v1/empresas/<cnpj>/certidoes`. A Infosimples consulta os sites
oficiais (Receita/PGFN, Caixa e TST) e cada consulta custa, então
`models/certidoes.js` guarda todas na tabela `certidoes` e:

- não consulta de novo certidão regular que ainda vale;
- espera 24 horas para repetir uma consulta cobrada que não trouxe certidão,
  ou que trouxe certidão positiva (senão a empresa com pendência pagaria a
  cada visita); falha passageira, não cobrada, pode repetir logo;
- faz no máximo `CERTIDOES_POR_DIA` consultas (padrão 60) em 24 horas no
  Shoyu inteiro, porque qualquer pessoa pode digitar qualquer CNPJ.
- duas consultas da mesma empresa ao mesmo tempo (a da página inicial e a do
  edital aberto logo depois) viram uma só.

No checklist, a certidão consultada vale mais que a marcação à mão:
negativa ou positiva com efeito de negativa válida até o prazo da proposta
aparece como conferida, com o link do PDF (a Infosimples guarda só 7 dias);
positiva aparece como problema. A escolha do fornecedor está em
`docs/certidoes-automaticas.md`.

As exigências lidas antes do catálogo de documentos são lidas de novo na
próxima vez que alguém pede (`VERSAO` em `models/exigencias-lidas.js`).

## Saúde

`GET /api/v1/status` (sem segredo) mostra se está tudo de pé:

```json
{
  "atualizadoEm": "2026-11-16T21:12:23.109Z",
  "dependencias": {
    "banco": { "versao": "17.6", "conexoesMaximas": 100, "conexoesAbertas": 1 }
  },
  "editais": {
    "abertos": 34120,
    "comGarantia": 33870,
    "semGarantia": 250,
    "semDetalhes": 12,
    "horasDeGarantia": 3,
    "plataformas": [{ "plataforma": "compras_gov", "total": 12000 }]
  },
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
- `editais.comGarantia`: os abertos conferidos no PNCP nas últimas
  `horasDeGarantia` horas, os únicos que a busca pode mostrar. Se cair, a
  coleta parou: confira o `npm run coleta:agendar`.
- `editais.semGarantia`: abertos sem conferência recente (candidatos à
  revalidação).
- `editais.semDetalhes`: abertos sem itens e arquivos coletados.
- `editais.plataformas`: volume por domínio de origem (issue #5).
- `editais.origem`: por plataforma lida, as confirmações que valem
  (`aceitando`, `naoAceitando`), as sem confirmação (`naoConfirmado`), as
  `divergencias` (não aceitando na origem com o PNCP ainda recebendo
  propostas) e os `motivos24h` das tentativas que não confirmaram.
- `ultimaColeta`: a coleta mais recente, ou `null` se nenhuma rodou.
  `situacao` é `em_andamento` (ainda há lotes por vir, ou a coleta foi cortada
  no meio), `finalizada` ou `interrompida` (desistiu por muitas páginas
  seguidas com erro). `erros` soma páginas que não vieram do PNCP e editais
  que não foram salvos; o detalhe fica na coluna `detalhes_dos_erros` da
  tabela `coletas`.
- `qualidade` (issue #6): `indicadores` da qualidade do feed (atraso da
  última coleta íntegra, falhas e páginas pendentes, editais fora do feed
  por motivo, divergências PNCP × origem e cobertura da verificação por
  plataforma, com as lacunas), os `alertas` e os `limiares`. Os mesmos
  indicadores ficam gravados em `coletas.qualidade` ao fim de cada
  execução. Alerta crítico faz o workflow da coleta falhar. Indicadores,
  limiares e o que fazer em cada alerta:
  [docs/monitoramento.md](docs/monitoramento.md).

## Comandos

| Comando                             | O que faz                                        |
| ----------------------------------- | ------------------------------------------------ |
| `npm run dev`                       | Sobe o servidor de desenvolvimento (3000)        |
| `npm run dev:teste`                 | Sobe o servidor de testes (3001 / `shoyu_teste`) |
| `npm run dev:teste:stop`            | Para o servidor de testes                        |
| `npm test`                          | Roda unitários e integração (Jest)               |
| `npm run test:e2e`                  | Roda os testes ponta a ponta (Playwright)        |
| `npm run services:up` / `:stop`     | Sobe / para o Postgres local                     |
| `npm run migrations:up`             | Aplica as migrations no banco de dev             |
| `npm run migrations:producao`       | Aplica as migrations no banco de produção        |
| `npm run migrations:up:teste`       | Cria e migra o banco de testes                   |
| `npm run db:teste:limpar`           | Limpa os dados do banco de testes                |
| `npm run migrations:create -- nome` | Cria um arquivo de migration                     |
| `npm run lint:check` / `lint:fix`   | Confere / corrige a formatação                   |
| `npm run ramos:reclassificar`       | Refaz os ramos dos editais salvos                |

## MCP

`POST /api/v1/mcp` é o servidor MCP do Shoyu (JSON-RPC 2.0, só leitura): `buscar_editais`, `detalhar_edital`, `listar_itens_do_edital` e `listar_documentos_do_edital`. Autenticação por `Authorization: Bearer <chave>`; a chave é por empresa, criada na aba Acesso do painel, e só o hash fica no banco.

`GET /api/v1/minha-empresa/chance` devolve `{ chance }`, a chance de vitória da empresa de quem entrou para o painel (Oportunidades, detalhe do edital e Funil), com o gate do plano Pro no servidor a partir da sessão: quem não é Pro recebe o bloqueio, sem número; quem é Pro recebe a estimativa do mesmo serviço do MCP (`models/chance-da-empresa.js`), hoje sem base suficiente enquanto não há histórico de pregões encerrados do segmento. Sem sessão, 401; sem empresa escolhida, 409.

`GET /api/v1/minha-empresa/chaves-mcp` lista as chaves da empresa de quem entrou (sem o hash), `POST` no mesmo endereço cria uma e devolve a chave uma única vez, e `DELETE /api/v1/minha-empresa/chaves-mcp?id=<id>` revoga. Trocar de empresa apaga as chaves. Como conectar Claude, ChatGPT, Gemini e Codex: `docs/mcp/conexao.md`.
