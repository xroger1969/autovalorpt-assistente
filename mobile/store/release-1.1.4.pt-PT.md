# EletriGO 1.1.4 — registo da atualização iOS

**Estado observado em 04/12/2026, às 19:44 de Lisboa: compilação iOS 1.1.4 (21) concluída e envio para o App Store Connect concluído com sucesso no Expo.** A submissão à revisão da App Store continua pendente: não foi efetuada nem verificada nesta entrega. O App Store Connect exige início de sessão para continuar.

A preparação parte da EletriGO 1.1.3, commit `a651a312a75fb6bcbd5d9a914348306b6326e87c`, e das alterações nativas do commit `c4cb343003262813ecd866e50617695c9c6e73f1`, no [PR #92](https://github.com/xroger1969/autovalorpt-assistente/pull/92). O chat, o financiamento, os avisos, os guias e as pesquisas guardadas dessa base ficam preservados.

## Entrega observada no Expo

| Campo | Resultado observado |
| --- | --- |
| Versão e compilação | **1.1.4 (21)** |
| Commit imutável compilado | `bdfcac684b023b6544553fb1d4f3d2954a891dcd` |
| Plataforma e perfil | Apenas iOS, `production` |
| Build | [`fa67bcfb-be24-480b-bda1-634f4dc2e461`](https://expo.dev/accounts/cvasconcelos1969s-team/projects/autovalorpt-catalogo/builds/fa67bcfb-be24-480b-bda1-634f4dc2e461) — sucesso |
| Início da build | 04/12/2026, 19:40, Europe/Lisbon |
| Duração total da build | 3 min 16 s |
| Submissão automática | [`a283a6ab-7fee-4075-aaed-6ea256027fa4`](https://expo.dev/accounts/cvasconcelos1969s-team/projects/autovalorpt-catalogo/submissions/a283a6ab-7fee-4075-aaed-6ea256027fa4) — sucesso às 19:44, Europe/Lisbon |
| Etapas confirmadas nos logs | `Upload to App Store Connect` e `Update TestFlight metadata` concluídas |
| Revisão da App Store | **Ainda não submetida nem verificada** |

Foi iniciada uma única build iOS para esta entrega, reutilizada na submissão automática. O estado de processamento e a disponibilidade para os testadores ainda não foram confirmados diretamente no App Store Connect. O envio do binário e a atualização dos metadados do TestFlight não confirmam revisão, aprovação ou publicação na App Store. A validação visual em dispositivo permanece pendente.

## Novidades — App Store, PT-PT

Esta atualização acrescenta acesso à área de gestão do stock, no separador Mais, para os responsáveis autorizados.

As fichas das viaturas passam a apresentar descrições e fotografias publicadas na gestão do stock.

Melhorámos a atualização do catálogo e a recuperação dos dados guardados no dispositivo.

## O que testar — TestFlight, PT-PT

1. Abrir o catálogo, atualizar e confirmar que os 100% elétricos aparecem antes dos híbridos.
2. Numa viatura com edição já publicada, conferir o preço, os quilómetros, a descrição e a galeria. A descrição deve conservar os parágrafos; percorrer e ampliar as fotografias, incluindo a capa escolhida.
3. Abrir Mais → Gerir o meu stock. O editor abre no navegador e pede o acesso privado do responsável pelo stock. Regressar à app e atualizar o catálogo.
4. Confirmar que os favoritos, as pesquisas guardadas e a comparação continuam disponíveis depois da atualização. Depois de carregar o catálogo, desligar temporariamente a internet e verificar a indicação da cópia guardada; voltar a ligar e atualizar.
5. Testar o botão Chat e o chat em Mais, verificando que a conversa abre sem ficar em branco.
6. Abrir uma ficha, escolher o prazo de financiamento e abrir o simulador completo. Confirmar a identificação da viatura, o preço e o prazo escolhidos, sem enviar um pedido de financiamento.
7. Conferir os guias, os alertas de stock e as notas junto ao preço. Repetir a navegação principal em iPhone e iPad.

## Notas para App Review — proposta PT-PT

A EletriGO apresenta um catálogo automóvel com pesquisa, filtros, favoritos, pesquisas guardadas, comparação e fichas de viaturas na interface nativa. A consulta pública não exige criar conta ou iniciar sessão. No primeiro arranque, é necessária ligação à internet para carregar o catálogo.

Esta atualização apresenta a descrição e as fotografias publicadas pelo responsável do stock e acrescenta Mais → Gerir o meu stock. Este atalho abre o editor comercial no navegador externo. A edição é restrita ao operador responsável e não constitui um login de clientes necessário para consultar ou testar o catálogo público. A app não recebe nem transporta as credenciais de administração.

Para verificar as alterações públicas, abra uma ficha de viatura, percorra a galeria e consulte a descrição quando estiver disponível. Guarde um favorito, experimente a pesquisa e a comparação e atualize o catálogo. A informação guardada no dispositivo continua disponível quando há uma falha de ligação, com indicação de que precisa de confirmação.

O chat existente usa Tawk.to numa janela interna. A partilha usa as opções do sistema e o contacto por WhatsApp prepara uma conversa que a pessoa confirma no serviço de destino. O financiamento abre o simulador completo no navegador com a viatura e o prazo escolhidos; é possível inspecionar esse ecrã sem enviar pedidos ou documentação. A app não concede crédito nem processa pagamentos. Há suporte para iPhone e iPad.

## Preparação técnica e estado de entrega

- Versão compilada: `expo.version: 1.1.4`, compilação remota **21**.
- Identidade da app: bundle `pt.autovalor.catalogo`, Apple app ID `6839660385`, projeto Expo `99e2814b-559a-42fe-899b-19b167c1c05c`.
- O perfil `production` conserva distribuição de loja e `autoIncrement: true`, com `cli.appVersionSource: remote`. O `ios.buildNumber: 1` local permanece inalterado; o EAS atribuiu o número remoto **21** à build registada acima.
- A aplicação usa o catálogo v3 para descrição e fotografias manuais validadas e mantém a leitura das cópias guardadas v2/v1. Os clientes 1.1.3 já instalados continuam a usar o contrato v2 compatível; esta atualização exige um novo binário.
- Verificações da implementação já concluídas antes da alteração de versão: TypeScript, 48 testes nativos e exportação local iOS/Android. Uma exportação local não é uma IPA assinada. A verificação visual da nova build em dispositivo permanece pendente.
- O commit de preparação `bdfcac684b023b6544553fb1d4f3d2954a891dcd` alterou apenas `mobile/app.json` e este documento. Este registo posterior altera apenas documentação e inclui `[skip eas]`. Código, versão, dependências, permissões, automatismos e o ficheiro que desencadeia a publicação em `main` permanecem inalterados.
- A única build iOS de produção já foi compilada e enviada. Não iniciar uma segunda build nem repetir automaticamente a submissão para a mesma entrega.
- Após recuperar o acesso ao App Store Connect, confirmar o processamento e a disponibilidade no TestFlight, associar a build 21 à versão 1.1.4 e submeter a versão à revisão Apple. Estas etapas ainda estão pendentes; não há aprovação ou publicação na App Store confirmada.
- Usar os metadados atuais da Apple como ponto de partida. Os documentos antigos de 1.0.0 e 1.1.0 são históricos; não os aplicar integralmente sobre a ficha atual nem descrever a app atual como sem WebView.

## Referências

- [Gestão de versões Expo](https://docs.expo.dev/build-reference/app-versions/)
- [Configuração EAS](https://docs.expo.dev/eas/json/)
- [Criar uma versão no App Store Connect](https://developer.apple.com/help/app-store-connect/update-your-app/create-a-new-version)
- [Escolher a build a submeter](https://developer.apple.com/help/app-store-connect/manage-builds/choose-a-build-to-submit)
