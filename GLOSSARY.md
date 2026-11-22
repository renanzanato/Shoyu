# Glossário

Termos de negócio do Shoyu (sem detalhe de implementação).

**Pipeline** — O conjunto de editais que uma empresa pode perseguir para venda ao governo a partir do CNPJ cadastrado.

**Encaixe** — Quão bem o edital combina com o que a empresa vende (ramo, palavra-chave, localização, prazo). É uma **nota**, não garante que ainda dá para mandar proposta.

**Elegibilidade** — Se a empresa ainda pode enviar uma **proposta nova** naquele edital (prazo, situação, fase, itens com resultado, convocados, etc.). Define o que entra em “novas oportunidades”.

**Garantia** — O Shoyu conferiu os dados nas últimas horas (`HORAS_DE_GARANTIA`) e a elegibilidade não aponta impedimento. Só assim o edital entra na lista principal.

**Fonte** — De onde veio a decisão (URL do PNCP, aviso publicado, plataforma de origem). Toda elegibilidade exposta ao usuário traz fonte e motivo.

**Leitura** — Dados obtidos de APIs ou canais oficiais (principalmente PNCP) e guardados no banco.

**Revalidação** — Consulta direta no PNCP de editais que ainda parecem abertos aqui mas não foram conferidos recentemente ou que sumiram da listagem de propostas abertas. Registrada em `revalidacoes`, com quantos editais mudaram de situação.

**Sumido** — Edital aberto no banco que não veio numa coleta completa íntegra (sem erro e sem interrupção). Em coleta com erro não se afirma sumiço: a ausência pode ser a página que falhou.

**Obsoleto** — Versão de um edital que chega do PNCP mais velha (`dataAtualizacaoGlobal`) do que a do banco. Não sobrescreve a mais nova.
