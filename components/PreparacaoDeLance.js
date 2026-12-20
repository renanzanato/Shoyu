import { useState } from "react";
import preparacaoDeLance from "models/preparacao-de-lance.js";

const {
  calcularPiso,
  prepararLance,
  estadoDaSessao,
  alertaDaSessao,
  confirmarPreparacao,
} = preparacaoDeLance;

function moeda(valor) {
  if (valor === null || valor === undefined) return "—";
  return Number(valor).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}

// Preparação de lance no painel (#162): piso por custo e margem, sugestão
// de próximo lance, estado e alerta da sessão. Nada aqui envia lance:
// usar o piso calculado exige confirmação humana explícita.
export default function PreparacaoDeLance({ disputa, aoUsarPiso }) {
  const itens = disputa?.itens || [];
  const [numeroItem, setNumeroItem] = useState("");
  const [custo, setCusto] = useState("");
  const [margem, setMargem] = useState("");
  const [decremento, setDecremento] = useState("");
  const [confirmado, setConfirmado] = useState(false);
  const item =
    itens.find((candidato) => String(candidato.numero_item) === numeroItem) ||
    itens[0];
  const preparacao = prepararLance({
    custo: Number(custo),
    margemPercentual: Number(margem),
    melhorLance: item?.melhor_lance,
    decrementoMinimo: decremento === "" ? null : Number(decremento),
    posicao: item?.posicao,
  });
  const sessao = estadoDaSessao({
    fase: disputa?.fase,
    atualizadoEm: disputa?.atualizado_em || disputa?.atualizadoEm,
  });
  const alerta = alertaDaSessao(null, sessao.estado);
  return (
    <div className="bloco">
      <h3>Preparação de lance</h3>
      <p className="fraco">
        Estado da sessão: {sessao.estado}. {sessao.motivo}
      </p>
      {alerta ? <p className="aviso">{alerta.mensagem}</p> : null}
      <div className="acoes">
        <label className="campo">
          Item
          <select
            value={item ? String(item.numero_item) : ""}
            onChange={(evento) => setNumeroItem(evento.target.value)}
          >
            {itens.map((candidato) => (
              <option
                key={candidato.numero_item}
                value={String(candidato.numero_item)}
              >
                Item {candidato.numero_item}
              </option>
            ))}
          </select>
        </label>
        <label className="campo">
          Custo (R$)
          <input
            type="number"
            min="0"
            step="0.01"
            value={custo}
            onChange={(evento) => setCusto(evento.target.value)}
          />
        </label>
        <label className="campo">
          Margem (%)
          <input
            type="number"
            min="0"
            step="0.01"
            value={margem}
            onChange={(evento) => setMargem(evento.target.value)}
          />
        </label>
        <label className="campo">
          Decremento mínimo conhecido (R$, opcional)
          <input
            type="number"
            min="0"
            step="0.01"
            value={decremento}
            onChange={(evento) => setDecremento(evento.target.value)}
          />
        </label>
      </div>
      <p>
        Piso calculado: {moeda(preparacao.piso)} · Próximo lance sugerido:{" "}
        {moeda(preparacao.proximoLance)}
      </p>
      <p className="fraco">{preparacao.motivo}</p>
      <label className="campo">
        <input
          type="checkbox"
          checked={confirmado}
          onChange={(evento) => setConfirmado(evento.target.checked)}
        />{" "}
        Confirmo que revisei custo, margem e piso. Nenhum lance é enviado sem a
        minha confirmação.
      </label>
      <p className="acoes">
        <button
          type="button"
          className="btn b3"
          disabled={!confirmado || !preparacao.piso || !item}
          onClick={() => {
            const confirmacao = confirmarPreparacao(preparacao, {
              confirmado,
            });
            const piso = calcularPiso({
              custo: Number(custo),
              margemPercentual: Number(margem),
            }).piso;
            if (confirmacao.confirmado && piso) {
              aoUsarPiso(item.numero_item, piso);
            }
          }}
        >
          Usar piso calculado
        </button>
      </p>
    </div>
  );
}
