// No cartão da empresa buscada: acompanhar a empresa guarda a escolha e as
// marcações do checklist no Shoyu (precisa entrar). `situacao` vem de
// models/minha-empresa.js: "conferindo", "anonimo", "minha" ou "outra".
export default function AcompanharEmpresa({
  situacao,
  onAcompanhar,
  guardando = false,
  erro = null,
}) {
  if (situacao === "conferindo") return null;

  if (situacao === "minha") {
    return (
      <p className="suave acompanhar" style={{ margin: "12px 0 0" }}>
        Sua empresa: o Shoyu abre nela e guarda o que você marcar.
      </p>
    );
  }

  if (situacao === "anonimo") {
    return (
      <p className="acompanhar" style={{ margin: "12px 0 0" }}>
        <a href="/entrar">Entre para acompanhar esta empresa</a>
        <span className="suave">
          {" "}
          e guardar os documentos marcados em qualquer aparelho.
        </span>
      </p>
    );
  }

  return (
    <div className="acompanhar" style={{ margin: "12px 0 0" }}>
      <button
        className="botao botao-secundario"
        type="button"
        onClick={onAcompanhar}
        disabled={guardando}
      >
        {guardando ? "Guardando..." : "Acompanhar esta empresa"}
      </button>
      {erro && (
        <p className="mensagem mensagem-erro" role="alert">
          {erro}
        </p>
      )}
    </div>
  );
}
