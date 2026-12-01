const crypto = require("node:crypto");

// A cifra do cofre de credenciais: AES-256-GCM com a chave de COFRE_CHAVE
// (32 bytes em base64, `openssl rand -base64 32`). A chave nunca vai para o
// banco. O `contexto` (quem e para qual empresa) entra como dado autenticado:
// uma credencial copiada para outra linha não abre.
//
// Nenhuma mensagem de erro daqui leva o conteúdo: só diz o que faltou.

const ALGORITMO = "aes-256-gcm";
const TAMANHO_DO_IV = 12;
const TAMANHO_DA_TAG = 16;

class ErroDoCofre extends Error {
  constructor(message) {
    super(message);
    this.name = "ErroDoCofre";
  }
}

function chave() {
  const texto = process.env.COFRE_CHAVE;
  const bytes = texto ? Buffer.from(texto, "base64") : null;

  if (!bytes || bytes.length !== 32) {
    throw new ErroDoCofre(
      "O cofre não está configurado: COFRE_CHAVE precisa de 32 bytes em base64.",
    );
  }

  return bytes;
}

// Devolve um Buffer: iv + tag + texto cifrado.
function cifrar(valor, contexto) {
  const iv = crypto.randomBytes(TAMANHO_DO_IV);
  const cifra = crypto.createCipheriv(ALGORITMO, chave(), iv);
  cifra.setAAD(Buffer.from(contexto));
  const cifrado = Buffer.concat([
    cifra.update(JSON.stringify(valor), "utf8"),
    cifra.final(),
  ]);

  return Buffer.concat([iv, cifra.getAuthTag(), cifrado]);
}

function decifrar(guardado, contexto) {
  const iv = guardado.subarray(0, TAMANHO_DO_IV);
  const tag = guardado.subarray(TAMANHO_DO_IV, TAMANHO_DO_IV + TAMANHO_DA_TAG);
  const cifrado = guardado.subarray(TAMANHO_DO_IV + TAMANHO_DA_TAG);

  try {
    const decifra = crypto.createDecipheriv(ALGORITMO, chave(), iv);
    decifra.setAAD(Buffer.from(contexto));
    decifra.setAuthTag(tag);

    return JSON.parse(
      Buffer.concat([decifra.update(cifrado), decifra.final()]).toString(
        "utf8",
      ),
    );
  } catch (erro) {
    if (erro instanceof ErroDoCofre) throw erro;

    throw new ErroDoCofre(
      "O cofre não abriu esta credencial: a chave mudou ou o dado foi alterado.",
    );
  }
}

module.exports = { cifrar, decifrar, ErroDoCofre };
