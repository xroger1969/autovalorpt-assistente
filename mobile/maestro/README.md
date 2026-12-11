# Testes públicos de interface

## Estado

**Preparados, por executar no simulador iOS com o código atual.** A revisão estática e a leitura do YAML não equivalem a uma execução de Maestro nem a validação num iPhone. Registar depois o commit/build, dispositivo, resultado e capturas de cada execução.

### Correções posteriores à compilação de teste

Na inspeção da compilação de simulador `0b2fa66c-7b79-4b5c-a214-50b4b4ea0508`, a pesquisa «Peugeot e-2008» apresentou corretamente um resultado, mas o contador dizia «1 viatura encontradas». A expressão em `App.tsx` foi corrigida para «1 viatura encontrada», preservando «0 viaturas encontradas», o plural dos restantes resultados e «em stock» sem filtros. Esta correção é posterior à compilação inspecionada e não está incluída nesse binário. Foi revista a expressão e verificado o diff; não foram criados testes adicionais para esta alteração de texto.

A mesma inspeção encontrou «AutoValorPT · AutoValorPT» no subtítulo da ficha. O catálogo público voltou a confirmar, às 10:32 UTC, `seller: own` e `contactName: AutoValorPT` para o Peugeot. O site apresenta a origem no resumo e o nome numa secção de contacto separada. A app passa a acrescentar o nome ao subtítulo apenas quando difere exatamente do texto de origem/tipo; nomes distintos continuam visíveis. Esta segunda correção também é posterior ao binário acima e teve apenas revisão da expressão e do diff.

A inspeção encontrou ainda botões com o glifo do ícone incluído no nome acessível, por exemplo antes de «Chat sobre esta viatura» e «Comparar». O componente partilhado `Button`, em `src/ui.tsx`, passa a declarar `accessibilityLabel={title}`. O nome acessível passa a ser o título, preservando função, estado desativado, estilos e eventos; `IconButton` já tinha um nome explícito e não foi alterado. Esta correção também é posterior ao binário inspecionado. `npm run typecheck` e `git diff --check` passaram; não foram criados testes adicionais. Os seletores por título dos novos fluxos destinam-se ao código corrigido; não constituem prova de execução dessa alteração no dispositivo.

Ao regressar do chat, a compilação inspecionada remontou a ficha, perdeu a fotografia 2 e regressou ao topo. O mesmo ternário de `App.tsx` abrangia a denúncia. A correção mantém a ficha montada no componente `VehicleDetailPages`, com as mesmas dimensões, e apresenta o chat/formulário por cima dentro do mesmo Modal. A ficha inativa usa opacidade zero, bloqueia toques e fica oculta da acessibilidade; não usa `display:none`, que colapsaria o viewport. A StatusBar da ficha continua ativa apenas quando essa página está visível. O fluxo `chat-denuncia.yml` passou a verificar a secção do regresso e a fotografia 2 em ambos os percursos.

Esta quarta correção é posterior à build inspecionada. TypeScript passou. A auditoria de componentes real executou 54 verificações (33 de componentes/scripts e 21 de chat), incluindo quatro novas verificações de regressão do retorno. O resultado separado está em `../docs/qa/retorno-ficha-componentes-20261211.json`, conservando o relatório anterior. Os ensaios comprovam estado da galeria, identidade do nó ScrollView e `scrollTop` modelado; geometria, deslocação e VoiceOver nativos permanecem por confirmar numa compilação que inclua a correção.

Por último, os rótulos acessíveis dos separadores foram corrigidos de «Favoritos, 1 viaturas»/«Comparar, 1 viaturas» para «Favoritos, 1 viatura»/«Comparar, 1 viatura». Os restantes números mantêm o plural, e a seleção vazia mantém apenas o nome do separador. Os seletores Maestro aceitam agora ambas as formas. Esta alteração de texto também é posterior à build inspecionada e à execução de componentes acima; foi revista a expressão, a sintaxe do fluxo e o diff, sem repetir a suite.

No Modal dos filtros, o teclado numérico tapou o botão inferior «Mostrar» e o `InputAccessoryView` de «Concluir» não apareceu. Deslizar fechou o teclado e preservou 18000 €, portanto não foi um bloqueio total. A ação existente do cabeçalho passa de X para o botão textual «Concluir», sempre fora da ScrollView e acima do teclado. Usa a mesma validação e ação `showFilteredVehicles`: aplica os filtros, fecha o teclado e regressa aos resultados. O accessory e os seus IDs foram removidos; não foi alterado o layout da folha, o cálculo dos filtros ou adicionada dependência. O fluxo `filtros-teclado.yml` reproduz o cenário Peugeot/18000 e toca em «Concluir» sem deslizar nem usar `hideKeyboard`. A alteração é posterior à build inspecionada e ainda requer execução nativa.

### Observação de layout por isolar

Depois de fechar o chat geral, o ensaio observou mais cerca de 60 pontos entre o cabeçalho e o início do catálogo, preservando os filtros e a posição do cabeçalho/barra inferior. Não foi encontrada margem dependente do chat nem reposicionamento explícito da lista no callback de fecho. A implementação Fabric do React Native 0.88 instalada usa `contentInsetAdjustmentBehavior: Never` por defeito, pelo que a hipótese de safe area automática não está demonstrada. Há uma atualização periódica do catálogo a cada 60 segundos ligada ao `RefreshControl`, que também deve ser observada ao regressar do Modal. É preciso comparar o indicador de atualização e o comportamento depois de deslocar a lista para distinguir estas hipóteses. Não foi aplicada correção especulativa a esta observação.

## Fluxos

| Ficheiro | Cobertura |
| --- | --- |
| `mais.yml` | Menu, três áreas de conta, registos e quatro ferramentas; cada elemento tem a sua deslocação antes da asserção. Não abre nem submete contas. |
| `catalogo-interacoes.yml` | Pesquisa sem resultados e pesquisa real; ficha; miniaturas, setas e ampliação; favorito e comparação locais; persistência após reiniciar; limpeza das seleções criadas. |
| `chat-denuncia.yml` | Abertura do chat da ficha, contexto visível, retorno, formulário oficial e chat geral. Sem mensagens ou denúncias enviadas. |
| `filtros-teclado.yml` | Preço máximo 18000 com teclado numérico; ação Concluir no cabeçalho sem gesto para fechar teclado; preservação dos filtros nos resultados. |
| `catalogo.yml` | Verificação anterior de arranque/ficha/guias e execução de `mais.yml`. |
| `anunciar.yml` | Página pública de anúncio. Requer navegador sem sessão de anunciante; não valida criação de conta nem publicação. |

## Execução

Usar uma **instalação de teste num simulador descartável**. `catalogo-interacoes.yml` começa por limpar o estado local da app para que favoritos e comparação sejam independentes de execuções anteriores. Não usar esse fluxo sobre a instalação pessoal do utilizador.

Com o dispositivo e a app já disponíveis ao Maestro:

```bash
maestro test maestro/mais.yml
maestro test maestro/catalogo-interacoes.yml
maestro test maestro/chat-denuncia.yml
maestro test maestro/filtros-teclado.yml
```

Executar os fluxos individualmente e conservar o resultado de cada um. Uma falha no serviço externo do chat deve ficar identificada; não transforma automaticamente o catálogo em falha nem deve ser ignorada como sucesso.

Os fluxos complementares usam a viatura **Peugeot e-2008 50 kWh Active Pack** (`ID8Q1n7N`), confirmada no endpoint público `https://eletrigo.pt/api/app-catalogo` em 11/12/2026 às 10:20 UTC. Confirmar que continua publicada antes de executar. O título e a pesquisa estão no bloco `env`; não há contagem fixa de stock ou de fotografias. A galeria exige uma viatura com pelo menos duas fotografias. Os títulos usados em seletores são expressões regulares; se a viatura for substituída, adaptar os caracteres especiais do título nos seletores.

## Leitura dos resultados

As capturas precisam de inspeção para verificar imagens carregadas, proporções, texto cortado, contraste e disposição. As asserções de contador não provam que a imagem foi descarregada corretamente. O chat testa carregamento e contexto visível, não envio/receção de mensagens nem confirmação do contexto no painel do operador. O formulário é apenas aberto; nenhum campo é preenchido ou submetido.

Os fluxos públicos não validam autenticação, painéis privados, permissões entre contas, importações, publicação, apagamento de conta ou câmara física. Os destinos web e o regresso do navegador também exigem execução específica; não inferir que passaram apenas por os botões estarem visíveis.
