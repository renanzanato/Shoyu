import chaveMcp from "models/chave-mcp.js";
import empresaDoUsuario from "models/empresa-do-usuario.js";
import sessao from "models/sessao.js";

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  const quem = await sessao.usuarioDaRequisicao(req);
  if (!quem) return res.status(401).json({ erro: "Entre no Shoyu." });
  const { empresa } = await empresaDoUsuario.consultar(quem.id);
  if (!empresa)
    return res.status(409).json({ erro: "Escolha a sua empresa antes." });
  if (req.method === "GET")
    return res.status(200).json({ chaves: await chaveMcp.listar(empresa.id) });
  if (req.method === "POST") {
    const criada = await chaveMcp.criar({
      empresaId: empresa.id,
      usuarioId: quem.id,
      nome: req.body?.nome,
    });
    return res.status(201).json({ chave: criada });
  }
  if (req.method === "DELETE") {
    const revogada = await chaveMcp.revogar({
      empresaId: empresa.id,
      id: req.query.id,
    });
    if (!revogada)
      return res.status(404).json({ erro: "Chave não encontrada." });
    return res.status(200).json({ revogada: true });
  }
  res.setHeader("Allow", "GET, POST, DELETE");
  return res.status(405).json({ erro: "Método não permitido." });
}
