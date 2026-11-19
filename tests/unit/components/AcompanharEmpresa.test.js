import { renderToStaticMarkup } from "react-dom/server";
import AcompanharEmpresa from "components/AcompanharEmpresa.js";

function html(props) {
  return renderToStaticMarkup(
    <AcompanharEmpresa onAcompanhar={() => {}} {...props} />,
  );
}

test("ainda conferindo quem entrou: não mostra nada, para não piscar", () => {
  expect(html({ situacao: "conferindo" })).toBe("");
});

test("quem não entrou: convite para entrar e voltar para a busca", () => {
  const pagina = html({ situacao: "anonimo" });

  expect(pagina).toContain('href="/entrar"');
  expect(pagina).toMatch(/Entre para acompanhar esta empresa/);
  expect(pagina).not.toContain("<button");
});

test("quem entrou, empresa que não é a dele: botão para acompanhar", () => {
  const pagina = html({ situacao: "outra" });

  expect(pagina).toMatch(/<button[^>]*>Acompanhar esta empresa<\/button>/);
});

test("enquanto guarda: botão desligado", () => {
  const pagina = html({ situacao: "outra", guardando: true });

  expect(pagina).toMatch(
    /<button[^>]*disabled=""[^>]*>Guardando\.\.\.<\/button>/,
  );
});

test("deu erro: a mensagem aparece e o botão continua para tentar de novo", () => {
  const pagina = html({ situacao: "outra", erro: "Entre no Shoyu." });

  expect(pagina).toContain('role="alert"');
  expect(pagina).toContain("Entre no Shoyu.");
  expect(pagina).toContain("Acompanhar esta empresa");
});

test("já é a empresa dele: diz isso, sem botão", () => {
  const pagina = html({ situacao: "minha" });

  expect(pagina).toMatch(/Sua empresa/);
  expect(pagina).not.toContain("<button");
});
