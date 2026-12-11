# EletriGO — auditoria de paridade do site e da app iOS

## Objetivo e estado

Pedido do titular: verificar todas as diferenças e ter as mesmas funções e informação do site, mantendo o aspeto nativo da app. Esta auditoria complementa a correção do separador Mais e substitui a conclusão demasiado ampla que se poderia retirar apenas dos ensaios anteriores de catálogo.

**Código corrigido no ramo `release/eletrigo-1.1.8`; a verificação de um binário com estas alterações num iPhone continua pendente.** A compilação `1.1.8 (25)` corresponde ao commit anterior `b74d72407ab160cbf22020605dcd7fb3554b3957` e não contém este complemento. Não houve nova compilação, OTA, envio à Apple ou publicação no site nesta auditoria.

O resultado distingue quatro níveis: implementação, testes de código/contratos, execução de componentes em DOM e validação num dispositivo. Os três primeiros não demonstram por si só o quarto. As páginas autenticadas, formulários e chat reais também não são considerados testados apenas porque o destino abre.

## Referência atual

- Site publicado: repositório `xroger1969/eletrigo-piloto`, ramo `site/catalogo-real`, commit `e7a9fd3034a8214dd9ba8061d0b788517831d2f2`, pasta `site-web/`.
- Produção: `https://eletrigo.pt/`, deployment `dpl_ATYRiZ7AZjJd98rNvQoSE41GKdzc`.
- App: repositório `xroger1969/autovalorpt-assistente`, ramo `release/eletrigo-1.1.8`, pasta `mobile/`; base desta auditoria `4945ad7863d3a53a3731e1bc297da1f17cfbf8fd`.
- Catálogo público observado: 27 viaturas, quatro elétricas e 23 híbridas, 550 referências fotográficas. O stock real consultado só tinha anúncios próprios; stands, particulares, localidades e contactos alternativos foram abrangidos por fixtures em memória.
- Editorial: sete artigos publicados, incluindo o artigo de 11 de dezembro. A origem editorial foi consultada diretamente em produção, porque o conteúdo do CMS pode ser posterior ao commit do site.

## Diferenças encontradas e correções

| Área | Diferença observada | Implementação atual |
| --- | --- | --- |
| Mais | Página genérica sem a organização do site | Para stands, Ferramentas, Notícias e guias e A minha conta; acessos separados para administração, stand e particular; quatro ferramentas oficiais. |
| Pesquisa literal | A app reinterpretava palavras e transformava o texto antes da comparação | Mesmo texto, mesmos filtros e mesmas regras do site. A query original é preservada também nos guardados e na navegação para o portal. |
| Filtros e ordenação | Limites numéricos e alguns critérios de ordenação diferiam | Valores e precisão alinhados com o contrato canónico, incluindo preço máximo zero, teto de dez milhões e ordem estável dos dados técnicos desconhecidos. |
| Cartões | Combustível resumido e localização omitida | Combustível anunciado e localização publicada; sem inventar localidades ou características. |
| Fotografias | Falha da capa não tentava as restantes fotografias; sem miniaturas e setas circulares | Alternativas de capa em ordem publicada; miniaturas, passagem circular e seleção preservada por URI. Uma fotografia escolhida na galeria não é trocada por outra quando falha. |
| Comparação | Informação técnica local adicional e aviso WLTP escondido | Apenas dados técnicos publicados; aviso de autonomia/saúde da bateria sempre visível. Fontes e explicações seguem os campos públicos. |
| Contacto comercial | Botão principal levava à ficha e exigia outro passo; texto diferente | Mensagem do site, com título, ano, preço, disponibilidade e URL. WhatsApp do anunciante validado; telefone de terceiro como alternativa; ficha oficial quando o contacto não está confirmado. |
| Apoio geral | Mensagem geral referia viaturas AutoValorPT | Contacto identificado como equipa EletriGO; identidade visual «by AutoValorPT» preservada. |
| Chat | Não recebia o contexto público da viatura | Mesmo widget incorporado e atributos públicos do site. Chat da ficha e denúncia reutilizam o Modal existente; uma atualização de stock não desmonta uma conversa aberta. |
| Comunicação de problemas | Exigia abrir a ficha e procurar novamente o formulário | Abre o formulário oficial dentro da ficha da app, expandido depois de a página carregar. O JavaScript só revela o formulário; não preenche, envia, simula respostas ou fabrica cabeçalhos. |
| Favoritos locais | Ao ligar a conta, os corações passavam a atuar nos guardados da conta | Corações mantêm seleção local, como no site. Guardar na conta é explícito. Contagens incluem indisponíveis e a sua remoção é confirmada apenas com catálogo completo validado. |
| Favoritos da conta | Só havia contagem, sem a lista completa | Lista individual, abertura, indisponibilidade e remoção, incluindo referências fora do stock. Importação continua explícita e preserva a seleção local. |
| Guardar na conta | Pesquisa apenas descobrível depois de ligação nativa | Ação disponível para uma pesquisa válida sem ligação, preservando a query no percurso oficial de autenticação. Ficha inclui Guardar na conta. |
| Pesquisas locais | Limite de 12 e ausência de âmbito Favoritos | Limite de quantidade retirado; proteção por tamanho sem truncar registos. Âmbito Favoritos é preservado sem congelar a lista de IDs. Doze continua a ser o limite da conta. |
| Identidade das pesquisas | Variações de caixa/acentos eram colapsadas | A identidade local preserva a query literal, critérios, ordenação e âmbito, como a seleção URL do site. |
| Avisos por pesquisa | Interruptor global; só detetava IDs novos no stock | Ativação individual, incluindo viatura existente que passa a corresponder aos filtros. Primeiras cinco novidades acessíveis e restantes indicadas; leitura explícita. Pesquisas só de favoritos não apresentam avisos. |
| Migração | Era necessário preservar preferências anteriores | Estado de alertas v2, histórico conservado e migração do consentimento anterior. Chave v1 intacta; armazenamento ilegível não é sobrescrito. |
| Ajuda | Página antiga com referências e funções desatualizadas | Ajuda nativa atual, com os destinos do portal, guardados, publicação, ferramentas e contactos. |
| Leitura offline | Sete textos antigos diferentes do editorial atual | Cópia dos sete artigos atuais, corpos, datas e ligações de fontes, com data de obtenção visível. Notícias e guias continua a abrir sempre o site atual. |
| Catálogo parcial | Site podia mostrar subconjunto confirmado enquanto a app retinha a cópia completa | Tratamento explícito de catálogo parcial, exclusivamente em memória e com aviso; cache completa, seleções e estado dos avisos protegidos. |

### Exemplos que demonstram a diferença da pesquisa anterior

Com o mesmo stock de 27 viaturas, «híbrido desde 2021» produzia zero resultados no site e 17 na app; «menos de 25000 €» produzia zero e nove; «elétrico híbrido» produzia zero e 27. O teste anterior construía a URL do site através do próprio serializador da app e, assim, podia esconder essa diferença.

O novo ensaio constrói os campos do site diretamente a partir da entrada literal, sem usar o serializador nativo para definir o resultado esperado. A lógica pública é verificada por hash antes da execução isolada; o matcher do servidor é uma cópia byte a byte do commit de referência.

### Mesmas áreas de conta e gestão

Registo, autenticação, painéis de particular/stand/administração, criação e edição de anúncios, importações, leitura de fotografias por IA, moderação, diretório de anunciantes, gestão e apagamento de conta continuam a utilizar **as páginas oficiais do site**. Assim, utilizam o mesmo código e as mesmas verificações de permissões. A ligação dos guardados não confere privilégios administrativos ou de anunciante.

Não foram criadas contas de ensaio na produção, nem modificados anúncios ou dados de utilizadores. Entrar, usar câmara/ficheiros no portal e regressar à app são etapas a confirmar no binário instalado; a partilha do código web não equivale a uma validação desses percursos em iOS.

### Catálogo parcial e falhas

O subconjunto público só pode ser apresentado quando o serviço completo responde com o erro canónico de indisponibilidade parcial e o endpoint público confirma explicitamente `partial: true`. Não é usado para contornar autenticação, outros erros, timeouts ou dados divergentes. A identidade, origem, contactos, fotografias e campos de cada anúncio continuam a ser validados; uma linha inválida rejeita o conjunto.

O estado parcial não substitui a cache completa, não remove favoritos ou posições de comparação e não produz novos avisos. O próximo catálogo completo válido restabelece o funcionamento normal. Uma resposta parcial não é apresentada como uma leitura completa ou uma cópia offline.

## Evidência e reprodução

Passagem final de 11 de dezembro de 2026, concluída às 09:16 de Lisboa:

| Verificação | Resultado |
| --- | --- |
| TypeScript | Aprovado |
| Testes da app | 133 aprovados, zero falhas ou testes omitidos |
| Pesquisa literal contra site/contrato | 1 568 cenários aprovados, zero divergências |
| Componentes e scripts | 50 verificações aprovadas, zero falhas |
| Contrato público | 27 viaturas, 550 referências fotográficas, 11 destinos; administração recusa acesso anónimo |
| Editorial offline contra produção | Sete artigos, sem diferenças no conteúdo copiado |
| Exportação iOS/Hermes | Concluída, 700 módulos |
| Compilação assinada/teste instalado deste código | Pendente |

As 50 verificações de componentes incluem 21 testes de chat também presentes na suite da app; não se somam para formar um total independente. As 1 518 comparações ao matcher canónico estão incluídas nos 1 568 cenários.

O resumo final da execução está em `qa/auditoria-final-20261211.json`. Evidências específicas:

- `qa/filtros-literais-site-20261211.json`: comparação literal com produção e contrato canónico.
- `qa/auditoria-componentes-20261211.json`: componentes reais em React/RN Web/DOM, scripts do chat e revelação do formulário; inclui hashes e limitações.
- `qa/editorial-offline-20261211.json`: sete páginas editoriais, hashes dos documentos, texto e número de ligações.
- `qa/mais-site-20261211.json` e `qa/mais-componentes-20261211.json`: menu, acessos e ferramentas, verificados na correção anterior do Mais.

Os caminhos desta lista são relativos a esta pasta `docs`.

Os testes de componentes vigiam os efeitos externos: não há chamadas de envio, `fetch`/XHR ou submissão do formulário no ensaio da denúncia. O teste do chat usa a API Tawk simulada e verifica que não escreve mensagens. As referências fotográficas conferidas não significam que todas as imagens foram descarregadas e descodificadas num iPhone.

Comandos de verificação, a partir de `mobile`:

```bash
npm run typecheck
npm test
node --experimental-strip-types qa/filter-parity-production.mjs
node --experimental-strip-types qa/more-parity-production.mjs
node --experimental-strip-types qa/release-production.mjs
ELETRIGO_QA_DEPENDENCIES=/caminho/qa/node_modules node --experimental-strip-types qa/component-audit.mjs
ELETRIGO_QA_REQUIRE_FROM=/caminho/qa/package.json node qa/sync-offline-editorial.mjs
```

As ferramentas DOM são externas ao produto; não foram adicionadas dependências de produção. `qa/README-componentes.md` descreve as versões e adaptações. Os fluxos Maestro foram atualizados para a interface atual, mas não foram executados num simulador nesta auditoria.

## Validação instalada ainda necessária

1. Abrir Mais, confirmar os três percursos de conta e os quatro cartões de ferramentas, usar a própria conta e regressar à app.
2. Comparar catálogo, pesquisa, favoritos, dados da ficha, fotografias e comparação com o site; testar miniaturas, setas, zoom, texto aumentado e VoiceOver.
3. Guardar pesquisas normais e de favoritos, reiniciar a app e confirmar preservação; ligar a conta e verificar importação e ações explícitas dos guardados.
4. Abrir chat a partir de uma viatura, confirmar o contexto recebido pela equipa e a continuidade da conversa; verificar também o chat geral e o regresso após uma ligação externa.
5. Abrir comunicação de problemas, confirmar campos e navegação. Qualquer envio real deve ser um ensaio identificado e autorizado, não uma denúncia fictícia silenciosa.
6. Confirmar câmara e seleção de fotografias no processo de anúncio, sem publicar dados fictícios ou alterar stock real para validar a interface.

O financiamento continua desativado. Nenhuma despesa adicional, compilação paga, submissão Apple, publicação de produção ou envio a terceiros foi executado nesta auditoria. Para instalar estas alterações, será necessária uma nova compilação especificamente autorizada; a autorização anterior já foi utilizada na build 25.
