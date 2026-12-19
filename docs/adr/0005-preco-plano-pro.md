# ADR 0005 — Preço do plano Pro: R$ 297/mês

- **Status:** aceita
- **Data:** 2026-12-19
- **Decisor:** Renan
- **Issue relacionada:** #146

## Contexto

O preço do plano Pro era uma decisão pendente do Renan. O modelo
`models/plano-pro.js` já lia o preço configurado da variável de ambiente
`SHOYU_PLANO_PRO_PRECO_CENTAVOS` e, sem ela, tratava o preço como pendente
(`null`), sem inventar valor.

## Decisão

O plano Pro do Shoyu custa **R$ 297/mês no total**.

Em produção, isso corresponde a `SHOYU_PLANO_PRO_PRECO_CENTAVOS=29700`,
configurada no ambiente **Production** do projeto `shoyu-app` na Vercel em
2026-12-19. A variável passa a valer a partir do próximo deploy de produção
após a sua criação.

## Limites desta decisão

- Esta decisão registra e configura o preço; ela **não ativa cobrança real**.
- Nenhum cartão foi cadastrado e nenhum produto pago foi criado em provedor
  de pagamento.
- A issue #146 permanece aberta: os critérios de homologação da cobrança
  continuam pendentes e não são alterados por este registro.
