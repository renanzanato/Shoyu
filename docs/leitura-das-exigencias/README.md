# Leitura confiável das exigências do edital

Investigação de 20/11/2026. Pergunta: que evidência o Shoyu precisa reunir
antes de gravar uma leitura como `lidas` e dizer ao cliente quantos documentos
faltam?

## Amostra e método

10 editais reais do banco, com todos os arquivos baixados e extraídos pelo
extrator do Shoyu (`infra/documento.js`, com OCR):

| Uso          | Editais                                                               |
| ------------ | --------------------------------------------------------------------- |
| Investigação | d521720b, 83e06680, c67e6534, d7ed1c0c, 3b8cf95f, d2ad0e2d (67 exig.) |
| Reservada    | 8d55634d, 12e9ddd0, 10b3d857, bca5d3a6                                |
| Só o arquivo | bdfe832c, 924c6666, d5f8e46c (sem referência)                         |

**A referência de cada edital** (`referencias/<edital>.json`) traz as
exigências, a fonte (arquivo e página), a fase (`envio_inicial`, `convocado`,
`assinatura`), a condição, as perdas de extração, os conflitos entre versões e
as dúvidas. **Ela foi montada por outro modelo (Claude Opus), que leu todos os
arquivos e não viu a saída do Shoyu. Ainda falta a revisão de uma pessoa: o
campo `duvidas` de cada uma lista o que precisa ser decidido.** Enquanto isso,
todo número abaixo é provisório.

As variantes da leitura (`experimento.js`) rodaram com `claude-haiku-5-5`,
sem gravar nada no banco:

- **A**: a leitura de hoje (rodada duas vezes);
- **B**: A mais uma revisão que procura as exigências ausentes;
- **C**: o arquivo de A lido por seções de 12 páginas;
- **D**: A em todos os arquivos que parecem vigentes, com a união das listas;
- **N**: A com a nova ordem dos arquivos (a mudança feita).

**Métrica principal: omissão no catálogo** (`catalogo.js`). É um documento do
catálogo (`models/documentos.js`) que a referência exige sem condição e que
falta na saída. É o que muda o "Faltam N de M documentos" do card, que agrupa
por documento. A omissão por item (`comparar.js`) casa os trechos e serve de
apoio. Ela é mais frágil, porque a referência separa itens que a IA junta.

## Resultado por hipótese

Omissões no catálogo, somadas por grupo (exigidos sem condição: 65 na
investigação e 42 na reservada).

| Variante         | Investigação | Reservada | Editais reservados sem omissão |
| ---------------- | ------------ | --------- | ------------------------------ |
| Gravado no banco | 31           | 15        | 2 de 4                         |
| A (rodada 1 / 2) | 19 / 19      | 3 / 2     | 1 / 2                          |
| B (revisão)      | 23           | 3         | 1                              |
| C (seções)       | 27\*         | 1         | 3                              |
| D (vigentes)     | 6            | 3         | 2                              |
| N (nova ordem)   | 12           | 1         | 3                              |

\* Em d521720b, C herdou de A a minuta como fonte e devolveu 0 exigências.

| #   | Hipótese                     | Evidência                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Impacto                                                            | Prioridade |
| --- | ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ | ---------- |
| 1   | Fonte incompleta             | **Confirmada.** d521720b: todos os arquivos do tipo 1, e "o mais recente" leu as minutas; o gravado é `lidas`, com 19 obrigações de contrato e 5 documentos omitidos. bdfe832c: todos do tipo 2, e os 3 tentados (RRT, PLE) deram `sem_exigencias`, sem ler o edital. 3b8cf95f: 25 das 31 exigências estão só no TR, em outro arquivo; `ler()` para no primeiro arquivo que traz alguma. D baixa as omissões da investigação de 19 para 6.                                                                              | Alto: contagem errada ou "sem exigências" falso                    | 1          |
| 5   | Confiança indevida           | **Confirmada.** Leitura da minuta gravada como `lidas` e mostrada como "Nenhum documento faltando". Nada no estado diz quais arquivos ficaram de fora. 83e06680 está suspenso desde 11/05/2026 e continua no feed. A regra do handoff (falhar com recusa após a revisão) derruba 9 de 105 leituras, e as **duas** de A no d2ad0e2d.                                                                                                                                                                                     | Alto: o cliente confia num número incompleto                       | 2          |
| 4   | Interpretação (fase/público) | **Confirmada.** Não há campo de fase nem de condição. Na reservada, de 23 a 24 documentos da saída são pedidos só ao convocado (em 10b3d857, 13 de 14), e de 9 a 10 valem só sob condição (PF × PJ em c67e6534, "Estadual **ou** Municipal" em bca5d3a6). O card soma tudo como pendência do envio.                                                                                                                                                                                                                     | Médio-alto: superestima o que falta e mistura públicos             | 3          |
| 3   | Omissão da IA                | **Confirmada, mas menor depois de corrigida a fonte.** Defeito sistemático: "Fazenda Estadual e Municipal" vira um só item `certidao_estadual`, e a municipal some (c67e6534, d7ed1c0c, bca5d3a6, d2ad0e2d). Variação grande entre rodadas iguais (12e9ddd0: 36 × 24 itens). B e C não zeram as omissões e criam itens indevidos (C: 9 na reservada). Acima de 40 (d2ad0e2d, 66 exigências): A fica com cerca de 31 itens; no catálogo, a omissão é de 0 a 1 documento, mas some o detalhe (6 atestados por lote, CAT). | Médio: no catálogo, 1 documento por edital; no item, perde detalhe | 4          |
| 2   | Perda na extração            | **Refutada nesta amostra.** Nenhum edital escaneado. Perdas vistas: item riscado (veda consórcio) que perde o risco (3b8cf95f), fórmulas de índice linearizadas, OCR que estraga uma data numa retificação. Nenhuma causou omissão.                                                                                                                                                                                                                                                                                     | Baixo aqui; amostra pequena para escaneados                        | 5          |

## Critério proposto para `lidas`

O estado só vira `lidas`, e o card só mostra "Faltam N de M", se todas estas
condições valerem:

1. **Fonte completa.** Foram lidos todos os arquivos que podem trazer
   exigência: Edital, Aviso, TR e "Outros Documentos" com nome de retificação,
   errata, adendo ou anexo de habilitação. Ficam de fora só os que o nome
   classifica como minuta, contrato, projeto, planilha, resultado ou portaria.
   Nenhum ficou ilegível, longo demais ou falhou.
2. **Resposta inteira.** Nenhuma exigência ficou recusada depois da revisão
   (regra do handoff). Nenhuma resposta bateu o teto: o edital longo é lido
   por partes, em vez de "fique com as mais importantes".
3. **Catálogo coerente (trava G1, `trava.js`).** Nenhum trecho aceito cita um
   documento do catálogo que não está na lista.
4. **Versão vigente.** Havendo retificação, ela foi lida, e a lista vem da
   versão mais recente.

`sem_exigencias` segue a mesma regra: todos os arquivos-fonte lidos, e nenhum
traz a lista.

**Pede conferência humana** (estado parcial, sem a contagem como completa):
quando uma fonte não foi lida (ilegível, `.rar`, TR publicado só com a capa),
quando a G1 dispara, quando a recusa persiste depois da revisão, quando
versões em conflito mudam algum documento e quando o edital está suspenso.

**Na amostra reservada**, com N e a G1:

- bca5d3a6 vai para conferência, pela G1 (municipal);
- os outros 3 concluem com **0 omissões no catálogo**;
- **3 de 4 leituras concluídas (75%)**.

A G2 (o texto cita o documento e a lista não traz) acrescentaria um alarme
falso (12e9ddd0) e não pegou nada além da G1. Limitações:

- 4 editais;
- referências ainda sem revisão humana;
- a G1 foi escrita depois de ver os casos de "Estadual e Municipal" da
  investigação, mas os resultados da reservada também estavam na mesma tabela,
  então ela não é uma reserva cega;
- por item, ainda há omissões, sobretudo condicionais e de fase `convocado`.

## Mudança feita (TDD)

`models/arquivo.js`: no mesmo tipo, os candidatos seguem a prioridade pelo
nome que já valia para o ZIP (`infra/documento.js`): edital, depois TR e
aviso, e minuta, projeto e planilha por último. Regressão em
`tests/integration/models/exigencias/ler.test.js` ("arquivos do mesmo tipo"):
falhava baixando primeiro a minuta (seq 7) e agora passa. Nos dados reais, N
lê o edital no d521720b e, nos demais, não muda o arquivo escolhido.

**Não resolve o bdfe832c:** RRT e PLE não estão na lista de nomes, e o limite
de 3 arquivos para antes de chegar ao edital.

## Segunda mudança: ler todos os arquivos candidatos (TDD)

Hipótese 1 conferida de novo no banco: no 3b8cf95f, a leitura gravada veio
só do Edital (seq 21), e 23 das 31 exigências da referência estão no TR
(seq 9 e 15), que já era o 2º e o 3º candidato de `arquivo.candidatos`.

`models/exigencias.js`, versão 3:

- lê os até 3 candidatos e junta as listas (sem repetir o mesmo trecho);
  cada exigência guarda o `arquivo` de onde saiu, para o link da página;
- minuta, projeto e planilha (pelo nome) só entram se nenhum arquivo antes
  trouxe a lista;
- se algum arquivo falhou por motivo temporário, devolve sem guardar;
- a versão 2 parava no primeiro arquivo: é lida de novo, e o card não conta
  os documentos dela.

A página do edital e o checklist apontam a página no arquivo de cada
exigência. Regressões em `ler.test.js` ("junta as dos dois", "versão 2",
"falhou por motivo temporário") e em `pages/editais/[id].test.js` ("cada
exigência aponta", "aponta para o TR"). Cada uma falhou antes da mudança.

**Resultado com IA real (`claude-haiku-5-5`, 1 rodada, 20/11/2026)**, omissões
no catálogo:

| Edital             | Antes (N) | Agora | Indevidos agora         | Arquivos lidos com exigências |
| ------------------ | --------- | ----- | ----------------------- | ----------------------------- |
| 3b8cf95f (invest.) | 10 de 12  | 0     | amostra, equipe_tecnica | Edital, TR, Anexo I (TR)      |
| 8d55634d           | 0         | 0     | documentos_dos_socios   | Edital, TR                    |
| 12e9ddd0           | 0         | 0     | amostra                 | Edital                        |
| 10b3d857           | 0         | 1     | -                       | Edital, TR                    |
| bca5d3a6           | 1         | 0     | amostra                 | Edital                        |

Na reservada: **4 de 4 leituras concluídas, 1 omissão (amostra no
10b3d857)**, contra 1 na variante N. O critério mínimo (zero omissões nas
concluídas) **não foi atingido**. A omissão da amostra e a do municipal no
bca5d3a6 mudam de uma rodada para outra: é a variação da hipótese 3, que ler
mais arquivos não resolve. Os indevidos ("amostra" em 3 editais) também
pedem a fase e a condição da hipótese 4. Os itens por leitura subiram (3b8cf95f:
70), com repetição entre edital e TR que o card não sente, porque agrupa por
documento.

## Próximos passos, em ordem

1. Feito para os 3 candidatos (acima). Falta ir além de 3 arquivos e dos
   tipos 1, 2 e 4 (bdfe832c: RRT e PLE não são candidatos) e guardar quais
   arquivos ficaram de fora.
2. Estado parcial e card sem "Nenhum documento faltando" quando o critério não
   fecha.
3. Trava G1, ou permitir mais de um `documento` por exigência ("Estadual e
   Municipal").
4. `fase` e `condicao` no esquema. O card conta só o envio inicial sem
   condição e mostra à parte o que o convocado entrega.
5. A regra do handoff só depois do item 1 e da leitura por partes. Sozinha,
   ela deixa os editais grandes sempre em erro.
6. Fora deste tema: o edital suspenso 83e06680 aparece aberto no feed.
