import Head from "next/head";
import { useEffect, useState } from "react";
import AcompanharEmpresa from "components/AcompanharEmpresa.js";
import { ContaDoTopo } from "components/Conta.js";
import ListaDeEditais from "components/ListaDeEditais.js";
import apresentacao from "models/apresentacao.js";
import busca from "models/busca-por-cnpj.js";
import marcacoes from "models/marcacoes.js";
import minhaEmpresa from "models/minha-empresa.js";

function Empresa({ empresa, aviso, acompanhar }) {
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
      <AcompanharEmpresa {...acompanhar} />
    </section>
  );
}

function Resultado({
  resultado,
  carregandoMais,
  onCarregarMais,
  resumindo,
  marcados,
  acompanhar,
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
      <Empresa
        empresa={resultado.empresa}
        aviso={resultado.aviso}
        acompanhar={acompanhar}
      />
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
  // A empresa de quem entrou (models/minha-empresa.js). undefined enquanto
  // pergunta ao servidor.
  const [conta, setConta] = useState(undefined);
  const [guardando, setGuardando] = useState(false);
  const [erroAoGuardar, setErroAoGuardar] = useState(null);
  const cnpjDaEmpresa = resultado?.empresa?.cnpj;
  const situacao = minhaEmpresa.situacao(conta, cnpjDaEmpresa);

  // Com as marcações do checklist, o card diz quantos documentos faltam. Na
  // empresa que a pessoa acompanha, elas vêm do Shoyu; nas outras (e para
  // quem não entrou), do navegador (models/marcacoes.js).
  const [marcadosDoNavegador, setMarcadosDoNavegador] = useState({});
  const marcados = situacao === "minha" ? conta.marcados : marcadosDoNavegador;

  useEffect(() => {
    if (cnpjDaEmpresa) setMarcadosDoNavegador(marcacoes.ler(cnpjDaEmpresa));
  }, [cnpjDaEmpresa]);

  // Quem entrou e já acompanha uma empresa cai direto nos editais dela.
  useEffect(() => {
    let ativo = true;

    minhaEmpresa.carregar({ fetch }).then((estado) => {
      if (!ativo) return;

      setConta(estado);

      if (estado.empresa) {
        setCnpj(apresentacao.mascararCnpj(estado.empresa.cnpj));
        consultar(estado.empresa.cnpj);
      }
    });

    return () => {
      ativo = false;
    };
    // Só na abertura da página.
  }, []);

  async function acompanhar() {
    setGuardando(true);
    setErroAoGuardar(null);

    try {
      setConta(
        await minhaEmpresa.acompanhar(cnpjDaEmpresa, {
          fetch,
          marcadosDoNavegador,
        }),
      );
    } catch (erro) {
      setErroAoGuardar(
        erro.status === 401
          ? "Sua sessão acabou. Entre de novo para acompanhar a empresa."
          : "Não deu para guardar agora. Tente de novo.",
      );
    } finally {
      setGuardando(false);
    }
  }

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

  function buscar(evento) {
    evento.preventDefault();
    consultar(cnpj);
  }

  async function consultar(cnpjBuscado) {
    setErroAoGuardar(null);
    setCarregando(true);
    setResultado(null);
    setResumindo([]);

    let encontrado;

    try {
      encontrado = await busca.buscarOportunidades(cnpjBuscado, { fetch });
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
        <ContaDoTopo />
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
            acompanhar={{
              situacao,
              onAcompanhar: acompanhar,
              guardando,
              erro: erroAoGuardar,
            }}
          />
        )}
      </div>
    </main>
  );
}

export default Home;
