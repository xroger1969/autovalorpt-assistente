# Perfis autenticados — validação pendente

Data: 11 de dezembro de 2026.

> **Atualização de 11 de dezembro:** foram posteriormente identificadas contas legítimas e executados os três logins no browser cloud. Os resultados estão no [relatório de perfis web autenticados](../perfis-web-autenticados-20261211.md). Esses testes não substituem a autenticação no navegador integrado da app iOS, que continua pendente. A indisponibilidade de contas descrita abaixo refere-se à execução inicial no simulador.

## Estado da sessão inicial no simulador

**Os painéis privados de administrador, stand e particular NÃO foram executados no simulador.** Não havia contas legítimas de ensaio disponíveis para iniciar essas sessões. Foram verificados apenas os acessos públicos, os destinos dos formulários de entrada, os registos de stand/particular e o regresso à app. A abertura de um formulário não comprova autenticação, permissões nem gestão de anúncios.

Evidências públicas desta sessão: [acessos](03-acessos.png), [entrada administrativa](04-login-admin.png), [entrada de stand](06-login-stand.png), [entrada de particular](07-login-particular.png), [registo particular](08-registo-particular.png) e [registo stand](09-registo-stand.png).

Referências auditadas: app `5ff7326c01b42dcc178ecefad29a9f0d9ee325b4`; site `e7a9fd3034a8214dd9ba8061d0b788517831d2f2`. A matriz abaixo é um roteiro por executar, não um relatório de testes aprovados.

## Matriz obrigatória para comparar app e site

Comparar cada percurso com a mesma conta, os mesmos dados e o site atual. Registar versão, dispositivo, resultado e prova visual de cada cenário.

| Perfil | Cenários obrigatórios | Resultado esperado |
| --- | --- | --- |
| Administrador | Iniciar sessão; abrir as 11 secções: visão geral, anúncios, anunciantes, stock AutoValorPT, qualidade do catálogo, notificações, denúncias, privacidade e contas, notícias e guias, estatísticas e redes sociais. | Mesmas secções e dados do site; navegação móvel funcional; uma secção apresentada de cada vez. |
| Administrador | Filtrar anúncios por origem/estado; pesquisar anunciantes; alternar particulares/stands; paginar; abrir uma ficha individual e mudar para outra. | Totais, resultados e ficha correspondem ao site; a seleção de outro anunciante substitui a ficha anterior. |
| Administrador | Rever, corrigir, aprovar, retirar ou apagar exclusivamente anúncios de ensaio identificados, quando essas ações estiverem autorizadas. | Mesmo resultado e histórico no site e na app; nenhuma ficha real é usada como objeto de ensaio. |
| Stand | Iniciar sessão; abrir área profissional, anúncios próprios, filtros, contadores, paginação, favoritos/pesquisas da conta e conta/segurança. | Dados limitados à conta autenticada e iguais aos do site. |
| Stand | Abrir criação/edição/duplicação/pré-visualização, importação CSV/Excel e seleção em lote de até 20 anúncios. Executar escritas apenas sobre dados de ensaio identificados. | Funções profissionais e resultados iguais aos do site; os limites de estado e seleção são respeitados. |
| Particular | Iniciar sessão; abrir área particular, anunciar o próprio carro, anúncios próprios, filtros, contadores, paginação, correções, pré-visualização, guardados e conta/segurança. | Mesmas funções e dados do site; sem importação de stock, seleção em lote ou atalhos administrativos. |
| Entre perfis | Com sessão de stand, abrir a área de particular; com sessão de particular, abrir a área de stand/importação; com sessão de anunciante, tentar abrir a administração. | A área incompatível é recusada ou encaminhada para a área legítima; selecionar um destino não altera o papel da conta. |
| Entre contas | Com duas contas de ensaio distintas, tentar consultar/editar os anúncios privados e guardados da outra conta através dos percursos e identificadores de teste. | Nenhum dado privado de outra conta é apresentado ou alterado; a recusa é confirmada no servidor. |
| Todos | Sair, voltar atrás, fechar/reabrir o navegador integrado, reabrir a app e trocar legitimamente de conta. | Os painéis privados não reaparecem indevidamente por histórico/cache; os dados apresentados pertencem sempre à sessão atual. |
| Todos | Ligar e desligar guardados usando a conta de ensaio correta; verificar favoritos e pesquisas no site e na app. | A ligação de guardados não concede administração nem substitui a sessão web; não mistura dados entre contas. |
| Todos | Abrir formulários com teclado, carregar fotografias de ensaio, regressar ao painel e ao catálogo nativo. | Campos e ações acessíveis; mesmo resultado do site e retorno funcional. Câmara física e versão TestFlight exigem confirmação no iPhone. |

## Requisitos para executar

- Disponibilizar contas legítimas de ensaio dos três perfis, com e-mail confirmado e os acessos necessários. Não guardar credenciais neste relatório nem no repositório.
- Iniciar sessão pelo fluxo oficial no navegador do próprio simulador. A sessão de outro navegador não comprova autenticação na app.
- Não usar fixtures, cookies fabricados ou alteração de permissões para apresentar um teste como autenticado.
- Antes de qualquer escrita, identificar as contas e os anúncios de ensaio e confirmar o âmbito autorizado. Publicação, moderação, apagamento e comunicações não devem afetar anúncios ou destinatários reais por efeito do teste.
- Guardar evidências sem credenciais ou dados pessoais de terceiros. Assinalar cada cenário como aprovado, falhou ou não executado, com a respetiva observação.

## Referências de código

No repositório da app:

- `mobile/src/portal.ts`, `portal-menu.ts` e `MorePortalPages.tsx`: destinos oficiais e entradas dos três perfis.

No repositório `xroger1969/eletrigo-piloto`, no commit do site indicado acima:

- `site-web/lib/contas.mjs`: sessão por cookie HttpOnly, confirmação de e-mail e controlo administrativo no servidor.
- `site-web/public/conta.js` e `areas-conta.js`: encaminhamento por perfil autenticado e recusa de área incompatível.
- `site-web/public/painel-anunciante.js` e `gestao-anunciante.js`: anúncios próprios, diferenças de particular/stand, seleção em lote e condições das ações.
- `site-web/public/admin-workspace.js` e `admin-lista-anunciantes.js`: 11 secções e diretório administrativo.
- `site-web/tests/tres-areas.test.mjs`, `contas.test.mjs` e `admin-fase02.test.mjs`: verificações de código e bases PGlite isoladas; não equivalem a execução autenticada na app.
- `site-web/qa/admin-fase02.mjs`: ensaio de interface com APIs interceptadas e perfis em memória; não fornece contas reais para iniciar sessão no simulador.
