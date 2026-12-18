import { renderToStaticMarkup } from "react-dom/server";
import termos from "models/termos-texto.js";
import Termos from "pages/termos.js";

// A página pública dos Termos de Uso (issue #73). O aceite, com versão e
// data, é da empresa, na API, antes de guardar a credencial.
test("publica o mandato e avisa que a análise é interna", () => {
  const html = renderToStaticMarkup(<Termos />);

  expect(html).toContain(`Versão ${termos.VERSAO}`);
  expect(html).toMatch(/Não é parecer de advogado/);
  expect(html).toMatch(/mandato/);
  expect(html).toContain('href="/"');
});
