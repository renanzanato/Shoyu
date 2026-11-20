# Como montar a referência de exigências de um edital

Você vai montar a lista de referência das exigências de UM edital de licitação
pública brasileira (Lei 14.133/2021), lendo todos os documentos vigentes do
processo. Ela vai servir de gabarito para medir um leitor automático. Precisão
importa mais que velocidade: uma exigência omitida aqui vira um erro de medição.

## Material

Pasta do edital: `AMOSTRA/<prefixo>/` (o caminho exato está no seu pedido).

- `indice.json`: os arquivos publicados no PNCP (seq, tipo, título, data,
  quantas páginas o extrator leu, erro, páginas que passaram por OCR).
- `<seq>.txt`: o texto que o extrator do sistema tirou, com marcadores
  `=== PÁGINA n ===`. É exatamente o que o leitor automático recebe.
- `<seq>.bin`: o arquivo original (PDF, ZIP ou outro). Para ver uma página
  como imagem: `pdftoppm -f N -l N -r 80 -png <seq>.bin /tmp/.../pag` e
  abra o PNG com a ferramenta Read. Use só um diretório seu de rascunho para
  as imagens, nunca a pasta do edital.

NÃO abra `shoyu-atual.json`: é a saída do leitor automático e não pode
influenciar o gabarito.

## O que fazer

1. Classifique cada arquivo: edital, termo de referência, retificação/errata/
   adendo, anexo com modelo de declaração, minuta de contrato, contrato
   assinado, resultado, portaria, ETP, outro. Decida quais são **vigentes**
   para quem vai participar hoje: a última retificação vale sobre o texto
   original naquilo que muda. Arquivos posteriores à disputa (contratos
   assinados, resultados) não são fonte de exigência.
2. Leia por inteiro os arquivos que podem trazer exigências (edital, TR,
   retificações, adendos, anexos de habilitação/credenciamento). Para os
   demais, basta confirmar que não trazem.
3. Liste cada exigência que a EMPRESA LICITANTE precisa apresentar ou
   cumprir para participar, ter a proposta aceita, ser habilitada ou
   credenciada. Junte repetições (a mesma certidão citada no edital e no TR
   vira uma exigência, com as duas fontes).
4. Para cada uma, registre a fase e o público/condição:
   - `fase`: "envio_inicial" (vai junto com a proposta ou o pedido de
     credenciamento), "convocado" (só o arrematante/vencedor/convocado
     apresenta, depois do julgamento), "assinatura" (só antes de assinar o
     contrato/ata), "execucao" (obrigação durante o contrato: NÃO é exigência
     de participação, mas liste-a em `nao_exigencias` se alguém poderia
     confundir).
   - `condicao`: null se vale para todos; senão o texto curto da condição
     ("só ME/EPP que queira o benefício", "só se for consórcio", "só para o
     lote 3", "só pessoa física", "facultativo").
   - `obrigatoria`: true se toda licitante a que a condição se aplica precisa
     cumprir; false se é facultativa ou dispensável.
5. Registre perdas de extração: confira, para cada exigência, se o trecho
   está no `.txt` (procure com grep). Se só aparece na imagem da página
   (tabela, escaneado, texto embaralhado), marque `no_texto_extraido: false`
   e explique. Olhe pelo menos as páginas de habilitação como imagem e
   compare com o texto, procurando tabelas e listas que o extrator embaralhou
   ou perdeu.
6. Liste conflitos entre versões (o original pede X, a retificação muda
   para Y).

## Catálogo de documentos (campo `documento`)

contrato_social, documentos_dos_socios, cnpj, inscricao_estadual_municipal,
certidao_federal (Receita/PGFN, inclui seguridade social), certidao_estadual,
certidao_municipal, certidao_fgts, certidao_trabalhista, certidao_falencia,
balanco (inclui índices, capital/patrimônio mínimo), atestado_capacidade,
registro_conselho, alvaras (licença sanitária, alvará de funcionamento),
equipe_tecnica, visita_tecnica, declaracoes, proposta, amostra, garantia,
outro.

Uma frase que pede dois documentos (ex.: "regularidade com a Fazenda Federal,
Seguridade Social e FGTS") vira duas exigências.

## Saída

Escreva `AMOSTRA/<prefixo>/referencia.json`:

```json
{
  "edital": "<prefixo>",
  "arquivos": [
    {
      "seq": 1,
      "classe": "edital",
      "vigente": true,
      "traz_exigencias": true,
      "obs": ""
    }
  ],
  "exigencias": [
    {
      "id": "R1",
      "documento": "certidao_federal",
      "descricao": "...",
      "fontes": [
        { "seq": 1, "pagina": 12, "trecho": "até 40 palavras copiadas" }
      ],
      "fase": "envio_inicial",
      "condicao": null,
      "obrigatoria": true,
      "no_texto_extraido": true,
      "obs": ""
    }
  ],
  "nao_exigencias": [
    {
      "descricao": "...",
      "por_que": "obrigação da contratada",
      "fonte": { "seq": 5, "pagina": 3 }
    }
  ],
  "conflitos_entre_versoes": [
    {
      "descricao": "...",
      "original": { "seq": 1, "pagina": 3 },
      "vigente": { "seq": 4, "pagina": 1 }
    }
  ],
  "perdas_de_extracao": [
    {
      "seq": 1,
      "pagina": 7,
      "o_que": "tabela de índices embaralhada",
      "afeta_exigencia": "R9"
    }
  ],
  "duvidas": ["pontos em que uma pessoa precisa decidir"]
}
```

`pagina` é o número do marcador `=== PÁGINA n ===` no `.txt`. Seja
conservador: na dúvida se algo é exigência, inclua e registre em `duvidas`.

Responda com um resumo curto: quantas exigências obrigatórias, quantas fora
do arquivo de edital principal (e em quais arquivos), conflitos entre versões,
perdas de extração e as dúvidas.
