# EletriGO — reteste iOS de 11 de dezembro de 2026

## Estado

**As correções públicas abaixo foram repetidas na nova build iOS. Esta sessão terminou sem confirmação de login dos três perfis dentro da app.** Os logins e percursos já executados no browser cloud estão no [relatório web](../perfis-web-autenticados-20261211.md).

Este documento conserva os testes registados até às 12:09 (Lisboa) e o encerramento posterior da sessão às 12:20:19. Não demonstra igualdade integral entre app e site.

## Execução

- App: EletriGO **1.1.8 (1)**, build específica do simulador.
- Código instalado: `534cb8350ad7543aea8286cb66717e49bc0e5c8e`.
- Referência do site reconfirmada: `e7a9fd3034a8214dd9ba8061d0b788517831d2f2`.
- [Build Expo 89ab10fc](https://expo.dev/accounts/cvasconcelos1969s-team/projects/autovalorpt-catalogo/builds/89ab10fc-5bb3-4657-8dfd-2b88d86c0267): concluída às 12:02:29 UTC.
- [Sessão de simulador](https://expo.dev/accounts/cvasconcelos1969s-team/projects/autovalorpt-catalogo/simulator-sessions/01a264fc-1466-761f-8656-c122a2eaaf08): iPhone 17, 402 × 874 pontos; iniciada às 12:03:09 UTC e terminada às 12:20:19 UTC. Estado final: **STOPPED**; duração apresentada: **17 minutos e 10 segundos**; sem erros reportados pelo serviço da sessão.
- Autorização: uma compilação adicional e até 30 minutos de simulador. Sessão com paragem após 5 minutos sem atividade. O saldo observado antes da sessão era 25,5 de 60 minutos incluídos já utilizados.
- [CI da versão instalada](https://github.com/xroger1969/autovalorpt-assistente/actions/runs/48778072319): concluído com sucesso.

## Encerramento da sessão

A consulta ao Expo `simulator_get` e `simulator_list`, feita às 13:29 UTC, confirmou o encerramento desta sessão. A última captura de ecrã listada, criada às 12:15:21 UTC, ainda mostrava o formulário oficial de administração, com o campo de palavra-passe vazio. Esse registo não confirma uma sessão autenticada e não é incluído nas capturas públicas por conter um identificador de conta.

**Nenhum login nativo de administrador, stand ou particular foi confirmado nesta execução.** Os resultados de autenticação no browser cloud mantêm-se separados dos testes dentro da app. A sessão terminada já não permite continuar a navegação no dispositivo que foi usado.

## Resultados observados

| Verificação | Resultado | Evidência |
| --- | --- | --- |
| Catálogo atual | A nova build apresentou 27 viaturas. | [Arranque](01-arranque.png) |
| I06 — regresso do chat geral durante atualização periódica | A consulta passou de 12:03 para 12:04 enquanto o chat estava aberto. Ao fechar, o bloco inicial manteve y148; o espaço adicional observado na primeira build não reapareceu neste cenário. | [Antes](01-arranque.png) · [Depois](02-retorno-chat-geral.png) |
| I05 — preço máximo com teclado aberto | Peugeot e 18 000 euros; Concluir permaneceu visível e aplicou os filtros sem exigir um gesto para esconder o teclado. | [Teclado](03-teclado-concluir.png) · [Resultado](04-resultado-unico.png) |
| I01 — resultado singular | A interface apresentou «1 viatura encontrada». | [Resultado](04-resultado-unico.png) |
| I04 — voltar do chat contextual | A ficha manteve a posição anterior. | [Antes](05-ficha-antes.png) · [Regresso](06-retorno-chat-ficha.png) |
| I04 — voltar do formulário de problema | O formulário carregou; foi fechado sem submissão. A posição e a fotografia 2 de 17 ficaram preservadas. | [Posição](07-retorno-problema.png) · [Fotografia](08-fotografia-preservada.png) |
| I02 — subtítulo da ficha própria | AutoValorPT aparece uma vez no subtítulo. | [Ficha](08-fotografia-preservada.png) |
| I03 — nomes acessíveis dos botões verificados | Contactar AutoValorPT, Chat sobre esta viatura, Comunicar problema com o anúncio e Entrar — Administração foram resolvidos por nome acessível exato sem glifo. Não constitui auditoria integral de VoiceOver. | Registo da automação na sessão |
| Menu Mais | Apresentou os seis percursos previstos: stands, ferramentas, notícias/guias, conta, favoritos/pesquisas e ajuda. | [Mais](09-mais.png) · [Acessos](10-acessos.png) |
| Entrada administrativa | Abriu o formulário oficial dentro do navegador integrado da app. Ainda sem autenticação. | [Entrada](11-entrada-admin.png) |

O gesto de puxar para atualizar foi também executado; o catálogo voltou à posição normal. Não foi capturado o instante do indicador manual. A [regressão focada de código](../refresh-indicator-20261211.json) cobre o estado do indicador manual, a espera por ambas as fontes e a libertação após erro.

O botão de contacto abriu a página WhatsApp do anunciante indicado, com referência à viatura. O regresso à EletriGO manteve a fotografia e a posição. Não foi enviada qualquer mensagem nem realizada uma chamada.

## Próxima etapa e limites

A sessão web externa e a sessão do navegador integrado da app são distintas. É necessário iniciar legitimamente cada conta no iPhone virtual para executar administrador, stand e particular nesse contexto. Não foram transferidas palavras-passe, cookies ou permissões entre ambientes.

Mantêm-se por executar os percursos privados nativos, a gestão de anúncios existentes, guardados com conteúdo, importação/carregamento de ficheiros, processamento por IA, notificações e validação no iPhone físico. As contas de stand e particular estavam vazias na referência web. Nenhum anúncio real foi alterado.

As imagens são capturas da nova build e mostram apenas páginas públicas, antes de introduzir identificadores de conta. Os testes posteriores serão registados com a sua própria identificação de sessão.

## Sessão posterior de acessos

A tentativa iniciada às 13:31 está documentada num [registo próprio](../ios-acessos-20261211-1331.md), incluindo o bloqueio do preview, a paragem da sessão e os testes privados ainda pendentes.
