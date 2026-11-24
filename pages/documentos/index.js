import sessao from "models/sessao.js";

// /documentos: endereço antigo. Os documentos da empresa ficam no painel
// (/app#documentos); sem sessão, vai para o login. O redirect é no
// servidor, então o hash chega inteiro ao navegador.
export async function getServerSideProps({ req }) {
  const quem = await sessao.usuarioDaRequisicao(req);

  return {
    redirect: {
      destination: quem ? "/app#documentos" : "/entrar",
      permanent: false,
    },
  };
}

export default function Documentos() {
  return null;
}
