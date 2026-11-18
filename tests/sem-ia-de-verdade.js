// Roda antes de cada arquivo de teste. Os testes usam o .env.development,
// que pode ter a chave da IA (Gemini ou Anthropic): sem ela aqui, nenhum teste chama a IA de
// verdade (gastaria o limite gratuito e dependeria da internet). O teste que
// precisa da IA simula o fetch e define a chave ele mesmo.
delete process.env.GEMINI_API_KEY;
delete process.env.ANTHROPIC_API_KEY;
// O provedor e o modelo também: cada teste de IA escolhe os seus, sem
// depender do que está no .env.development.
delete process.env.IA_PROVEDOR;
delete process.env.IA_MODELO;
// A chave do Portal da Transparência (sanções CEIS/CNEP) também: o teste que
// precisa dela simula o fetch.
delete process.env.TRANSPARENCIA_API_KEY;
// E o token da Infosimples (certidões): cada consulta custa.
delete process.env.INFOSIMPLES_TOKEN;
