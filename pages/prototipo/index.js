import { useState } from "react";
import Cabecalho from "components/prototipo/Cabecalho.js";
import Landing from "components/prototipo/Landing.js";
import { consultarCnpj, validarContato } from "models/prototipo/consulta.js";

export default function PaginaInicialDoPrototipo() {
  const [consulta, setConsulta] = useState(null);
  const [contato, setContato] = useState(null);

  function buscarEditais(evento) {
    evento.preventDefault();
    const campos = evento.currentTarget.elements;
    setConsulta(consultarCnpj(campos.namedItem("iCnpj").value));
    setContato(null);
  }

  function solicitarContato(evento) {
    evento.preventDefault();
    const campos = evento.currentTarget.elements;
    const erro = validarContato({
      nome: campos.namedItem("lNome").value,
      telefone: campos.namedItem("lCel").value,
      email: campos.namedItem("lMail").value,
      consentimento: campos.namedItem("lOk").checked,
    });
    setContato({ erro });
  }

  return (
    <>
      <Cabecalho
        titulo="Shoyu · sua empresa pronta para vender ao governo"
        descricao="Coloque o CNPJ e veja agora os editais de licitação do seu ramo. Grátis, uma consulta por CNPJ por mês."
        estilo="landing"
      />
      <Landing
        consulta={consulta}
        contato={contato}
        onBuscarEditais={buscarEditais}
        onSolicitarContato={solicitarContato}
      />
    </>
  );
}
