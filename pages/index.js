import { useRef, useState } from "react";
import Cabecalho from "components/Cabecalho.js";
import Landing from "components/Landing.js";
import sessao from "models/sessao.js";
import { consultarPrevia } from "models/previa-da-home.js";

// /: a Home pública. Qualquer pessoa consulta um CNPJ e vê uma prévia de até
// 3 Oportunidades reais; a lista completa fica no painel (ADR 0001). Quem já
// entrou continua aqui, com "Ir para o painel" no cabeçalho.
export async function getServerSideProps({ req }) {
  const usuario = await sessao.usuarioDaRequisicao(req);

  return { props: { logado: Boolean(usuario) } };
}

export default function Home({ logado }) {
  const [cnpj, setCnpj] = useState("");
  const [consulta, setConsulta] = useState(null);
  // Só a resposta da última busca entra na tela.
  const ultimaBusca = useRef(0);

  async function buscar(evento) {
    evento.preventDefault();

    const busca = ++ultimaBusca.current;
    setConsulta({ estado: "carregando" });

    const previa = await consultarPrevia(cnpj, { fetch });

    if (busca === ultimaBusca.current) setConsulta(previa);
  }

  return (
    <>
      <Cabecalho
        titulo="Shoyu · sua empresa pronta para vender ao governo"
        descricao="Digite o CNPJ e veja agora os editais abertos que combinam com a sua empresa."
      />
      <Landing
        logado={logado}
        cnpj={cnpj}
        consulta={consulta}
        onCnpj={setCnpj}
        onBuscar={buscar}
      />
    </>
  );
}
