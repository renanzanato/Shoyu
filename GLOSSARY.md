# Glossário

Termos de negócio do Shoyu (sem detalhe de implementação).

**Usuário** — A pessoa que acompanha uma Empresa no Shoyu, pelo WhatsApp ou pela web. Cada Empresa tem um só Usuário.
_Evitar_: Contato, cliente

**Oportunidades** — O conjunto de editais elegíveis recomendados para uma empresa a partir do seu CNPJ.
_Evitar_: Pipeline

**Funil** — O acompanhamento por etapas (_Analisando_, _Documentos_, _Proposta enviada_, _Disputa_, _Habilitação_, _Resultado_) dos editais que a empresa escolheu perseguir, além dos _Descartados_. Anda quando a pessoa diz ou quando o Shoyu confere a mudança no PNCP ou na plataforma de origem, logado como a empresa; a pessoa pode corrigir.
_Evitar_: Pipeline

**Aviso** — Mensagem que o Shoyu manda à empresa por conta própria, no painel e por e-mail, só em evento com prazo ou resultado, ou quando precisa dela (hoje, o resultado de um edital do Funil, a Sessão na plataforma que parou ou espera a pessoa e, na sessão pública, a convocação, a janela de recurso, a inabilitação e o prazo vencido). O mesmo evento nunca gera dois avisos. Não confundir com o aviso publicado pelo órgão no PNCP.
_Evitar_: Notificação, alerta

**Divergência no Funil** — O Shoyu achou o resultado no PNCP, mas a pessoa deixou o edital em outra etapa. O Shoyu não sobrescreve: mostra o resultado com a fonte, e a pessoa decide.

**Proposta** — Os preços da empresa para os itens que ela cota num edital, junto com as declarações exigidas. O Shoyu monta e pode enviá-la na plataforma de origem, mas só a versão que a empresa aprovou.
_Evitar_: Lance (é a disputa depois da abertura), aplicação

**Rascunho da Proposta** — A Proposta enquanto a empresa monta: os itens cotados, o preço e o Piso de cada um e os dados da empresa que saem no papel. Um por Usuário e edital, guardado no servidor: reabrir a página, em outro navegador também, traz de volta. Item sem preço fica fora da Proposta, e o Piso nunca sai no papel.

**Aprovação** — O "aprovo" da empresa a uma versão da Proposta, que autoriza o Shoyu a enviá-la. A versão são os itens com preço, marca e Piso, os dados da empresa, as declarações e a versão do edital no PNCP: qualquer mudança, inclusive o edital retificado, pede um novo "aprovo". O conteúdo continua sendo responsabilidade da empresa.
_Evitar_: Autorização, consentimento

**Lance** — Um novo preço dado por um item durante a disputa, depois da abertura da sessão.
_Evitar_: Proposta

**Piso** — O menor preço que a empresa aceita por um item, definido por ela. O Shoyu nunca dá Lance abaixo dele.
_Evitar_: Preço mínimo, limite

**Pendência** — Um evento da sessão pública que só anda com a ordem da pessoa: a convocação (o Shoyu anexa os documentos aprovados), a janela de intenção de recurso (o Shoyu registra a intenção com o motivo dela) ou a mensagem do pregoeiro para a empresa (o Shoyu escreve a resposta que ela aprovou). As duas primeiras vencem quando o prazo passa sem a ordem; a resposta não tem prazo.
_Evitar_: Tarefa, ação

**Configurações da Empresa** — O endereço, o representante legal (nome e CPF) e os dados bancários que se repetem em toda Proposta. O Usuário guarda no painel, e a Proposta de cada edital já abre com eles; saem quando ele troca de empresa ou deixa de acompanhar.

**Credencial** — O acesso que o Usuário entrega para o Shoyu entrar no Compras.gov.br como a empresa: o gov.br dele (padrão, abre o gov.br inteiro) ou um CPF colaborador da empresa (só abre as licitações). Fica no cofre, e o Usuário apaga quando quiser. Nunca o CPF de alguém da equipe do Shoyu.
_Evitar_: Login, senha (quando se fala do conjunto)

**Sessão na plataforma** — O Shoyu logado no Compras.gov.br como a Empresa, com a Credencial, num navegador próprio dela. A primeira entrada pede a aprovação do Usuário no app gov.br; depois, o navegador do Shoyu é um dispositivo confiável e entra sozinho. Acaba quando a Credencial sai do cofre.
_Evitar_: Login, sessão (sozinho: confunde com a sessão pública da disputa e com a do Shoyu)

**Prontidão** — A condição da empresa para participar de um edital específico, considerando situação cadastral, ausência de sanções (CEIS/CNEP), porte/ramo e certidões e documentos exigidos.
_Evitar_: Aptidão (quando considera apenas documentos)

**Encaixe** — Quão bem o edital combina com o que a empresa vende (ramo, palavra-chave, localização, prazo). É uma **nota**, não garante que ainda dá para mandar proposta.

**Elegibilidade** — Se a empresa ainda pode enviar uma **proposta nova** naquele edital (prazo, situação, fase, itens com resultado, convocados, etc.). Define o que entra em “novas oportunidades”. Só é decidida no escopo das regras (hoje: Pregão Eletrônico no Compras.gov.br, `noEscopo` em `models/elegibilidade.js`); fora dele a API devolve `elegibilidade: null` e valem as regras do PNCP.

**Garantia** — O Shoyu conferiu os dados nas últimas horas (`HORAS_DE_GARANTIA`) e a elegibilidade não aponta impedimento. Só assim o edital entra na lista principal.

**Fonte** — De onde veio a decisão (URL do PNCP, aviso publicado, plataforma de origem). Toda elegibilidade exposta ao usuário traz fonte e motivo.

**Leitura** — Dados obtidos de APIs ou canais oficiais (principalmente PNCP) e guardados no banco.

**Revalidação** — Consulta direta no PNCP de editais que ainda parecem abertos aqui mas não foram conferidos recentemente ou que sumiram da listagem de propostas abertas. Registrada em `revalidacoes`, com quantos editais mudaram de situação.

**Sumido** — Edital aberto no banco que não veio numa coleta completa íntegra (sem erro e sem interrupção). Em coleta com erro não se afirma sumiço: a ausência pode ser a página que falhou.

**Obsoleto** — Versão de um edital que chega do PNCP mais velha (`dataAtualizacaoGlobal`) do que a do banco. Não sobrescreve a mais nova.

**Confirmação na origem** — O que a plataforma onde se envia a proposta (BLL, BNC, Portal de Compras Públicas) mostra sobre a fase do edital, lido pelo Shoyu na página pública. Tem fonte, fase, horário e validade. Uma tentativa que falha não apaga a confirmação que ainda vale.

**Aceitando / Não aceitando / Não confirmado** — Os três estados na origem. _Aceitando_: a plataforma confirma que recebe propostas agora. _Não aceitando_: confirma uma fase que impede proposta nova (disputa, habilitação, homologado, suspenso...), e o edital sai das oportunidades mesmo com o prazo do PNCP no futuro. _Não confirmado_: não deu para saber (timeout, link fora do ar, limite de consulta, fase desconhecida, página de outro processo, plataforma sem integração). Nunca vira confirmação; valem as regras do PNCP, com o motivo à vista.

**Sem integração** — Plataforma em que o Shoyu não lê a fase, por falta de fonte oficial ou porque a página exige captcha. Hoje inclui o Compras.gov.br (`docs/fase-na-origem.md`). É um caso de _Não confirmado_: no modelo, `estado: "nao_confirmado"` com `motivo: "sem_integracao"`; na tela, aparece como estado próprio, "Sem integração" (`confirmacaoNaOrigem` em `models/painel.js`).

**Coleta íntegra** — Execução da coleta que terminou, sem interrupção e sem nenhuma página ou edital com erro. É a que garante o feed; o atraso da última coleta íntegra é o primeiro indicador de qualidade (`docs/monitoramento.md`).

**Falso aberto** — Edital que o Shoyu mostra como aberto para proposta nova quando a plataforma de origem ou o PNCP já dizem que está encerrado ou suspenso. A meta do marco "Coleta confiável" é zero na amostra conferida.

**Motivo de exclusão** — A primeira regra do filtro que tira do feed um edital que ainda aceitaria proposta pelo prazo (sem conferência recente, contrato ou ata, situação, item com resultado, fase na origem, prazo implausível...). Contado a cada execução.

**Divergência PNCP × origem** — Edital que a plataforma de origem confirma como não aceitando enquanto o PNCP ainda diz que recebe propostas. O Shoyu segue a origem; a taxa mede o quanto o PNCP está atrasado ou errado.

**Cobertura de verificação** — Dos editais abertos de uma plataforma, quantos têm a fase confirmada na origem agora. **Lacuna de cobertura** é a plataforma que o Shoyu não lê (sem integração, captcha, Cloudflare, sem link): ali o edital só tem o que o PNCP diz, e isso fica explícito.
