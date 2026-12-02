---
status: accepted
---

> Os trechos "o Shoyu só responde" e "o Shoyu monta e a empresa envia" foram substituídos pela [ADR 0003](0003-shoyu-opera-na-plataforma.md).

# WhatsApp first

O WhatsApp passa a ser o canal principal do Shoyu: pela conversa, a pessoa informa o CNPJ, vê as oportunidades, escolhe em quais participar, sabe o que falta de documento e recebe a Proposta montada, com os links e o caminho para enviar na plataforma de origem. A web (`/app`) continua no ar e completa para quem preferir. O motivo é deixar o produto simples o bastante para o momento aha (a Proposta pronta) chegar rápido, sem a pessoa precisar aprender um painel. Isto substitui o trecho da ADR 0001 que deixava "chat com IA/WhatsApp" escondido até a Camada 2.

## Decisões que vêm junto

- **Conversa mista**: a IA entende texto livre; toda ação que muda algo (Funil, dados) é confirmada com botão.
- **O Shoyu só responde** no MVP: nada de mensagem iniciada por ele (templates pagos da Meta). O Funil anda quando a pessoa diz, por exemplo "enviei".
- **Nenhum PDF passa pelo WhatsApp**, nem entrando nem saindo. Documento que falta e Proposta pronta vão por link para a web.
- **Proposta**: o Shoyu monta e a empresa envia. Enviar em nome da empresa foi rejeitado (credencial gov.br/certificado em cada plataforma e risco jurídico). Os preços vêm todos de uma vez em texto, com confirmação; edital com muitos itens vai para a página de proposta na web.
- **Dados que se repetem** na Proposta (endereço, representante, dados bancários) ficam nas configurações da Empresa, são reaproveitados e confirmados na conversa a cada Proposta. Antes não eram guardados.
- **Um Usuário por Empresa**. Outra pessoa com um CNPJ que já tem Usuário vê só a prévia pública. Quem entra pelo Google é convidado a ligar o WhatsApp, mas pode recusar e usar só a web.
