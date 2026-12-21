const fs = require("node:fs");

// Issue #140, fatias 2, 4 e 5: a conta acessível no celular, os rótulos
// dos documentos e as classes que estavam sem CSS.
const css = fs.readFileSync("public/css/app.css", "utf8");
const celular = css.slice(css.indexOf("@media (max-width: 820px)"));

test("no celular a conta não some: sair e trocar de empresa continuam acessíveis", () => {
  // O bloco que escondia a conta saiu.
  expect(celular).not.toMatch(/\.user\s*\{\s*display:\s*none/);
  // Só o texto some; o avatar fica na barra inferior e o menu abre acima.
  expect(celular).toMatch(/\.user-texto\s*\{\s*display:\s*none/);
  expect(celular).toMatch(/\.umenu\s*\{[^}]*position:\s*fixed/);
  expect(celular).toMatch(/\.umenu\s*\{[^}]*bottom:\s*72px/);
});

test("documentos no celular: validade e situação com rótulo", () => {
  expect(celular).toContain('.docs td[data-rotulo="Validade"]::before');
  expect(celular).toContain('.docs td[data-rotulo="Situação"]::before');
  expect(celular).toContain("content: attr(data-rotulo)");
});

test("elegibilidade-do-edital e valor-em-disputa têm CSS", () => {
  expect(css).toMatch(/\.elegibilidade-do-edital\s*\{/);
  expect(css).toMatch(/\.valor-em-disputa/);
});

test("sem estilo inline nos componentes do painel", () => {
  const arquivos = fs
    .readdirSync("components/painel")
    .filter((arquivo) => arquivo.endsWith(".js"));

  for (const arquivo of arquivos) {
    const codigo = fs.readFileSync(`components/painel/${arquivo}`, "utf8");
    expect({ arquivo, inline: codigo.includes("style={") }).toEqual({
      arquivo,
      inline: false,
    });
  }
});

test("cores do painel vêm dos tokens, sem hexadecimal solto no app.css", () => {
  const soltas = css
    .split("\n")
    .filter((linha) => /#[0-9a-fA-F]{6}\b/.test(linha));

  expect(soltas).toEqual([]);
});
