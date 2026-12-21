import { textoDaChance } from "models/painel.js";

// A chance de vitória (plano Pro) no painel: no cartão de Oportunidades,
// no detalhe do edital e no cartão do Funil. O gate é do servidor
// (GET /api/v1/minha-empresa/chance): quem não é Pro vê o bloqueio, sem
// número; quem é Pro vê a estimativa ou a ausência honesta de base.
//
// chance: a resposta do servidor, ou null enquanto não chegou.
// estado: "carregando" | "pronto" | "erro".
export default function ChancePro({ chance, estado = "pronto", tentarDeNovo }) {
  if (estado === "carregando") {
    return (
      <p className="chance-pro meta" role="status">
        Chance de vitória (Pro): carregando…
      </p>
    );
  }

  if (estado === "erro") {
    return (
      <p className="chance-pro meta" role="alert">
        Não deu para carregar a chance de vitória agora.{" "}
        {tentarDeNovo && (
          <button type="button" className="mv" onClick={tentarDeNovo}>
            Tentar de novo
          </button>
        )}
      </p>
    );
  }

  const texto = textoDaChance(chance);
  if (!texto) return null;

  return (
    <div className="chance-pro" data-estado={chance.estado}>
      <p className="chance-titulo">{texto.titulo}</p>
      <p className="meta">{texto.detalhe}</p>
    </div>
  );
}
