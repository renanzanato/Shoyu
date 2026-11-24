// Compara duas pastas de fotos.js pixel a pixel: diz quais páginas mudaram
// (e em que faixa da altura) e, para cada uma, grava em <saida> o recorte
// lado a lado (antes em cima, depois embaixo, separados por uma faixa
// vermelha) para abrir e ver. Datas e horas dos dados de teste mudam de uma
// foto para outra: confira o recorte antes de chamar de regressão.
//
//   node tests/e2e/comparar-fotos.js <antes> <depois> [saida]
//
// Sai com 1 se alguma página mudou.
const fs = require("node:fs");
const path = require("node:path");
const sharp = require("sharp");

const MARGEM = 40;

async function ler(arquivo) {
  return sharp(arquivo)
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
}

// { pixels, de, ate } das linhas que mudaram, ou null se iguais. Tamanhos
// diferentes viram { tamanho: [antes, depois] }.
function diferenca(antes, depois) {
  const { width, height } = antes.info;

  if (width !== depois.info.width || height !== depois.info.height) {
    return {
      tamanho: [
        `${width}x${height}`,
        `${depois.info.width}x${depois.info.height}`,
      ],
    };
  }

  let pixels = 0;
  let de = Infinity;
  let ate = -1;

  for (let i = 0; i < antes.data.length; i += 3) {
    if (
      antes.data[i] !== depois.data[i] ||
      antes.data[i + 1] !== depois.data[i + 1] ||
      antes.data[i + 2] !== depois.data[i + 2]
    ) {
      pixels++;
      const linha = Math.floor(i / 3 / width);
      de = Math.min(de, linha);
      ate = Math.max(ate, linha);
    }
  }

  return pixels ? { pixels, de, ate } : null;
}

async function recortar(antes, depois, { de, ate }, arquivo) {
  const { width, height } = await sharp(antes).metadata();
  const topo = Math.max(0, de - MARGEM);
  const altura = Math.min(height, ate + MARGEM) - topo + 1;
  const pedaco = (foto) =>
    sharp(foto)
      .extract({ left: 0, top: topo, width, height: altura })
      .png()
      .toBuffer();

  await sharp({
    create: {
      width,
      height: 2 * altura + 10,
      channels: 3,
      background: "#ff0000",
    },
  })
    .composite([
      { input: await pedaco(antes), top: 0, left: 0 },
      { input: await pedaco(depois), top: altura + 10, left: 0 },
    ])
    .png()
    .toFile(arquivo);
}

async function main() {
  const [antes, depois, saida = path.join(depois, "..", "diferencas")] =
    process.argv.slice(2);

  if (!antes || !depois) {
    console.error(
      "Uso: node tests/e2e/comparar-fotos.js <antes> <depois> [saida]",
    );
    process.exit(1);
  }

  fs.mkdirSync(saida, { recursive: true });
  let mudaram = 0;

  for (const pagina of fs.readdirSync(antes).sort()) {
    for (const foto of ["desktop.png", "celular.png"]) {
      const a = path.join(antes, pagina, foto);
      const b = path.join(depois, pagina, foto);
      if (!fs.existsSync(a) || !fs.existsSync(b)) continue;

      const mudou = diferenca(await ler(a), await ler(b));
      const nome = `${pagina} ${foto.replace(".png", "")}`;

      if (!mudou) {
        console.log(`${nome}: igual`);
      } else if (mudou.tamanho) {
        mudaram++;
        console.log(`${nome}: tamanho mudou, ${mudou.tamanho.join(" -> ")}`);
      } else {
        mudaram++;
        const recorte = path.join(saida, `${pagina}-${foto}`);
        await recortar(a, b, mudou, recorte);
        console.log(
          `${nome}: ${mudou.pixels} pixels diferentes (altura ${mudou.de}-${mudou.ate}), ${recorte}`,
        );
      }
    }
  }

  process.exit(mudaram ? 1 : 0);
}

main().catch((erro) => {
  console.error(erro);
  process.exit(1);
});
