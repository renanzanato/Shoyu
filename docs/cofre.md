# Cofre da credencial do Compras.gov.br

Como o Shoyu guarda o acesso que o Usuário entrega para operar no
Compras.gov.br em nome da empresa (issue #69, ADR 0003).

## O que se guarda

- **Tipo**: `govbr` (o gov.br do próprio Usuário, o padrão) ou
  `colaborador` (um CPF que a empresa cadastra como colaborador do CNPJ no
  Compras.gov.br, que só abre as licitações: a opção mais segura). Nunca o
  CPF de alguém da equipe do Shoyu.
- **CPF e senha**, juntos, cifrados. Nada mais da credencial fica no banco.
- **Quando o aviso de acesso foi aceito** e quando a credencial foi
  guardada.

O segundo fator **não** fica no cofre. O código do gov.br só sai do
aplicativo oficial, no celular do Usuário: não há semente TOTP para
guardar. Por isso a sessão (próxima entrega) entra uma vez com a aprovação
no celular e marca o navegador do Shoyu como **dispositivo confiável** do
gov.br. Daí em diante, ela reloga sozinha com o CPF e a senha do cofre. Se
o gov.br pedir o código de novo ou mostrar o desafio anti-robô, o Shoyu
para e chama a pessoa. Ele não contorna captcha.

## Como se cifra

- AES-256-GCM (`infra/cofre.js`), com um IV novo a cada gravação.
- A chave é `COFRE_CHAVE`: 32 bytes em base64 (`openssl rand -base64 32`),
  só no ambiente, nunca no banco nem no repositório. Quem tem só o banco
  não abre nada.
- O dado autenticado é `credencial:<usuario_id>:<empresa_id>`: uma
  credencial copiada para outra linha não abre.
- Sem a chave, ou com outra chave, a API responde 503 com uma mensagem
  neutra; o detalhe vai só para o log do servidor, sem nada da credencial. **Trocar a chave invalida todas as credenciais
  guardadas**: os Usuários precisam guardar de novo.

## De quem é

A credencial é de quem a entregou, para a empresa que ele acompanha
(`credenciais`, chave `usuario_id` + `empresa_id`). Escolher a empresa não
prova que a pessoa é dela, como nos documentos: outro Usuário que escolha o
mesmo CNPJ não vê nem apaga.

## Revogar

`DELETE /api/v1/minha-empresa/credencial` apaga a linha (DELETE de verdade,
sem cópia), sem precisar abrir o cofre: apaga mesmo com a chave trocada.
Deixar de acompanhar a empresa, ou trocar por outra, também apaga a
credencial da anterior (`models/empresa-do-usuario.js`): senão ela ficaria
no cofre sem como apagar pelo painel. Se o cofre não abre, o painel mostra
o problema e o botão de apagar. Quando a sessão na plataforma existir, ela acaba junto. A tela
lembra os passos de fora do Shoyu: trocar a senha do gov.br e tirar o
navegador do Shoyu dos dispositivos confiáveis no aplicativo gov.br, ou
tirar o colaborador no Compras.gov.br.

## Nunca vaza

- A API nunca devolve a senha nem o CPF inteiro. O CPF mascarado é
  calculado na hora, ao abrir o cofre.
- Nenhuma mensagem de erro leva o conteúdo (`infra/cofre.js`,
  `models/cofre.js`).
- Os testes usam CPF e senha de mentira e uma chave nova a cada teste.
  `tests/sem-ia-de-verdade.js` apaga a `COFRE_CHAVE` do desenvolvimento.
  O teste da rota confere que nem o CPF nem a senha aparecem no banco ou
  no log.

## Antes de abrir para clientes

A ADR 0003 bloqueia o lançamento até existirem o parecer jurídico, os termos
com mandato e a análise de LGPD sobre a guarda da credencial. Em produção,
a chave deve sair de um gerenciador de segredos com rotação (KMS), e não de
uma variável de ambiente digitada à mão.
