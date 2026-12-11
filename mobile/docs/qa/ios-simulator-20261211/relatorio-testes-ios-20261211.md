# EletriGO — testes nativos iOS de 11 de dezembro de 2026

## Decisão

**Ainda não está demonstrada a igualdade funcional a 100% entre a app e o site.** A sessão validou percursos públicos na app nativa e encontrou problemas que foram corrigidos no código. Os painéis privados de administrador, stand e particular não foram testados com sessão autenticada: não estavam disponíveis contas legítimas de ensaio.

Não foi feita publicação na App Store, submissão ao TestFlight ou nova compilação das correções encontradas durante esta sessão.

## Identificação da execução

| Campo | Valor |
| --- | --- |
| Dispositivo | Simulador iOS — iPhone 17, 402 × 874 pontos |
| App de ensaio | EletriGO 1.1.8 (1), perfil simulator |
| Build Expo | [0b2fa66c-7b79-4b5c-a214-50b4b4ea0508](https://expo.dev/accounts/cvasconcelos1969s-team/projects/autovalorpt-catalogo/builds/0b2fa66c-7b79-4b5c-a214-50b4b4ea0508) |
| Código instalado | `5ff7326c01b42dcc178ecefad29a9f0d9ee325b4` |
| Referência do site | `e7a9fd3034a8214dd9ba8061d0b788517831d2f2` |
| Sessão | [Abrir execução no Expo](https://expo.dev/accounts/cvasconcelos1969s-team/projects/autovalorpt-catalogo/simulator-sessions/01a264a1-7a39-7c2b-ae00-0d7cf086133a) |
| Início/fim — hora de Lisboa | 10:24:12–10:49:40, 11/12/2026 |
| Duração | 25 minutos e 29 segundos |
| Estado final | STOPPED; sem erros reportados pelo serviço da sessão |
| Orçamento autorizado | Uma compilação e até 30 minutos de simulador |
| Utilização | Uma compilação; 25,4833 minutos de simulador; 4,5167 minutos disponíveis no orçamento |
| Custos verificados antes | iOS medium: 2 USD antes de impostos; sessão coberta pelos 60 minutos incluídos no plano Starter consultado |
| Evidência local | 44 capturas originais e resultado estruturado em [resultados.json](resultados.json) |

A versão (1) é a build específica do simulador. Este relatório não identifica nem valida a versão que está instalada nos iPhones dos utilizadores ou publicada na App Store.

A referência do catálogo foi consultada no início desta execução e guardada em [site-baseline.json](site-baseline.json): 27 viaturas, das quais quatro elétricas e 23 híbridas. A viatura principal de referência foi o Peugeot e-2008 50 kWh Active Pack, com 17 fotografias, 17 490 €, ano 2021 e 119 980 km.

## Resultados dos percursos

Foram registados **26 percursos: 22 concluídos dentro do âmbito indicado e quatro parciais**. Estes números não representam uma percentagem de cobertura da app inteira. Em especial, abrir um formulário de login não demonstra que o respetivo painel funciona depois de entrar.

| ID | Percurso | Estado | Observação real | Evidência |
| --- | --- | --- | --- | --- |
| N01 | Arranque e catálogo atual | Concluído no âmbito indicado | 27 viaturas carregadas; imagem do Peugeot e-2008 visível; navegação inferior e pesquisa disponíveis. | [captura](01-arranque.png) |
| N02 | Menu Mais | Concluído no âmbito indicado | Para stands, Ferramentas, Notícias e guias, A minha conta, Favoritos e pesquisas e Ajuda e informação; sem os atalhos antigos do screenshot. | [captura](02-mais.png) |
| N03 | Acesso administrativo público e regresso | Concluído no âmbito indicado | Abre Administração do portal em eletrigo.pt, mostra apenas Entrar/Ativar o meu acesso; fecho regressa à app. | [captura](04-login-admin.png) |
| N04 | Entrada de stand e regresso | Concluído no âmbito indicado | Formulário Conta anunciante · Stand com e-mail/palavra-passe; fecho regressa ao cartão nativo. | [captura](06-login-stand.png) |
| N05 | Entrada de particular e regresso | Concluído no âmbito indicado | Formulário Conta anunciante · Particular; fecho regressa à app. | [captura](07-login-particular.png) |
| N06 | Abertura do formulário de registo particular | Concluído no âmbito indicado | Criar conta ativo e tipo de anunciante Particular pré-selecionado; nenhum campo enviado. | [captura](08-registo-particular.png) |
| N07 | Abertura do formulário de registo stand | Concluído no âmbito indicado | Criar conta ativo e tipo Stand pré-selecionado; retorno nativo funcional; nenhum registo submetido. | [captura](09-registo-stand.png) |
| N08 | Ferramentas do site na app | Concluído no âmbito indicado | Avaliar a minha retoma, Elétrico ou combustão?, Simulador de carregamento, SalesFriend · App Store; sem simulador de crédito. | [captura](10-ferramentas.png) |
| N09 | Cálculo de carregamento e regresso | Concluído no âmbito indicado | 50 kWh, 20%→80%, 0.25 €/kWh: resultado 30 kWh e 7,50 €; navegador fecha e regressa à app. | [captura](12-carregamento-resultado.png) |
| N10 | Pesquisa sem resultados | Concluído no âmbito indicado | Termo de ensaio devolve 0 viaturas e Sem viaturas para mostrar, com Limpar filtros utilizável. | [captura](13-pesquisa-sem-resultado.png) |
| N11 | Pesquisa de viatura real | Concluído no âmbito indicado | Peugeot e-2008 devolve uma viatura, correspondente ao site. | [captura](14-ficha.png) |
| N12 | Galeria e navegação circular | Concluído no âmbito indicado | 17 fotografias; 1→2, 2→1→17 e 17→1 funcionam, com imagem e miniatura corretas. | [captura](15-galeria-foto2.png) [captura](16-galeria-circular.png) |
| N13 | Miniaturas, ecrã inteiro e ampliação | Concluído no âmbito indicado | Miniatura 2 abre a foto correta; zoom e reposição funcionam; fecho mantém a foto 2 na ficha. | [captura](17-galeria-inteiro.png) [captura](18-galeria-ampliada.png) |
| N14 | Dados da ficha | Concluído no âmbito indicado | 17 490 €, 2021, 119 980 km, Elétrico e Peugeot correspondem à mesma viatura no site. | [captura](19-ficha-dados.png) |
| N15 | Bateria e autonomia publicadas | Concluído no âmbito indicado | Bateria 50 kWh e autonomia Não indicada; sem inferir autonomia nem saúde da bateria. | [captura](20-ficha-tecnica.png) |
| N16 | Chat contextual: abertura e carregamento | Parcial | Título e anunciante corretos; widget Tawk carregou. Aviso transitório A restabelecer ligação desapareceu sem intervenção. Envio/receção e contexto no operador não testados. | [captura](22-chat-contexto.png) |
| N17 | Regresso do chat à ficha | Parcial | Regresso funciona, mas ficha remonta, perde posição e repõe foto 1; corrigir preservação de estado. | [captura](24-retorno-chat.png) |
| N18 | Comunicação de problema | Concluído no âmbito indicado | Formulário oficial abriu e expandiu, mostrando Motivo, Descrição e controlos de registo; fechado sem preencher nem enviar. | [captura](25-denuncia.png) |
| N19 | Favorito local | Concluído no âmbito indicado | Viatura guardada na ficha aparece em Os teus favoritos com contador 1 e coração ativo; estado mantido entre separadores, sem reiniciar a app. | [captura](26-favoritos.png) |
| N20 | Comparação de viatura guardada | Concluído no âmbito indicado | Viatura selecionada surge no comparador; preço, ano, quilómetros, bateria e autonomia coincidem com o catálogo. Aviso WLTP visível e legível. Comparação simultânea de 2/3 viaturas ainda não executada. | [captura](27-comparacao.png) [captura](28-comparacao-dados.png) [captura](29-comparacao-nota.png) |
| N21 | Filtro de marca e preço máximo | Parcial | Peugeot reduz catálogo a 2; limite 18 000 euros reduz a 1. Entrada numérica aceite; deslizar fecha teclado. Botão Concluir previsto não aparece e teclado tapa Mostrar até deslizar. | [captura](31-filtros-preco.png) [captura](32-filtros-teclado.png) [captura](33-filtros-depois-teclado.png) [captura](34-resultado-filtros.png) |
| N22 | Pesquisa guardada local | Concluído no âmbito indicado | Guardar confirma neste dispositivo; lista mostra Peugeot · Até 18 000 €; reabrir repõe ambos os filtros e 1 resultado. Avisos não ativados e sincronização com conta não testada. | [captura](35-pesquisa-guardada.png) [captura](36-pesquisas-lista.png) [captura](37-pesquisa-recuperada.png) |
| N23 | Anunciar: entrada pública | Concluído no âmbito indicado | Separador Anunciar abre eletrigo.pt/anunciar dentro da app, com Anunciar como particular, Registar o meu stand e acesso à conta; sem criar conta nem anúncio. | [captura](38-anunciar.png) |
| N24 | Chat geral e regresso | Parcial | Widget Tawk abriu sem erro persistente; fechar devolve ao catálogo com a pesquisa anterior. Não enviado qualquer conteúdo nem validada receção pelo operador. | [captura](39-chat-geral.png) [captura](40-retorno-chat-geral.png) |
| N25 | Comparação de duas viaturas e deslocação horizontal | Concluído no âmbito indicado | Peugeot e-2008 e Peugeot 3008 GT Plug-In lado a lado; contador 2; deslocação horizontal permite consultar ambas as colunas. Segunda viatura 26 990 € e nota de despesas visível. Limite de 3 e quarta seleção não exercitados. | [captura](41-comparacao-duas.png) [captura](42-comparacao-segunda.png) |
| N26 | Remover viaturas da comparação | Concluído no âmbito indicado | Remover 3008 deixa e-2008 e contador1; remover e-2008 deixa estado vazio, sem viaturas selecionadas. | [captura](43-comparacao-remover.png) [captura](44-comparacao-vazia.png) |

## Correções desenvolvidas após a execução da build

As capturas documentam o comportamento da build original. **Não são capturas da versão já corrigida.**

| ID | Problema observado | Correção no código | Confirmação ainda necessária |
| --- | --- | --- | --- |
| I01 | “1 viatura encontradas” e “1 viaturas” nos rótulos dos separadores | Singular/plural correto em resultados e acessibilidade | Abrir resultado único e separadores na nova build |
| I02 | “AutoValorPT · AutoValorPT” no subtítulo da ficha | Suprimir o contacto repetido quando coincide com o tipo/nome apresentado | Conferir ficha própria e de anunciante externo |
| I03 | Glifos de ícones incluídos no nome acessível de botões | Nome acessível explícito igual ao título do botão | VoiceOver e seletores na nova build |
| I04 | Fechar chat ou denúncia desmontava a ficha, perdendo fotografia e deslocação | Manter a ficha montada, invisível e sem toques/acesso assistivo durante a sobreposição; mesmo Modal | Fotografia 2 → deslocar → chat/denúncia → voltar |
| I05 | Teclado numérico sem “Concluir” visível, cobrindo “Mostrar” | Botão Concluir no cabeçalho, acima do teclado, usando a aplicação/validação existente de filtros | Tocar em Concluir com teclado aberto, sem deslizar |

O botão **Concluir** fecha o teclado e o painel, apresentando os resultados. Não serve apenas para esconder o teclado.

### I06 — mecanismo identificado e código corrigido; reteste nativo pendente

Ao regressar do chat geral apareceu um espaço adicional de cerca de 60 pontos acima do bloco inicial do catálogo. Alterar um filtro voltou a colocar o bloco na posição anterior. A [captura 40](40-retorno-chat-geral.png) conserva o estado observado.

A revisão encontrou um mecanismo concreto: o RefreshControl recebia `catalogue.isRefreshing`, incluindo as atualizações periódicas de 60 segundos. No React Native instalado, `beginRefreshingProgrammatically` desloca o `contentOffset` pela altura do controlo para o revelar. A atualização automática podia, assim, deslocar a lista sem um gesto do utilizador. O indicador passou a depender apenas de `displayedData.isRefreshing`, que acompanha as atualizações manuais. Dados, cache, periodicidade e apresentação da hora da consulta mantêm-se.

A [regressão focada](../refresh-indicator-20261211.json) verifica a expressão real do App, o callback periódico real e o hook manual com fontes controladas. Confirma que o temporizador não ativa o indicador e que a atualização manual aguarda as fontes e termina também após rejeição. Não executa o controlo nativo nem demonstra que este mecanismo foi a causa final do espaço persistente observado. Na próxima sessão, abrir o chat atravessando uma atualização periódica, fechar durante/depois da atualização e repetir um gesto manual de atualizar, verificando posição e indicador.

## Validação das alterações no código

TypeScript passou. A auditoria de componentes/scripts, incluindo a regressão de preservação da ficha, terminou com **54 verificações aprovadas e zero falhas**: 33 de componentes/scripts e 21 de chat.

A regressão usa o componente real de apresentação, a galeria real e a identidade do nó da ScrollView num ambiente de componentes. Demonstra conservação do estado e da instância nesse ambiente; **não demonstra deslocação, geometria ou VoiceOver no sistema iOS**. Resultado com os hashes daquelas correções em [validacao-pos-correcoes-20261211.json](../validacao-pos-correcoes-20261211.json); a primeira execução foi preservada em [retorno-ficha-componentes-20261211.json](../retorno-ficha-componentes-20261211.json). A correção posterior de I06 tem a evidência focada e os respetivos hashes em [refresh-indicator-20261211.json](../refresh-indicator-20261211.json).

A revisão independente do código não encontrou uma regressão concreta que bloqueasse guardar as correções. Não substitui a execução nativa.

## Testes dos três perfis — por executar

| Perfil | Verificado nesta sessão | Falta entrar e executar |
| --- | --- | --- |
| Administrador | Entrada oficial e regresso à app | Moderação, anunciantes, stock, denúncias, privacidade, estatísticas e isolamento de permissões |
| Stand | Login e formulário com Stand selecionado | Painel profissional, anúncios próprios, importação, edição, estados, guardados e isolamento entre stands |
| Particular | Login e formulário com Particular selecionado | Painel pessoal, criar/editar anúncio de ensaio, estados, conta/guardados e ausência de controlos de stand/admin |

A matriz completa está em [perfis-autenticados-pendentes.md](perfis-autenticados-pendentes.md). As contas fictícias dos testes automáticos não são credenciais de produção. Uma sessão iniciada noutro navegador não prova autenticação no Safari usado pela app.

Para concluir esta parte são necessárias contas legítimas de ensaio dos três perfis e, para verificar isolamento entre anunciantes, uma segunda conta independente ou dados de teste equivalentes. Escritas devem ficar limitadas a anúncios de ensaio explicitamente identificados.

## Automatização preparada

Foram preparados/ajustados os fluxos Maestro:

- [mais.yml](../../../maestro/mais.yml): estrutura de Mais, acessos e ferramentas, com deslocação para ecrãs pequenos.
- [catalogo-interacoes.yml](../../../maestro/catalogo-interacoes.yml): pesquisa, galeria, favoritos, comparação e persistência local.
- [chat-denuncia.yml](../../../maestro/chat-denuncia.yml): abrir/regressar, preservando fotografia e posição.
- [filtros-teclado.yml](../../../maestro/filtros-teclado.yml): Peugeot, preço máximo 18 000 €, Concluir com teclado aberto.

**Estes fluxos foram preparados e o YAML foi validado, mas não foram executados pelo Maestro.** Os testes nativos descritos neste relatório foram operados pela automação de dispositivo do Expo. Persistência após reiniciar, envio/receção de chat, sincronização com conta, notificações, funcionamento sem rede e adaptação a outros ecrãs continuam fora da execução descrita.

## Evidências visuais principais

### Menu Mais alinhado com os percursos do site

![Menu Mais na app de ensaio](02-mais.png)

### Formulários de conta, sem sessão autenticada

![Entrada administrativa pública](04-login-admin.png)

![Entrada de stand](06-login-stand.png)

![Entrada de particular](07-login-particular.png)

### Problema do teclado encontrado

![Teclado numérico sobre o botão Mostrar, na build original](32-filtros-teclado.png)

### Comparação com duas viaturas

![Duas viaturas selecionadas](41-comparacao-duas.png)

![Segunda coluna após deslocação horizontal](42-comparacao-segunda.png)

