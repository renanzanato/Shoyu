# Monitoramento da qualidade do feed

Issue #6 (milestone "Coleta confiável"). A pergunta: **o fornecedor ainda
consegue mandar proposta para o que o Shoyu recomenda?** E, se a resposta
começar a piorar, avisar antes de os problemas se acumularem.

## Onde estão os números

- **A cada rodada horária**: ao encerrar a rodada completa (depois de
  `atos`, `atos-antigos`, `revalidacao`, `detalhes` e Confirmação na origem),
  `infra/scripts/agendar-coletas.js` dispara `/api/v1/cron?modo=qualidade`
  (que chama `monitoramento.registrarNaColeta`) e grava os indicadores em
  `coletas.qualidade` (jsonb), refletindo as confirmações obtidas na própria
  rodada. Uma falha no registro avisa no log sem derrubar o agendador.
- **Na hora**: `GET /api/v1/status` → `qualidade`, com `indicadores`,
  `alertas` e os `limiares` usados.
- **No workflow**: o passo "Qualidade do feed" de
  `.github/workflows/coleta.yaml` roda `infra/scripts/conferir-qualidade.js`
  depois de cada coleta (mesmo se ela falhou), imprime os alertas e **falha
  o workflow se houver algum crítico**. O GitHub avisa por e-mail quem
  acompanha o repositório.

```bash
# Os alertas de agora
curl -s localhost:3000/api/v1/status | jq .qualidade.alertas

# As últimas execuções
psql "$DATABASE_URL" -c "
  SELECT iniciada_em, modo, erros, interrompida,
    qualidade->'exclusoes'->'porMotivo' AS fora_do_feed,
    qualidade->'origem'->'taxaDeDivergencia' AS divergencia
  FROM coletas ORDER BY iniciada_em DESC LIMIT 10;"
```

## Indicadores

Tudo vem do banco (`models/monitoramento.js`, `indicadoresDeQualidade`); a
medição não chama o PNCP nem as plataformas.

| Indicador                       | Campo                                             | O que é                                                                                                                                                                                                                              |
| ------------------------------- | ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Atraso da última coleta íntegra | `coleta.ultimaIntegra.atrasoS`                    | Segundos desde que terminou a última coleta **íntegra** (terminou, não foi interrompida, nenhuma página ou edital com erro). `ultimaIntegra: null` = nunca houve uma.                                                                |
| Última execução                 | `coleta.ultima`                                   | `situacao`, `integra`, `paginasComErro` (páginas que não vieram do PNCP), `editaisComErro` (editais que não salvaram ou sem itens), `paginasPendentes` (as que faltam na execução que não terminou + as com erro), `emAndamentoHaS`. |
| Execuções seguidas com falha    | `coleta.seguidasSemIntegra`                       | Quantas execuções terminaram, depois da última íntegra, sem ser íntegras.                                                                                                                                                            |
| Editais fora do feed por motivo | `exclusoes.porMotivo`                             | Dos editais que ainda aceitariam proposta pelo prazo (do PNCP ou da origem), o **primeiro** motivo que os tira do feed, na ordem de `models/filtro.js` (`MOTIVOS_DE_EXCLUSAO`). `no_feed` = os que a busca mostra.                   |
| Divergências PNCP × origem      | `origem.divergencias`, `origem.taxaDeDivergencia` | Editais "não aceitando" confirmados na origem com o PNCP ainda dizendo que recebem proposta, sobre todos os confirmados. Por plataforma em `origem.porPlataforma`.                                                                   |
| Cobertura por plataforma        | `cobertura[]`                                     | Por plataforma: `abertos`, `noFeed`, `verificadosNaOrigem` (confirmação que ainda vale), `cobertura` = verificados / abertos, `integrada` e, quando não é, a `lacuna`.                                                               |

Motivos de exclusão, na ordem:

| Motivo                    | Regra (`models/filtro.js`)                                                                 |
| ------------------------- | ------------------------------------------------------------------------------------------ |
| `sem_conferencia_recente` | Nem conferido no PNCP nas últimas 3 h, nem aberto na origem (`CONDICAO_DE_ABERTO`)         |
| `ato_da_compra`           | Contrato ou ata ligado à compra, nas modalidades com disputa                               |
| `situacao_da_compra`      | Revogada, anulada ou suspensa no PNCP                                                      |
| `item_com_resultado`      | Item com resultado (menos no credenciamento)                                               |
| `sem_item_em_andamento`   | Todos os itens cancelados, desertos ou fracassados                                         |
| `fechou_na_origem`        | Encerrada, suspensa ou com o prazo vencido na plataforma de origem                         |
| `ainda_nao_abriu`         | Abertura das propostas no futuro (sem a origem dizer que está aberta)                      |
| `sem_prazo`               | Modalidade com disputa sem data de encerramento                                            |
| `prazo_implausivel`       | Prazo de 9 meses ou mais numa modalidade com disputa                                       |
| `aviso_compras_gov`       | Pregão do Compras.gov.br com aviso de revogação, pré-análise ou aviso novo depois do prazo |

O teste `tests/integration/models/monitoramento/qualidade.test.js` garante
que "sem motivo" é exatamente o que a busca mostra, edital a edital e no
total.

## Lacunas de cobertura

Plataformas que o Shoyu não lê ficam com `integrada: false` e a `lacuna`
escrita; não geram alerta de cobertura, porque não há o que cair. O edital
delas só aparece no feed pelo que o PNCP diz (detalhes em
[fase-na-origem.md](fase-na-origem.md)).

| Plataforma        | Lacuna                                                      |
| ----------------- | ----------------------------------------------------------- |
| `compras_gov`     | Sem fonte oficial com a fase da sessão; página com hCaptcha |
| `licitar_digital` | Página atrás do desafio do Cloudflare                       |
| `bb_licitacoes`   | Sem integração                                              |
| `banrisul`        | Sem integração                                              |
| `sem_link`        | O PNCP não informa o link da plataforma de origem           |
| `outros`          | Portais diversos sem integração                             |

## Limiares e alertas

`LIMIARES` em `models/monitoramento.js`; `avaliarAlertas` é uma função pura
(testes em `tests/unit/models/monitoramento.test.js`). Cada alerta traz
`codigo`, `nivel` (`aviso` ou `critico`), `mensagem`, `valor`, `limiar` e
`procedimento` (a seção abaixo).

| Alerta                 | Aviso                                                                         | Crítico                                                  |
| ---------------------- | ----------------------------------------------------------------------------- | -------------------------------------------------------- |
| `coleta_atrasada`      | Última íntegra há mais de 2 h                                                 | Há mais de 3 h (`HORAS_DE_GARANTIA`), ou nenhuma íntegra |
| `coleta_cortada`       | Execução sem terminar há mais de 1 h                                          | —                                                        |
| `falha_parcial`        | Última execução terminou com erro ou foi interrompida                         | 3 execuções seguidas sem íntegra                         |
| `feed_sem_garantia`    | Mais de 20% dos abertos pelo prazo fora por `sem_conferencia_recente`         | Mais de 50%                                              |
| `divergencias_em_alta` | Taxa acima do dobro da mediana das últimas 24 execuções (mín. 3 divergências) | Taxa acima de 15% (mín. 3 divergências)                  |
| `cobertura_caiu`       | Plataforma integrada com menos de 50% verificados (mín. 5 abertos)            | Menos de 20%                                             |

Por que esses números:

- **3 h** é a garantia do feed: depois disso o edital sem conferência sai
  da busca. A incremental roda de hora em hora, então 2 h já é uma rodada
  perdida.
- **15% de divergência**: a linha de base da BLL/BNC em 22/11/2026 foi 5 de
  70 (7%, `docs/qualidade-do-feed/2026-11-22-comparacao-origem.json`).
  Divergência não é falso aberto: o Shoyu já tira o edital do feed quando a
  origem diz "não aceitando". Ela mede o quanto o PNCP está errado, e
  quanto o feed depende da origem para não errar.
- **Cobertura de 50%**: a confirmação "aceitando" vale 3 h; com a
  conferência na origem rodando toda hora, quase todos os abertos de uma
  plataforma integrada ficam confirmados. Abaixo da metade, a conferência
  parou ou o leitor da página quebrou.

## Procedimentos de recuperação

<a id="coleta-atrasada"></a>

### Coleta atrasada

**Sintoma:** `coleta.ultimaIntegra.atrasoS` alto. No crítico, a busca já
está esvaziando (`exclusoes.porMotivo.sem_conferencia_recente` sobe).

1. Veja se o workflow "Coleta de editais" rodou na última hora (aba
   Actions). Runner self-hosted parado é a causa mais comum: confira o
   serviço do runner na máquina do Shoyu.
2. Veja se o servidor responde: `curl localhost:3000/api/v1/status`.
3. Rode a rodada à mão: `npm run coleta:agendar -- --uma-vez` (ou "Run
   workflow" com o modo `incremental`).
4. Se `ultimaIntegra` é muito antiga (dias), a incremental pede uma janela
   grande ao PNCP; prefira a completa (`MODO_DA_COLETA=completa node
infra/scripts/disparar-coleta.js`) e depois a revalidação
   (`MODO_DA_COLETA=revalidacao`).
5. Se as coletas terminam mas nunca íntegras, siga [Falha parcial](#falha-parcial).

<a id="coleta-cortada"></a>

### Coleta cortada

**Sintoma:** `coleta.ultima.situacao = "em_andamento"` há mais de 1 h. A
completa roda em lotes de `PAGINAS_POR_CHAMADA` páginas; se o processo que
chama o cron morreu, a linha fica sem `finalizada_em`.

1. Confira se o job do workflow ainda está rodando (a completa leva de 1 a
   3 h). Se estiver, espere.
2. Se não, retome do ponto em que parou: `GET
/api/v1/cron?coletaId=<id>&paginaInicial=<paginas_coletadas + 1>` (ver
   "Coleta em lotes" no README) ou dispare uma completa nova.
3. A linha cortada fica como rastro; não apague.

<a id="falha-parcial"></a>

### Falha parcial

**Sintoma:** `coleta.ultima.integra = false` com `paginasComErro` ou
`editaisComErro`, ou `interrompida = true`.

1. Veja o detalhe: `SELECT detalhes_dos_erros, recusas_429,
tempos_esgotados FROM coletas ORDER BY iniciada_em DESC LIMIT 1;`
2. Muitos `recusas_429` ou `tempos_esgotados`: o PNCP está limitando.
   Diminua `PAGINAS_POR_CHAMADA` e não rode coletas em paralelo (o PNCP
   devolve 429 com mais de 2 chamadas ao mesmo tempo).
3. Editais com erro (`numeroControlePNCP` no detalhe): itens e arquivos
   ficam pendentes (`detalhes_coletados_em` null), o edital ganha
   `detalhes_falhou_em` e vai para o fim da fila de detalhes: a próxima
   Onda 2 tenta de novo depois dos outros. Se o mesmo edital falha sempre,
   abra um caso com o JSON cru (`docs/qualidade-do-feed/baixar-do-pncp.mjs`).
   Para ver quais: `SELECT numero_controle_pncp, detalhes_falhou_em FROM
editais WHERE detalhes_falhou_em IS NOT NULL;`
4. Uma incremental não íntegra não renova as conferências em bloco: os
   editais que ela não trouxe envelhecem. Rode a revalidação
   (`MODO_DA_COLETA=revalidacao`) para não esvaziar o feed.
5. No crítico (3 seguidas), trate como [Coleta atrasada](#coleta-atrasada):
   a garantia do feed está vencendo.

<a id="feed-sem-garantia"></a>

### Feed sem garantia

**Sintoma:** muitos editais com prazo aberto fora do feed por
`sem_conferencia_recente`.

1. Quase sempre é consequência de coleta atrasada ou com falha: veja os
   alertas acima primeiro.
2. Se a coleta está em dia, rode a revalidação, que consulta um por um os
   abertos sem conferência recente: `MODO_DA_COLETA=revalidacao` (com
   `limite` maior, se precisar).
3. Se a revalidação não baixa o número, os editais podem ter sumido da
   listagem do PNCP (`conferencias.sumiu_da_listagem_em`): confira alguns
   na página pública do PNCP.

<a id="divergencias-em-alta"></a>

### Divergências em alta

**Sintoma:** mais editais "não aceitando" na origem com o PNCP dizendo que
ainda recebem proposta.

1. Veja em que plataforma: `origem.porPlataforma[].divergencias`.
2. Confira com a tela que o fornecedor vê:
   `node docs/qualidade-do-feed/comparar-origem.mjs` (Chromium). Se o Shoyu
   e a tela concordam, a divergência é do PNCP: nada a corrigir no Shoyu,
   e esses editais já estão fora do feed.
3. Se o Shoyu e a tela discordam, o leitor da plataforma
   (`models/fase-na-origem.js`) está lendo errado: guarde a página como
   fixture, escreva o teste e corrija.
4. Divergência em alta numa plataforma **sem integração** não aparece aqui;
   se o padrão do PNCP piorou de forma geral, refaça a amostra (abaixo).

<a id="cobertura-caiu"></a>

### Cobertura caiu

**Sintoma:** plataforma integrada com poucos editais confirmados na origem.

1. Veja por que as tentativas não confirmaram:
   `origem.porPlataforma[].motivos24h` (`bloqueado`, `limite_de_consulta`,
   `formato_desconhecido`, `fase_desconhecida`, `timeout`...).
2. `formato_desconhecido` ou `fase_desconhecida` em massa: a plataforma
   mudou a página. Abra uma página no navegador, guarde como fixture e
   ajuste o leitor.
3. `bloqueado` ou `limite_de_consulta`: a plataforma está barrando. Aumente
   o intervalo entre conferências; não contorne captcha.
4. Confira se o passo "Conferência na origem" do agendador está rodando
   (`MODO_DA_COLETA=origem`).

## A amostra conferida

A medição automática diz se a coleta está em dia e coerente; não diz se o
que ficou no feed está de fato aberto na plataforma. Para isso há a amostra
conferida à mão, com os resultados em
[qualidade-do-feed/README.md](qualidade-do-feed/README.md).
