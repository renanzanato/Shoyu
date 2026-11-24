# Login

Sem cadastro e sem senha. A página `/entrar` tem dois botões:

- **Continuar com Google**: um clique, escolhe a conta e volta logado.
- **Continuar com WhatsApp**: abre a conversa com o Shoyu já com a mensagem
  `Quero entrar no Shoyu. Código: K7P2QX` escrita. A pessoa só toca em
  enviar e a página entra sozinha. Não digita telefone nem código.

Quem entra pela primeira vez já ganha a conta. A sessão fica num cookie
`httpOnly` (`shoyu_sessao`) e dura 30 dias desde a última visita.

Google e WhatsApp ainda são contas separadas, mesmo sendo a mesma pessoa.

## Por que o WhatsApp sai de graça

A Meta cobra as mensagens que a **empresa inicia** (templates, como um
código enviado por SMS ou WhatsApp). Mensagens que a **pessoa manda** para a
empresa e as respostas dentro de 24 horas não são cobradas. Por isso o
login inverte o sentido: em vez de o Shoyu mandar um código, a pessoa manda
o código para o Shoyu. O WhatsApp garante de que número a mensagem veio.

SMS não tem opção gratuita de verdade e ficou de fora por enquanto.

## Como funciona

```
navegador                      Shoyu                          WhatsApp (Meta)
   | GET /entrar                 |                                   |
   |---------------------------->| cria código + segredo             |
   |<-- página com o link wa.me  |   (segredo só no cookie)          |
   |    e cookie com o segredo   |                                   |
   | toca em "Continuar com WhatsApp" e envia a mensagem ----------->|
   |                             |<---- POST /api/v1/webhooks/whatsapp
   |                             | confere a assinatura da Meta e    |
   |                             | anota o telefone do código        |
   | GET /api/v1/login/whatsapp  |                                   |
   |---------------------------->| o segredo do cookie confere:      |
   |<-- 200 + cookie da sessão   | cria a conta (se nova) e a sessão |
```

- O código vale 10 minutos e uma vez só.
- Só o navegador que pediu (que tem o segredo do cookie) entra. Ver o
  código na tela de alguém não dá acesso à conta dessa pessoa.
- O webhook só aceita eventos assinados pela Meta com o segredo do app
  (`X-Hub-Signature-256`). Sem isso, qualquer um poderia dizer que é o
  telefone de outra pessoa.
- No banco ficam só os hashes do token da sessão e do segredo do login.

O Google usa o fluxo de código do OpenID Connect com PKCE, `state` e
`nonce` (em `models/login-google.js`).

## Configurar o Google

1. No [Google Cloud Console](https://console.cloud.google.com/apis/credentials),
   crie um projeto e configure a **tela de consentimento OAuth** (tipo
   "Externo", com os escopos `openid`, `email` e `profile`).
2. Em **Credenciais → Criar credenciais → ID do cliente OAuth**, escolha
   "Aplicativo da Web".
3. Em **URIs de redirecionamento autorizados**, coloque
   `<SHOYU_URL>/api/v1/login/google/callback`. Por exemplo
   `http://localhost:3000/api/v1/login/google/callback` no desenvolvimento.
   Use o endereço e a porta em que o Shoyu está rodando. Se a porta
   mudar, atualize `SHOYU_URL` e a URI autorizada e reinicie o Shoyu.
4. Copie o ID e a chave secreta para o `.env.development`:

```
SHOYU_URL=http://localhost:3000
GOOGLE_CLIENT_ID=...apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=...
```

Enquanto o app estiver "Em teste" no Google, só os e-mails cadastrados como
usuários de teste conseguem entrar. Para abrir a todos, publique o app. Com
só esses três escopos, o Google não exige verificação.

## Configurar o WhatsApp

> **Em espera.** A conta empresarial da Meta só fica liberada por volta de
> 29/11/2026. Até lá as variáveis `WHATSAPP_*` ficam vazias e `/entrar`
> mostra só o Google. O código e os testes do WhatsApp já estão prontos.

Precisa de um número que **não** esteja em uso no app do WhatsApp (pode
ser um chip novo ou um número fixo).

1. Em [developers.facebook.com](https://developers.facebook.com/apps), crie
   um app do tipo **Business** e adicione o produto **WhatsApp**.
2. Em **WhatsApp → Configuração da API**, adicione e verifique o número do
   Shoyu. Anote o **ID do número de telefone**.
3. Em **Configurações do app → Básico**, copie o **Segredo do app**.
4. Em **WhatsApp → Configuração → Webhook**, coloque:
   - URL de callback: `<SHOYU_URL>/api/v1/webhooks/whatsapp` (precisa ser
     HTTPS e público; no Codespaces, deixe a porta 3000 pública);
   - Token de verificação: o mesmo texto de `WHATSAPP_VERIFY_TOKEN`.

   Depois assine o campo **messages**.

5. Opcional: gere um **token de acesso permanente** (usuário do sistema no
   Business Manager, com a permissão `whatsapp_business_messaging`) para o
   Shoyu responder "Pronto, você entrou" na conversa. Sem ele o login
   funciona igual, só sem a resposta.

```
WHATSAPP_NUMERO=5511900000000          # só dígitos, com o 55
WHATSAPP_APP_SECRET=...                # Segredo do app
WHATSAPP_VERIFY_TOKEN=...              # openssl rand -hex 16
WHATSAPP_TOKEN=...                     # opcional
WHATSAPP_PHONE_NUMBER_ID=...           # opcional
```

Sem as variáveis do Google ou do WhatsApp, o botão correspondente não
aparece em `/entrar`.

## O que é de cada usuário

Um banco só para todos. Os editais e os dados públicos das empresas são de
todos; o que é de cada usuário fica na linha dele em `usuarios`:

- `empresa_id`: a empresa que ele acompanha (por enquanto, uma só). Quem
  entrou e já escolheu cai direto nos editais dela em `/`.
- `documentos_marcados`: o que ele marcou no checklist ("tenho", validade).
  Duas pessoas da mesma empresa não mexem nas marcações uma da outra.
  Trocar de empresa zera as marcações.

Buscar por CNPJ continua livre. Para acompanhar a empresa, precisa entrar.
Quem não entrou (ou olha uma empresa que não acompanha) segue com as
marcações só no navegador; ao acompanhar, as do navegador vão para a conta
se ela ainda não tiver nenhuma.

## Rotas

| Rota                                 | O que faz                                            |
| ------------------------------------ | ---------------------------------------------------- |
| `GET /entrar`                        | Página de login (quem já entrou vai para `/app`)     |
| `GET /api/v1/login/google`           | Manda ao Google                                      |
| `GET /api/v1/login/google/callback`  | Volta do Google, abre a sessão                       |
| `POST /api/v1/login/whatsapp`        | Novo código (quando o anterior expira)               |
| `GET /api/v1/login/whatsapp`         | A mensagem chegou? 202 espera, 410 expirou, 200 ok   |
| `GET/POST /api/v1/webhooks/whatsapp` | Verificação e eventos da Meta                        |
| `GET /api/v1/sessao`                 | Quem entrou (`{ usuario }`), renova a sessão         |
| `DELETE /api/v1/sessao`              | Sair                                                 |
| `GET /api/v1/minha-empresa`          | A empresa e as marcações de quem entrou (401 sem)    |
| `PUT /api/v1/minha-empresa`          | `{ cnpj }`: passa a acompanhar essa empresa          |
| `DELETE /api/v1/minha-empresa`       | Deixa de acompanhar (apaga as marcações)             |
| `PUT /api/v1/minha-empresa/marcados` | `{ marcados }`: troca as marcações (409 sem empresa) |
