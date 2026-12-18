# Edição manual das viaturas sincronizadas

## Percurso do proprietário

`/stock-editar.html` apresenta o editor privado de todas as viaturas do catálogo central, incluindo as ocultas manualmente. A ligação pode abrir diretamente uma viatura com `?id=ID…` ou `?id=SAM…`. O painel `rotina.html` e a página de gestão do catálogo incluem uma ligação ao editor.

A sessão administrativa existente continua a ser necessária. O login conserva a viatura pedida. O código de acesso, os cookies e os tokens não são transportados nas ligações.

É possível alterar título, preço, quilometragem, descrição, fotografias e disponibilidade. Cada campo alterado passa a ser definido pelo proprietário e mantém-se nas sincronizações seguintes. Os restantes campos continuam a seguir a origem. A ação «Usar valor da origem» retira a correção de um campo. «Repor todos os dados da origem» remove as correções da ficha depois da confirmação apresentada no editor.

O campo «Título do anúncio» no topo aceita uma linha de texto simples até 150 caracteres. «Usar título da origem» repõe apenas esse campo. Confirma a edição com «Guardar e sincronizar tudo». A origem mantém o seu anúncio e a respetiva identidade. No feed v3, uma edição de título inclui o título original em `ownerEdits.sourceTitle` para o EletriGO verificar a identidade e as aprovações das fotografias. Ativar este suporte no portal antes de disponibilizar o campo no editor.

«Ocultar do catálogo» retira a viatura das montras e do catálogo WhatsApp, mantendo-a na lista privada enquanto continuar elegível na origem. A disponibilidade pode ser reposta na mesma ficha. Uma correção não mantém uma viatura publicada depois de esta desaparecer da origem.

## Guardar e sincronizar tudo

O botão guarda primeiro as alterações e depois pede uma execução do coordenador de stock (`integration=catalog-sync`). A interface distingue a gravação da confirmação dos três destinos: catálogo da app, site EletriGO e catálogo da Meta/WhatsApp. Não é acionado o fluxo de publicações Instagram.

Uma execução iniciada antes da gravação não confirma a nova edição. O editor acompanha-a até terminar e inicia uma execução posterior. Se a resposta ao pedido se perder, a consulta do estado só associa a edição a um trabalho novo e iniciado depois da gravação. Um resultado verde antigo não é apresentado como confirmação da alteração.

## Dados e concorrência

O estado privado das correções fica separado dos snapshots das origens. As correções estão ligadas ao identificador, à identidade da viatura e à origem validada. A prioridade da conta AutoValorPT continua a determinar o anúncio vencedor antes da aplicação das correções. Não são alteráveis marca, ano, combustível, identificador ou URL da origem neste editor.

O contrato privado usa uma revisão opaca do estado e do catálogo recebido. Todas as gravações e carregamentos de fotografias exigem essa revisão. Um conflito retorna HTTP 409 e requer nova leitura, impedindo a substituição silenciosa da edição de outro separador ou dispositivo. Pedidos POST também exigem a origem da página e uma sessão administrativa válida.

O formulário envia apenas os campos efetivamente alterados. `null` repõe um campo; omitir o campo conserva a sua correção atual. Uma descrição deliberadamente vazia é diferente de repor a descrição da origem.

## Fotografias

O editor permite escolher e ordenar as imagens atuais, retirar imagens da galeria e carregar JPEG, PNG ou WebP até 3 MiB. A primeira imagem selecionada é a capa. O servidor verifica os bytes, as dimensões e o formato, reencoda em WebP e retira os metadados. As fotografias carregadas ficam privadas até serem incluídas numa gravação da galeria.

O endereço público de uma fotografia manual é fixo e vinculado à viatura e ao hash do conteúdo. Cada leitura verifica se a viatura e a fotografia continuam publicáveis. Não são aceites endereços externos arbitrários. As fotografias originalmente ocultas pela revisão de privacidade do EletriGO conservam essa exclusão no portal.

## Compatibilidade e entrega

O feed v3 transporta descrição, fotografias manuais e a prova necessária para distinguir a ocultação reversível de uma retirada real. O site EletriGO e a PWA passam a consumi-lo.

A versão nativa 1.1.3 anteriormente distribuída valida apenas as fotografias das origens e ignora a descrição adicional. O feed v2 conserva esse contrato, atualizando preço, quilómetros e disponibilidade com a galeria compatível. A nova descrição, os uploads e o atalho nativo de gestão exigem distribuição de uma atualização nativa. A preparação dessa atualização parte do ramo que já inclui o chat Tawk corrigido, separado do código móvel antigo existente em `main`.

## Verificação

Os testes cobrem autorização, origem dos pedidos, gravação condicional, campos independentes, reposição, alteração de identidade, ocultação/reaparecimento, retirada real, validação e revogação de fotografias, compatibilidade v2/v3 e confirmação de uma execução posterior à gravação. As verificações em produção devem consultar as fichas e executar uma sincronização sem atribuir valores comerciais fictícios às viaturas reais.
