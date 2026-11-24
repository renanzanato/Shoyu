# Padrões de código

Lido na revisão (skill code-review). Só o que é julgamento: o que dá para
conferir sozinho vira teste ou regra do ESLint (`npm run check`, CI
Qualidade).

## Atualização otimista

A tela muda na hora e a API grava depois. Se a gravação falha, reverta só o
que aquela chamada mudou, com `setState` funcional sobre o estado atual (ex.:
`comoEstava` em `models/painel.js`, usada por `gravarNoFunil` em
`pages/app.js`). Restaurar uma cópia do estado inteiro, tirada antes da
chamada, apaga o que mudou enquanto ela estava no ar.

## Código que vai para o navegador

`components/` e os models que eles importam rodam no navegador. A regra pura
que o painel e o servidor dividem fica num model sem `infra/` (ex.:
`models/exigencias-lidas.js`), e o model do servidor importa dele, em vez de
o painel copiar a regra. A guarda `tests/unit/codigo-do-navegador.test.js`
confere o alcance; a revisão confere que a regra não foi duplicada.

## Guardas

Guarda é o teste que varre o código em vez de chamar uma função
(`tests/unit/copy.test.js`, `componentes-usados`, `models-usados`,
`codigo-do-navegador`, `visual-unificado`). Uma guarda que não acha nada
passa sem conferir nada, então:

- Toda varredura e todo filtro dela têm uma autoverificação: um teste que
  confere que eles enxergam arquivos de verdade (ex.: "a varredura enxerga
  as páginas"). Regra nova com filtro novo ganha a autoverificação junto.
- Guarda nova é vista falhando antes do commit: uma violação de propósito,
  num arquivo descartável, e a falha diz onde está o problema.
