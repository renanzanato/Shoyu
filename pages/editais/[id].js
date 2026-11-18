import Head from "next/head";
import Link from "next/link";
import apresentacao from "models/apresentacao.js";
import edital from "models/edital.js";

// Busca o edital no banco ao montar a página. Edital inexistente vira a
// página 404 (pages/404.js).
export async function getServerSideProps({ params }) {
  const encontrado = await edital.buscarPorId(params.id);

  if (encontrado === null) return { notFound: true };

  return {
    props: {
      // As datas viram texto: as props precisam ser JSON.
      edital: JSON.parse(JSON.stringify(encontrado)),
      encerrado:
        edital.situacaoDoPrazo({
          dataEncerramentoProposta: encontrado.data_encerramento_proposta,
        }) === "encerrado",
    },
  };
}

function Item({ item }) {
  return (
    <li className="cartao">
      <h3>
        {item.numero_item}. {item.descricao}
      </h3>
      <dl className="dados">
        <dt>Quantidade</dt>
        <dd>
          {apresentacao.formatarQuantidade(item.quantidade)}
          {item.unidade_medida ? ` ${item.unidade_medida}` : ""}
        </dd>
        <dt>Valor unitário</dt>
        <dd>{apresentacao.formatarValor(item.valor_unitario_estimado)}</dd>
        <dt>Valor total</dt>
        <dd>{apresentacao.formatarValor(item.valor_total)}</dd>
      </dl>
    </li>
  );
}

function DetalheDoEdital({ edital, encerrado }) {
  return (
    <main className="pagina">
      <Head>
        <title>{`${edital.objeto_compra} - Shoyu`}</title>
      </Head>

      <Link className="voltar" href="/">
        Voltar para a busca
      </Link>

      {encerrado && (
        <p className="mensagem mensagem-alerta" role="status">
          Proposta encerrada: o prazo para enviar propostas já passou.
        </p>
      )}

      <section className="cartao">
        <h1 style={{ fontSize: "1.25rem", marginTop: 0 }}>
          {edital.objeto_compra}
        </h1>
        <dl className="dados">
          <dt>Órgão</dt>
          <dd>{edital.orgao_razao_social ?? "não informado"}</dd>
          <dt>Local</dt>
          <dd>
            {apresentacao.cidadeUf(
              edital.unidade_municipio_nome,
              edital.unidade_uf_sigla,
            )}
          </dd>
          <dt>Modalidade</dt>
          <dd>{edital.modalidade_nome ?? "não informada"}</dd>
          <dt>Valor estimado</dt>
          <dd>{apresentacao.formatarValor(edital.valor_total_estimado)}</dd>
          <dt>Prazo da proposta</dt>
          <dd>
            {apresentacao.formatarPrazo(edital.data_encerramento_proposta)}
          </dd>
        </dl>
        {edital.link_original && (
          <p style={{ margin: "16px 0 0" }}>
            <a
              className="botao"
              href={edital.link_original}
              target="_blank"
              rel="noopener noreferrer"
            >
              Ver no PNCP / site do órgão
            </a>
          </p>
        )}
      </section>

      <section aria-label="Itens">
        <h2 style={{ fontSize: "1.1rem" }}>Itens ({edital.itens.length})</h2>
        {edital.itens.length > 0 ? (
          <ul className="lista">
            {edital.itens.map((item) => (
              <Item item={item} key={item.id} />
            ))}
          </ul>
        ) : (
          <p className="suave">Nenhum item informado no PNCP.</p>
        )}
      </section>

      <section aria-label="Documentos">
        <h2 style={{ fontSize: "1.1rem" }}>
          Documentos ({edital.arquivos.length})
        </h2>
        {edital.arquivos.length > 0 ? (
          <ul className="cartao" style={{ paddingLeft: 32 }}>
            {edital.arquivos.map((documento) => (
              <li key={documento.id}>
                <a
                  href={documento.url}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {documento.titulo}
                </a>
                {documento.tipo_documento_nome && (
                  <span className="suave">
                    {" "}
                    ({documento.tipo_documento_nome})
                  </span>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="suave">Nenhum documento publicado no PNCP.</p>
        )}
      </section>
    </main>
  );
}

export default DetalheDoEdital;
