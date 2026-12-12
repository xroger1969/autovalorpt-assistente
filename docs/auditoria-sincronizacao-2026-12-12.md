# Auditoria da página de sincronização — 12 de dezembro de 2026

## Objetivo da página

A página `stock-rapido.html` é o centro de operação do stock AutoValorPT. Consulta as duas contas Standvirtual e o site Samucar, mantém o catálogo aprovado e propaga os dados à app EletriGO, ao site EletriGO e ao catálogo Meta/WhatsApp. A atualização automática decorre no servidor, com a janela de Portugal das 08h00 às 20h00; o navegador não precisa de ficar aberto.

As publicações Instagram, vídeos, dicas e Estados WhatsApp são escolhas manuais. O catálogo WhatsApp e o Estado WhatsApp são destinos diferentes: confirmar os artigos do catálogo não confirma a publicação de um Estado.

### Regras verificadas

- As origens são consultadas por GET. O sincronizador não altera nem elimina anúncios no Standvirtual ou no site Samucar.
- Os 100% elétricos precedem os híbridos no catálogo produzido, na app e na verificação do site. A apresentação final dentro do WhatsApp é uma confirmação separada.
- Em duplicados confirmados, o anúncio AutoValorPT tem prioridade, mantendo os seus dados e fotografias. Possíveis duplicados não são eliminados só pela semelhança do nome.
- A leitura incompleta de uma origem impede que as viaturas ausentes sejam tratadas como vendidas. Uma falha não é transformada num catálogo vazio.
- As galerias pertencem ao anúncio validado. Não se inventam fotografias nem se misturam fotografias de outra viatura.
- As edições manuais são preservadas. A sincronização normal e a automática respeitam as retiradas e exclusões locais.
- O processo de sincronização do stock não contém um publicador de redes sociais. A remoção de publicações antigas no Instagram continua desativada.
- A correspondência dos destinos exige identificadores e dados verificados; a igualdade de contagens, isoladamente, não é prova de sincronização.

## Problemas encontrados e correções

| Problema observado | Correção implementada | Efeito prático |
|---|---|---|
| O resumo consultava a rotina antiga das 08h00 e mostrava ausência de execução como aviso atual. | O arquivo antigo deixou de contribuir para o estado do stock e só é consultado quando se abre esse arquivo. | Uma rotina retirada já não produz um falso aviso sobre o sincronizador atual. |
| Só existia o registo da última sincronização; uma execução manual substituía a prova da automática. | Histórico de até 20 execuções, última tentativa automática e último sucesso, com tipo de execução explícito. | É possível distinguir execução automática, manual e registo antigo sem origem identificada. |
| O botão principal utilizava a reposição integral, incluindo viaturas retiradas ou ignoradas. | O botão principal usa a sincronização normal; a reposição tem botão próprio e confirmação explícita. | Atualizar o stock não volta a incluir inadvertidamente viaturas excluídas. |
| O botão para incluir todas as novas viaturas também acionava a reposição integral. | Aprova apenas o lote de novas viaturas apresentado. | As exclusões anteriores são respeitadas. |
| Guardar a seleção atualizava diretamente a Meta sem passar pelo processo de confirmação do site. | A seleção guardada inicia o mesmo processo de app, site e Meta usado pelo sincronizador. | Os três destinos ficam associados ao mesmo acompanhamento e registo. |
| Falhas na fila de sincronização podiam confundir uma seleção guardada com um resultado final nos destinos. | A resposta distingue seleção guardada, sincronização em fila e atualização pendente. | Uma pendência posterior não é apresentada como perda da seleção nem como sucesso confirmado. |
| O resumo do stock misturava avisos de Stories, Estados e publicações com os destinos do stock. | Resumos separados para sincronização e publicações manuais. | Uma publicação pendente continua visível na sua área, sem representar uma falha do catálogo. |
| Abrir o atalho podia retomar uma rotina antiga de publicações em fila. | A abertura é de leitura; a retoma exige um clique do utilizador. | Abrir o painel não inicia nem retoma publicações. |
| Um sucesso antigo podia aparecer ao lado de um diagnóstico posterior pendente sem explicar a diferença. | A mensagem identifica a última sincronização; a consulta atual indica quando há uma verificação posterior por confirmar. | O utilizador distingue o resultado de uma execução do estado consultado depois dela. |
| Uma falha precoce na leitura da origem não passava pelo registo normal de diagnóstico. | O resultado é registado com motivo sanitizado e tipo de execução. | Os logs incluem também falhas anteriores à atualização dos destinos. |
| O botão «Consultar estado» estava oculto no HTML, embora o seu funcionamento já existisse. | O botão fica visível dentro da área autenticada. | O utilizador pode atualizar a consulta sem iniciar uma nova sincronização. |

## Comportamento dos comandos

| Comando | Resultado |
|---|---|
| **Sincronizar tudo** | Lê as origens e atualiza os destinos, respeitando exclusões. Pode ser usado novamente depois de uma execução concluída. |
| **Incluir todas as novas viaturas** | Inclui apenas o lote pendente mostrado ao utilizador e inicia a atualização dos três destinos. |
| **Sincronizar seleção** | Guarda os anúncios escolhidos e acompanha a sua propagação ao site, app e WhatsApp. |
| **Repor retiradas e sincronizar** | Depois da confirmação, volta a incluir viaturas ainda ativas nas origens que tenham sido retiradas ou ignoradas localmente. Mantém as edições de preço, descrição e fotografias; remove intencionalmente as marcações de indisponibilidade, ocultação e exclusão local. |
| **Consultar estado** | Atualiza os registos apresentados sem iniciar uma nova sincronização de stock. Se houver uma publicação manual já autorizada nesta sessão, o acompanhamento desse pedido pode prosseguir. |
| **Arquivo da rotina antiga das 08h00** | Consulta histórica independente da sincronização atual. |
| **Publicações manuais** | Preparação, revisão e publicação pelos controlos próprios, mantendo a escolha do utilizador. |

## Evidência da auditoria em produção

O código de base auditado foi o commit `310fff693a2fe9efce0512462bfbc1c69c52e614`.

Os logs de 12 de dezembro confirmavam uma execução parcial às 08h00, seguida de execuções concluídas às 08h15, 09h00 e 10h08, com 26 viaturas. O aviso de ausência da rotina antiga não descrevia essas execuções atuais.

A auditoria autenticada no TinyFish confirmou 26 viaturas na app e no site, sendo 3 elétricos e 23 híbridos, e as publicações criativas pausadas. O teste navegou pelos detalhes e pelo histórico sem iniciar sincronizações, publicar ou modificar viaturas.

Foi também identificado um diagnóstico da Meta posterior ao sucesso das 10h08: a verificação de publicação da nova versão assinalou `stock_source_changed` às 10h20. A atualização dos dados técnicos alterara a projeção das origens, exigindo uma nova sincronização. Uma execução posterior, às 10h30, já confirmou a origem e o site, ficando com a importação da Meta em processamento. Estes resultados pertencem a momentos diferentes; o painel não deve esconder a pendência mais recente atrás de um sucesso anterior.

### Resultado final após publicação

As correções foram publicadas através da [PR #117](https://github.com/xroger1969/autovalorpt-assistente/pull/117), commit `49f65d586e55e31a3ba2580f110eaef7a3ac57fe`. O endereço habitual passou a servir esta versão em produção.

A pendência das 10h30 ficou resolvida: a execução automática das **10h45m21s** terminou com `catalog_matches`, site sincronizado e 26 viaturas. A verificação da plataforma das **10h46m40s** confirmou 26 esperadas e 26 existentes na Meta, zero artigos em falta, extra, rejeitados ou com erros de imagem; o site confirmou 26 correspondências e zero viaturas sem fotografia.

Na [verificação autenticada final com TinyFish](https://agent.tinyfish.ai/runs/1bc57c4a-1ff8-4710-823a-96ecb039358d), foi executada uma única sincronização normal. Terminou às **10h50m10s**, confirmada também pelos logs do servidor na versão publicada:

| Verificação final | Resultado observado |
|---|---|
| Stock | 26 viaturas: 3 elétricos e 23 híbridos |
| App / catálogo disponibilizado à app | Conferido |
| Site EletriGO | Sincronizado, com elétricos primeiro |
| Catálogo Meta / WhatsApp | `catalog_matches`, sem revisão de fotografias pendente |
| Viaturas removidas nesta execução | 0 |
| Botão durante a execução | «A sincronizar…», desativado; reativado após conclusão |
| Histórico | Manual das 10h50 e automática das 10h45 conservadas e identificadas |
| Aviso antigo no resumo atual | Ausente; arquivo identificado como rotina antiga |
| Consulta | Botão «Consultar estado» visível |
| Reposição | Confirmação desmarcada; botão desativado; operação não utilizada |
| Publicações | Criativas pausadas; publicação social manual; nenhum conteúdo publicado pelo teste |

O agente visual referiu uma aparência inicialmente ambígua do botão de reposição. A revisão do HTML confirmou que o botão já nasce com `disabled`, e o controlador mantém a desativação enquanto a caixa não estiver assinalada. O teste confirmou o estado desativado no final; não ficou demonstrada uma ativação indevida. Não foram realizados testes em dimensões móveis nesta sessão.

## Validação das alterações

- **1 046 testes aprovados em Node.js 22.24.0**, sem falhas, testes omitidos ou cancelados.
- Regressões específicas para histórico, origem automática/manual, migração de registos antigos, falhas parciais, operações interrompidas, concorrência, exclusões, seleção e sessões expiradas.
- As consultas não passam a escrever histórico: os novos resumos usam o mesmo ficheiro de estado e as mesmas escritas condicionais já existentes.
- O carregamento inicial deixou de repetir uma consulta completa só por encontrar uma execução concluída. O arquivo antigo não é lido enquanto está fechado.
- Os avisos de antiguidade têm em conta uma atualização manual recente e confirmada, que pode adiar legitimamente a próxima leitura automática das origens.
- A primeira leitura não atribui uma origem fictícia a registos antigos. Execuções já substituídas no armazenamento não são reconstruídas.

## Limites da confirmação

Uma execução concluída comprova as verificações realizadas nesse momento. Uma consulta posterior pode encontrar uma nova alteração, uma origem temporariamente indisponível ou uma importação pendente. A interface mantém os dois momentos identificados.

A app consulta os dados do catálogo; esta verificação não comprova que cada iPhone individual já descarregou a atualização. Do mesmo modo, os dados conferidos na Meta não substituem a observação da apresentação dos artigos dentro de cada aplicação WhatsApp.

O histórico passa a conservar as novas execuções e os registos ainda disponíveis. Não recupera execuções antigas que já não existam no estado guardado.
