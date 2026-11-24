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
