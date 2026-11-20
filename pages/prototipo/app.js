import { useEffect, useRef, useState } from "react";
import Cabecalho from "components/prototipo/Cabecalho.js";
import {
  Configuracoes,
  Documentos,
  Funil,
} from "components/prototipo/painel/Acompanhamento.js";
import BarraLateral, {
  abaDoHash,
} from "components/prototipo/painel/BarraLateral.js";
import Editais, {
  DetalheDoEdital,
} from "components/prototipo/painel/Editais.js";
import Inicio from "components/prototipo/painel/Inicio.js";
import {
  avancarNoFunil,
  avaliarEdital,
  painelDeExemplo,
} from "models/prototipo/painel.js";

function Tela({ nome, atual, children }) {
  return (
    <section className={nome === atual ? "view on" : "view"} id={`v-${nome}`}>
      {children}
    </section>
  );
}

export default function Painel() {
  const [aba, setAba] = useState("inicio");
  const [painel, setPainel] = useState(painelDeExemplo);
  const [empresaConfirmada, setEmpresaConfirmada] = useState(false);
  const [editalEmDetalhe, setEditalEmDetalhe] = useState(null);
  const [detalheAberto, setDetalheAberto] = useState(false);
  const [mensagem, setMensagem] = useState("");
  const [avisoVisivel, setAvisoVisivel] = useState(false);
  const conteudo = useRef(null);
  const prazoDoAviso = useRef(null);

  useEffect(() => {
    function lerAba() {
      setAba(abaDoHash(window.location.hash));
    }
    lerAba();
    window.addEventListener("hashchange", lerAba);
    return () => window.removeEventListener("hashchange", lerAba);
  }, []);

  useEffect(() => {
    conteudo.current.scrollTop = 0;
    window.scrollTo(0, 0);
    setDetalheAberto(false);
  }, [aba]);

  useEffect(() => {
    if (!detalheAberto) return;
    function fecharComEscape(evento) {
      if (evento.key === "Escape") setDetalheAberto(false);
    }
    window.addEventListener("keydown", fecharComEscape);
    return () => window.removeEventListener("keydown", fecharComEscape);
  }, [detalheAberto]);

  useEffect(() => () => clearTimeout(prazoDoAviso.current), []);

  function avisar(texto) {
    setMensagem(texto);
    setAvisoVisivel(true);
    clearTimeout(prazoDoAviso.current);
    prazoDoAviso.current = setTimeout(() => setAvisoVisivel(false), 2200);
  }

  function abrir(edital) {
    setEditalEmDetalhe(edital);
    setDetalheAberto(true);
  }

  function avaliar(edital, participar) {
    setPainel((atual) => avaliarEdital(atual, edital, participar));
    setDetalheAberto(false);
    avisar(
      participar
        ? 'Foi para o funil, em "Analisando"'
        : "Pronto, não mostramos mais esse edital",
    );
  }

  function avancar(etapa, destino, item) {
    setPainel((atual) => avancarNoFunil(atual, etapa, destino, item));
    avisar(`Movido para "${destino}"`);
  }

  const contagem = {
    editais: painel.editais.length,
    funil: Object.values(painel.funil).reduce(
      (total, itens) => total + itens.length,
      0,
    ),
    documentos: 1,
  };

  return (
    <>
      <Cabecalho titulo="Shoyu" estilo="app" />
      <div className="draft">protótipo · dados de exemplo</div>
      <div className="app" inert={detalheAberto}>
        <BarraLateral
          atual={aba}
          contagem={contagem}
          empresaConfirmada={empresaConfirmada}
          avisar={avisar}
        />
        <main ref={conteudo}>
          <Tela nome="inicio" atual={aba}>
            <Inicio
              empresaConfirmada={empresaConfirmada}
              confirmarEmpresa={() => setEmpresaConfirmada(true)}
              avisar={avisar}
            />
          </Tela>
          <Tela nome="editais" atual={aba}>
            <Editais editais={painel.editais} abrir={abrir} avaliar={avaliar} />
          </Tela>
          <Tela nome="funil" atual={aba}>
            <Funil funil={painel.funil} avancar={avancar} />
          </Tela>
          <Tela nome="documentos" atual={aba}>
            <Documentos avisar={avisar} />
          </Tela>
          <Tela nome="config" atual={aba}>
            <Configuracoes />
          </Tela>
        </main>
      </div>
      <DetalheDoEdital
        edital={editalEmDetalhe}
        aberto={detalheAberto}
        fechar={() => setDetalheAberto(false)}
        avaliar={avaliar}
      />
      <div className={avisoVisivel ? "toast on" : "toast"} role="status">
        {mensagem}
      </div>
    </>
  );
}
