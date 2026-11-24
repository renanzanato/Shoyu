import { useCallback, useEffect, useRef, useState } from "react";
import Cabecalho from "components/Cabecalho.js";
import { Funil } from "components/painel/Acompanhamento.js";
import BarraLateral, { abaDoHash } from "components/painel/BarraLateral.js";
import Documentos from "components/painel/Documentos.js";
import Editais, { DetalheDoEdital } from "components/painel/Editais.js";
import Inicio from "components/painel/Inicio.js";
import empresaModel from "models/empresa.js";
import sessao from "models/sessao.js";
import usuarioModel from "models/usuario.js";
import * as api from "models/api-do-painel.js";
import {
  cartaoParaItem,
  documentosComPendencia,
  editalParaCartao,
  foraDasNovas,
  linhaDoDocumento,
  moverNoFunil,
  semOsDoFunil,
} from "models/painel.js";

// /app: o painel de quem entrou. Sem sessão, volta para /entrar. A empresa
// que a pessoa acompanha já vem do servidor, para a tela não piscar.
export async function getServerSideProps({ req }) {
  const usuario = await sessao.usuarioDaRequisicao(req);

  if (!usuario) {
    return { redirect: { destination: "/entrar", permanent: false } };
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
  foraDasNovas: [],
  certidoes: {},
  consultarCertidoes: false,
};

// As certidões automáticas da empresa: as que já vieram da API e o
// andamento da consulta (POST /api/v1/empresas/<cnpj>/certidoes).
const CERTIDOES_PARADAS = {
  certidoes: {},
  consultando: false,
  falhas: {},
  erro: null,
};

const FUNIL_VAZIO = { etapas: [], itens: [], descartados: [] };

// Os documentos da empresa, já como linhas da tabela (situação de hoje).
async function buscarLinhasDosDocumentos() {
  const corpo = await api.buscarDocumentos({ fetch });
  return corpo.documentos.map(linhaDoDocumento);
}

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
  const [certidoes, setCertidoes] = useState(CERTIDOES_PARADAS);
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
      setCertidoes(CERTIDOES_PARADAS);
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
          foraDasNovas: corpo.fora_das_novas ?? [],
          certidoes: corpo.certidoes ?? {},
          consultarCertidoes: Boolean(corpo.consultar_certidoes),
        });
        setCertidoes({
          ...CERTIDOES_PARADAS,
          certidoes: corpo.certidoes ?? {},
        });
        resumir(corpo.editais);
      })
      .catch(() => ativo && setEditais({ ...EDITAIS_VAZIOS, estado: "erro" }));

    api
      .buscarFunil({ fetch })
      .then((corpo) => ativo && setFunil(corpo))
      .catch(() => {});

    buscarLinhasDosDocumentos()
      .then((linhas) => ativo && setDocumentos(linhas))
      .catch(() => ativo && setDocumentos([]));

    // A situação muda com o dia: quem deixa a aba aberta e volta para ela
    // vê a de hoje.
    function aoVoltar() {
      if (document.visibilityState !== "visible") return;
      buscarLinhasDosDocumentos()
        .then((linhas) => ativo && setDocumentos(linhas))
        .catch(() => {});
    }
    document.addEventListener("visibilitychange", aoVoltar);

    return () => {
      ativo = false;
      document.removeEventListener("visibilitychange", aoVoltar);
    };
  }, [empresa, resumir]);

  // A API avisa quando alguma certidão automática falta ou venceu: o painel
  // consulta sozinho, uma vez por empresa, e os documentos são recarregados
  // com as validades novas.
  const consultarCertidoes = editais.consultarCertidoes;
  const cnpj = empresa?.cnpj;

  useEffect(() => {
    if (!cnpj || !consultarCertidoes) return;

    let ativo = true;
    setCertidoes((atual) => ({ ...atual, consultando: true, erro: null }));

    api
      .consultarCertidoes(cnpj, { fetch })
      .then((corpo) => {
        if (!ativo) return;
        setCertidoes({
          certidoes: corpo.certidoes ?? {},
          consultando: false,
          falhas: corpo.falhas ?? {},
          erro: null,
        });
        // Sem mexer em editais.consultarCertidoes: mudar a dependência
        // desligaria este efeito antes de os documentos chegarem. A lista
        // só volta a pedir consulta quando a empresa muda.
        setEditais((atual) => ({
          ...atual,
          certidoes: corpo.certidoes ?? atual.certidoes,
        }));
        buscarLinhasDosDocumentos()
          .then((linhas) => ativo && setDocumentos(linhas))
          .catch(() => {});
      })
      .catch(
        (erro) =>
          ativo &&
          setCertidoes((atual) => ({
            ...atual,
            consultando: false,
            erro:
              erro?.status === 503
                ? erro.message
                : "Não conseguimos consultar as certidões agora.",
          })),
      );

    return () => {
      ativo = false;
    };
  }, [cnpj, consultarCertidoes]);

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

  // Grava o PDF e relê a lista: a situação e a contagem de pendências na
  // barra lateral saem recalculadas pela API. A lista, e não só o item do
  // PUT, porque nela a certidão consultada pelo Shoyu conta junto.
  async function enviarDocumento(tipo, arquivo, validade) {
    let item;

    try {
      item = await api.enviarDocumento(tipo, arquivo, validade, { fetch });
    } catch (erro) {
      throw new Error(
        erro instanceof api.ErroDaApi
          ? erro.message
          : "Sem conexão. Confira a internet e tente de novo.",
      );
    }

    try {
      setDocumentos(await buscarLinhasDosDocumentos());
    } catch {
      // Sem a lista agora: vale o item que o PUT devolveu.
      const linha = linhaDoDocumento(item);
      setDocumentos((atual) =>
        atual.map((documento) => (documento.tipo === tipo ? linha : documento)),
      );
    }
    avisar(`${arquivo.name} salvo`);
  }

  async function sair() {
    await api.sair({ fetch }).catch(() => {});
    window.location.assign("/entrar");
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
    oportunidades: empresa ? cartoes.length : null,
    funil: empresa ? funil.itens.length : null,
    documentos: documentos ? documentosComPendencia(documentos) || null : null,
  };

  return (
    <>
      <Cabecalho titulo="Shoyu · Painel" />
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
              editais={editais}
              funil={funil}
              documentos={documentos}
              certidoes={certidoes}
              avisar={avisar}
            />
          </Tela>
          <Tela nome="oportunidades" atual={aba}>
            <Editais
              empresa={empresa}
              editais={editais}
              cartoes={cartoes}
              foraDasNovas={foraDasNovas(editais.foraDasNovas, empresa?.cnpj)}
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
            <Documentos
              empresa={empresa}
              documentos={documentos}
              enviar={enviarDocumento}
            />
          </Tela>
        </main>
      </div>
      <DetalheDoEdital
        edital={editalEmDetalhe}
        empresa={empresa}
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
