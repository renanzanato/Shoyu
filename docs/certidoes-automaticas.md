# Certidões automáticas pelo CNPJ

Investigação feita em 18/11/2026 pelas páginas públicas e pela
documentação da API dos serviços. Preços mudam; confira antes de contratar.

## Resumo

- As certidões que quase todo edital pede são três: **federal** (Receita e
  PGFN), **FGTS** (CRF, da Caixa) e **trabalhista** (CNDT, do TST). Os sites
  oficiais têm captcha; não há API oficial aberta a empresas privadas para
  FGTS e CNDT.
- Para a **federal** existe uma API oficial, a Consulta CND do Serpro. A
  versão do Conecta gov.br é só para órgãos públicos; a da Loja Serpro é
  vendida a empresas privadas, com contrato e e-CNPJ, a cerca de R$ 0,79 por
  consulta (preço de 2024, na faixa até 5.000 por mês).
- Para as três, e também para estaduais e algumas municipais, há serviços
  privados que consultam os sites oficiais por nós: **Infosimples** e
  **Direct Data** são os dois com preço público.
- Certidão pode ser consultada por qualquer pessoa, para qualquer CNPJ: não
  precisa de autorização da empresa. Mas cada consulta custa, então o Shoyu
  só deve consultar quando a pessoa pedir, e guardar o resultado enquanto a
  certidão valer.

## As opções

| Serviço              | Certidões                                                            | Preço por consulta                                              | Mínimo                                          | Teste grátis       |
| -------------------- | -------------------------------------------------------------------- | --------------------------------------------------------------- | ----------------------------------------------- | ------------------ |
| Serpro, Consulta CND | Só a federal                                                         | ~R$ 0,79 (até 5.000/mês, preço de 2024)                         | Contrato na Loja Serpro, com e-CNPJ             | Não informado      |
| Infosimples          | Federal, FGTS, CNDT, estadual (todas as SEFAZ) e algumas prefeituras | R$ 0,22 até 500/mês, caindo com o volume; algumas têm adicional | Franquia de R$ 100 por mês (vira consumo)       | R$ 100 por 30 dias |
| Direct Data          | FGTS e CNDT confirmados; as outras não confirmadas                   | FGTS R$ 0,36; CNDT e outras não informados                      | Pré-pago a partir de R$ 50, sem contrato mínimo | Não informado      |

### Serpro: Consulta CND

- Oficial, da própria Receita: a fonte mais confiável para a federal.
- Devolve a certidão válida mais recente; se não houver, emite uma nova
  quando nada impede. Validade de 180 dias. PDF opcional.
- Filial é consultada pelo CNPJ da matriz.
- Consulta que passa de 5 s devolve uma chave para buscar depois (status 7):
  o código precisa tratar a espera.
- Contratar é mais burocrático (Loja Serpro, e-CNPJ) e cobre só a federal:
  FGTS e CNDT ficariam com outro serviço de qualquer jeito.

### Infosimples

- Um só fornecedor para federal, FGTS, CNDT e estadual (consulta unificada
  de todas as SEFAZ). Municipal só em algumas prefeituras.
- Pré-pago, recarga por PIX ou boleto, com NFS-e. R$ 100 de crédito de
  teste, que vence em 30 dias.
- Franquia mínima de R$ 100 por mês por conta: se o consumo for menor, a
  diferença é debitada do saldo. Na prática, R$ 100 por mês é o piso
  enquanto houver saldo.
- Na federal, eles mesmos recomendam pedir a segunda via de uma certidão
  ainda válida (`preferencia_emissao=2via`), que falha menos que emitir uma
  nova.
- Devolve situação, validade e, na CNDT, se constam processos.

### Direct Data

- Pré-pago sem contrato mínimo (recargas de R$ 50 a R$ 5.000) ou pós-pago.
- FGTS a R$ 0,36, com status, validade, histórico e PDF opcional. CNDT com
  status, número, validade e PDF; preço não informado na página.
- Não deu para confirmar pelas páginas se tem federal, estadual e
  municipal, nem os preços delas.

## Quanto custaria

Uma conferência completa de uma empresa são 3 consultas (federal, FGTS e
CNDT). Na Infosimples, na primeira faixa, cerca de R$ 0,86 por empresa, já
com o adicional de algumas consultas (ver "Conferido com o token"). Com o resultado guardado enquanto a
certidão vale (federal e CNDT valem 180 dias; o CRF do FGTS, cerca de 30),
cada empresa custa poucos reais por ano. O custo fixo que pesa é a franquia
de R$ 100 por mês.

## Riscos

- **Abuso:** qualquer pessoa digita qualquer CNPJ no Shoyu. Sem controle,
  alguém pode gastar o saldo consultando CNPJs em série. Precisa de limite
  por empresa (uma consulta por certidão enquanto ela valer) e por período.
- **Confiabilidade:** os serviços privados dependem dos sites oficiais, que
  saem do ar e mudam. Falha precisa virar "não conferido agora", nunca
  "falta".
- **Certidão positiva com efeito de negativa** vale para licitar: o código
  não pode tratar como problema.
- **Filial:** a federal é da matriz; FGTS é por estabelecimento.

## Decisões no código

Escolhida a Infosimples (um fornecedor só para as três certidões).

- `infra/infosimples.js` chama `POST /api/v2/consultas/<serviço>` em
  formulário, com `timeout=120` e o nosso cliente esperando um pouco mais
  (senão desistiria antes da resposta 605, que não é cobrada). Serviços:
  `receita-federal/pgfn` e `caixa/regularidade` com
  `preferencia_emissao=2via`, e `tribunal/tst/cndt`.
- Federal e CNDT: regular quando `conseguiu_emitir_certidao_negativa` é
  verdadeiro ou o texto diz "efeito(s) de negativa". FGTS: regular quando a
  `situacao` é "REGULAR". Na federal, a validade prorrogada vale mais que a
  original.
- `models/certidoes.js` guarda cada consulta (com o preço cobrado) e decide
  quando consultar: ver o README.
- O campo `errors` da Infosimples não é mostrado a ninguém: a própria
  documentação pede isso.

## Conferido com o token (18/11/2026)

Uma consulta real das três certidões de uma empresa (ME) cadastrada no
banco de desenvolvimento, pelo mesmo caminho do botão:

- Federal e CNDT voltaram com código 200 e os campos que
  `infra/infosimples.js` lê: `tipo` "Negativa",
  `conseguiu_emitir_certidao_negativa` verdadeiro, `validade_data` e
  `emissao_data` em DD/MM/AAAA, `validade_prorrogada` vazio, e o link do PDF
  em `site_receipt`. As três juntas levaram 12 s.
- O FGTS voltou com código 620 (cobrado): a Caixa respondeu que não foi
  possível verificar a regularidade e pediu para tentar mais tarde ou ir a
  uma agência. O Shoyu mostra "o site oficial não emitiu a certidão" e só
  tenta de novo depois de 24 horas.
- Preços cobrados: federal R$ 0,32, CNDT R$ 0,26 e FGTS R$ 0,28, acima dos
  R$ 0,22 da tabela base por causa do adicional de algumas consultas. Uma
  conferência completa sai por cerca de R$ 0,86.

## Fontes

- Consulta CND no catálogo do Conecta gov.br:
  https://www.gov.br/conecta/catalogo/apis/consultar-certidao-negativa-de-debito
- Consulta CND na Loja Serpro: https://www.loja.serpro.gov.br/consultacnd
- Preços da Infosimples: https://infosimples.com/consultas/precos/
- Infosimples, CND federal:
  https://infosimples.com/consultas/receita-federal-pgfn-nova/
- Infosimples, CNDT: https://infosimples.com/consultas/tribunal-tst-cndt/
- Infosimples, FGTS: https://infosimples.com/consultas/caixa-regularidade/
- Direct Data, FGTS:
  https://www.directd.com.br/apis/fgts-regularidade-empregador
- Direct Data, CNDT:
  https://www.directd.com.br/apis/tst-cndt-debitos-trabalhistas
