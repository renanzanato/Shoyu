# Banco no Neon gratuito

Medição de 20/12/2026 no projeto `shoyu-banco` (Postgres 18, São Paulo): 1,04 GB usados, limite de 1 GB do plano gratuito estourado, histórico de 34 MB, sem snapshots e sem branch extra. As tabelas grandes eram `itens` (495 MB, 1,06 milhão de linhas), `editais` (372 MB, 63,5 mil), `arquivos` (55 MB) e `conferencias_na_origem`/`conferencias` (61 MB somadas).

## Alternativas gratuitas avaliadas

| Opção              | Gratuito real                                 | Serve?                                                                                                       |
| ------------------ | --------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Supabase           | 500 MB de banco                               | Não: metade do uso atual.                                                                                    |
| Aiven PostgreSQL   | 1 GB, sem pooling, indicado para não-produção | Não: menor que o uso atual.                                                                                  |
| Render Postgres    | 1 GB, expira em 30 dias no gratuito           | Não: expira.                                                                                                 |
| CockroachDB        | créditos de teste por 30 dias                 | Não: não é gratuito permanente e não é Postgres.                                                             |
| Turso              | 5 GB                                          | Não sem reescrever: é SQLite, e o código usa SQL de Postgres em todo lugar.                                  |
| Outro projeto Neon | 1 GB por projeto, até 100 projetos            | Só dividindo os dados entre projetos, com joins e transações quebrados: risco alto para ganhar o mesmo teto. |

Conclusão: não há alternativa gratuita segura que caiba sem pagar e sem perder dado. O caminho é liberar espaço no próprio Neon e parar de encher.

## O que sai, sem apagar dado útil

O JSON bruto do PNCP (`dados_pncp`) duplicava as colunas normalizadas: editais 96 MB, arquivos 32 MB, atos 10 MB e resultados o restante, cerca de 140 MB no total. Nenhuma tela lê esse bruto, exceto `itens` (só `temResultado`/`situacaoCompraItem`, já mínimo) e `atos_da_compra` (só `niFornecedor`). O bruto continua recuperável na fonte pública pelo `numero_controle_pncp`.

A coleta passou a gravar só o mínimo (`{}` ou a chave lida), então o banco para de crescer por esse caminho. Para o que já está gravado:

1. Actions > **Liberar espaço no Neon** > modo `dry-run`: mede e mostra o que sairia, sem alterar nada.
2. Mesmo workflow, modo `aplicar`: faz `pg_dump` completo e guarda como artefato por 7 dias, enxuga o bruto e roda `VACUUM (ANALYZE)`. Sem `VACUUM FULL`, que reescreve a tabela e incha o histórico do Neon.
3. O Neon devolve o espaço do histórico em até 6 horas (janela do gratuito). Confira no console depois desse prazo.

Rollback: restaurar o artefato `backup-neon-antes-da-limpeza` com `pg_restore`, ou voltar o ponto no tempo no console do Neon dentro da janela de 6 horas. Nenhuma linha é apagada: só a coluna duplicada encolhe.

Se voltar a apertar, o próximo passo é retenção combinada com o Renan (por exemplo, editais encerrados há muito tempo), nunca apagar por conta própria: histórico de preços e resultados é o produto.

## Recaída de 21/12/2026 e o que mudou no código

Às 09:56 de 21/12/2026, depois da janela de histórico da limpeza, a Neon avisou de novo 100% de 1,07 GB. Duas causas no código voltavam a encher o banco:

- `arquivos` ainda gravava o JSON bruto inteiro do PNCP a cada hidratação, diferente de `editais`, `itens`, `atos_da_compra` e `resultados_dos_itens`. Agora grava `{}`.
- Itens e arquivos inalterados eram reescritos a cada hidratação (`atualizado_em = now()` sempre), gerando linha morta e histórico sem mudar dado. Agora a atualização só acontece quando alguma coluna muda de verdade.

Para medir sem apagar nada: o dry-run de **Liberar espaço no Neon** mostra tamanho lógico, tabelas maiores, bruto que sobrou e prova de escrita em transação desfeita; `infra/scripts/inventario-neon.js` detalha índices, linhas mortas, últimas coletas e conferência na origem; e `GET /api/v1/status` expõe `dependencias.banco.tamanhoMb` e `tabelasMaiores`. O tamanho lógico não inclui o histórico do Neon, que soma por cima dentro da janela de 6 horas.

## Alternativas ao Neon, com o uso real do Shoyu (21/12/2026)

Uso medido e estimado do Shoyu: banco lógico de 967 MB antes da limpeza de 20/12 (itens 495 MB e 1,06 milhão de linhas, editais 372 MB e 63,5 mil linhas, arquivos 55 MB, conferências 61 MB somadas), 27.156 editais abertos com garantia na coleta de 20/12, conferência na origem de até 750 editais por hora (250 por plataforma), coleta incremental de hora em hora gravando cabeçalho e conferência por edital visto, sessão pública a cada 5 minutos e MCP/painel por cima. Só a conferência na origem, no teto, são 750 escritas por hora, cerca de 540 mil comandos por mês, sem contar coleta, sessão pública, painel e MCP. Recursos de Postgres usados: tsvector com GIN e unaccent na busca, jsonb, arrays, uuid, índices únicos compostos e transações.

| Rota                                                                               | Cabe?                     | Por quê                                                                                                                                                                                                                                                                                                                                                                                             |
| ---------------------------------------------------------------------------------- | ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Arquivar frio e manter quente no Neon                                              | Sim, como alívio          | Editais encerrados e os itens deles são o peso histórico; mover o frio para arquivo (object storage ou segundo projeto Neon de 1 GB) e manter só o quente no projeto atual compra fôlego sem reescrever. Segundo projeto quebra join e transação entre quente e frio, então serve para arquivo consultado à parte, não para tabela viva. Apagar do quente só com decisão do Renan e backup provado. |
| Prisma Postgres Free, 2 GB e 200 mil operações/mês                                 | Não                       | O tamanho cabe com folga, as operações não: só a conferência na origem no teto passa de 540 mil comandos por mês, mais de 2,5 vezes o limite, e cada comando SQL conta como uma operação, inclusive BEGIN e COMMIT. Caberia só cortando a conferência e a coleta a ponto de degradar o produto.                                                                                                     |
| Turso Free, 5 GB SQLite, 500 milhões de linhas lidas e 10 milhões escritas por mês | Não sem reescrever        | Tamanho e linhas cabem, mas é SQLite: tsvector, unaccent, jsonb, arrays, tipos e SQL de Postgres em todo o código teriam de ser refeitos, com risco em busca e coleta. É troca de dialeto, não de provedor.                                                                                                                                                                                         |
| Postgres próprio em VM gratuita ou barata                                          | Sim, é a saída estrutural | Oracle Always Free entrega VM ARM equivalente a 2 OCPU e 12 GB com 200 GB de disco sem custo, e uma VM Hetzner de 2 vCPU, 4 GB e 40 GB custa poucos euros por mês. Postgres roda igual, sem teto de 1 GB e sem limite de operações. O custo vira operação: backup automático para fora da VM, atualização, TLS, monitoramento e um ponto único de falha para cuidar.                                |

Recomendação: curto prazo, manter o Neon com as correções de escrita desta PR e preparar o arquivamento do frio; em paralelo, provar Postgres próprio em VM gratuita em ambiente separado, com restore do backup e coleta de teste, e só trocar produção depois dessa prova e da decisão do Renan. Prisma Free não resolve pelas operações e Turso não resolve sem reescrita.

## Rota gratuita diferente, decidida em 21/12/2026

Sem pagar nada, a rota é banco quente enxuto com o PNCP como fonte viva:

- Quente no Neon: editais abertos e recentes, usuários, chaves e estado operacional.
- Retenção automática na qualidade da coleta, de hora em hora: edital encerrado há mais de 30 dias e sem vínculo com usuário vira agregado em `historico_agregado` (mês, UF, modalidade, contagens e valores, base da probabilidade) e índice mínimo em `editais_arquivados`, e sai do quente com itens, arquivos, conferências e resultados. O detalhe volta sob demanda do PNCP pelo `numero_controle_pncp`. Bruto repetido não fica guardado: é reproduzível da fonte pública.
- Shard estático comprimido dos abertos: `infra/scripts/gerar-shard-editais.js` gera JSONL com gzip só com campos de busca e filtro e mede bruto, comprimido e bytes por edital. É a prova para publicar em armazenamento de objetos gratuito e consultar sem banco de editais quando a medição sustentar. Produção não troca de leitura sem essa prova comparada de tamanho, latência e frescor.
- Histórico frio em Parquet com DuckDB e segundo projeto Neon ficam como arquivo consultado à parte, não como tabela viva, porque quebram join e transação com o quente. Prisma Free não cabe nas operações e Turso exige reescrever o dialeto, como medido acima.
- Anthropic: o código já aceita como provedor opcional de IA em `infra/ia.js`, com padrão Gemini. Sem chave e crédito confirmados no ambiente, ela não vira dependência, porque a API é paga por token. Se um dia entrar, é camada de leitura sobre poucos candidatos filtrados pelo índice determinístico, com cache compacto e teto de custo, nunca substituto de armazenamento ou busca.
