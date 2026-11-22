import { useCallback, useEffect, useRef, useState } from "react";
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
import empresaModel from "models/empresa.js";
import sessao from "models/sessao.js";
import usuarioModel from "models/usuario.js";
import * as api from "models/prototipo/api.js";
import {
  cartaoParaItem,
  documentosComPendencia,
  editalParaCartao,
  linhaDoDocumento,
  moverNoFunil,
  semOsDoFunil,
} from "models/prototipo/painel.js";

// O painel de quem entrou. Sem sessão, volta para a tela de entrar. A
// empresa que a pessoa acompanha já vem do servidor, para a tela não piscar.
export async function getServerSideProps({ req }) {
  const usuario = await sessao.usuarioDaRequisicao(req);

  if (!usuario) {
    return { redirect: { destination: "/prototipo/entrar", permanent: false } };
  }

  const { empresa, marcados } = await usuarioModel.empresaDoUsuario(usuario.id);

  return {
    props: JSON.parse(
      JSON.stringify({
        usuario,
        empresaInicial: empresa ? empresaModel.paraResposta(empresa) : null,
        avisoInicial: empresa ? empresaModel.avisoDaSituacao(empresa) : null,
        marcadosIniciais: marcados ?? {},
      }),
    ),
  };
}

function Tela({ nome, atual, children }) {
  return (
    <section className={nome === atual ? "view on" : "view"} id={`v-${nome}`}>
      {children}
    </section>
  );
}

const EDITAIS_VAZIOS = {
  estado: "parado",
  brutos: [],
  pagina: 0,
  totalPaginas: 0,
  total: 0,
  motivo: null,
  certidoes: {},
};

const FUNIL_VAZIO = { etapas: [], itens: [], descartados: [] };

export default function Painel({
  usuario,
  empresaInicial,
  avisoInicial,
  marcadosIniciais,
}) {
  const [aba, setAba] = useState("inicio");
  const [empresa, setEmpresa] = useState(empresaInicial);
  const [aviso, setAviso] = useState(avisoInicial);
  const [marcados, setMarcados] = useState(marcadosIniciais);
  const [editais, setEditais] = useState(EDITAIS_VAZIOS);
  const [carregandoMais, setCarregandoMais] = useState(false);
  const [funil, setFunil] = useState(FUNIL_VAZIO);
  const [documentos, setDocumentos] = useState(null);
  const [editalEmDetalhe, setEditalEmDetalhe] = useState(null);
  const [detalheAberto, setDetalheAberto] = useState(false);
  const [mensagem, setMensagem] = useState("");
  const [avisoVisivel, setAvisoVisivel] = useState(false);
  const conteudo = useRef(null);
  const prazoDoAviso = useRef(null);

  const avisar = useCallback((texto) => {
    setMensagem(texto);
    setAvisoVisivel(true);
    clearTimeout(prazoDoAviso.current);
    prazoDoAviso.current = setTimeout(() => setAvisoVisivel(false), 2600);
  }, []);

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

  // A IA resume os editais que aparecem; cada cartão troca o objeto pelo
  // resumo quando ele chega. A lista não espera.
  const resumir = useCallback(async (brutos) => {
    const ids = brutos.filter((edital) => !edital.resumo).map(({ id }) => id);
    if (ids.length === 0) return;

    const resumos = await api.buscarResumos(ids, { fetch });

    setEditais((atual) => ({
      ...atual,
      brutos: atual.brutos.map((edital) =>
        resumos[edital.id] ? { ...edital, resumo: resumos[edital.id] } : edital,
      ),
    }));
  }, []);

  // Com a empresa escolhida: editais, funil e documentos dela.
  useEffect(() => {
    if (!empresa) {
      setEditais(EDITAIS_VAZIOS);
      setFunil(FUNIL_VAZIO);
      setDocumentos(null);
      return;
    }

    let ativo = true;
    setEditais({ ...EDITAIS_VAZIOS, estado: "carregando" });

    api
      .buscarEditais(empresa.cnpj, 1, { fetch })
      .then((corpo) => {
        if (!ativo) return;
        setEditais({
          estado: "pronto",
          brutos: corpo.editais,
          pagina: corpo.pagina,
          totalPaginas: corpo.total_paginas,
          total: corpo.total,
          motivo: corpo.motivo_da_lista_vazia,
          certidoes: corpo.certidoes ?? {},
        });
        resumir(corpo.editais);
      })
      .catch(() => ativo && setEditais({ ...EDITAIS_VAZIOS, estado: "erro" }));

    api
      .buscarFunil({ fetch })
      .then((corpo) => ativo && setFunil(corpo))
      .catch(() => {});

    api
      .buscarDocumentos({ fetch })
      .then(
        (corpo) =>
          ativo && setDocumentos(corpo.documentos.map(linhaDoDocumento)),
      )
      .catch(() => ativo && setDocumentos([]));

    return () => {
      ativo = false;
    };
  }, [empresa, resumir]);

  async function carregarMais() {
    setCarregandoMais(true);

    try {
      const corpo = await api.buscarEditais(empresa.cnpj, editais.pagina + 1, {
        fetch,
      });
      setEditais((atual) => ({
        ...atual,
        brutos: [...atual.brutos, ...corpo.editais],
        pagina: corpo.pagina,
        totalPaginas: corpo.total_paginas,
      }));
      resumir(corpo.editais);
    } catch {
      avisar("Não deu para carregar mais agora. Tente de novo.");
    } finally {
      setCarregandoMais(false);
    }
  }

  async function confirmarEmpresa(cnpj) {
    const corpo = await api.acompanharEmpresa(cnpj, { fetch });
    setEmpresa(corpo.empresa);
    setAviso(corpo.aviso);
    setMarcados(corpo.marcados ?? {});
    return corpo.empresa;
  }

  async function trocarEmpresa() {
    try {
      await api.deixarDeAcompanhar({ fetch });
      setEmpresa(null);
      setAviso(null);
      setMarcados({});
      window.location.hash = "inicio";
    } catch {
      avisar("Não deu para trocar agora. Tente de novo.");
    }
  }

  async function sair() {
    await api.sair({ fetch }).catch(() => {});
    window.location.assign("/prototipo/entrar");
  }

  const daEmpresa = { empresa, marcados, certidoes: editais.certidoes };
  const todosOsCartoes = editais.brutos.map((edital) =>
    editalParaCartao(edital, daEmpresa),
  );
  const cartoes = semOsDoFunil(todosOsCartoes, funil);

  function abrir(cartao) {
    setEditalEmDetalhe(cartao);
    setDetalheAberto(true);
  }

  // Muda na tela na hora e grava na API; se falhar, volta como estava.
  async function mover(cartaoOuItem, etapa, textoDoAviso) {
    const anterior = funil;
    const edital = editais.brutos.find(({ id }) => id === cartaoOuItem.id);
    const item = cartaoParaItem(cartaoOuItem, edital, etapa);
    const existente = funil.itens.find(
      ({ edital_id }) => edital_id === item.edital_id,
    );

    setFunil((atual) =>
      moverNoFunil(atual, existente ? { ...existente, etapa } : item),
    );
    avisar(textoDoAviso);

    try {
      await api.moverNoFunil(item.edital_id, etapa, { fetch });
    } catch {
      setFunil(anterior);
      avisar("Não deu para salvar. Tente de novo.");
    }
  }

  function avaliar(cartao, participar) {
    setDetalheAberto(false);
    mover(
      cartao,
      participar ? "analisando" : "descartado",
      participar
        ? 'Foi para o funil, em "Analisando"'
        : "Pronto, não mostramos mais esse edital",
    );
  }

  function avancar(item, destino) {
    mover(item, destino.id, `Movido para "${destino.nome}"`);
  }

  const contagem = {
    editais: empresa ? cartoes.length : null,
    funil: empresa ? funil.itens.length : null,
    documentos: documentos ? documentosComPendencia(documentos) || null : null,
  };

  return (
    <>
      <Cabecalho titulo="Shoyu" />
      <div className="app" inert={detalheAberto}>
        <BarraLateral
          atual={aba}
          contagem={contagem}
          usuario={usuario}
          empresa={empresa}
          trocarEmpresa={trocarEmpresa}
          sair={sair}
        />
        <main ref={conteudo}>
          <Tela nome="inicio" atual={aba}>
            <Inicio
              usuario={usuario}
              empresa={empresa}
              aviso={aviso}
              confirmarEmpresa={confirmarEmpresa}
              cartoes={cartoes}
              editais={editais}
              documentos={documentos}
              avisar={avisar}
            />
          </Tela>
          <Tela nome="editais" atual={aba}>
            <Editais
              empresa={empresa}
              editais={editais}
              cartoes={cartoes}
              abrir={abrir}
              avaliar={avaliar}
              carregarMais={carregarMais}
              carregandoMais={carregandoMais}
            />
          </Tela>
          <Tela nome="funil" atual={aba}>
            <Funil empresa={empresa} funil={funil} avancar={avancar} />
          </Tela>
          <Tela nome="documentos" atual={aba}>
            <Documentos empresa={empresa} documentos={documentos} />
          </Tela>
          <Tela nome="config" atual={aba}>
            <Configuracoes />
          </Tela>
        </main>
      </div>
      <DetalheDoEdital
        edital={editalEmDetalhe}
        cnpj={empresa?.cnpj}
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
