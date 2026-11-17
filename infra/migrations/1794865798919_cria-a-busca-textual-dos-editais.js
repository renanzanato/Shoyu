// Busca textual em português, sem diferenciar acento, maiúscula nem plural.
exports.up = (pgm) => {
  // unaccent tira os acentos: "informática" -> "informatica".
  pgm.sql("CREATE EXTENSION IF NOT EXISTS unaccent;");

  // Prepara um texto para a busca. O texto do edital e a palavra digitada
  // passam os dois por aqui, e por isso se encontram.
  //
  // A busca em português do Postgres reduz a palavra ao radical ("luvas" e
  // "luva" viram "luv"), mas não acerta alguns plurais. Depois de tirar os
  // acentos, esta função leva esses plurais para o singular:
  //
  //   licitacoes -> licitacao     paes -> pao
  //   papeis -> papel             materiais -> material
  //   lencois -> lencol           itens -> item
  //   notebooks -> notebook (palavra estrangeira)
  //
  // "maes" fica de fora de propósito, para não virar "mao".
  //
  // Nas expressões, \w é uma letra ou número, \M é o fim da palavra e \1 é
  // o começo da palavra, que fica como estava.
  pgm.sql(`
    CREATE FUNCTION texto_para_busca(texto text) RETURNS text
    LANGUAGE sql STABLE
    AS $funcao$
      SELECT
        regexp_replace(
        regexp_replace(
        regexp_replace(
        regexp_replace(
        regexp_replace(
        regexp_replace(
        regexp_replace(
          lower(unaccent(coalesce(texto, ''))),
          '(\\w{2,})oes\\M', '\\1ao', 'g'),
          '(\\w*[b-ln-z])aes\\M', '\\1ao', 'g'),
          '(\\w{2,})ns\\M', '\\1m', 'g'),
          '(\\w{3,})eis\\M', '\\1el', 'g'),
          '(\\w{3,})ais\\M', '\\1al', 'g'),
          '(\\w{3,})ois\\M', '\\1ol', 'g'),
          '(\\w{2,}[bcdfgklprtw])s\\M', '\\1', 'g')
    $funcao$;
  `);

  // Palavras do objeto do edital e das descrições dos itens, já prontas para
  // a busca. Quem preenche é models/edital.js (atualizarBusca).
  pgm.addColumn("editais", { busca: { type: "tsvector" } });

  // Editais que já estavam salvos.
  pgm.sql(`
    UPDATE editais
    SET busca = to_tsvector(
      'portuguese',
      texto_para_busca(
        left(
          coalesce(objeto_compra, '') || ' ' || coalesce(
            (
              SELECT string_agg(itens.descricao, ' ')
              FROM itens
              WHERE itens.edital_id = editais.id
            ),
            ''
          ),
          500000
        )
      )
    );
  `);

  // O índice GIN é o que deixa a busca rápida: acha os editais pela palavra
  // sem ler a tabela inteira.
  pgm.createIndex("editais", "busca", { method: "gin" });
};

exports.down = (pgm) => {
  pgm.dropColumn("editais", "busca");
  pgm.sql("DROP FUNCTION texto_para_busca(text);");
  pgm.sql("DROP EXTENSION IF EXISTS unaccent;");
};
