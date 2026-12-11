# EletriGO iOS 1.1.8 — verificação do site e correções

> Auditoria posterior alargada: [auditoria-integral-site-ios-20261211.md](auditoria-integral-site-ios-20261211.md). Foram encontradas outras diferenças além do Mais, incluindo pesquisa literal, guardados, contactos, chat, fotografias, ajuda e dados técnicos locais. O teste antigo de 1 188 cenários transformava a query através da app e não demonstrava igualdade para a mesma entrada literal. Este documento conserva o histórico da build 25; a auditoria nova é a referência do código por compilar.

> Complemento posterior à compilação 25: o titular identificou uma discrepância no separador Mais. A correção e a validação específica do menu estão em [correcao-menu-mais-20261211.md](correcao-menu-mais-20261211.md). O registo abaixo descreve o código efetivamente compilado na build 25; não comprova aprovação visual desse menu.

Verificação efetuada em 11/12/2026, entre as 07:26 e as 07:33 (Lisboa).

## Fontes confirmadas

- Site publicado: `xroger1969/eletrigo-piloto`, ramo `site/catalogo-real`, commit `e7a9fd3034a8214dd9ba8061d0b788517831d2f2`, pasta `site-web/`.
- Alias `eletrigo.pt`: deployment Vercel `dpl_ATYRiZ7AZjJd98rNvQoSE41GKdzc`, estado `READY`, produção. Reconfirmado antes desta entrega.
- App de partida: `xroger1969/autovalorpt-assistente`, ramo `feat/eletrigo-1.1.8-verified-20261211`, commit `5898da548a0098f33036963f79f1fd746fc3d325`, pasta `mobile/`.
- Versão: `1.1.8`. Identificadores Expo e Apple, bundle `pt.autovalor.catalogo`, perfis e numeração remota EAS preservados.

O ramo principal do repositório do site contém um piloto antigo. O ramo principal AutoValorPT também não é o destino desta entrega móvel. O código foi consolidado separadamente em `release/eletrigo-1.1.8`.

## Diferenças corrigidas

1. Os modelos disponíveis seguem a marca escolhida. Mudar deliberadamente de marca limpa o modelo anterior; recuperar uma pesquisa guardada mantém os seus critérios.
2. Atualizar o catálogo ou puxar a lista para atualizar também consulta os favoritos e pesquisas de uma conta já ligada. Aguarda ambas as origens; a falha de uma não impede a outra. Uma ligação pendente não é confirmada implicitamente.
3. Intervalos invertidos de preço ou ano são identificados antes de guardar ou enviar pesquisas à conta, incluindo limites escritos no texto. As pesquisas históricas permanecem locais; uma entrada incompatível não bloqueia a importação das restantes nem dos favoritos.
4. Cartões, ficha e comparação mostram bateria e autonomia anunciadas, sem estimar valores ausentes. A comparação inclui também localização e nome do contacto comercial.
5. Os códigos internos de origem técnica deram lugar às explicações publicadas no site, com acesso ao guia da bateria. A ficha de terceiros inclui a informação e ligação aos termos já existentes no site.
6. A versão do pacote e do ficheiro de dependências foi alinhada com a versão Expo `1.1.8`.

## Funcionalidades e forma de acesso

O catálogo, filtros, fotografias, fichas, favoritos, comparação, pesquisas, alertas e chat mantêm a interface nativa. As áreas de particular, stand e administração, criação/edição/importação de anúncios, leitura de fotografias por IA, moderação, diretório compacto de anunciantes, gestão e apagamento de conta continuam a utilizar as páginas oficiais do EletriGO. As permissões são verificadas pelo servidor, sem atribuir poderes administrativos ao token de guardados.

Notícias, guias atuais e ferramentas abrem os destinos oficiais. Os guias incluídos para consulta sem rede continuam identificados como edição offline. O financiamento permanece desativado. Nenhuma alteração foi efetuada no site, na base de dados ou em viaturas reais.

## Resultados repetidos nesta entrega

| Verificação | Resultado |
| --- | --- |
| TypeScript | Aprovado |
| Testes da app | 87 aprovados, zero falhas |
| Paridade da pesquisa com o código publicado | 1 188 cenários aprovados, zero divergências |
| Composição dos cenários | 630 sobre stock real, 546 com nove viaturas fictícias apenas em memória, 12 validações de entradas inválidas |
| Contrato de catálogo site/app | 27 viaturas: 4 elétricas e 23 híbridas |
| Fotografias e modelos | 550 referências fotográficas e 27 modelos preservados |
| Preço, ano, quilómetros, ordem e fotografias | Iguais nas respostas públicas comparadas |
| Rotas oficiais | 11 destinos acessíveis; API administrativa recusa acesso anónimo |
| Exportação iOS de produção / Hermes | Aprovada, 692 módulos |
| Revisão de alterações | `git diff --check` sem erros |

Os testes incluem regressões para marca/modelo, apresentação técnica, limites das pesquisas e atualização conjunta. Uma revisão independente verificou ainda 38 casos com a função real `canonicalSearch` do site: 32 exportações aceites com normalização igual e seis entradas corretamente omitidas; zero divergências.

Comandos reproduzíveis a partir da raiz:

```sh
cd mobile
npm ci
npm run typecheck
npm test
node --experimental-strip-types qa/release-production.mjs
node --experimental-strip-types qa/filter-parity-production.mjs
npx --yes @expo/agent-cli@latest export --platform ios --output-dir dist-native --max-workers 2
```

O ensaio de paridade usa hashes fixos do código público; se o site mudar, exige revisão antes de executar a nova lógica. Os testes não criam contas, anúncios, pedidos de contacto ou chamadas pagas de IA.

## Compilação e envio efetivamente concluídos

Depois da verificação do código, foi executada a única compilação iOS autorizada, com o perfil `production`, distribuição `store` e recurso `medium`. A autorização recuperada de 11/12/2026, às 00:01, permitia uma compilação até 2,50 USD após a verificação de paridade; a tentativa anterior não tinha criado nenhuma compilação. O orçamento técnico permitiu apenas um build e ficou com zero builds disponíveis.

| Etapa | Resultado confirmado |
| --- | --- |
| Código efetivamente compilado | Commit `b74d72407ab160cbf22020605dcd7fb3554b3957` |
| Versão e número atribuídos pelo EAS | **1.1.8 (25)** |
| Build iOS | `d0a72c29-65e5-43b6-95e6-6f8df49b2821` |
| Resultado da compilação | `FINISHED` / `Succeeded`, sem erro |
| Fim da compilação | 11/12/2026 às 07:38:39 UTC/Lisboa |
| Submissão do mesmo artefacto | `79183ddb-5ad2-4552-b64d-52938682f6ca` |
| Envio ao App Store Connect | **Succeeded**, confirmado no painel Expo; submetido às 07:39 de 11/12/2026 |
| Disponibilidade para instalação no TestFlight | Ainda não confirmada; a sessão do App Store Connect pediu autenticação |
| Revisão pública da App Store | Não foi iniciada nesta entrega; depende da validação no iPhone |

- [Compilação concluída no Expo](https://expo.dev/accounts/cvasconcelos1969s-team/projects/autovalorpt-catalogo/builds/d0a72c29-65e5-43b6-95e6-6f8df49b2821)
- [Envio concluído para a Apple](https://expo.dev/accounts/cvasconcelos1969s-team/projects/autovalorpt-catalogo/submissions/79183ddb-5ad2-4552-b64d-52938682f6ca)

Esta atualização documental é posterior à compilação. O binário corresponde ao commit `b74d72407ab160cbf22020605dcd7fb3554b3957`, sem alterações de código posteriores nesta entrega. Não foi feita uma segunda compilação nem um segundo envio.

## Limite da validação no dispositivo

A atualização de código, os testes, a exportação e a compilação iOS assinada estão concluídos, assim como o envio à Apple. O resultado de envio do Expo não confirma, por si só, o fim do processamento da Apple, a atribuição ao grupo de testes ou a instalação no iPhone.

Os percursos autenticados de particular, stand e administrador, câmara/fotografias nas páginas do portal, regresso do navegador e apresentação no iPhone/iPad devem ser confirmados na aplicação instalada. Estes testes não foram apresentados como concluídos. O catálogo público e as respetivas funções nativas foram verificados por código e pelos ensaios descritos acima.
