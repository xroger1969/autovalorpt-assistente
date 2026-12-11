# EletriGO — correção do separador Mais

## Estado da entrega

Correção desenvolvida e validada por código em 11/12/2026, depois de o titular mostrar que o separador **Mais** não correspondia à organização do site. Ainda não foi criada uma nova compilação com esta correção. A `1.1.8 (25)`, compilada a partir de `b74d72407ab160cbf22020605dcd7fb3554b3957` e já enviada à Apple, contém o menu anterior.

A verificação anterior cobria o catálogo, a pesquisa e os destinos públicos, mas não confirmava a organização dos ecrãs de Mais. A presença dos URLs no código foi insuficiente para detetar a discrepância visível. Este complemento corrige essa lacuna e não apresenta a verificação anterior como aprovação visual do menu.

## Referência consultada

- Site efetivamente publicado em `https://eletrigo.pt/`, deployment `dpl_ATYRiZ7AZjJd98rNvQoSE41GKdzc`, fonte `xroger1969/eletrigo-piloto`, ramo `site/catalogo-real`, commit `e7a9fd3034a8214dd9ba8061d0b788517831d2f2`.
- As páginas `/conta` e `/ferramentas` foram abertas e lidas no navegador, incluindo os três acessos e as quatro ferramentas visíveis.
- O verificador `qa/more-parity-production.mjs` faz quatro leituras públicas sem credenciais: `/`, `/areas-conta.js`, `/conta.js` e `/ferramentas`. Compara os textos, a ordem e os destinos do site com os dados efetivamente consumidos pelos componentes nativos. Não executa JavaScript remoto.

## Organização corrigida

O ecrã **Mais** contém agora um menu curto com os rótulos do site, pela mesma ordem relativa: **Para stands**, **Ferramentas**, **Notícias e guias** e **A minha conta**. Anúncios, Favoritos, Comparar e Anunciar conservam as entradas existentes na barra inferior. Os acessos secundários são **Favoritos e pesquisas** e **Ajuda e informação**.

| Entrada | Conteúdo ou destino |
| --- | --- |
| Para stands | Página pública `/stands` no navegador integrado |
| Ferramentas | Ecrã nativo com as quatro ferramentas publicadas |
| Notícias e guias | Página atual `/atualidade` no navegador integrado |
| A minha conta | Ecrã nativo **Acessos EletriGO**, com os três cartões do site |
| Favoritos e pesquisas | Favoritos, pesquisas guardadas, alertas e guardados da conta |
| Ajuda e informação | Guias online/offline, portal, contactos, chat, Instagram, privacidade, termos, denúncias, apagamento da conta e versão |

### Acessos EletriGO

Os títulos, descrições, identificação e botões seguem `/areas-conta.js` e a página pública de conta:

| Cartão | Entrada | Registo |
| --- | --- | --- |
| Administração EletriGO — Acesso reservado | Entrar — Administração → `/admin` | Sem registo público |
| Conta anunciante · Stand — Profissional | Entrar — Stand → `/conta?area=stand` | Registar o meu stand → `/conta?area=stand&acao=registar` |
| Conta anunciante · Particular — Particular | Entrar — Particular → `/conta?area=particular` | Criar conta particular → `/conta?area=particular&acao=registar` |

O portal continua a autenticar a conta e a verificar o perfil. A ligação dos favoritos não é usada para inferir permissões de anunciante ou administrador. Os painéis autenticados, a gestão de anúncios e a leitura de fotografias por IA continuam nas páginas oficiais abertas pela aplicação.

### Ferramentas

O ecrã nativo apresenta exclusivamente as quatro ferramentas atualmente visíveis no site, com os mesmos textos e destinos: **Avaliar a minha retoma**, **Elétrico ou combustão?**, **Simulador de carregamento** e **SalesFriend · App Store**. As páginas web mantêm a abertura no navegador integrado; SalesFriend abre a App Store. O financiamento continua oculto e o cálculo original foi preservado.

Os blocos **Tudo à mão**, o cartão genérico **A minha conta e anúncios** e o botão principal **Ligar favoritos e pesquisas ao site** deixaram de ocupar o ecrã de entrada. A ligação de guardados continua disponível dentro da respetiva área. O apoio identifica **Equipa EletriGO**, como no site. Foram mantidos os componentes, as cores e a barra inferior da app.

## Validação executada

| Verificação | Resultado |
| --- | --- |
| TypeScript | Aprovado |
| Testes da aplicação | 88 aprovados, zero falhas |
| Comparação com o site publicado | 15 verificações aprovadas: quatro entradas públicas, três áreas, cinco ações entrar/registar e quatro ferramentas; nenhum financiamento visível |
| Deteção de regressão | Uma troca em memória de «A minha conta» por «Conta e anúncios» fez o verificador falhar no campo correto; nenhuma alteração aos dados reais |
| Componentes renderizados em React Native Web/jsdom | 15 cliques aprovados: seis entradas de menu, cinco ações de conta e quatro ferramentas; zero erros JavaScript |
| Exportação iOS/Hermes do código corrigido | Aprovada, 694 módulos |
| Revisão independente de navegação e funções preservadas | Aprovada |
| Revisão de alterações | `git diff --check` sem erros |

Evidência persistida: `docs/qa/mais-site-20261211.json` contém URLs, hashes e verificações de produção; `docs/qa/mais-componentes-20261211.json` identifica os cliques e os hashes dos componentes efetivamente renderizados.

Os fluxos Maestro foram atualizados: `maestro/catalogo.yml` deixou de exigir o financiamento suspenso, abre os guias offline pelo percurso correto e inclui `maestro/mais.yml`. O novo fluxo cobre os três cartões, os dois registos, as quatro ferramentas e os regressos. **Estes fluxos não foram executados num simulador nesta entrega.**

### Limites da pré-visualização e dos testes

O ficheiro HTML de pré-visualização entregue separadamente usa `MorePortalPages.tsx`, `portal-menu.ts` e os componentes `Button`/`Icon` de `ui.tsx`, através de React Native Web. Apenas as APIs de fontes/imagem recebem adaptadores web; os cartões não foram redesenhados. O painel de ensaio captura destinos sem abrir sessões, enviar formulários ou contactar APIs.

Não foi possível abrir o servidor local no navegador do ambiente. A renderização e os cliques foram verificados num DOM de teste, sem avaliação visual de geometria, texto aumentado ou overflow. Não houve execução num iPhone. A autenticação, o regresso do navegador integrado e a apresentação final no dispositivo continuam por confirmar.

## Distribuição pendente

A configuração instalada não inclui `expo-updates`, `updates.url`, `runtimeVersion` ou um canal EAS Update. Por isso, esta correção de código não altera remotamente a compilação 25 já instalada.

A autorização anterior de uma única compilação até 2,50 USD foi utilizada na build 25. A entrega desta correção ao iPhone exige outra compilação e envio ao TestFlight, ainda não iniciados. A revisão pública da App Store continua posterior à validação do titular. Não foram efetuadas alterações no site, base de dados, stock real ou permissões de contas.

## Comandos reproduzíveis

```sh
cd mobile
npm run typecheck
npm test
node --experimental-strip-types qa/more-parity-production.mjs
npx --yes @expo/agent-cli@latest export --platform ios --output-dir dist-native --max-workers 2
```

O verificador de produção declara uma eventual limitação ao snapshot se ocorrer uma falha de transporte. Erros HTTP, dados em falta ou divergências terminam com erro. A verificação desta entrega utilizou produção, sem fallback.
