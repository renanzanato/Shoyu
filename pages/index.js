import Head from "next/head";
import { useEffect, useState } from "react";
import ListaDeEditais from "components/ListaDeEditais.js";
import apresentacao from "models/apresentacao.js";
import busca from "models/busca-por-cnpj.js";
import marcacoes from "models/marcacoes.js";

function Empresa({ empresa, aviso }) {
  return (
    <section className="cartao" aria-label="Empresa">
      <h2>{empresa.nome_fantasia || empresa.razao_social}</h2>
      {empresa.nome_fantasia && (
        <p className="suave" style={{ margin: 0 }}>
          {empresa.razao_social}
        </p>
      )}
      <p style={{ margin: "4px 0 0" }}>
        {apresentacao.cidadeUf(empresa.municipio_nome, empresa.uf_sigla)}
      </p>
      {empresa.ramos.length > 0 ? (
        <ul className="etiquetas" aria-label="Ramos identificados">
          {empresa.ramos.map((ramo) => (
            <li className="etiqueta" key={ramo.id}>
              {ramo.nome}
            </li>
          ))}
        </ul>
      ) : (
        <p className="suave" style={{ margin: "8px 0 0" }}>
          Nenhum ramo identificado pelo CNAE.
        </p>
      )}
      {aviso && (
        <p className="mensagem mensagem-alerta" style={{ margin: "12px 0 0" }}>
          {aviso}
        </p>
      )}
    </section>
  );
}

function Resultado({
  resultado,
  carregandoMais,
  onCarregarMais,
  resumindo,
  marcados,
}) {
  // CNPJ inválido, empresa não encontrada ou a consulta com problema.
  if (!resultado.empresa) {
    return (
      <p className="mensagem mensagem-erro" role="alert">
        {resultado.mensagem}
      </p>
    );
  }

  return (
    <>
      <Empresa empresa={resultado.empresa} aviso={resultado.aviso} />
      {resultado.estado === "sem_editais" ? (
        <div className="mensagem mensagem-alerta">
          <p style={{ margin: 0 }}>{resultado.mensagem}</p>
          <p style={{ margin: "8px 0 0" }}>{resultado.sugestao}</p>
        </div>
      ) : (
        <section aria-label="Editais">
          <h2 style={{ fontSize: "1.1rem" }}>
            {resultado.total === 1
              ? "1 edital aberto"
              : `${resultado.total} editais abertos`}
            , do que mais combina com a empresa para o que menos combina
          </h2>
          <ListaDeEditais
            editais={resultado.editais}
            cnpj={resultado.empresa.cnpj}
            resumindo={resumindo}
            empresa={resultado.empresa}
            marcados={marcados}
            certidoes={resultado.certidoes}
          />
          {resultado.pagina < resultado.totalPaginas && (
            <button
              className="botao botao-secundario"
              type="button"
              onClick={onCarregarMais}
              disabled={carregandoMais}
            >
              {carregandoMais ? "Carregando..." : "Ver mais editais"}
            </button>
          )}
        </section>
      )}
    </>
  );
}

function Home() {
  const [cnpj, setCnpj] = useState("");
  const [carregando, setCarregando] = useState(false);
  const [carregandoMais, setCarregandoMais] = useState(false);
  const [resultado, setResultado] = useState(null);
  const [resumindo, setResumindo] = useState([]);
  const [marcados, setMarcados] = useState({});
  const cnpjDaEmpresa = resultado?.empresa?.cnpj;

  // As marcações do checklist ficam no navegador (models/marcacoes.js): com
  // elas, o card diz quantos documentos faltam.
  useEffect(() => {
    if (cnpjDaEmpresa) setMarcados(marcacoes.ler(cnpjDaEmpresa));
  }, [cnpjDaEmpresa]);

  // A IA entra aqui, e só aqui: depois que os editais aparecem na tela,
  // resume os que ainda não têm resumo. A lista não espera por ela; cada
  // card troca o objeto original pelo resumo quando ele chega.
  async function resumirNaTela(editais) {
    const ids = editais
      .filter((edital) => !edital.resumo)
      .map((edital) => edital.id);

    if (ids.length === 0) return;

    setResumindo((atuais) => [...atuais, ...ids]);

    const resumos = await busca.buscarResumos(ids, { fetch });

    setResultado((atual) =>
      atual?.editais
        ? {
            ...atual,
            editais: atual.editais.map((edital) =>
              resumos[edital.id]
                ? { ...edital, resumo: resumos[edital.id] }
                : edital,
            ),
          }
        : atual,
    );
    setResumindo((atuais) => atuais.filter((id) => !ids.includes(id)));
  }

  async function buscar(evento) {
    evento.preventDefault();
    setCarregando(true);
    setResultado(null);
    setResumindo([]);

    let encontrado;

    try {
      encontrado = await busca.buscarOportunidades(cnpj, { fetch });
      setResultado(encontrado);
    } finally {
      setCarregando(false);
    }

    if (encontrado?.editais) resumirNaTela(encontrado.editais);
  }

  async function carregarMais() {
    setCarregandoMais(true);

    try {
      const proxima = await busca.buscarPagina(
        resultado.empresa.cnpj,
        resultado.pagina + 1,
        { fetch },
      );

      setResultado((atual) => ({
        ...atual,
        pagina: proxima.pagina,
        totalPaginas: proxima.totalPaginas,
        editais: [...atual.editais, ...proxima.editais],
      }));
      resumirNaTela(proxima.editais);
    } catch {
      // Os editais que já estão na tela continuam; o botão fica para tentar
      // de novo.
    } finally {
      setCarregandoMais(false);
    }
  }

  return (
    <main className="pagina">
      <Head>
        <title>Shoyu - editais para a sua empresa</title>
      </Head>
      <header className="cabecalho">
        <h1>Shoyu</h1>
        <p>
          Digite o CNPJ e veja os editais abertos que combinam com a empresa.
        </p>
      </header>

      <form className="busca" onSubmit={buscar} noValidate>
        <label htmlFor="cnpj">CNPJ da empresa</label>
        <input
          id="cnpj"
          name="cnpj"
          type="text"
          inputMode="text"
          autoComplete="off"
          placeholder="12.345.678/0001-90"
          maxLength={18}
          value={cnpj}
          onChange={(evento) =>
            setCnpj(apresentacao.mascararCnpj(evento.target.value))
          }
        />
        <button className="botao" type="submit" disabled={carregando}>
          Ver oportunidades
        </button>
      </form>

      <div aria-live="polite">
        {carregando && (
          <p className="suave">Consultando a empresa e os editais...</p>
        )}
        {resultado && (
          <Resultado
            resultado={resultado}
            carregandoMais={carregandoMais}
            onCarregarMais={carregarMais}
            resumindo={resumindo}
            marcados={marcados}
          />
        )}
      </div>
    </main>
  );
}

export default Home;
