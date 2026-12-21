import { renderToStaticMarkup } from "react-dom/server";
import { fraseDeEntrada } from "components/BotoesDeEntrar.js";
import Cadastro from "pages/cadastro.js";
import Entrar from "pages/entrar.js";

// Issue #140, fatia 3: a copy de login só promete o provedor que aparece.
// Em produção o WhatsApp pode não estar configurado: /entrar não pode
// falar em WhatsApp sem botão de WhatsApp na tela.
const WHATSAPP = {
  codigo: "ABC234",
  link: "https://wa.me/5500000000000?text=ABC234",
  numero: "+55 00 00000-0000",
};
const GOOGLE = "https://exemplo.com.br/api/v1/login/google?destino=%2Fapp";

function html(elemento) {
  return renderToStaticMarkup(elemento).replace(/<!-- -->/g, "");
}

test("só Google: a copy não promete WhatsApp", () => {
  const entrar = html(<Entrar google={GOOGLE} whatsapp={null} erro={null} />);
  expect(entrar).toContain("entre com a sua conta Google.");
  expect(entrar).not.toContain("WhatsApp");

  const cadastro = html(
    <Cadastro google={GOOGLE} whatsapp={null} erro={null} />,
  );
  expect(cadastro).toContain("use a sua conta Google.");
  expect(cadastro).not.toContain("WhatsApp");
});

test("só WhatsApp: a copy não promete Google", () => {
  const entrar = html(<Entrar google={null} whatsapp={WHATSAPP} erro={null} />);
  expect(entrar).toContain("entre pelo WhatsApp.");
  expect(entrar).not.toContain("Google");
});

test("os dois: a copy promete os dois", () => {
  const entrar = html(
    <Entrar google={GOOGLE} whatsapp={WHATSAPP} erro={null} />,
  );
  expect(entrar).toContain("conta Google ou pelo WhatsApp");
});

test("nenhum: a copy diz que o login não está disponível", () => {
  expect(fraseDeEntrada({ google: null, whatsapp: null })).toBe(
    "O login ainda não está disponível agora.",
  );
  const entrar = html(<Entrar google={null} whatsapp={null} erro={null} />);
  expect(entrar).toContain("O login ainda não está disponível");
  expect(entrar).not.toContain("WhatsApp");
  expect(entrar).not.toContain("Google");
});
