# Handoff provisório da leitura de exigências do edital

O Shoyu podia salvar `lidas` em `editais.exigencias` mesmo quando descartava parte da resposta da IA. A regra aprovada é rejeitar a leitura se, após a segunda tentativa, ainda houver exigências não confirmadas. A falha usa o tratamento de erro existente, e uma nova tentativa pode ler e gravar o resultado.

## Base e estado da entrega

O trabalho foi feito sobre a `main` no commit `69ff6c30da9bf1bf92ab0df6c7ba8e87df731bdd`. A branch deste handoff contém o documento e o [patch da correção e dos testes](shoyu-corrige-leitura-incompleta.patch). A correção foi executada e validada localmente. Ela ainda precisa ser aplicada e revisada no ambiente de destino.

## Reprodução e resultado do TDD

`tests/integration/models/exigencias/ler.test.js` cria um edital com PDF sintético. O download e a IA são simulados. O PDF contém o trecho da certidão federal, na página 1. A IA devolve cinco exigências nas duas chamadas. Uma cita o PDF e quatro têm trechos ausentes, embora seus outros campos sejam válidos.

O teste chama `exigencias.ler(id)` e consulta `editais.exigencias` no Postgres. Antes da correção, a promessa resolvia com `situacao: "lidas"` e apenas a certidão federal. Depois, rejeita com `ErroIaIndisponivel` e a coluna continua nula. Uma chamada posterior recebe uma resposta válida, preserva os trechos e as páginas da certidão e do balanço, e grava `lidas`.

## Mudanças no código

- `models/exigencias.js` mantém a revisão da IA quando a primeira resposta tem descartes ou formato inválido. Se a revisão continuar inválida, a leitura lança erro antes de gravar. Também rejeita a revisão que afirma não haver exigências após a primeira tentativa confirmar uma.
- O endpoint `POST /api/v1/editais/[id]/exigencias` já converte `ErroIaIndisponivel` em HTTP 503 com mensagem para tentar novamente.
- A versão da leitura subiu de 2 para 3. A página do edital e a API de detalhe ocultam resultados de versões antigas. A busca também ignora versões desatualizadas ao montar a contagem de documentos. A próxima leitura válida substitui o valor antigo no banco.
- `sem_exigencias` continua disponível para uma resposta válida e coerente indicando que o documento não contém exigências.

## Como retomar em outro ambiente

Baixe o patch vinculado acima. Em uma cópia limpa do commit base, valide e aplique com `git apply --check shoyu-corrige-leitura-incompleta.patch` e `git apply shoyu-corrige-leitura-incompleta.patch`. Se o ambiente estiver em outro commit, confira os conflitos antes de aplicar.

Com Node 24, dependências instaladas com `npm ci`, Postgres 17 e `.env.development` local, rode a regressão isolada:

```bash
npm test -- --runTestsByPath tests/integration/models/exigencias/ler.test.js \
  -t 'quatro exigências continuam'
```

Para repetir a validação completa, deixe o Next.js rodando com `npm run dev` na porta 3000 e execute:

```bash
npm test -- --runTestsByPath \
  tests/unit/models/exigencias.test.js \
  tests/integration/models/exigencias/ler.test.js \
  'tests/integration/api/v1/editais/[id]/get.test.js' \
  'tests/integration/api/v1/editais/[id]/exigencias/post.test.js' \
  'tests/integration/api/v1/empresas/[cnpj]/oportunidades/get.test.js' \
  'tests/integration/pages/editais/[id].test.js'
```

Resultado observado localmente: **113 testes passaram em 6 suítes**. O cenário da regressão usa IA simulada e banco real. O Playwright não fez parte desta rodada.

## Limite da validação

A correção impede que descartes detectados sejam tratados como uma leitura concluída. A cobertura da extração ainda precisa ser medida em editais reais. Uma exigência que o modelo omite sem sinalizar pode passar despercebida. Também permanece o limite de 40 exigências por resposta. Para avaliar cobertura, compare a saída com uma lista de referência revisada por uma pessoa, incluindo os anexos relevantes.
