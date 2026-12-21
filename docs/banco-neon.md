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
