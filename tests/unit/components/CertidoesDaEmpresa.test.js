import { renderToStaticMarkup } from "react-dom/server";
import CertidoesDaEmpresa from "components/CertidoesDaEmpresa.js";

const HOJE = new Date("2026-11-19T12:00:00-03:00");

function html(props) {
  return renderToStaticMarkup(
    <CertidoesDaEmpresa
      certidoes={{}}
      consultando={false}
      falhas={{}}
      erro={null}
      hoje={HOJE}
      {...props}
    />,
  );
}

const FGTS_REGULAR = {
  documento: "certidao_fgts",
  situacao: "regular",
  validade: "2026-12-10",
  comprovante: "https://infosimples.com/comprovante.pdf",
};

test("sem certidão e sem consulta (Infosimples fora do ar ou sem token): não mostra nada", () => {
  expect(html({})).toBe("");
});

test("consultando: diz que está consultando cada uma que falta", () => {
  const pagina = html({ consultando: true });

  expect(pagina).toMatch(/Consultando nos sites oficiais/);
  expect(pagina).toContain("Certidão federal");
  expect(pagina).toContain("FGTS");
  expect(pagina).toContain("CNDT");
});

test("certidão regular: até quando vale e o link para ela", () => {
  const pagina = html({ certidoes: { certidao_fgts: FGTS_REGULAR } });

  expect(pagina).toMatch(/Regular, vale até 10\/12\/2026/);
  expect(pagina).toContain('href="https://infosimples.com/comprovante.pdf"');
});

test("certidão regular vencida: avisa que venceu", () => {
  const pagina = html({
    certidoes: {
      certidao_fgts: { ...FGTS_REGULAR, validade: "2026-11-01" },
    },
  });

  expect(pagina).toMatch(/Vencida em 01\/11\/2026/);
});

test("certidão positiva: pendência", () => {
  const pagina = html({
    certidoes: {
      certidao_trabalhista: {
        documento: "certidao_trabalhista",
        situacao: "irregular",
        validade: null,
        comprovante: null,
      },
    },
  });

  expect(pagina).toMatch(/Com pendência/);
});

test("a que não veio: a mensagem do porquê", () => {
  const pagina = html({
    certidoes: { certidao_fgts: FGTS_REGULAR },
    falhas: { certidao_federal: "O site oficial não respondeu agora." },
  });

  expect(pagina).toContain("O site oficial não respondeu agora.");
});

test("a consulta inteira falhou: a mensagem aparece", () => {
  const pagina = html({
    erro: "Não conseguimos consultar as certidões agora.",
  });

  expect(pagina).toContain('role="status"');
  expect(pagina).toContain("Não conseguimos consultar as certidões agora.");
});
