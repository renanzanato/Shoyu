// As páginas oficiais do Shoyu, com um endereço de verdade para cada rota de
// ESTILOS_DAS_PAGINAS (pages/_document.js), para fotos.js fotografar todas.
// Rota nova no _document entra aqui: tests/unit/visual-unificado.test.js
// cobra. {jaLido} e {cnpj} viram os dados de dados.js (ver foto.js).
const PAGINAS_OFICIAIS = [
  { nome: "home", rota: "/", url: "/" },
  { nome: "entrar", rota: "/entrar", url: "/entrar" },
  { nome: "cadastro", rota: "/cadastro", url: "/cadastro" },
  { nome: "termos", rota: "/termos", url: "/termos" },
  { nome: "inicio", rota: "/app", url: "/app#inicio", logado: true },
  {
    nome: "oportunidades",
    rota: "/app",
    url: "/app#oportunidades",
    logado: true,
  },
  { nome: "funil", rota: "/app", url: "/app#funil", logado: true },
  { nome: "documentos", rota: "/app", url: "/app#documentos", logado: true },
  {
    nome: "edital",
    rota: "/editais/[id]",
    url: "/editais/{jaLido}?cnpj={cnpj}",
  },
  {
    nome: "proposta",
    rota: "/editais/[id]/proposta",
    url: "/editais/{jaLido}/proposta",
    logado: true,
  },
  {
    nome: "guia",
    rota: "/documentos/como-obter/[tipo]",
    url: "/documentos/como-obter/certidao_federal",
  },
  { nome: "nao-existe", rota: "/404", url: "/nao-existe" },
];

module.exports = { PAGINAS_OFICIAIS };
