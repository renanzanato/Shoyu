import { useState } from "react";

// O que as abas do painel com formulário usam: Acesso e Configurações.

// Roda a ação da tela, com o erro para a pessoa e o botão travado enquanto
// espera.
export function useAcao() {
  const [erro, setErro] = useState(null);
  const [ocupado, setOcupado] = useState(false);

  async function rodar(acao) {
    setErro(null);
    setOcupado(true);

    try {
      await acao();
    } catch (falha) {
      setErro(falha.message);
    } finally {
      setOcupado(false);
    }
  }

  return { erro, setErro, ocupado, rodar };
}

export function Erro({ texto }) {
  return texto ? (
    <p className="erro" role="alert">
      {texto}
    </p>
  ) : null;
}
