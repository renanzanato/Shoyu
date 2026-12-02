# Pagamento

Dois Planos (`models/planos.js`):

| Plano    | Preço         | Como                                     |
| -------- | ------------- | ---------------------------------------- |
| Gratuito | R$ 0          | Toda empresa, sem Assinatura em dia      |
| Pago     | R$ 90 por mês | Assinatura em dia, por cartão, no Stripe |

## O que cada Plano libera

Como a ADR 0003 decidiu: o resultado pelo PNCP é grátis; o acompanhamento
da disputa, o envio e o lance são pagos. Tudo o que é pago passa pelo Shoyu
operando na plataforma, e a trava fica nas duas portas dela, em
`models/sessao-na-plataforma.js`:

- `entrar` recusa no gratuito (`ErroDoPlano`, 402 na rota) antes de abrir o
  cofre ou o navegador.
- `operar` não começa no gratuito (`plano_gratuito`): o aprovo de uma
  Pendência responde 409 e a Pendência continua aberta, para aprovar de
  novo depois de assinar.
- O cron da sessão pública só escolhe empresas no pago
  (`noPlanoPagoEmSql` em `models/assinatura.js`).

Ver a sessão, guardar a credencial e o resto do painel continuam livres.
Assinatura cancelada ou vencida volta ao gratuito na hora: a próxima
leitura ou envio já não acontece.

## Como funciona

```
painel                         Shoyu                           Stripe
  | POST /assinatura            |                                 |
  |---------------------------->| cria o Checkout (só cartão,      |
  |<-- { endereco }             |   empresa nos metadados) ------->|
  | a pessoa paga na página do Stripe ---------------------------->|
  |<-- volta para /app?assinatura=feita#acesso (não libera nada)    |
  |                             |<---- POST /api/v1/webhooks/stripe
  |                             | confere a Stripe-Signature,      |
  |                             | grava a situação da Assinatura   |
  | GET /assinatura             |                                 |
  |---------------------------->| { situacao, liberada }          |
```

- **O cartão nunca passa pelo Shoyu.** Ele é digitado no Stripe Checkout,
  e trocar cartão, ver as faturas e cancelar ficam no portal do Stripe
  (`/api/v1/minha-empresa/assinatura/portal`). Assim o Shoyu fica no nível
  mais leve do PCI DSS (SAQ A).
- **Só o webhook muda a Assinatura.** A volta do checkout é um endereço que
  qualquer um digita.
- **Webhook assinado.** O Stripe assina `<t>.<corpo cru>` com HMAC-SHA256 e
  o segredo do endpoint. O Shoyu confere em tempo constante e recusa
  assinatura com mais de 5 minutos (reenvio gravado). Sem
  `STRIPE_WEBHOOK_SECRET`, recusa tudo.
- **Cada evento conta uma vez.** O id vai para `eventos_do_stripe` na mesma
  transação que grava a Assinatura. Se a gravação falha, o Stripe reenvia, e
  o evento volta a valer.
- **Fora de ordem.** O Stripe não garante a ordem dos eventos. A Assinatura
  guarda a hora do evento que a gravou, e um evento mais velho não
  sobrescreve. O fim de uma assinatura antiga não derruba a nova em dia.
- **Em dia** (`liberada`): `active`, `trialing` e `past_due`. `past_due` é a
  cobrança recusada que o Stripe ainda está tentando: a empresa não perde o
  acesso no meio de uma disputa por um cartão recusado uma vez. As
  tentativas e o que acontece no fim delas se configuram no Stripe
  (Billing → Revenue recovery).
- **O preço mostrado é o cobrado.** O valor fica no Stripe
  (`STRIPE_PRECO`), e o painel mostra o de `models/planos.js`. Antes de
  abrir o checkout, o Shoyu lê o preço no Stripe e só segue se ele for
  R$ 90,00, em BRL, mensal e ativo; senão, 503 e o detalhe no log. Mudar o
  preço é mudar os dois: um preço novo no Stripe (preço no Stripe não se
  edita) e `CENTAVOS_POR_MES`.
- **Clique duplo.** O checkout leva uma chave de idempotência por empresa e
  minuto: dois cliques abrem o mesmo checkout.

## Configurar

1. No painel do Stripe (comece pelo modo de teste), crie o produto e um
   **preço recorrente mensal de R$ 90,00 em BRL**. O id (`price_...`) vai em
   `STRIPE_PRECO`.
2. Em **Developers → API keys**, crie uma **chave restrita** com escrita em
   Checkout Sessions e Customer Portal (e leitura no resto). Ela vai em
   `STRIPE_SECRET_KEY`.
3. Em **Settings → Billing → Customer portal**, ative o portal: trocar
   cartão, ver as faturas e cancelar.
4. Em **Developers → Webhooks**, cadastre
   `<SHOYU_URL>/api/v1/webhooks/stripe` com os eventos
   `checkout.session.completed`, `customer.subscription.created`,
   `customer.subscription.updated`, `customer.subscription.deleted` e
   `invoice.paid`. O segredo do endpoint (`whsec_...`) vai em
   `STRIPE_WEBHOOK_SECRET`.
5. No desenvolvimento, sem endereço público:
   `stripe listen --forward-to localhost:3000/api/v1/webhooks/stripe`
   mostra um `whsec_...` próprio para o `.env.development`.

## Falta

- **Nota fiscal (NFS-e).** O Stripe não emite NFS-e. O `invoice.paid` já
  chega e fica anotado; falta escolher o emissor (NFE.io, Focus NFe...),
  conforme o município do CNPJ do Shoyu, e emitir a nota nele.
