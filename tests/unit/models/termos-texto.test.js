const fs = require("fs");
const texto = require("models/termos-texto.js");

test("o texto dos termos vive fora do código de servidor", () => {
  expect(texto.VERSAO).toBe("2026-12-08");
  expect(texto.CLAUSULAS.length).toBeGreaterThan(0);
  const pagina = fs.readFileSync("pages/termos.js", "utf8");
  expect(pagina).toContain("models/termos-texto.js");
  expect(pagina).not.toContain('"models/termos.js"');
});
