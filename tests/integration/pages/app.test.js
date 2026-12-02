import { renderToStaticMarkup } from "react-dom/server";
import database from "infra/database.js";
import empresaModel from "models/empresa.js";
import empresaDoUsuario from "models/empresa-do-usuario.js";
import sessao from "models/sessao.js";
import usuario from "models/usuario.js";
import Painel, { getServerSideProps } from "pages/app.js";

import ativa from "tests/fixtures/brasilapi/ativa-26546841000192.json";
import { empresaDaReceita } from "tests/empresa-da-receita.js";
import baixada from "tests/fixtures/brasilapi/baixada-67112284000189.json";

const ATIVA = "26546841000192";
const BAIXADA = "67112284000189";
const TELEFONE = "+5500000000901";

async function limpar() {
  await database.query({
    text: "DELETE FROM usuarios WHERE telefone = $1;",
    values: [TELEFONE],
  });
  await database.query({
    text: "DELETE FROM empresas WHERE cnpj = ANY($1);",
    values: [[ATIVA, BAIXADA]],
  });
}

beforeEach(limpar);
afterAll(limpar);

async function entrar({ empresa = null } = {}) {
  const conta = await usuario.entrarComTelefone(TELEFONE);
  const { token } = await sessao.criar(conta.id);

  if (empresa) {
    const convertida = await empresaDaReceita(empresa);
    await empresaModel.salvar(convertida);
    await empresaDoUsuario.confirmar(conta.id, convertida.cnpj);
  }

  return { conta, req: { cookies: { shoyu_sessao: token } } };
}

function html(elemento) {
  return renderToStaticMarkup(elemento).replace(/<!-- -->/g, "");
}

async function painelDe(opcoes) {
  const { props } = await getServerSideProps(await entrar(opcoes));
  return { props, pagina: html(<Painel {...props} />) };
}

describe("/app no servidor", () => {
  test("quem não entrou vai para /entrar", async () => {
    const resultado = await getServerSideProps({ req: { cookies: {} } });

    expect(resultado).toEqual({
      redirect: { destination: "/entrar", permanent: false },
    });
  });

  test("sessão inválida também vai para /entrar", async () => {
    const resultado = await getServerSideProps({
      req: { cookies: { shoyu_sessao: "nao-existe" } },
    });

    expect(resultado.redirect.destination).toBe("/entrar");
  });

  test("quem entrou e ainda não escolheu empresa: sem empresa", async () => {
    const { props } = await getServerSideProps(await entrar());

    expect(props.usuario.telefone).toBe(TELEFONE);
    expect(props.empresaInicial).toBeNull();
    expect(props.avisoInicial).toBeNull();
    // As props vão para o navegador como JSON.
    expect(JSON.parse(JSON.stringify(props))).toEqual(props);
  });

  test("a empresa acompanhada já vem do servidor", async () => {
    const { props } = await getServerSideProps(
      await entrar({ empresa: ativa }),
    );

    expect(props.empresaInicial).toMatchObject({
      cnpj: ATIVA,
      pode_licitar: true,
    });
    expect(props.avisoInicial).toBeNull();
  });

  test("empresa que não pode licitar vem com o aviso da situação", async () => {
    const { props } = await getServerSideProps(
      await entrar({ empresa: baixada }),
    );

    expect(props.empresaInicial.cnpj).toBe(BAIXADA);
    expect(props.avisoInicial).toMatch(/não pode participar de licitações/);
  });

  test("marcações iniciais no SSR já incluem marcações manuais e PDFs enviados anteriormente", async () => {
    const { conta, req } = await entrar({ empresa: ativa });
    await empresaDoUsuario.guardarMarcados(conta.id, {
      alvaras: { tem: true, validade: "2027-06-01" },
      certidao_estadual: { tem: true, validade: "2026-10-01" },
    });
    await empresaDoUsuario.enviarDocumento(conta.id, {
      tipo: "balanco",
      arquivo: Buffer.from("%PDF-1.4 balanco"),
      nome: "balanco.pdf",
    });
    await empresaDoUsuario.enviarDocumento(conta.id, {
      tipo: "certidao_estadual",
      arquivo: Buffer.from("%PDF-1.4 estadual"),
      nome: "estadual.pdf",
      validade: "2027-09-30",
    });

    const { props } = await getServerSideProps({ req });

    expect(props.marcadosIniciais).toEqual({
      alvaras: { tem: true, validade: "2027-06-01" },
      certidao_estadual: { tem: true, validade: "2027-09-30" },
      balanco: { tem: true, validade: null },
    });
  });
});

describe("barra lateral", () => {
  // A aba Configurações é a da issue #53 (dados da proposta); a #config de
  // mentira do protótipo continua fora.
  test("Oportunidades, Funil, Documentos e Configurações", async () => {
    const { pagina } = await painelDe({ empresa: ativa });

    expect(pagina).toContain('href="#inicio"');
    expect(pagina).toContain('href="#oportunidades"');
    expect(pagina).toContain("Oportunidades");
    expect(pagina).toContain('href="#funil"');
    expect(pagina).toContain('href="#documentos"');
    expect(pagina).toContain('href="#configuracoes"');
    expect(pagina).not.toContain('href="#config"');
    expect(pagina).not.toContain('href="#editais"');
    expect(pagina).not.toContain("Minha conta");
  });

  test("o menu da conta troca de empresa e sai", async () => {
    const { pagina } = await painelDe({ empresa: ativa });

    expect(pagina).toContain("Trocar de empresa");
    expect(pagina).toContain("Sair");
  });

  test("sem empresa, não há empresa para trocar", async () => {
    const { pagina } = await painelDe();

    expect(pagina).not.toContain("Trocar de empresa");
    expect(pagina).toContain("Sair");
  });
});

describe("/app#inicio", () => {
  test("sem empresa: o campo de CNPJ, que aceita o alfanumérico", async () => {
    const { pagina } = await painelDe();

    expect(pagina).toContain('id="iCnpj"');
    expect(pagina).toContain("Buscar empresa");
    expect(pagina).toContain("O Shoyu acha os editais do seu ramo");
    // Sem inputMode numérico: o teclado precisa ter letras.
    expect(pagina).not.toContain('inputMode="numeric"');
    expect(pagina).not.toContain('inputmode="numeric"');
  });

  test("com empresa: o resumo de verdade, com atalhos para cada aba", async () => {
    const { pagina } = await painelDe({ empresa: ativa });

    expect(pagina).not.toContain('id="iCnpj"');
    const convertida = await empresaDaReceita(ativa);

    expect(pagina).toContain(convertida.nomeFantasia || convertida.razaoSocial);
    expect(pagina).toContain("Ativa na Receita Federal");
    expect(pagina).toContain("Certidões automáticas");
    expect(pagina).toContain('data-documento="certidao_federal"');
    expect(pagina).toContain('data-documento="certidao_fgts"');
    expect(pagina).toContain('data-documento="certidao_trabalhista"');
    expect(pagina).toMatch(/class="kpi atalho" href="#oportunidades"/);
    expect(pagina).toMatch(/class="kpi atalho" href="#funil"/);
    expect(pagina).toMatch(/class="kpi atalho" href="#documentos"/);
  });

  test("empresa que não pode licitar: o alerta aparece no resumo", async () => {
    const { pagina } = await painelDe({ empresa: baixada });

    expect(pagina).toMatch(/role="alert"[^>]*>A empresa está/);
  });

  test("sem chat simulado e sem promessa de espelhar o WhatsApp", async () => {
    for (const opcoes of [{}, { empresa: ativa }]) {
      const { pagina } = await painelDe(opcoes);

      expect(pagina).not.toContain("<textarea");
      expect(pagina).not.toContain("Pergunte à Shoyu");
      expect(pagina).not.toContain('role="log"');
      expect(pagina).not.toMatch(/WhatsApp/);
    }
  });
});
