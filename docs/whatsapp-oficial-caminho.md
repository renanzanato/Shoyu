# WhatsApp oficial: caminho e pendencias

Preparacao em codigo, sem comprar numero, sem cartao e sem conta paga. Compra depende de aprovacao do Renan com preco na tela.

## Ja existe

- Login pelo WhatsApp e webhook HMAC da Meta (`infra/whatsapp.js`).
- Alerta so em prazo/resultado (ADR 0003), template de utilidade em `models/alerta-whatsapp.js`, envio Cloud API em `infra/whatsapp.js`. Sem variaveis, nada envia.
- Variaveis (valores fora do repo): WHATSAPP_NUMERO, WHATSAPP_APP_SECRET, WHATSAPP_TOKEN, WHATSAPP_PHONE_NUMBER_ID, WHATSAPP_VERIFY_TOKEN.

## Custos oficiais (Meta)

Cobranca por mensagem entregue, categoria e pais; servico e utilidade dentro da janela de 24h sem cobranca; fora da janela so template aprovado. Tabela BRL no CSV oficial da pagina de precos, muda com aviso de 30 dias: conferir antes de precificar. Enquadrar como servico especifico de compras do governo, nao IA generica.

## Numero verificado, nada comprado

Salvy numero virtual movel: R$ 29,90/mes por linha, ideal para API oficial da Meta, ativacao em segundos, codigo por SMS no painel/webhook, sem chip/dados/ligacao. Alternativa: numero proprio direto na Cloud API, sem BSP, se nao estiver ativo no app comum.

## Falta e depende do Renan

1. Conta/portifolio Meta do app Shoyu e produto WhatsApp adicionado.
2. Verificacao da empresa, nome de exibicao e pagamento na Meta.
3. Aprovar compra do numero com preco na tela e verificar na WABA.
4. Criar/aprovar os tres templates de utilidade.
5. Variaveis em producao sem secret no repo.
