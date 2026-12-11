# EletriGO iOS 1.1.8 — verificação do site e correções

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

## Limite da verificação e distribuição

A atualização de código e os testes acima estão concluídos. A exportação JavaScript/Hermes não é uma compilação iOS assinada nem comprova instalação no TestFlight. Os percursos autenticados, câmara/fotografias nas páginas do portal, regresso do navegador e apresentação no iPhone/iPad devem ser confirmados na aplicação instalada.

A última compilação consultada antes desta entrega é a `1.1.7 (24)`, EAS `94367db3-a23a-4ef0-a2e4-3b5a288a832e`. A build da `1.1.8` e a submissão devem ser identificadas pelo ID efetivamente devolvido pelo Expo; este documento não antecipa número, aceitação pela Apple ou publicação pública.
