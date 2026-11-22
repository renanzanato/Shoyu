import Head from "next/head";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ContaDoTopo } from "components/Conta.js";
import DocumentosDaEmpresa from "components/DocumentosDaEmpresa.js";
import apresentacao from "models/apresentacao.js";
import documentosDaEmpresa from "models/documentos-da-empresa.js";
import sessao from "models/sessao.js";
import usuario from "models/usuario.js";

// /documentos: os documentos que a pessoa guarda para a empresa que
// acompanha, cada um com a situação de hoje. Só para quem entrou: as
// certidões e os balanços são dados sensíveis.
export async function getServerSideProps({ req }) {
  const quem = await sessao.usuarioDaRequisicao(req);

  if (!quem) {
    return { redirect: { destination: "/entrar", permanent: false } };
  }

  const { empresa } = await usuario.empresaDoUsuario(quem.id);

  if (!empresa) return { props: { empresa: null, lista: null } };

  const lista = await documentosDaEmpresa.listar(quem.id, empresa.id, {
    cnpj: empresa.cnpj,
  });

  return {
    props: {
      empresa: { cnpj: empresa.cnpj, razao_social: empresa.razao_social },
      // As datas viram texto: as props precisam ser JSON.
      lista: JSON.parse(JSON.stringify(lista)),
    },
  };
}

const URL_DA_LISTA = "/api/v1/minha-empresa/documentos";

async function erroDaResposta(resposta) {
  const corpo = await resposta.json().catch(() => null);

  return new Error(
    corpo?.erro ?? "Não deu para enviar o documento. Tente de novo.",
  );
}

function SemEmpresa() {
  return (
    <div className="cartao">
      <p>Escolha a sua empresa para guardar os documentos dela.</p>
      <Link className="botao" href="/">
        Buscar a empresa pelo CNPJ
      </Link>
    </div>
  );
}

function Documentos({ empresa, lista: listaInicial }) {
  const [lista, setLista] = useState(listaInicial);
  const [enviando, setEnviando] = useState(null);

  const recarregar = useCallback(async () => {
    try {
      const resposta = await fetch(URL_DA_LISTA);

      if (resposta.ok) setLista(await resposta.json());
    } catch {
      // Sem rede agora: fica o que está na tela.
    }
  }, []);

  // A situação muda com o dia: quem deixa a aba aberta e volta para ela
  // vê a de hoje.
  useEffect(() => {
    if (!empresa) return undefined;

    function aoVoltar() {
      if (document.visibilityState === "visible") recarregar();
    }
    document.addEventListener("visibilitychange", aoVoltar);

    return () => document.removeEventListener("visibilitychange", aoVoltar);
  }, [empresa, recarregar]);

  async function enviar(tipo, arquivo, validade) {
    setEnviando(tipo);

    try {
      const parametros = new URLSearchParams({ nome: arquivo.name });
      if (validade) parametros.set("validade", validade);

      let resposta;

      try {
        resposta = await fetch(`${URL_DA_LISTA}/${tipo}?${parametros}`, {
          method: "PUT",
          headers: { "Content-Type": "application/pdf" },
          body: arquivo,
        });
      } catch {
        throw new Error("Sem conexão. Confira a internet e tente de novo.");
      }

      if (!resposta.ok) throw await erroDaResposta(resposta);

      await recarregar();
    } finally {
      setEnviando(null);
    }
  }

  return (
    <main className="pagina">
      <Head>
        <title>Documentos da empresa - Shoyu</title>
      </Head>
      <header className="cabecalho cabecalho-com-conta">
        <ContaDoTopo />
        <p className="voltar">
          <Link href="/">Voltar para os editais</Link>
        </p>
        <h1>Documentos da empresa</h1>
        {empresa && (
          <p>
            {empresa.razao_social} - CNPJ{" "}
            {apresentacao.mascararCnpj(empresa.cnpj)}
          </p>
        )}
      </header>

      {empresa ? (
        <DocumentosDaEmpresa
          documentos={lista.documentos}
          resumo={lista.resumo}
          enviando={enviando}
          onEnviar={enviar}
        />
      ) : (
        <SemEmpresa />
      )}
    </main>
  );
}

export default Documentos;
