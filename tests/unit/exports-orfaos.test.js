// Todo export de módulo da aplicação (models/, components/ e infra/, exceto
// migrations e scripts CLI) precisa ter pelo menos um consumidor vivo fora de
// tests/. Exports usados apenas dentro do próprio módulo ou apenas por testes
// são código órfão (issue #40).
//
// A análise resolve importações e exportações por módulo (CJS e ESM) a partir
// da AST (espree), com rastreamento de escopo léxico e propagação de
// re-exports, sem depender de busca solta por nome.
const fs = require("node:fs");
const path = require("node:path");
const espree = require("espree");

const EXTENSOES = [".js", ".mjs", ".cjs"];
const EXTENSOES_REGEX = /\.(?:js|mjs|cjs)$/;
const PREFIXO_DO_PROJETO = /^(components|models|infra|config|pages|docs)\//;
const CONFIGS_DA_RAIZ = [
  "next.config.js",
  "jest.config.js",
  "playwright.config.js",
  "eslint.config.mjs",
];

function normalizarCaminho(caminho) {
  return caminho.split(path.sep).join("/");
}

function listarArquivos(pasta) {
  if (!fs.existsSync(pasta)) return [];

  return fs
    .readdirSync(pasta, { recursive: true })
    .map((arquivo) => path.posix.join(pasta, normalizarCaminho(arquivo)))
    .filter((arquivo) => EXTENSOES_REGEX.test(arquivo))
    .sort();
}

function ehArquivoReal(caminho) {
  try {
    return fs.statSync(caminho).isFile();
  } catch {
    return false;
  }
}

function modulosDaAplicacao() {
  return [
    ...listarArquivos("models"),
    ...listarArquivos("components"),
    ...listarArquivos("infra").filter(
      (arquivo) =>
        !arquivo.startsWith("infra/migrations/") &&
        !arquivo.startsWith("infra/scripts/"),
    ),
  ].sort();
}

function consumidoresDaAplicacao() {
  return [
    ...listarArquivos("pages"),
    ...listarArquivos("components"),
    ...listarArquivos("models"),
    ...listarArquivos("infra").filter(
      (arquivo) => !arquivo.startsWith("infra/migrations/"),
    ),
    ...listarArquivos("docs"),
    ...CONFIGS_DA_RAIZ.filter(ehArquivoReal),
  ].sort();
}

function parsearCodigo(codigo) {
  try {
    return espree.parse(codigo, {
      ecmaVersion: "latest",
      sourceType: "module",
      ecmaFeatures: { jsx: true },
    });
  } catch {
    return espree.parse(codigo, {
      ecmaVersion: "latest",
      sourceType: "script",
      ecmaFeatures: { jsx: true },
    });
  }
}

function resolverModulo(arquivoOrigem, especificador, existeArquivo) {
  if (!especificador || typeof especificador !== "string") return null;

  const candidato = especificador.startsWith(".")
    ? path.posix.normalize(
        path.posix.join(path.posix.dirname(arquivoOrigem), especificador),
      )
    : especificador;

  if (!PREFIXO_DO_PROJETO.test(candidato)) return null;

  if (existeArquivo(candidato)) return candidato;

  for (const extensao of EXTENSOES) {
    if (existeArquivo(`${candidato}${extensao}`)) {
      return `${candidato}${extensao}`;
    }
  }

  for (const extensao of EXTENSOES) {
    const indice = path.posix.join(candidato, `index${extensao}`);
    if (existeArquivo(indice)) return indice;
  }

  return null;
}

function nomesDoPadrao(padrao, nomes = []) {
  if (!padrao) return nomes;

  if (padrao.type === "Identifier") {
    nomes.push(padrao.name);
  } else if (padrao.type === "RestElement") {
    nomesDoPadrao(padrao.argument, nomes);
  } else if (padrao.type === "AssignmentPattern") {
    nomesDoPadrao(padrao.left, nomes);
  } else if (padrao.type === "ArrayPattern") {
    for (const elemento of padrao.elements) {
      if (elemento) nomesDoPadrao(elemento, nomes);
    }
  } else if (padrao.type === "ObjectPattern") {
    for (const prop of padrao.properties) {
      if (prop.type === "RestElement") {
        nomesDoPadrao(prop.argument, nomes);
      } else if (prop.type === "Property") {
        nomesDoPadrao(prop.value, nomes);
      }
    }
  }

  return nomes;
}

function chaveLiteral(no, computada) {
  if (computada || !no) return null;
  if (no.type === "Identifier") return no.name;
  if (no.type === "Literal") return String(no.value);
  return null;
}

function ehModuleExports(no) {
  return (
    no &&
    no.type === "MemberExpression" &&
    !no.computed &&
    no.object.type === "Identifier" &&
    no.object.name === "module" &&
    no.property.type === "Identifier" &&
    no.property.name === "exports"
  );
}

function ehAlvoDeExportCjs(no) {
  if (!no) return false;
  if (no.type === "Identifier" && no.name === "exports") return true;
  return ehModuleExports(no);
}

function especificadorDoRequire(no) {
  if (
    no &&
    no.type === "CallExpression" &&
    no.callee.type === "Identifier" &&
    no.callee.name === "require" &&
    no.arguments.length === 1 &&
    no.arguments[0].type === "Literal" &&
    typeof no.arguments[0].value === "string"
  ) {
    return no.arguments[0].value;
  }

  return null;
}

function extrairExportacoes(arquivo, ast, resolver) {
  const nomes = new Set();
  const reexports = []; // { exportado, origem, importado }
  const variaveisDoTopo = new Map();
  const modulosDoTopo = new Map(); // local -> { modulo, propriedade? }
  const nosDeReexport = new Set();

  for (const stmt of ast.body) {
    if (stmt.type === "ImportDeclaration") {
      const modulo = resolver(arquivo, stmt.source.value);
      if (!modulo) continue;

      for (const spec of stmt.specifiers) {
        if (spec.type === "ImportSpecifier") {
          modulosDoTopo.set(spec.local.name, {
            modulo,
            propriedade: spec.imported.name,
          });
        } else if (spec.type === "ImportNamespaceSpecifier") {
          modulosDoTopo.set(spec.local.name, { modulo, namespace: true });
        } else if (spec.type === "ImportDefaultSpecifier") {
          modulosDoTopo.set(spec.local.name, { modulo, padrao: true });
        }
      }
    } else if (stmt.type === "VariableDeclaration") {
      for (const decl of stmt.declarations) {
        if (decl.id.type === "Identifier" && decl.init) {
          variaveisDoTopo.set(decl.id.name, decl.init);
          const spec = especificadorDoRequire(decl.init);
          if (spec) {
            const modulo = resolver(arquivo, spec);
            if (modulo) {
              modulosDoTopo.set(decl.id.name, { modulo, namespace: true });
            }
          }
        } else if (decl.id.type === "ObjectPattern" && decl.init) {
          const spec = especificadorDoRequire(decl.init);
          const modulo = spec ? resolver(arquivo, spec) : null;
          if (modulo) {
            for (const prop of decl.id.properties) {
              if (
                prop.type === "Property" &&
                prop.value.type === "Identifier"
              ) {
                const chave = chaveLiteral(prop.key, prop.computed);
                if (chave) {
                  modulosDoTopo.set(prop.value.name, {
                    modulo,
                    propriedade: chave,
                  });
                }
              }
            }
          }
        }
      }
    }
  }

  function registrarExpressaoReexport(exportado, expr) {
    if (!expr) return false;

    if (
      expr.type === "MemberExpression" &&
      expr.object.type === "Identifier" &&
      !expr.computed
    ) {
      const info = modulosDoTopo.get(expr.object.name);
      const prop = chaveLiteral(expr.property, expr.computed);
      if (info && (info.namespace || info.padrao) && prop) {
        reexports.push({
          exportado,
          origem: info.modulo,
          importado: prop,
        });
        nosDeReexport.add(expr);
        return true;
      }
    }

    if (expr.type === "Identifier") {
      const info = modulosDoTopo.get(expr.name);
      if (info && info.propriedade) {
        reexports.push({
          exportado,
          origem: info.modulo,
          importado: info.propriedade,
        });
        nosDeReexport.add(expr);
        return true;
      }
    }

    if (
      expr.type === "MemberExpression" &&
      !expr.computed &&
      especificadorDoRequire(expr.object)
    ) {
      const modulo = resolver(arquivo, especificadorDoRequire(expr.object));
      const prop = chaveLiteral(expr.property, expr.computed);
      if (modulo && prop) {
        reexports.push({ exportado, origem: modulo, importado: prop });
        nosDeReexport.add(expr);
        return true;
      }
    }

    return false;
  }

  for (const stmt of ast.body) {
    if (stmt.type === "ExportNamedDeclaration") {
      if (stmt.source) {
        const modulo = resolver(arquivo, stmt.source.value);
        for (const spec of stmt.specifiers) {
          const exportado = spec.exported.name;
          nomes.add(exportado);
          if (modulo) {
            reexports.push({
              exportado,
              origem: modulo,
              importado: spec.local.name,
            });
          }
        }
      } else {
        if (stmt.declaration) {
          const decl = stmt.declaration;
          if (
            (decl.type === "FunctionDeclaration" ||
              decl.type === "ClassDeclaration") &&
            decl.id
          ) {
            nomes.add(decl.id.name);
          } else if (decl.type === "VariableDeclaration") {
            for (const item of decl.declarations) {
              for (const nome of nomesDoPadrao(item.id)) {
                nomes.add(nome);
              }
            }
          }
        }

        for (const spec of stmt.specifiers) {
          const exportado = spec.exported.name;
          nomes.add(exportado);
          const info = modulosDoTopo.get(spec.local.name);
          if (info?.propriedade) {
            reexports.push({
              exportado,
              origem: info.modulo,
              importado: info.propriedade,
            });
          }
        }
      }
    } else if (stmt.type === "ExportDefaultDeclaration") {
      nomes.add("default");
    } else if (stmt.type === "ExportAllDeclaration") {
      const modulo = resolver(arquivo, stmt.source.value);
      if (stmt.exported) {
        nomes.add(stmt.exported.name);
        if (modulo) {
          reexports.push({
            exportado: stmt.exported.name,
            origem: modulo,
            importado: "*",
          });
        }
      } else if (modulo) {
        reexports.push({
          exportado: "*",
          origem: modulo,
          importado: "*",
        });
      }
    } else if (stmt.type === "ExpressionStatement") {
      const expr = stmt.expression;

      if (expr.type === "AssignmentExpression" && expr.operator === "=") {
        const { left, right } = expr;

        // module.exports = ...
        if (ehModuleExports(left)) {
          let alvo = right;
          if (
            alvo.type === "Identifier" &&
            variaveisDoTopo.has(alvo.name) &&
            !modulosDoTopo.has(alvo.name)
          ) {
            alvo = variaveisDoTopo.get(alvo.name);
          }

          if (alvo.type === "ObjectExpression") {
            for (const prop of alvo.properties) {
              if (prop.type === "Property") {
                const nome = chaveLiteral(prop.key, prop.computed);
                if (nome) {
                  nomes.add(nome);
                  registrarExpressaoReexport(nome, prop.value);
                }
              } else if (prop.type === "SpreadElement") {
                const info =
                  prop.argument.type === "Identifier"
                    ? modulosDoTopo.get(prop.argument.name)
                    : null;
                if (info && (info.namespace || info.padrao)) {
                  reexports.push({
                    exportado: "*",
                    origem: info.modulo,
                    importado: "*",
                  });
                  nosDeReexport.add(prop.argument);
                }
              }
            }
          } else {
            nomes.add("default");
            registrarExpressaoReexport("default", alvo);
          }
        } else if (
          left.type === "MemberExpression" &&
          !left.computed &&
          ehAlvoDeExportCjs(left.object)
        ) {
          const nome = chaveLiteral(left.property, left.computed);
          if (nome) {
            nomes.add(nome);
            registrarExpressaoReexport(nome, right);
          }
        }
      } else if (
        expr.type === "CallExpression" &&
        expr.callee.type === "MemberExpression" &&
        !expr.callee.computed &&
        expr.callee.object.type === "Identifier" &&
        expr.callee.object.name === "Object" &&
        expr.callee.property.type === "Identifier" &&
        expr.callee.property.name === "assign" &&
        expr.arguments.length >= 2 &&
        ehAlvoDeExportCjs(expr.arguments[0])
      ) {
        for (const arg of expr.arguments.slice(1)) {
          if (arg.type === "ObjectExpression") {
            for (const prop of arg.properties) {
              if (prop.type === "Property") {
                const nome = chaveLiteral(prop.key, prop.computed);
                if (nome) {
                  nomes.add(nome);
                  registrarExpressaoReexport(nome, prop.value);
                }
              }
            }
          }
        }
      }
    }
  }

  return { nomes, reexports, nosDeReexport };
}

function extrairUsos(arquivo, ast, resolver, nosDeReexport = new Set()) {
  // Mapa de modulo -> Set<nome | "*">
  const usos = new Map();

  function registrar(modulo, nome) {
    if (!modulo || modulo === arquivo) return;
    if (!usos.has(modulo)) usos.set(modulo, new Set());
    usos.get(modulo).add(nome);
  }

  // Pilha de escopos léxicos: cada escopo mapeia nome -> { tipo, modulo, ... } | { sombra: true }
  const escopos = [new Map()];

  function escopoAtual() {
    return escopos[escopos.length - 1];
  }

  function buscarBinding(nome) {
    for (let i = escopos.length - 1; i >= 0; i--) {
      if (escopos[i].has(nome)) {
        return escopos[i].get(nome);
      }
    }
    return null;
  }

  function declararSombra(padrao, escopo = escopoAtual()) {
    for (const nome of nomesDoPadrao(padrao)) {
      escopo.set(nome, { sombra: true });
    }
  }

  // Coleta bindings de importação do topo (ESM)
  const reexportadoDiretamente = new Set();
  for (const stmt of ast.body) {
    if (stmt.type === "ExportNamedDeclaration" && !stmt.source) {
      for (const spec of stmt.specifiers) {
        reexportadoDiretamente.add(spec.local.name);
      }
    }
  }

  for (const stmt of ast.body) {
    if (stmt.type === "ImportDeclaration") {
      const modulo = resolver(arquivo, stmt.source.value);
      if (!modulo) continue;

      if (stmt.specifiers.length === 0) {
        registrar(modulo, "*");
        continue;
      }

      for (const spec of stmt.specifiers) {
        if (spec.type === "ImportSpecifier") {
          const nomeLocal = spec.local.name;
          const importado = spec.imported.name;
          // Se só aparece num `export { nomeLocal }`, aguarda uso real além
          // do re-export; caso contrário já é uso direto.
          if (reexportadoDiretamente.has(nomeLocal)) {
            escopos[0].set(nomeLocal, {
              tipo: "nomeado",
              modulo,
              importado,
            });
          } else {
            registrar(modulo, importado);
            escopos[0].set(nomeLocal, { sombra: true });
          }
        } else if (spec.type === "ImportNamespaceSpecifier") {
          escopos[0].set(spec.local.name, { tipo: "namespace", modulo });
        } else if (spec.type === "ImportDefaultSpecifier") {
          escopos[0].set(spec.local.name, { tipo: "padrao", modulo });
        }
      }
    }
  }

  // Pré-declara funções no topo do escopo atual (hoisting simples)
  function preDeclararBloco(statements, escopo) {
    for (const stmt of statements) {
      if (
        (stmt.type === "FunctionDeclaration" ||
          stmt.type === "ClassDeclaration") &&
        stmt.id
      ) {
        escopo.set(stmt.id.name, { sombra: true });
      }
    }
  }

  preDeclararBloco(ast.body, escopos[0]);

  function processarRequireOuImport(no, pai) {
    const spec =
      especificadorDoRequire(no) ??
      (no.type === "ImportExpression" &&
      no.source.type === "Literal" &&
      typeof no.source.value === "string"
        ? no.source.value
        : null);

    if (!spec) return false;

    const modulo = resolver(arquivo, spec);
    if (!modulo) return true;

    // require("./mod") dentro de AwaitExpression: trata no VariableDeclarator
    // ou MemberExpression pai do AwaitExpression.
    let contexto = pai;
    let filho = no;
    if (contexto?.type === "AwaitExpression") {
      // Será tratado pelo pai do await via verificação abaixo.
      return true;
    }

    if (contexto?.type === "VariableDeclarator" && contexto.init === filho) {
      registrarDeclaracaoDeModulo(contexto.id, modulo);
    } else if (
      contexto?.type === "MemberExpression" &&
      contexto.object === filho
    ) {
      const prop = chaveLiteral(contexto.property, contexto.computed);
      registrar(modulo, prop ?? "*");
    } else if (
      contexto?.type === "CallExpression" &&
      contexto.callee === filho
    ) {
      registrar(modulo, "default");
    } else if (contexto?.type === "ExpressionStatement") {
      registrar(modulo, "*");
    } else {
      registrar(modulo, "default");
    }

    return true;
  }

  function registrarDeclaracaoDeModulo(padrao, modulo) {
    if (padrao.type === "Identifier") {
      escopoAtual().set(padrao.name, { tipo: "namespace", modulo });
    } else if (padrao.type === "ObjectPattern") {
      for (const prop of padrao.properties) {
        if (prop.type === "Property") {
          const chave = chaveLiteral(prop.key, prop.computed);
          if (chave) {
            if (
              prop.value.type === "Identifier" &&
              reexportadoDiretamente.has(prop.value.name)
            ) {
              escopoAtual().set(prop.value.name, {
                tipo: "nomeado",
                modulo,
                importado: chave,
              });
            } else {
              registrar(modulo, chave);
              declararSombra(prop.value);
            }
          } else {
            registrar(modulo, "*");
            declararSombra(prop.value);
          }
        } else if (prop.type === "RestElement") {
          registrar(modulo, "*");
          declararSombra(prop.argument);
        }
      }
    } else {
      registrar(modulo, "*");
      declararSombra(padrao);
    }
  }

  function moduloDeInicializador(init) {
    if (!init) return null;
    const alvo = init.type === "AwaitExpression" ? init.argument : init;
    const spec =
      especificadorDoRequire(alvo) ??
      (alvo?.type === "ImportExpression" &&
      alvo.source.type === "Literal" &&
      typeof alvo.source.value === "string"
        ? alvo.source.value
        : null);
    return spec ? resolver(arquivo, spec) : null;
  }

  function visitar(no, pai) {
    if (!no || typeof no !== "object") return;
    if (nosDeReexport.has(no)) return;

    if (
      no.type === "ImportDeclaration" ||
      no.type === "ExportAllDeclaration" ||
      (no.type === "ExportNamedDeclaration" && no.source)
    ) {
      return;
    }

    if (no.type === "ExportNamedDeclaration" && !no.source) {
      if (no.declaration) visitar(no.declaration, no);
      return;
    }

    // Novo escopo para blocos, funções, catch e laços for
    if (
      no.type === "FunctionDeclaration" ||
      no.type === "FunctionExpression" ||
      no.type === "ArrowFunctionExpression"
    ) {
      const novo = new Map();
      if (no.id && no.type !== "FunctionDeclaration") {
        novo.set(no.id.name, { sombra: true });
      }
      escopos.push(novo);
      for (const param of no.params) {
        // Default values dos parâmetros podem referenciar bindings externos
        if (param.type === "AssignmentPattern") {
          visitar(param.right, param);
        }
        declararSombra(param, novo);
      }
      if (no.body.type === "BlockStatement") {
        preDeclararBloco(no.body.body, novo);
        for (const stmt of no.body.body) visitar(stmt, no.body);
      } else {
        visitar(no.body, no);
      }
      escopos.pop();
      return;
    }

    if (no.type === "BlockStatement") {
      const novo = new Map();
      preDeclararBloco(no.body, novo);
      escopos.push(novo);
      for (const stmt of no.body) visitar(stmt, no);
      escopos.pop();
      return;
    }

    if (no.type === "CatchClause") {
      const novo = new Map();
      if (no.param) declararSombra(no.param, novo);
      escopos.push(novo);
      preDeclararBloco(no.body.body, novo);
      for (const stmt of no.body.body) visitar(stmt, no.body);
      escopos.pop();
      return;
    }

    if (
      no.type === "ForStatement" ||
      no.type === "ForInStatement" ||
      no.type === "ForOfStatement"
    ) {
      const novo = new Map();
      escopos.push(novo);
      if (no.type === "ForStatement") {
        if (no.init) visitar(no.init, no);
        if (no.test) visitar(no.test, no);
        if (no.update) visitar(no.update, no);
      } else {
        visitar(no.right, no);
        if (no.left.type === "VariableDeclaration") {
          for (const d of no.left.declarations) declararSombra(d.id, novo);
        } else {
          visitar(no.left, no);
        }
      }
      visitar(no.body, no);
      escopos.pop();
      return;
    }

    if (no.type === "VariableDeclarator") {
      const modulo = moduloDeInicializador(no.init);
      if (modulo) {
        registrarDeclaracaoDeModulo(no.id, modulo);
        return;
      }

      // const { a, b } = moduloImportado
      if (
        no.id.type === "ObjectPattern" &&
        no.init?.type === "Identifier" &&
        !nosDeReexport.has(no.init)
      ) {
        const binding = buscarBinding(no.init.name);
        if (
          binding &&
          !binding.sombra &&
          (binding.tipo === "namespace" || binding.tipo === "padrao")
        ) {
          for (const prop of no.id.properties) {
            if (prop.type === "Property") {
              const chave = chaveLiteral(prop.key, prop.computed);
              registrar(binding.modulo, chave ?? "*");
              if (prop.value.type === "AssignmentPattern") {
                visitar(prop.value.right, prop.value);
              }
              declararSombra(prop.value);
            } else if (prop.type === "RestElement") {
              registrar(binding.modulo, "*");
              declararSombra(prop.argument);
            }
          }
          return;
        }
      }

      if (no.init) visitar(no.init, no);
      declararSombra(no.id);
      return;
    }

    // require("...") ou import("...") fora de VariableDeclarator
    if (
      especificadorDoRequire(no) !== null ||
      (no.type === "ImportExpression" && no.source.type === "Literal")
    ) {
      processarRequireOuImport(no, pai);
      return;
    }

    if (no.type === "AwaitExpression") {
      const modulo = moduloDeInicializador(no);
      if (modulo) {
        if (pai?.type === "MemberExpression" && pai.object === no) {
          const prop = chaveLiteral(pai.property, pai.computed);
          registrar(modulo, prop ?? "*");
        } else {
          registrar(modulo, "*");
        }
        return;
      }
    }

    // Acesso a propriedade de módulo importado: m.x ou m[k]
    if (no.type === "MemberExpression" && no.object.type === "Identifier") {
      const binding = buscarBinding(no.object.name);
      if (
        binding &&
        !binding.sombra &&
        (binding.tipo === "namespace" || binding.tipo === "padrao")
      ) {
        const prop = chaveLiteral(no.property, no.computed);
        if (prop) {
          registrar(binding.modulo, prop);
        } else {
          registrar(binding.modulo, "*");
          visitar(no.property, no);
        }
        return;
      }
    }

    // JSX: <Componente /> ou <Ns.Componente />
    if (no.type === "JSXOpeningElement") {
      if (no.name.type === "JSXIdentifier") {
        const binding = buscarBinding(no.name.name);
        if (binding && !binding.sombra) {
          if (binding.tipo === "padrao" || binding.tipo === "namespace") {
            registrar(binding.modulo, "default");
          } else if (binding.tipo === "nomeado") {
            registrar(binding.modulo, binding.importado);
          }
        }
      } else if (
        no.name.type === "JSXMemberExpression" &&
        no.name.object.type === "JSXIdentifier"
      ) {
        const binding = buscarBinding(no.name.object.name);
        if (
          binding &&
          !binding.sombra &&
          (binding.tipo === "namespace" || binding.tipo === "padrao")
        ) {
          registrar(binding.modulo, no.name.property.name);
        }
      }

      for (const attr of no.attributes) visitar(attr, no);
      return;
    }

    if (no.type === "JSXClosingElement") {
      return;
    }

    // Referência direta a um identificador
    if (no.type === "Identifier") {
      const ehChaveOuRotulo =
        (pai?.type === "MemberExpression" &&
          pai.property === no &&
          !pai.computed) ||
        (pai?.type === "Property" &&
          pai.key === no &&
          !pai.computed &&
          !pai.shorthand) ||
        (pai?.type === "MethodDefinition" && pai.key === no && !pai.computed) ||
        (pai?.type === "LabeledStatement" && pai.label === no) ||
        (pai?.type === "BreakStatement" && pai.label === no) ||
        (pai?.type === "ContinueStatement" && pai.label === no);

      if (ehChaveOuRotulo) return;

      const binding = buscarBinding(no.name);
      if (!binding || binding.sombra) return;

      if (binding.tipo === "padrao") {
        registrar(binding.modulo, "default");
      } else if (binding.tipo === "nomeado") {
        registrar(binding.modulo, binding.importado);
      } else if (binding.tipo === "namespace") {
        // CJS `const fn = require("./fn"); fn()` usa default; espalhar ou
        // passar o objeto do namespace inteiro usa tudo.
        if (pai?.type === "CallExpression" && pai.callee === no) {
          registrar(binding.modulo, "default");
        } else {
          registrar(binding.modulo, "default");
          registrar(binding.modulo, "*");
        }
      }
      return;
    }

    // Evita visitar o lado esquerdo de atribuições `exports.x = ...` como uso
    // de propriedade e evita contar `Property.key` não computado.
    if (no.type === "Property") {
      if (no.computed) visitar(no.key, no);
      visitar(no.value, no);
      return;
    }

    if (no.type === "MemberExpression") {
      visitar(no.object, no);
      if (no.computed) visitar(no.property, no);
      return;
    }

    for (const [chave, valor] of Object.entries(no)) {
      if (chave === "type" || chave === "start" || chave === "end") continue;
      if (Array.isArray(valor)) {
        for (const item of valor) {
          if (item && typeof item.type === "string") visitar(item, no);
        }
      } else if (valor && typeof valor.type === "string") {
        visitar(valor, no);
      }
    }
  }

  for (const stmt of ast.body) {
    visitar(stmt, ast);
  }

  return usos;
}

function analisarExports({
  modulos = modulosDaAplicacao(),
  consumidores = consumidoresDaAplicacao(),
  lerArquivo = (arquivo) => fs.readFileSync(arquivo, "utf8"),
  existeArquivo = ehArquivoReal,
} = {}) {
  const resolver = (origem, spec) =>
    resolverModulo(origem, spec, existeArquivo);

  const exportacoesPorModulo = new Map();
  const reexportsPorModulo = new Map();
  const nosDeReexportPorArquivo = new Map();
  const asts = new Map();

  function obterAst(arquivo) {
    if (!asts.has(arquivo)) {
      asts.set(arquivo, parsearCodigo(lerArquivo(arquivo)));
    }
    return asts.get(arquivo);
  }

  // 1. Extrai exportações e arestas de re-export de todos os módulos alvo e
  //    consumidores (um consumidor intermediário pode re-exportar um alvo).
  const todosArquivos = [...new Set([...modulos, ...consumidores])];

  for (const arquivo of todosArquivos) {
    const ast = obterAst(arquivo);
    const { nomes, reexports, nosDeReexport } = extrairExportacoes(
      arquivo,
      ast,
      resolver,
    );
    exportacoesPorModulo.set(arquivo, nomes);
    reexportsPorModulo.set(arquivo, reexports);
    nosDeReexportPorArquivo.set(arquivo, nosDeReexport);
  }

  // 2. Extrai usos diretos (não re-exports) a partir dos consumidores vivos.
  const vivos = new Map(); // modulo -> Set<nome | "*">

  function marcarVivo(modulo, nome) {
    if (!vivos.has(modulo)) vivos.set(modulo, new Set());
    const conjunto = vivos.get(modulo);
    if (conjunto.has(nome)) return false;
    conjunto.add(nome);
    return true;
  }

  for (const arquivo of consumidores) {
    const ast = obterAst(arquivo);
    const usos = extrairUsos(
      arquivo,
      ast,
      resolver,
      nosDeReexportPorArquivo.get(arquivo),
    );
    for (const [modulo, nomes] of usos) {
      for (const nome of nomes) {
        marcarVivo(modulo, nome);
      }
    }
  }

  // 3. Propaga vivacidade ao longo das arestas de re-export (ponto fixo):
  //    um re-export só mantém viva a origem quando ele próprio tem consumidor.
  let mudou = true;
  while (mudou) {
    mudou = false;
    for (const [arquivo, lista] of reexportsPorModulo) {
      const vivosDoArquivo = vivos.get(arquivo);
      if (!vivosDoArquivo) continue;

      for (const { exportado, origem, importado } of lista) {
        if (exportado === "*") {
          for (const nomeVivo of vivosDoArquivo) {
            if (marcarVivo(origem, nomeVivo)) mudou = true;
          }
        } else if (
          vivosDoArquivo.has(exportado) ||
          vivosDoArquivo.has("*")
        ) {
          if (marcarVivo(origem, importado)) mudou = true;
        }
      }
    }
  }

  // 4. Coleta os órfãos de cada módulo alvo.
  const orfaos = [];
  for (const modulo of [...modulos].sort()) {
    const exportados = [...(exportacoesPorModulo.get(modulo) ?? [])].sort();
    const usados = vivos.get(modulo) ?? new Set();

    for (const nome of exportados) {
      if (!usados.has(nome) && !usados.has("*")) {
        orfaos.push(`${modulo}#${nome}`);
      }
    }
  }

  return {
    exportacoesPorModulo,
    vivos,
    orfaos,
  };
}

describe("autoverificação da guarda de exports órfãos", () => {
  test("a varredura enxerga módulos reais em models/, components/ e infra/, e ignora tests/", () => {
    const modulos = modulosDaAplicacao();
    const consumidores = consumidoresDaAplicacao();

    expect(modulos).toEqual(
      expect.arrayContaining([
        "models/catalogo.js",
        "models/painel.js",
        "components/Landing.js",
        "components/Autenticacao.js",
        "infra/database.js",
        "infra/ambiente-de-teste.js",
      ]),
    );
    expect(
      modulos.some((arquivo) => arquivo.startsWith("infra/migrations/")),
    ).toBe(false);
    expect(
      modulos.some((arquivo) => arquivo.startsWith("infra/scripts/")),
    ).toBe(false);
    expect(
      consumidores.some((arquivo) => arquivo.startsWith("tests/")),
    ).toBe(false);
    expect(consumidores).toEqual(
      expect.arrayContaining([
        "pages/app.js",
        "pages/api/v1/editais/index.js",
        "infra/scripts/servidor-de-teste.js",
        "jest.config.js",
        "playwright.config.js",
      ]),
    );
  });

  test("a varredura enxerga exportações reais CJS e ESM e seus consumidores vivos", () => {
    const { exportacoesPorModulo, vivos } = analisarExports();

    // CJS (exports.x e module.exports = { ... })
    expect([...exportacoesPorModulo.get("models/catalogo.js")]).toEqual(
      expect.arrayContaining(["buscar", "validar", "HORAS_DE_GARANTIA"]),
    );
    expect([...exportacoesPorModulo.get("infra/database.js")]).toEqual(
      expect.arrayContaining(["query", "transacao"]),
    );
    expect(
      [...exportacoesPorModulo.get("infra/ambiente-de-teste.js")],
    ).toEqual(
      expect.arrayContaining([
        "aplicarAmbienteDeTeste",
        "resolverAmbienteDeTeste",
      ]),
    );

    // ESM (export function / export const / export default)
    expect([...exportacoesPorModulo.get("models/painel.js")]).toEqual(
      expect.arrayContaining(["indicadores", "pendencias", "comoEstava"]),
    );
    expect([...exportacoesPorModulo.get("components/Landing.js")]).toContain(
      "default",
    );
    expect([
      ...exportacoesPorModulo.get("components/Autenticacao.js"),
    ]).toEqual(expect.arrayContaining(["default", "Mensagem"]));

    // Usos resolvidos por módulo
    expect([...vivos.get("models/catalogo.js")]).toContain("buscar");
    expect([...vivos.get("models/painel.js")]).toContain("indicadores");
    expect([...vivos.get("components/Landing.js")]).toContain("default");
    expect([...vivos.get("infra/database.js")]).toContain("query");
  });

  test("detecta exports órfãos CJS e ESM, inclusive com nome comum usado em outro módulo ou chamado só em tests/", () => {
    const arquivos = {
      "models/alfa.js": `
        function buscar() { return 1; }
        function soNoTeste() { return 2; }
        function autoChamada() { return exports.autoChamada(); }
        exports.buscar = buscar;
        exports.soNoTeste = soNoTeste;
        exports.autoChamada = autoChamada;
      `,
      "models/beta.js": `
        function buscar() { return 3; }
        function fantasmaObjeto() { return 4; }
        module.exports = { buscar, fantasmaObjeto };
      `,
      "models/esm.js": `
        export const USADA = 1;
        export const ORFA_CONST = 2;
        export function orfaFuncao() {}
        export default function ComponentePadrao() {}
      `,
      "components/Cartao.js": `
        export default function Cartao() { return <div />; }
        export function LegendaOrfa() { return <span />; }
      `,
      "models/base.js": `
        exports.viva = () => 1;
        exports.morta = () => 2;
      `,
      "models/atalho.js": `
        const base = require("./base.js");
        exports.viva = base.viva;
        exports.morta = base.morta;
      `,
      "pages/index.js": `
        import Cartao from "components/Cartao.js";
        import { USADA } from "models/esm.js";
        import atalho from "models/atalho.js";
        const alfa = require("models/alfa.js");
        const { buscar } = require("models/beta.js");

        // Sombra local não conta como uso do módulo models/alfa.js
        function sombra(alfa) {
          return alfa.buscar() + alfa.soNoTeste();
        }

        export default function Pagina() {
          const obj = { fantasmaObjeto: 1 };
          return <Cartao valor={USADA + buscar() + atalho.viva() + obj.fantasmaObjeto + sombra({ buscar: () => 0, soNoTeste: () => 0 })} />;
        }
      `,
      // Arquivo sob tests/ NÃO entra em consumidores vivos
      "tests/unit/alfa.test.js": `
        const alfa = require("models/alfa.js");
        alfa.soNoTeste();
      `,
    };

    const { orfaos } = analisarExports({
      modulos: [
        "models/alfa.js",
        "models/beta.js",
        "models/esm.js",
        "models/base.js",
        "models/atalho.js",
        "components/Cartao.js",
      ],
      consumidores: [
        "pages/index.js",
        "models/alfa.js",
        "models/beta.js",
        "models/esm.js",
        "models/base.js",
        "models/atalho.js",
        "components/Cartao.js",
      ],
      lerArquivo: (arquivo) => arquivos[arquivo],
      existeArquivo: (arquivo) => Object.hasOwn(arquivos, arquivo),
    });

    expect(orfaos).toEqual([
      "components/Cartao.js#LegendaOrfa",
      "models/alfa.js#autoChamada",
      "models/alfa.js#buscar",
      "models/alfa.js#soNoTeste",
      "models/atalho.js#morta",
      "models/base.js#morta",
      "models/beta.js#fantasmaObjeto",
      "models/esm.js#ORFA_CONST",
      "models/esm.js#default",
      "models/esm.js#orfaFuncao",
    ]);
  });

  test("reconhece todas as formas válidas de importação (ESM nomeado, namespace, default, CJS require, destructuring e re-export vivo)", () => {
    const arquivos = {
      "models/cjs.js": `
        exports.um = 1;
        exports.dois = 2;
        exports.tres = 3;
      `,
      "models/esm.js": `
        export const A = 1;
        export function b() { return 2; }
        export default function padrao() { return 3; }
      `,
      "models/reexport.js": `
        export { A } from "./esm.js";
      `,
      "pages/pagina.js": `
        import padrao, { b } from "models/esm.js";
        import * as re from "models/reexport.js";
        import cjsDefault from "models/cjs.js";
        const { dois } = require("models/cjs.js");
        const cjs = require("models/cjs.js");

        export default function Pagina() {
          return padrao() + b() + re.A + cjsDefault.um + dois + cjs.tres;
        }
      `,
    };

    const { orfaos } = analisarExports({
      modulos: ["models/cjs.js", "models/esm.js", "models/reexport.js"],
      consumidores: [
        "pages/pagina.js",
        "models/cjs.js",
        "models/esm.js",
        "models/reexport.js",
      ],
      lerArquivo: (arquivo) => arquivos[arquivo],
      existeArquivo: (arquivo) => Object.hasOwn(arquivos, arquivo),
    });

    expect(orfaos).toEqual([]);
  });
});

test("nenhum módulo da aplicação exporta função ou constante sem uso fora dos testes", () => {
  const { orfaos } = analisarExports();

  expect(orfaos).toEqual([]);
});
