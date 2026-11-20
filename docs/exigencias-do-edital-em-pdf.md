# Exigências do edital: ler o arquivo principal com IA

Investigação feita em 18/11/2026. Sem código de produção: download real de uma
amostra de arquivos do PNCP e as conclusões abaixo.

## Resumo

- Dá para ler o texto de quase todo edital: dos PDFs da amostra, só cerca de
  6% são escaneados (imagem, sem texto).
- O arquivo nem sempre é PDF: cerca de 15% são ZIP e alguns são Word. Dentro
  do ZIP, o edital às vezes vem misturado com anexos e projetos.
- Os arquivos são maiores do que a investigação dos itens mostrou: a mediana
  fica perto de 1 MB, mas há arquivos de 10 a 26 MB.
- Um edital típico tem por volta de 30 páginas e 90 mil caracteres (cerca de
  25 mil tokens). O maior da amostra tem 132 páginas e 420 mil caracteres
  (cerca de 120 mil tokens). Todos cabem de uma vez no modelo.
- Com o modelo configurado hoje (Claude Haiku 5.5, US$ 0,10 por milhão de
  tokens de entrada), ler um edital custa menos de 1 centavo de dólar. Ler os
  6.700 editais abertos sairia por volta de US$ 25, mas exigiria baixar cerca
  de 13 GB. Ler só quando alguém abre o edital custa quase nada.

## De onde vieram as informações

| Fonte                                                | O que foi usado                          |
| ---------------------------------------------------- | ---------------------------------------- |
| 65 arquivos principais de editais abertos, sorteados | Tipo, tamanho, páginas e texto extraível |
| Tabela `arquivos` do banco (editais abertos)         | Tipos de documento e arquivos por edital |

O arquivo principal é o mesmo que a lista de editais já escolhe
(`models/filtro.js`): Edital, depois Aviso de Contratação Direta, depois
Termo de Referência, o mais recente. A amostra são 40 editais sorteados entre
os abertos (33 deles credenciamentos, a modalidade mais comum no banco) mais
25 entre pregões, concorrências e dispensas. Alguns se repetem: arquivos
iguais publicados em editais diferentes. Ao todo são cerca de 60 arquivos
distintos, então as porcentagens são ordem de grandeza.

## O que vem no arquivo

O PNCP manda todo arquivo como `application/octet-stream`: o tipo só aparece
pelos primeiros bytes.

| Tipo | Na amostra | Observação                                                |
| ---- | ---------- | --------------------------------------------------------- |
| PDF  | 54         | 3 escaneados (sem texto)                                  |
| ZIP  | 10         | De 1 a 14 arquivos dentro; às vezes só anexos ou projetos |
| Word | 1          | `.docx`                                                   |

Tamanho dos PDFs com texto:

| Medida  | Páginas | Caracteres |
| ------- | ------- | ---------- |
| Mínimo  | 2       | 2 mil      |
| Mediana | ~30     | ~90 mil    |
| Máximo  | 132     | ~420 mil   |

Dois PDFs grandes (12 e 16 MB) quebraram o leitor usado na medição (pypdf):
o leitor de produção precisa aguentar arquivo grande ou desistir com aviso.

## O arquivo principal nem sempre é o edital

Em alguns casos a escolha do arquivo principal pega outro documento: relação
de itens, decisão administrativa, minuta de contrato, projeto de
pavimentação. Isso acontece sobretudo quando o órgão publica tudo como
"Outros Documentos" (o tipo mais comum: 14.662 arquivos dos editais abertos)
ou num ZIP. A IA precisa poder dizer "este documento não traz as exigências"
em vez de inventar.

Arquivos por edital aberto: 3.400 têm um só, 99 não têm nenhum e o resto tem
de 2 a mais de 9.

## Conclusões para o código

1. Extrair o texto no nosso servidor, não mandar o PDF para a IA. Assim dá
   para conferir que cada exigência citada está mesmo no edital (o trecho
   precisa aparecer no texto, como o resumo confere os números), e o pedido
   sai mais barato que mandar as páginas como imagem.
2. Ler sob demanda, quando alguém pede na página do edital, e guardar o
   resultado: recarregar não lê de novo.
3. Escaneado, ZIP sem PDF e arquivo grande demais viram aviso ("não deu para
   ler este edital, abra o documento"), nunca exigência inventada.

## Medição de 20/11/2026: até 3 arquivos e OCR

40 editais abertos sorteados no banco de desenvolvimento (`setseed(0.2011)`),
lidos de verdade (download, OCR quando preciso e a IA `claude-haiku-5-5`).

|                                               | Lidos | Sem exigências | Ilegíveis |
| --------------------------------------------- | ----- | -------------- | --------- |
| Fluxo antigo (só o primeiro arquivo, sem OCR) | 29    | 10             | 1         |
| Fluxo novo (até 3 arquivos e OCR)             | 35    | 4              | 1         |

- Os 6 recuperados vieram de tentar o próximo arquivo: em 5 o primeiro
  não trazia a lista (minuta, aviso) e em 1 era um formato que não é PDF.
- Nenhum dos 40 era escaneado: o OCR não entrou nesta amostra (na de 2025,
  3 de 54 PDFs eram escaneados). Ele está coberto pelos testes com PDFs só
  de imagem em `tests/fixtures/ocr/`.
- O ilegível é um `.rar`, formato que o Shoyu ainda não abre.
- Leva 15 s por edital, em média, com 20 exigências por edital lido.

**Exigências que escapam.** Nos 35 lidos, procuramos no texto frases que
quase sempre indicam um documento exigido (CND federal, FGTS, CNDT,
falência, balanço, atestado de capacidade, contrato social) e que não
estavam no checklist. Foram 11 casos, conferidos à mão: 10 não eram
exigência (vedação de participação de empresa falida, obrigação do
contratado, balanço expressamente dispensado). 1 era falta de verdade: a
"prova de regularidade com a Fazenda Federal, relativa à Seguridade Social
e ao FGTS", numa frase só, virou só o FGTS no checklist.
