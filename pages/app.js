import { useCallback, useEffect, useRef, useState } from "react";
import Cabecalho from "components/Cabecalho.js";
import { AcoesDoFunil, Funil } from "components/painel/Acompanhamento.js";
import AcessoAPlataforma from "components/painel/AcessoAPlataforma.js";
import ChavesMcp from "components/painel/ChavesMcp.js";
import Configuracoes from "components/painel/Configuracoes.js";
import Avisos from "components/painel/Avisos.js";
import BarraLateral, {
  abaDoHash,
  avisoDoHash,
} from "components/painel/BarraLateral.js";
import Documentos from "components/painel/Documentos.js";
import Editais, { DetalheDoEdital } from "components/painel/Editais.js";
import Inicio from "components/painel/Inicio.js";
import empresaDoUsuario from "models/empresa-do-usuario.js";
import { aplicarDocumentoEnviado, reverterMarcacao } from "models/prontidao.js";
import sessao from "models/sessao.js";
import * as cliente from "models/cliente.js";
import {
  cartaoDoDetalhe,
  cartaoDoItem,
  cartaoParaItem,
  comoEstava,
  documentosComPendencia,
  editalParaCartao,
  foraDasNovas,
  linhaDoDocumento,
  moverNoFunil,
  semOsDoFunil,
  tirarDoFunil,
} from "models/painel.js";

// /app: o painel de quem entrou. Sem sessão, volta para /entrar. A empresa
// que a pessoa acompanha e as marcações unificadas (manuais + PDFs enviados)
// já vêm do servidor, para a tela não piscar nem mostrar pendências erradas.
export async function getServerSideProps({ req }) {
  const usuario = await sessao.usuarioDaRequisicao(req);

  if (!usuario) {
    return { redirect: { destination: "/entrar", permanent: false } };
  }

  const { empresa, aviso, marcados } = await empresaDoUsuario.consultar(
    usuario.id,
  );

  return {
    props: JSON.parse(
      JSON.stringify({
        usuario,
        empresaInicial: empresa,
        avisoInicial: aviso,
        marcadosIniciais: marcados,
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

const AVISOS_VAZIOS = { avisos: [], nao_lidos: 0 };

// Marca (ou desmarca) um aviso como lido na lista, mantendo a contagem.
function comLido(estado, avisoId, lido) {
  const avisos = estado.avisos.map((aviso) =>
    aviso.id === avisoId ? { ...aviso, lido } : aviso,
  );

  return {
    avisos,
    nao_lidos: avisos.filter((aviso) => !aviso.lido).length,
  };
}

// Os documentos da empresa, já como linhas da tabela (situação de hoje).
async function buscarLinhasDosDocumentos() {
  const corpo = await cliente.buscarDocumentos({ fetch });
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
  const [avisos, setAvisos] = useState(AVISOS_VAZIOS);
  const [avisoEmFoco, setAvisoEmFoco] = useState(null);
  const [documentos, setDocumentos] = useState(null);
  const [credencial, setCredencial] = useState(undefined);
  const [termos, setTermos] = useState(undefined);
  const [configuracoes, setConfiguracoes] = useState(undefined);
  const [sessaoNaPlataforma, setSessaoNaPlataforma] = useState(undefined);
  const [acoesNaPlataforma, setAcoesNaPlataforma] = useState(undefined);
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
      setAvisoEmFoco(avisoDoHash(window.location.hash));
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

    const resumos = await cliente.buscarResumos(ids, { fetch });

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
      setAvisos(AVISOS_VAZIOS);
      setDocumentos(null);
      setCredencial(undefined);
      setTermos(undefined);
      setConfiguracoes(undefined);
      setSessaoNaPlataforma(undefined);
      setAcoesNaPlataforma(undefined);
      setCertidoes(CERTIDOES_PARADAS);
      return;
    }

    let ativo = true;
    setEditais({ ...EDITAIS_VAZIOS, estado: "carregando" });

    cliente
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

    cliente
      .buscarFunil({ fetch })
      .then((corpo) => ativo && setFunil(corpo))
      .catch(() => {});

    cliente
      .buscarAvisos({ fetch })
      .then((corpo) => ativo && setAvisos(corpo))
      .catch(() => {});

    buscarLinhasDosDocumentos()
      .then((linhas) => ativo && setDocumentos(linhas))
      .catch(() => ativo && setDocumentos([]));

    setCredencial(undefined);
    setTermos(undefined);
    cliente
      .buscarTermos({ fetch })
      .then((corpo) => ativo && setTermos(corpo.termos))
      .catch(() => ativo && setTermos(null));
    cliente
      .buscarCredencial({ fetch })
      .then((corpo) => ativo && setCredencial(corpo.credencial))
      // O cofre não abriu: algo pode estar guardado, e a pessoa ainda apaga.
      .catch(
        (erro) =>
          ativo &&
          setCredencial({
            erro: erro.explicacao ?? "Não deu para abrir o cofre agora.",
          }),
      );

    setConfiguracoes(undefined);
    cliente
      .buscarConfiguracoes({ fetch })
      .then((corpo) => ativo && setConfiguracoes(corpo.configuracoes))
      // Sem o que está guardado, o formulário em branco apagaria tudo.
      .catch(
        () =>
          ativo &&
          setConfiguracoes({
            erro: "Não deu para carregar as configurações. Recarregue a página.",
          }),
      );

    setSessaoNaPlataforma(undefined);
    cliente
      .buscarSessaoNaPlataforma({ fetch })
      .then((corpo) => ativo && setSessaoNaPlataforma(corpo.sessao))
      .catch(() => ativo && setSessaoNaPlataforma(undefined));

    setAcoesNaPlataforma(undefined);
    cliente
      .buscarAcoesNaPlataforma({ fetch })
      .then((corpo) => ativo && setAcoesNaPlataforma(corpo.acoes))
      .catch(() => ativo && setAcoesNaPlataforma(undefined));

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

    cliente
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
      const corpo = await cliente.buscarEditais(
        empresa.cnpj,
        editais.pagina + 1,
        { fetch },
      );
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
    const estado = await cliente.acompanharEmpresa(cnpj, { fetch });
    setEmpresa(estado.empresa);
    setAviso(estado.aviso);
    setMarcados(estado.marcados);
    return estado.empresa;
  }

  async function trocarEmpresa() {
    try {
      await cliente.deixarDeAcompanhar({ fetch });
      setEmpresa(null);
      setAviso(null);
      setMarcados({});
      window.location.hash = "inicio";
    } catch {
      avisar("Não deu para trocar agora. Tente de novo.");
    }
  }

  // Atualiza na hora as marcações de Prontidão (com setState funcional) para
  // os cartões de Oportunidades e o detalhe lateral mudarem sem recarregar. Se
  // a gravação falhar, reverte só esse tipo sobre o estado atual. A linha da
  // tabela de documentos (com Trocar/Baixar) e a barra lateral atualizam com o
  // item confirmado pela API.
  async function enviarDocumento(tipo, arquivo, validade) {
    const marcadosAntes = marcados;

    setMarcados((atual) => aplicarDocumentoEnviado(atual, tipo, validade));

    let item;

    try {
      item = await cliente.enviarDocumento(tipo, arquivo, validade, { fetch });
    } catch (erro) {
      setMarcados((atual) => reverterMarcacao(atual, marcadosAntes, tipo));
      throw new Error(
        erro instanceof cliente.ErroDaApi
          ? erro.message
          : "Sem conexão. Confira a internet e tente de novo.",
      );
    }

    const linha = linhaDoDocumento(item);
    setDocumentos((atual) =>
      atual
        ? atual.map((documento) =>
            documento.tipo === tipo ? linha : documento,
          )
        : atual,
    );
    setMarcados((atual) =>
      aplicarDocumentoEnviado(atual, tipo, item.enviado?.validade ?? null),
    );
    avisar(`${arquivo.name} salvo`);
  }

  async function sair() {
    await cliente.sair({ fetch }).catch(() => {});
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

  // O detalhe de um cartão do funil: o edital já carregado em Oportunidades,
  // ou, se ele não está na página carregada, o da API. Enquanto ela não
  // responde, o detalhe mostra o que o item do funil já tem.
  async function abrirDoFunil(editalId) {
    const bruto = editais.brutos.find(({ id }) => id === editalId);
    if (bruto) {
      abrir(editalParaCartao(bruto, daEmpresa));
      return;
    }

    const item = funil.itens.find(({ edital_id }) => edital_id === editalId);
    if (!item) return;
    abrir(cartaoDoItem(item));

    // A resposta só vale se o detalhe ainda é deste edital.
    const seAindaForEste = (cartao) => (atual) =>
      atual?.id === editalId ? cartao(atual) : atual;

    try {
      const detalhe = await cliente.buscarEdital(editalId, { fetch });
      setEditalEmDetalhe(
        seAindaForEste(() => cartaoDoDetalhe(detalhe, daEmpresa)),
      );
    } catch {
      setEditalEmDetalhe(
        seAindaForEste((atual) => ({
          ...atual,
          carregando: false,
          erro: "Não deu para carregar este edital agora. Tente de novo.",
        })),
      );
    }
  }

  // Muda o funil na tela na hora e grava na API. Se a gravação falhar, só
  // esse edital volta para onde estava: o que mudou nos outros fica.
  async function gravarNoFunil(editalId, mudar, gravar, textoDoAviso) {
    const antes = funil;

    setFunil(mudar);
    avisar(textoDoAviso);

    try {
      await gravar();
    } catch {
      setFunil((atual) => comoEstava(atual, antes, editalId));
      avisar("Não deu para salvar. Tente de novo.");
    }
  }

  function mover(cartaoOuItem, etapa, textoDoAviso) {
    const edital = editais.brutos.find(({ id }) => id === cartaoOuItem.id);
    const item = cartaoParaItem(cartaoOuItem, edital, etapa);
    const existente = funil.itens.find(
      ({ edital_id }) => edital_id === item.edital_id,
    );

    return gravarNoFunil(
      item.edital_id,
      // Movido à mão: quem moveu passa a ser a pessoa.
      (atual) =>
        moverNoFunil(
          atual,
          existente
            ? { ...existente, etapa, movido_por: "pessoa", fonte: null }
            : item,
        ),
      () => cliente.moverNoFunil(item.edital_id, etapa, { fetch }),
      textoDoAviso,
    );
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

  // Voltar ou avançar um cartão do funil.
  function moverNoKanban(editalId, destino) {
    mover({ id: editalId }, destino.id, `Movido para "${destino.nome}"`);
  }

  // Tira o edital do funil (ou dos descartados): ele volta para
  // Oportunidades.
  function tirar(editalId, textoDoAviso) {
    return gravarNoFunil(
      editalId,
      (atual) => tirarDoFunil(atual, editalId),
      () => cliente.tirarDoFunil(editalId, { fetch }),
      textoDoAviso,
    );
  }

  function remover(editalId) {
    setDetalheAberto(false);
    tirar(editalId, "Saiu do funil e voltou para Oportunidades");
  }

  function restaurar(editalId) {
    tirar(editalId, "Restaurado: o edital voltou para Oportunidades");
  }

  // Some com a contagem na hora; se a gravação falhar, só este aviso volta
  // a não lido.
  async function marcarAvisoLido(avisoId) {
    setAvisos((atual) => comLido(atual, avisoId, true));

    try {
      await cliente.marcarAvisoLido(avisoId, { fetch });
    } catch {
      setAvisos((atual) => comLido(atual, avisoId, false));
      avisar("Não deu para salvar. Tente de novo.");
    }
  }

  // O "aprovo" num aviso da sessão pública (issue #70). O erro vai para o
  // aviso com a explicação da API (prazo vencido, sem sessão...).
  async function aprovarPendencia(pendenciaId, corpo) {
    try {
      return await cliente.aprovarPendencia(pendenciaId, corpo, { fetch });
    } catch (erro) {
      throw new Error(erro.explicacao ?? "Não deu para enviar. Tente de novo.");
    }
  }

  // A credencial do Compras.gov.br: guardar e apagar trocam a aba na hora.
  // O erro vai para a tela com a explicação da API.
  async function noCofre(acao, falhou) {
    try {
      return await acao();
    } catch (erro) {
      throw new Error(erro.explicacao ?? falhou);
    }
  }

  async function aceitarTermos() {
    const corpo = await noCofre(
      () => cliente.aceitarTermos({ fetch }),
      "Não deu para registrar o aceite dos Termos. Tente de novo.",
    );
    setTermos(corpo.termos);
  }

  async function guardarCredencial(dados) {
    const corpo = await noCofre(
      () => cliente.guardarCredencial(dados, { fetch }),
      "Não deu para guardar. Tente de novo.",
    );
    setCredencial(corpo.credencial);
    // Credencial nova começa de novo: a entrada anterior foi apagada.
    setSessaoNaPlataforma(null);
    avisar("Credencial guardada no cofre");
  }

  async function apagarCredencial() {
    await noCofre(
      () => cliente.apagarCredencial({ fetch }),
      "Não deu para apagar. Tente de novo.",
    );
    setCredencial(null);
    // A Sessão na plataforma acaba junto (issue #96).
    setSessaoNaPlataforma(null);
    avisar("Credencial apagada: o Shoyu não tem mais o acesso");
  }

  // As Configurações da Empresa (issue #53): o erro vai para a tela com a
  // explicação da API (CPF, CEP ou banco que não conferem).
  async function guardarConfiguracoes(dados) {
    try {
      const corpo = await cliente.guardarConfiguracoes(dados, { fetch });
      setConfiguracoes(corpo.configuracoes);
      avisar("Configurações guardadas");
    } catch (erro) {
      throw new Error(
        erro.explicacao ?? "Não deu para guardar. Tente de novo.",
      );
    }
  }

  // Entra no Compras.gov.br, ou continua a entrada (a aprovação no app
  // gov.br, ou o código dele).
  async function entrarNaPlataforma(dados) {
    const corpo = await noCofre(
      () => cliente.entrarNaPlataforma(dados, { fetch }),
      "Não deu para entrar no Compras.gov.br. Tente de novo.",
    );
    setSessaoNaPlataforma(corpo.sessao);
    // Cada entrada deixa passos novos no histórico (issue #97).
    cliente
      .buscarAcoesNaPlataforma({ fetch })
      .then((historico) => setAcoesNaPlataforma(historico.acoes))
      .catch(() => {});
  }

  const itemEmDetalhe =
    editalEmDetalhe &&
    funil.itens.find(({ edital_id }) => edital_id === editalEmDetalhe.id);

  const contagem = {
    oportunidades: empresa ? cartoes.length : null,
    funil: empresa ? funil.itens.length : null,
    avisos: empresa ? avisos.nao_lidos || null : null,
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
            <Funil
              empresa={empresa}
              funil={funil}
              abrir={abrirDoFunil}
              mover={moverNoKanban}
              remover={remover}
              restaurar={restaurar}
            />
          </Tela>
          <Tela nome="avisos" atual={aba}>
            <Avisos
              empresa={empresa}
              avisos={avisos.avisos}
              emFoco={avisoEmFoco}
              marcarLido={marcarAvisoLido}
              aprovarPendencia={aprovarPendencia}
            />
          </Tela>
          <Tela nome="documentos" atual={aba}>
            <Documentos
              empresa={empresa}
              documentos={documentos}
              enviar={enviarDocumento}
            />
          </Tela>
          <Tela nome="configuracoes" atual={aba}>
            <Configuracoes
              empresa={empresa}
              configuracoes={configuracoes}
              guardar={guardarConfiguracoes}
            />
          </Tela>
          <Tela nome="acesso" atual={aba}>
            <AcessoAPlataforma
              empresa={empresa}
              credencial={credencial}
              guardar={guardarCredencial}
              apagar={apagarCredencial}
              termos={termos}
              aceitar={aceitarTermos}
              sessao={sessaoNaPlataforma}
              entrar={entrarNaPlataforma}
              acoes={acoesNaPlataforma}
            />
            <ChavesMcp />
          </Tela>
        </main>
      </div>
      <DetalheDoEdital
        edital={editalEmDetalhe}
        empresa={empresa}
        aberto={detalheAberto}
        fechar={() => setDetalheAberto(false)}
        avaliar={avaliar}
        acoes={
          itemEmDetalhe && (
            <AcoesDoFunil
              etapas={funil.etapas}
              editalId={itemEmDetalhe.edital_id}
              etapa={itemEmDetalhe.etapa}
              mover={moverNoKanban}
              remover={remover}
            />
          )
        }
      />
      <div className={avisoVisivel ? "toast on" : "toast"} role="status">
        {mensagem}
      </div>
    </>
  );
}
