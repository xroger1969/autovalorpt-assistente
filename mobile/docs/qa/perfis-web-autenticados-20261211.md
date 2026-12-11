# Perfis web autenticados — 11 de dezembro de 2026

## Âmbito e conclusão

Foram executados logins reais de **administrador, stand e particular** no site oficial `https://eletrigo.pt`, através do browser cloud. A autenticação utilizou o fluxo seguro `browserAuth`; as palavras-passe não foram expostas ao assistente nem gravadas nos ficheiros do projeto. Este relatório regista as observações da execução, sem identificadores pessoais das contas.

**Os três perfis entraram nas respetivas áreas web.** A navegação, os formulários em consulta e as recusas de acesso entre perfis descritas abaixo funcionaram nos cenários executados. Não foi demonstrada igualdade integral entre a app e o site.

**A autenticação no navegador integrado da app iOS continua pendente.** O login no browser cloud não comprova uma sessão no `SFSafariViewController` aberto pela app. O [roteiro de testes no simulador](ios-simulator-20261211/perfis-autenticados-pendentes.md) mantém os cenários que exigem execução nesse contexto.

## Administração

| Percurso executado | Resultado observado |
| --- | --- |
| Login e navegação administrativa | Abriram as 11 secções: resumo, anúncios, anunciantes, stock, qualidade, notificações, denúncias, privacidade, editorial, estatísticas e redes sociais. |
| Resumo e anúncios | 27 viaturas em stock; 0 anúncios do portal; 3 anunciantes por verificar. |
| Pesquisa de anunciantes | A pesquisa com o filtro de stands apresentou apenas a conta de stand. Abriram a ficha individual e a ação «Abrir ficha e stock»; essa conta tinha 0 anúncios. |
| Stock | A lista expandida apresentou 27 viaturas. A pesquisa por Peugeot devolveu 2 resultados. |
| Qualidade do catálogo | 550 referências de fotografias e 0 viaturas sem fotografias. Foram apresentados 26 registos sem bateria e 27 sem autonomia; estes dois campos são facultativos. |
| Denúncias, notificações legais e privacidade | 0 denúncias, 0 notificações legais e 0 pedidos de apagamento. As secções carregaram em consulta. |
| Editorial | Carregaram 3 conteúdos por rever e 1 publicado. Não foram efetuadas alterações editoriais. |
| Estatísticas e redes sociais | Ambas as secções carregaram. Foi feita apenas consulta. |
| Sair e regressar pelo histórico | Depois de terminar sessão, o regresso a `/admin#estatisticas` pediu «Entrar» e não apresentou os dados administrativos. |

Os totais representam o estado observado durante esta sessão; não são valores permanentes nem dados de ensaio criados para o teste.

## Stand

| Percurso executado | Resultado observado |
| --- | --- |
| Login | Entrada concluída na área profissional. O estado de verificação pendente não impediu a entrada. |
| Painel de anúncios | Os 9 contadores estavam a zero. A interface apresentou o limite de 20 anúncios por operação. As ações que alteram anúncios estavam desativadas sem seleção. Não houve dados para executar uma operação em lote. |
| Importação CSV/Excel | O ecrã abriu e apresentou os limites de 200 viaturas e 1 MB. Não foi carregado nem submetido qualquer ficheiro. |
| Anunciar viatura | O formulário abriu com viatura, bateria opcional, fotografias `0/30`, preço e contacto. A tentativa de avançar para «Rever» com telefone e WhatsApp vazios foi bloqueada pela exigência de pelo menos um contacto comercial. |
| Opção de criação com IA | Abriram os dois campos de fotografias: frente/matrícula e preçário. Não foram carregadas fotografias nem executada leitura por IA. |
| Favoritos e pesquisas | Guardados carregou com 0 favoritos e 0 pesquisas. |
| Acesso à administração | Abrir `/admin` com a sessão de stand apresentou «Acesso reservado». |
| Área particular | Abrir `/conta?area=particular` apresentou «Esta não é a área da tua conta». A sessão manteve o perfil de stand. |
| Terminar sessão | Logout concluído. |

## Particular

| Percurso executado | Resultado observado |
| --- | --- |
| Login | Entrada concluída na área particular, com anunciante verificado. |
| Painel de anúncios | Os 5 contadores estavam a zero. Não foram apresentados importação de stock nem seleção em lote. |
| Conta e segurança → apagar conta | Abriram os controlos de palavra-passe e confirmação `APAGAR`. «Cancelar» permitiu regressar. Não foi enviado qualquer pedido de apagamento. |
| Anunciar | O formulário abriu com a navegação própria da área particular. Não foi submetido anúncio. |
| Importação por endereço direto | Foi apresentada a recusa de área incompatível. |
| Acesso à administração | Abrir `/admin` apresentou «Acesso reservado». |
| Favoritos e pesquisas | Guardados carregou com 0 favoritos e 0 pesquisas. |
| Sair e voltar a abrir guardados | Depois do logout, a abertura de guardados encaminhou para `/conta?seguir=guardados`. |

## Limites e testes ainda pendentes

- **App iOS:** iniciar legitimamente cada sessão dentro do navegador integrado da app e repetir os percursos, incluindo fechar/reabrir, regressar ao catálogo nativo, histórico, teclado e cache. A sessão web executada aqui não substitui esses testes.
- **Anúncios existentes:** as contas de stand e particular tinham 0 anúncios. Não foram testadas edição, duplicação, correção, transições de estado nem operações em lote sobre anúncios existentes.
- **Isolamento entre contas:** falta testar pedidos por identificadores de dados privados de outra conta, com dados de ensaio não vazios. As recusas entre perfis observadas não demonstram por si só isolamento entre todas as contas.
- **Guardados com conteúdo:** as duas contas apresentaram listas vazias. Falta comparar conteúdos, ligação à app, persistência e isolamento quando existirem favoritos e pesquisas de ensaio.
- **Fotografias, importação e IA:** foram abertos os ecrãs; não foram testados carregamento, processamento, limites com ficheiros reais, câmara ou leitura por IA.
- **Ações que alteram dados:** não foram executadas escritas de anúncios, moderação, mensagens, alterações editoriais, apagamento de conta ou submissões dos formulários. Testes posteriores exigem anúncios e dados de ensaio identificados e âmbito autorizado.

Não foi atribuída uma percentagem de igualdade. Os resultados comprovam apenas os percursos e estados web explicitamente observados nesta sessão.

## Ligação ao código e à evidência anterior

- App: `mobile/src/portal.ts` define os destinos oficiais dos perfis; `mobile/App.tsx` abre-os com `WebBrowser.openBrowserAsync`.
- Site: `site-web/lib/contas.mjs`, `public/conta.js` e `public/areas-conta.js` definem autenticação e encaminhamento; `public/area-comum.js` trata logout e proteção das vistas privadas; `public/administracao.js` e `public/admin-workspace.js` compõem a administração. Estas referências explicam os percursos; não substituem a execução registada acima.
- [Relatório e matriz do simulador iOS](ios-simulator-20261211/perfis-autenticados-pendentes.md): distingue os acessos públicos já observados no dispositivo dos painéis autenticados ainda por executar nesse ambiente.
