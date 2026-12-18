import { renderToStaticMarkup } from "react-dom/server";
import termos from "models/termos-texto.js";
import Termos from "pages/termos.js";

test("a página publica o mandato e a versão, e avisa que não é parecer", () => {
  const html = renderToStaticMarkup(<Termos />);

  expect(html).toContain(`Versão ${termos.VERSAO}`);
  expect(html).toMatch(/Não é parecer de advogado/);
  expect(html).toMatch(/representante no Compras\.gov\.br/);
  expect(html).toMatch(/art\. 13, III/);
  expect(html).toMatch(/a confirmar/);
});

test("toda cláusula do módulo aparece na página", () => {
  const html = renderToStaticMarkup(<Termos />);

  for (const clausula of termos.CLAUSULAS) {
    expect(html).toContain(clausula.titulo);
  }
});
