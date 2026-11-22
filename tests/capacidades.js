const fs = require("node:fs");
const path = require("node:path");

const PADRAO = {
  ocr: false,
  postgresCompose: false,
  postgresVersao: null,
  postgresComposeVersao: "17.6",
};

function ler() {
  const arquivo = path.join(__dirname, ".capacidades.json");

  if (!fs.existsSync(arquivo)) return { ...PADRAO };

  try {
    return { ...PADRAO, ...JSON.parse(fs.readFileSync(arquivo, "utf8")) };
  } catch {
    return { ...PADRAO };
  }
}

module.exports = ler();
