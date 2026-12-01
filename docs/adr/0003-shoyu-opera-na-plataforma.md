---
status: accepted
---

# O Shoyu opera na plataforma em nome da empresa

O Shoyu passa a enviar a Proposta, a acompanhar a disputa e a habilitação e a deixar o lance automático pronto na plataforma de origem, em nome da empresa. Antes ele só montava a Proposta, e a empresa enviava. Nenhuma plataforma tem API para o fornecedor enviar proposta, anexar documento ou dar lance. Por isso o Shoyu entra como a própria empresa entraria: uma sessão autenticada no navegador, numa máquina virtual isolada, com a credencial guardada num cofre. O motivo é levar o produto até o fim do caminho: a empresa não perde edital por esquecer o prazo nem por não saber operar a plataforma. Esta ADR substitui três trechos da ADR 0002:

- "a empresa envia";
- "enviar em nome da empresa foi rejeitado";
- "o Shoyu só responde".

## Decisões que vêm junto

- **Ordem de entrega**:
  1. o resultado pelo PNCP;
  2. o acompanhamento da disputa e da habilitação;
  3. o envio da Proposta;
  4. o lance.
- **Compras.gov.br primeiro.** BLL e BNC vêm depois.
- **Credencial**: por padrão, o gov.br do próprio Usuário, guardado num cofre, para o Shoyu logar de novo sem depender do celular dele.
  - O código do segundo fator só sai do aplicativo gov.br: não há o que guardar. O Shoyu aprova o primeiro login no celular do Usuário e o navegador dele vira dispositivo confiável; se o gov.br pedir o código de novo ou mostrar captcha, o Shoyu para e chama a pessoa (atualização de 01/12/2026, issue #69, `docs/cofre.md`).
  - Como opção mais segura, a empresa pode cadastrar como colaborador do CNPJ um CPF que só abre as licitações.
  - O Usuário recebe um aviso claro do acesso que está concedendo.
  - Nunca entra o CPF de alguém da equipe do Shoyu.
- **Aprovação**: o Shoyu só envia a versão da Proposta que a empresa aprovou. Qualquer mudança, inclusive o edital retificado, pede um novo "aprovo".
  - O envio acontece logo depois do "aprovo".
  - Uma nova Aprovação substitui a proposta enviada até a abertura da sessão.
- **Lance**: o Shoyu usa o lance automático oficial do Compras.gov.br, com o Piso de cada item como valor mínimo.
  - Sem Piso, não há lance automático naquele item.
  - O Piso pode mudar durante a sessão.
- **Na disputa**, nada acontece sem a pessoa aprovar: anexar documentos na convocação, responder ao pregoeiro e registrar intenção de recurso.
  - Se a sessão cair ou a tela mudar, o Shoyu para e chama a pessoa. Ele não repete nem adivinha nenhuma ação.
- **Tudo fica gravado**: cada ação na plataforma é registrada, com a tela, e a empresa vê o histórico no painel. A responsabilidade pelo que é enviado e pelo resultado continua sendo da empresa.
- **O Shoyu passa a mandar mensagem primeiro**, só em eventos com prazo ou resultado: convocação, pedido de documento, inabilitação, prazo de recurso e resultado. Até existir o número do WhatsApp, o aviso vai por e-mail e no painel.
- **Funil**: ganha as etapas Disputa e Habilitação e anda sozinho com o que o Shoyu vê no PNCP ou na sessão. A pessoa pode corrigir.
- **Cobrança**: o resultado pelo PNCP é grátis. O acompanhamento da disputa, o envio e o lance são pagos.

## Opções consideradas

- **CPF de um operador do Shoyu, cadastrado como colaborador da empresa**: rejeitada. Transformaria o Shoyu numa assessoria de licitação, com pessoas da equipe respondendo pelos atos de cada cliente.
- **Extensão no navegador da própria pessoa** (a credencial nunca sai da máquina dela): rejeitada. O envio, o acompanhamento e o relogin dependeriam de o computador dela estar ligado.
- **Integra Compras (API do Serpro) para acompanhar a disputa**: dispensado. Logado como a empresa, o Shoyu vê o chat, as convocações e a habilitação na própria sessão, sem pagar outra integração.
- **Motor de lance próprio** (estratégia em vez do valor mínimo oficial): fica como aposta separada, só depois de um teste controlado numa disputa de valor baixo. O Serpro já bloqueou robôs, e o TCU tratou o lance em frações de segundo como quebra de isonomia (Acórdão 2.601/2011).

## Consequências

- **O lançamento para clientes fica bloqueado** até existirem três coisas: um parecer jurídico sobre a operação, termos de uso com mandato explícito (a empresa autoriza o Shoyu a agir como seu representante, IN SEGES/ME 73/2022, art. 13, III) e uma análise de LGPD sobre a guarda da credencial. O desenvolvimento não espera.
- **O cofre passa a guardar o acesso ao gov.br inteiro de cada Usuário**, que abre também INSS, Receita e imposto de renda. Um vazamento expõe muito mais do que as licitações. O cofre e a máquina virtual viram a parte mais sensível do sistema.
- **Sem API oficial**, a automação quebra quando a plataforma muda a tela. Por isso existe a regra de parar e chamar a pessoa.
