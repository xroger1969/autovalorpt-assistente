# AutoValorPT: verificação e importação do catálogo Meta

A app e o catálogo do WhatsApp usam as duas contas Standvirtual como fontes principais. Se ambas anunciarem a mesma viatura confirmada, prevalece o anúncio de Carlos Vasconcelos (AutoValorPT). O site da Samucar complementa o stock com híbridos disponíveis e elétricos revistos individualmente. Quando uma ficha própria e um anúncio ativo do Standvirtual correspondem à mesma viatura confirmada, o preço e a quilometragem vêm do Standvirtual, preservando a ficha e as fotografias já aprovadas. A app e o XML apresentam primeiro os 100% elétricos e depois os híbridos, por preço crescente dentro de cada grupo, em todas as atualizações manuais e automáticas. A ordem visível dentro do WhatsApp é independente e permanece por confirmar: uma importação aceite ou os dados conferidos na Meta não a comprovam. A [regra permanente de ordenação](stock-ordering.md) aplica-se a todas as origens. A Google Sheets mantém-se como espelho diário e como semente única do histórico. O catálogo e o feed existentes são preservados. Cada importação manual usa a representação XML do URL imutável correspondente ao hash auditado; a importação periódica da Meta é migrada para a representação XML do último snapshot confirmado, preservando o seu intervalo.

## Contas Standvirtual incluídas

| Origem | Montra pública |
| --- | --- |
| Samucar Premium | https://spremium.standvirtual.com/inventory |
| AutoValorPT | https://abigailbrito.standvirtual.com/inventory |

A lista de origens é fixa no servidor. O pedido do Tino acrescenta a sua conta AutoValorPT à origem Samucar existente. Os dois inventários são lidos e validados antes de atualizar o catálogo; uma falha, leitura parcial ou queda suspeita numa das contas conserva o último snapshot completo. A migração preserva os identificadores e históricos existentes.

Um anúncio com o mesmo ID e dados coincidentes nas duas contas aparece uma única vez. Dados incompatíveis para o mesmo ID bloqueiam a atualização. Dois anúncios com IDs diferentes não são fundidos apenas por terem a mesma marca, modelo ou ano; identificar o mesmo automóvel nesse caso exige matrícula, VIN ou associação explícita.

A sincronização de stock consulta também o anúncio exato de cada viatura das duas montras para recolher a galeria completa, até 100 fotografias originais. Valida o ID e URL do anúncio, vendedor, título, preço, estado ativo e correspondência com as fotografias da montra. O estado v3 conserva a capa, a ordem das fotografias e uma revisão própria da galeria. Uma falha nesta recolha bloqueia a atualização e conserva o último snapshot completo, sem misturar imagens de anúncios semelhantes.

As galerias de vídeo continuam limitadas a estas duas origens e à viatura exata. A sua seleção para renderização é independente da galeria completa do stock. Não se retocam fotografias, não se substituem fundos e não se recuperam as antigas capas processadas para o catálogo ou para a app.

## Fotografias e formato de importação

O catálogo Meta recebe a fotografia principal e, conservadoramente, até **20 fotografias adicionais**, por ordem. A galeria completa, até 100 fotografias, permanece disponível para a app web e nativa; os limites de cada canal são aplicados apenas ao exportar.

Para o WhatsApp, cada fotografia é orientada e recortada ao centro em JPEG de **1080 × 1080**, preenchendo o quadro de margem a margem. As ligações da capa e das fotografias adicionais identificam a viatura e a fotografia original escolhida. A app e o site usam as proporções de origem. A comparação com a Meta exige as novas ligações também para as viaturas já existentes.

O CSV interno conserva os nove campos existentes e acrescenta a coluna opcional `additional_image_link`. Para a Meta, o servidor produz RSS XML com um elemento `additional_image_link` por fotografia adicional, evitando juntar os longos URLs originais num único campo CSV. O novo snapshot de importação identifica pelo hash os próprios bytes do XML e inclui a categoria de cada viatura em `g:product_type`. Os URLs das importações anteriores continuam acessíveis no formato correspondente.

| Utilização | Endereço |
| --- | --- |
| Importação Meta de um snapshot confirmado | `/api/stock?integration=stock-feed&snapshot=HASH&format=xml&version=2` |
| Agendamento periódico da Meta | `/api/stock?integration=stock-feed&snapshot=latest&format=xml` |
| Leitura CSV compatível com integrações anteriores | `/api/stock?integration=stock-feed&snapshot=HASH` |

Os antigos agendamentos Google e `snapshot=latest` em CSV são reconhecidos e migrados para XML sem alterar hora, intervalo, dia ou fuso horário. A leitura posterior do agendamento tem de confirmar a alteração. Uploads já iniciados continuam a ser reconciliados pelo respetivo URL original; a migração não repete uma importação de resultado incerto. As consultas públicas do feed nunca sincronizam stock nem escrevem estado.

## Destinos preservados

- Negócio: `759014320107772`.
- Catálogo: `1817371622874450`.
- Feed: `1117326544352704`.
- Google Sheets: `1RENDbmN9Inyd2fr0FQJJmbe1jMpJl4Psevlawc92uVs`.
- `Catalogo`, gid `1511112026`: espelho só de viaturas disponíveis.
- `Stock`, gid `2105479537`: espelho histórico e semente única do novo inventário.

A integração não escreve na folha Google. Os publicadores usam o novo inventário através de um fornecedor interno, mantendo exatamente a identidade do URL antigo e os históricos de publicações.

## Execução sem sessão de navegador

A rotina [catalog-sync](catalog-sync.md) acompanha automaticamente o site e o catálogo através do agendamento existente, com prioridade para esses dois destinos. A leitura completa das origens ocorre entre as **08h00 e as 20h00 Europe/Lisbon**; o acompanhamento das importações e avaliações por confirmar continua durante a noite. O agendamento chama:

```text
/api/stock?integration=catalog-sync&action=scheduled
```

O cron usa o `CRON_SECRET` já configurado. A consulta privada está disponível em `/catalogo.html` com a sessão administrativa existente. A página não abre autenticação Meta, não pede tokens e não cria outra sessão. A automação não depende de a página estar aberta e não inicia o fluxo de publicações sociais.

As ações `status`, `check` e `run` exigem autenticação administrativa ou a credencial de cron. `check` guarda o diagnóstico e `run` pode pedir importação. Para acesso por navegador, estas duas ações exigem POST da mesma origem. A credencial do trabalhador de Stories não autoriza operações do catálogo.

## Configuração de servidor

| Variável | Função |
| --- | --- |
| `META_CATALOG_ACCESS_TOKEN` | Autorização própria de servidor para o catálogo, guardada como segredo de produção. |
| `META_CATALOG_SYNC_ENABLED` | `true` permite pedir importação quando todas as verificações passam. Ausente/desativada mantém apenas a verificação. |
| `META_CATALOG_AUTHORIZATION_PROBE_ENABLED` | `true` permite consultar exclusivamente `me/permissions` da credencial Facebook já existente quando falta a credencial própria. |
| `META_CATALOG_USE_EXISTING_FACEBOOK_TOKEN` | Opt-in separado: só permite usar a credencial existente se `catalog_management` estiver efetivamente concedido e os destinos forem validados. Não concede nem amplia permissões. |
| `META_CATALOG_GRAPH_VERSION` | Versão da Graph API; predefinição `v27.0`. |

Os três IDs de destino estão fixados à associação aprovada pelo proprietário durante a configuração. Qualquer valor diferente em `META_CATALOG_ID`, `META_CATALOG_FEED_ID` ou `META_CATALOG_BUSINESS_ID` bloqueia a operação antes de consultar a origem ou a Graph API. Mudar de negócio, catálogo ou feed exige rever essa associação no código; não basta alterar uma variável.

A credencial usa apenas `catalog_management`. A consulta do catálogo pede `id,name`, sem expandir objetos Business nem exigir `business_management`. O negócio fixado é o contexto de propriedade aprovado na configuração, **não uma nova comprovação de propriedade pela API em cada execução**. A rotina confirma ao vivo o identificador do catálogo, a pertença do feed e a origem dos produtos. Se a resposta incluir inesperadamente `business` ou `owner_business`, um valor incompatível bloqueia a operação.

**Uma flag não concede acesso ao catálogo.** Sem uma credencial com acesso efetivo ao ativo, o resultado é `authorization_required` ou um erro sanitizado do fornecedor. A consulta de permissões isolada nunca consulta produtos nem envia importações. A credencial Instagram Login não é usada nesta integração.

Configure qualquer autorização nova diretamente no fornecedor e no armazenamento de segredos, com acesso mínimo ao catálogo pretendido. Não coloque valores secretos em código, ficheiros de documentação, mensagens, URLs ou logs.

## Proteções de dados e importação

Antes de importar, a auditoria exige:

- Cada inventário atual completo, com total anunciado, total JSON, quantidade e IDs distintos coincidentes. A união das duas contas é validada antes de qualquer alteração.
- Correspondência dos IDs, preços, títulos, ano, quilometragem, combustível, marca, ligações, fotografia principal e galeria original.
- Correspondência exata do snapshot persistido com o inventário atual; CSV imutável com hash dos bytes e galerias completas verificadas por `galleryRevision`.
- Uma resposta parcial, duplicada ou de outra conta conserva o último catálogo completo. Se uma conta Standvirtual perder mais de metade do stock, a sincronização exige duas leituras completas das contas identificadas, com os mesmos anúncios e pelo menos dez minutos de intervalo. Assim, a venda da última viatura de uma conta permite continuar a atualizar a outra. Se ambas se esvaziarem, a sincronização também verifica se há stock aprovado e disponível no site da Samucar antes de alterar o catálogo.
- Correspondência exata com a associação negócio/catálogo/feed aprovada pelo proprietário e fixada no código; confirmação ao vivo do catálogo e da pertença do feed.
- Paginação completa e limitada dos produtos. As ligações de paginação do fornecedor não são seguidas; só os cursores são reaplicados ao domínio Graph fixo.
- Nova validação da origem imediatamente antes de qualquer pedido de importação.

O estado fica em Blob privado, separado dos históricos Instagram:

```text
meta-catalog/v1/production/state.json
```

As escritas usam ETag para impedir sobreposição de operações. A intenção de importação é guardada **antes** do POST. Um timeout ou resultado desconhecido impede outro envio até existir uma reconciliação segura. Uma importação aceite não é anunciada como concluída.

## Supervisão

`meta_catalog_result` e `meta_catalog_failed` registam apenas estado, razão sanitizada e contagens. O registo privado preserva o resultado mesmo depois da retenção de logs da Vercel. Não existem notificações externas novas nem pedidos automáticos de login.

`catalog_matches` confirma os identificadores, a pertença ao feed, os preços, a disponibilidade, o texto, a fotografia principal, a galeria exportada, a publicação (`visibility=published`) e a aprovação específica do WhatsApp devolvida pela Meta. A aprovação exige uma única entrada `{key: "WHATSAPP", value: "APPROVED"}` em `capability_to_review_status`. Uma entrada `REJECTED` é apresentada como rejeição; campos ausentes, vazios, ambíguos, malformados ou estados `NO_REVIEW`, `PENDING` e `OUTDATED` continuam por confirmar. `reviewDetails` conserva o diagnóstico específico, com ID, título, estado e razão sanitizados: só `PENDING` é descrito como avaliação pendente; `NO_REVIEW` significa apenas que não foi comunicada uma avaliação. A aprovação de outro canal não substitui a do WhatsApp. O antigo `review_status`, que pode ser vazio, não é usado como prova.

O coordenador acompanha estes resultados automaticamente a cada 15 minutos, também de noite. As verificações intermédias e noturnas usam a snapshot guardada, sem reler anúncios ou galerias; o resultado identifica `comparisonBasis=saved_snapshot` e conserva `sourceCheckedAt`. A atualização das origens continua de hora a hora entre as 08h00 e as 20h00 de Lisboa. Nenhuma verificação de estado ou de aprovação provoca uma reimportação por si só. O diagnóstico privado distingue acompanhamento ativo de uma ação necessária, sem notificações externas ou pedidos de revisão automáticos.

A comparação remota consulta `image_url`, `additional_image_urls` e `image_fetch_status`. Exige a capa e todas as fotografias adicionais esperadas, na ordem correta, e o estado `FETCHED`; reconhece redimensionamentos OLX do mesmo original. `imageRevision` e `additionalImageRevision` vinculam essas expectativas à origem, novamente conferida antes da importação. Uma diferença apenas na galeria desencadeia a correção mesmo quando IDs, preços e capa coincidem.

Um campo `additional_image_urls` omitido numa consulta explícita é tratado como zero imagens. Se forem esperadas fotografias adicionais, o catálogo continua por confirmar e pode receber uma importação corretiva. A confirmação posterior exige a lista exata; o hash da importação concluída impede ciclos de reimportação do mesmo resultado incompleto. Valores malformados ou URLs inválidos exigem revisão. Título e descrição são auditados na origem e comparados com os textos devolvidos pela Meta. **A integração não declara visibilidade WhatsApp comprovada apenas por a contagem, aprovação de canal ou importação coincidir.**

## Validação

```sh
npm ci
npm test
```

Os testes cobrem integridade da origem, galerias completas e fotografias adicionais, XML e compatibilidade CSV, preservação dos agendamentos, permissões, associação ao destino, paginação, concorrência, importações desconhecidas, proteção dos segredos e autenticação do endpoint. A auditoria pública real de 14/11/2026 confirmou nove viaturas antes de qualquer importação; a quantidade atual é sempre obtida da fonte validada.

Referências primárias: [Feed API e reconciliação](https://github.com/facebookincubator/catalogue-of-api-solutions/blob/main/solutions/catalogue/catalogue-batch-feed-optimiser.md), [ProductFeedUpload no SDK Meta](https://github.com/facebook/facebook-python-business-sdk/blob/main/facebook_business/adobjects/productfeedupload.py), [ProductItem e estados por capacidade no SDK Meta](https://github.com/facebook/facebook-python-business-sdk/blob/main/facebook_business/adobjects/productitem.py) e [System Users](https://developers.facebook.com/docs/business-management-apis/system-users/).


