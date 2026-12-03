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
// E o login: nenhum teste fala com o Google ou com a Meta (WhatsApp) de
// verdade. Cada teste de login define as variáveis que precisa.
delete process.env.GOOGLE_CLIENT_ID;
delete process.env.GOOGLE_CLIENT_SECRET;
delete process.env.SHOYU_URL;
delete process.env.WHATSAPP_NUMERO;
delete process.env.WHATSAPP_APP_SECRET;
delete process.env.WHATSAPP_VERIFY_TOKEN;
delete process.env.WHATSAPP_TOKEN;
delete process.env.WHATSAPP_PHONE_NUMBER_ID;
// E o e-mail dos avisos: nenhum teste manda e-mail de verdade. O teste que
// precisa do provedor simula o fetch e define as variáveis ele mesmo.
delete process.env.RESEND_API_KEY;
delete process.env.EMAIL_REMETENTE;
// Hidratação sob demanda no PNCP: fica offline por padrão nos testes até o
// teste simular o fetch e habilitar explicitamente.
delete process.env.SHOYU_PNCP_SOB_DEMANDA;
// E a chave do cofre de credenciais: o teste do cofre cria a dele, para
// nenhum teste abrir uma credencial guardada no desenvolvimento.
delete process.env.COFRE_CHAVE;
// E o navegador da Sessão na plataforma: nenhum teste abre o Browserbase
// nem o Compras.gov.br de verdade. O teste da sessão liga o navegador local
// contra a plataforma simulada (tests/integration/plataforma-simulada.js).
delete process.env.NAVEGADOR_PROVEDOR;
delete process.env.NAVEGADOR_PERFIS_DIR;
delete process.env.BROWSERBASE_API_KEY;
delete process.env.BROWSERBASE_PROJECT_ID;
delete process.env.COMPRAS_GOV_ENTRADA;
delete process.env.COMPRAS_GOV_PARTICIPACOES;
delete process.env.GOVBR_SSO_URL;
// E o Stripe: nenhum teste cobra nem fala com o Stripe de verdade. O teste
// do pagamento simula o fetch e assina os eventos com um segredo dele.
delete process.env.STRIPE_SECRET_KEY;
delete process.env.STRIPE_WEBHOOK_SECRET;
delete process.env.STRIPE_PRECO;
// Site em Astro (ADR 0004): cada teste da Prévia diz as origens que aceita.
delete process.env.ORIGENS_DO_SITE;
