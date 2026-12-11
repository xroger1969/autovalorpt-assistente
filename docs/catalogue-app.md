# App do catálogo AutoValorPT

## Utilização

A app pública fica em `/app/index.html`, no endereço AutoValorPT existente. É uma aplicação web instalável (PWA), com pesquisa, filtros, favoritos guardados neste dispositivo e contacto por WhatsApp. A instalação coloca um ícone no ecrã principal e abre o catálogo numa janela própria. Esta entrega não é uma publicação na App Store nem no Google Play.

No iPhone, abrir a app no Safari, tocar em **Partilhar** e escolher **Adicionar ao ecrã principal**. Se o sistema apresentar a opção **Abrir como aplicação web**, mantê-la ativa. No Android, abrir no Chrome e usar **Instalar aplicação** ou **Adicionar ao ecrã principal**, no menu do navegador. O botão de instalação da app apresenta a opção disponível no dispositivo.

O painel continua acessível em `/stock-rapido.html`, através da rewrite para `/rotina.html`. Não criar um ficheiro físico com o nome `stock-rapido.html`, pois voltaria a sobrepor-se a essa configuração. O acesso à app pública não dá acesso ao painel privado.

## Atualização do catálogo

O modo público `GET /api/stock?integration=catalogue-app` lê a última cópia válida das contas Standvirtual Samucar e AutoValorPT, também usada pelo WhatsApp/Meta. A PWA atualizada pede `&version=3`: inclui os híbridos disponíveis no site da Samucar, a descrição opcional e as fotografias escolhidas pelo proprietário. O XML do catálogo do WhatsApp reúne a mesma seleção pela mesma ordem. A aplicação abre as fotografias originais diretamente nos respetivos sites e as fotografias adicionadas no editor através do endpoint público controlado pelo servidor AutoValorPT.

A rotina das 08h00 e o botão **Atualizar tudo** consultam a lista pública da Samucar. A integração guarda os dados e os endereços das fotografias. Se a leitura falhar, conserva a última lista válida. Uma atualização administrativa isolada pode usar `POST /api/stock?integration=morning-flow&action=refresh-samucar`.

O estado de stock **v3** guarda a galeria completa de cada viatura disponível, até **100 fotografias**, com a capa primeiro e a ordem do anúncio preservada. A sincronização lê o anúncio exato identificado na montra e valida o ID, vendedor, título, preço e fotografias iniciais antes de aceitar a galeria. Uma galeria inválida ou indisponível conserva o último stock completo; não substitui silenciosamente as fotografias por uma capa isolada. Mantêm-se os originais, sem retoques, substituição de fundos ou imagens geradas.

A API conserva `image` como capa e acrescenta `images`, uma lista ordenada de URLs originais. A app web e o projeto nativo em `mobile/` consomem esta lista. A ficha permite deslizar entre fotografias, consultar o contador e ampliar a fotografia selecionada; o cartão da lista continua a usar uma capa. O anúncio original permanece acessível como informação complementar. Os dados antigos com apenas `image` continuam legíveis como galeria de uma fotografia até à sincronização completa.

As galerias completas são validadas e identificadas por `galleryRevision`, separadamente do CSV usado pelos canais. A revisão pública combina o hash do feed com o da galeria, pelo que uma alteração apenas nas fotografias também atualiza a app. Os limites aplicados à exportação para Meta ou Instagram não reduzem a lista completa disponível na app.

A consulta pública não inicia uma sincronização, não publica em redes sociais e não altera o stock. A sincronização continua a pertencer à rotina existente e ao botão **Atualizar tudo** no painel. `updatedAt` identifica a sincronização real da fonte; não é a hora em que o visitante abriu a app. Uma falha de leitura devolve um erro, em vez de substituir o catálogo por uma lista vazia.

A app consulta a fonte ao abrir, ao regressar ao primeiro plano, de 60 em 60 segundos enquanto está visível e através da atualização manual. Se a ligação falhar, a última cópia local pode continuar visível, claramente identificada como informação guardada. Essa cópia não constitui confirmação atual de disponibilidade ou preço. A recuperação da ligação volta a consultar o stock.

Os filtros são **Todos**, **Elétricos** e **Híbridos**. Em **Todos**, os elétricos aparecem primeiro. Cada capa preenche uma moldura horizontal de proporção 3:2, e a ficha permite ver a fotografia completa. Os favoritos são guardados apenas no navegador/dispositivo; não criam uma conta de cliente nem sincronizam entre dispositivos. O contacto atual da AutoValorPT nesta app é `+351 965 637 736`. Abrir uma ligação WhatsApp prepara a mensagem; o visitante confirma o envio no WhatsApp.

## Edição pelo proprietário

**Mais → Gerir o meu stock** abre `/stock-editar.html`. Este editor exige a sessão administrativa existente e permite gerir preço, quilómetros, descrição, fotografias e disponibilidade. A ligação não contém códigos de acesso ou tokens. Uma sessão válida não é criada por abrir a ligação. O botão **Guardar e sincronizar com a app** do editor publica os dados no catálogo; a app consulta essa informação na atualização seguinte.

A PWA consulta `GET /api/admin-session` com os cookies da mesma origem e sem cache. Só uma resposta atual com `ok: true` e `authenticated: true` mostra **Editar viatura** na ficha, com o ID exato. Ao perder a ligação, ocultar a página ou receber um erro, o atalho é ocultado. A consulta é repetida ao regressar à página e de minuto a minuto; uma resposta antiga não pode voltar a ativar o atalho. O editor e a API mantêm a autorização efetiva no servidor. Nenhuma sessão administrativa é guardada no snapshot público.

O cliente v3 aceita descrição em texto simples até 4000 caracteres, conservando os parágrafos. As fotografias do editor têm a forma canónica `https://autovalorpt-assistente.vercel.app/api/stock?integration=stock-edit-image&id=<ID>&photo=<sha256>`, com o ID da própria viatura e um digest hexadecimal minúsculo de 64 caracteres. Outros parâmetros, credenciais, origens, fragmentos ou IDs são rejeitados. A descrição usa `textContent`, sem interpretação de HTML. Os campos privados de auditoria são excluídos da cópia local.

As apps nativas já instaladas que pedem `version=2` recebem preço, quilómetros e disponibilidade atualizados, conservando as fotografias originais compatíveis. O código nativo 1.1.3 instalado não conhece a descrição nem permite URLs das novas fotografias manuais. O suporte v3 e o atalho **Gerir o meu stock** estão preparados numa atualização nativa separada, baseada no commit `a651a312a75fb6bcbd5d9a914348306b6326e87c` de `feat/eletrigo-chat-tawk-20261203`. A publicação web não modifica o binário do iPhone; esta preparação não representa uma build, submissão ou publicação na App Store.

## Estado no painel

Os resultados em `/rotina.html` (também acessíveis por `/stock-rapido.html`) incluem **Site EletriGO** e **App iPhone · App Store**. A consulta administrativa `GET /api/stock?integration=channel-sync&action=status` compara os dados públicos servidos em `https://eletrigo.pt/api/catalogo` com o endpoint v2 da app. Abertura do painel e **Verificar tudo** atualizam os indicadores; a consulta não importa viaturas nem publica conteúdo.

O campo `electricFirst` de cada destino verifica a sequência efetivamente recebida, sem a reordenar antes da análise. `true` confirma elétricos antes dos híbridos nessa resposta; `false` identifica uma inversão; `null` significa que não há leitura completa válida. No site, esta verificação inclui também os anúncios independentes; uma categoria de combustível desconhecida impede confirmar a ordem global, sem invalidar a comparação dos dados AutoValorPT. A interface mostra a ordem separadamente da correspondência do stock e nunca a infere apenas pelas contagens. O estado da app refere-se aos dados disponíveis no servidor, não ao ecrã de cada dispositivo. A ordem do XML não comprova a disposição dos artigos no WhatsApp. O aviso fixo dessa limitação foi retirado por pedido do proprietário; a confirmação dos dados na Meta continua independente da apresentação no WhatsApp.

A correspondência do site exige os mesmos identificadores, preços, títulos, marcas, anos, quilómetros e combustíveis. A comparação exclui os anúncios independentes de outros stands e particulares. Respostas parciais, inválidas ou indisponíveis permanecem por confirmar. A data dos dados do site é separada da hora da comparação. As fotografias locais do portal podem incluir exclusões editoriais autorizadas e não são conferidas por este indicador.

O estado da app confirma a disponibilidade do catálogo e mostra total, elétricos, híbridos e a atualização da fonte. Uma fonte com mais de 36 horas fica assinalada como antiga. Não existe confirmação remota da atualização de cada iPhone. Esta alteração pertence ao painel web e não requer uma nova compilação ou submissão na App Store.

## PWA e cache

O manifest é `/app/manifest.webmanifest`, com `id` e `start_url` em `/app/index.html`, `scope` em `/app/`, idioma `pt-PT` e modo `standalone`. Os ícones PNG de 192 e 512 pixels usam a identidade azul-marinho e dourado; existe também um ícone Apple de 180 pixels. O SVG de origem está em `app/icons/brand-icon.svg`.

Registar `/app/sw.js` com `{ scope: '/app/', updateViaCache: 'none' }`. O service worker fica estritamente limitado à app e não substitui o `OneSignalSDKWorker.js` existente na raiz. A lista de cache contém apenas o HTML, CSS, módulos JavaScript, manifest e ícones desta app. Nunca armazena o endpoint `/api/stock`, imagens externas de viaturas, credenciais, páginas administrativas ou respostas de autenticação.

A instalação só conclui quando os ficheiros da versão atual estão disponíveis. As navegações procuram primeiro a página online e recuperam a página guardada quando falta ligação, preservando ligações `?viatura=...`. A app consulta a API diretamente.

O worker não força a substituição de uma versão em utilização. Uma atualização preparada entra em vigor quando a versão anterior deixa de ter janelas abertas. Na ativação são eliminadas apenas caches com o prefixo `autovalor-catalogue-v1-`; caches de outros componentes permanecem intactas. O HTML de uma versão futura nunca substitui o HTML offline da versão atual, e as URLs com versões diferentes de CSS/JS passam diretamente para a rede.

Ao publicar alterações ao shell, incrementar em conjunto `BUILD` em `sw.js`, a meta `autovalor-app-build`, as referências CSS/JS no HTML e os imports de `catalogue-core.js` e `management-access.js`. O shell desta alteração usa `20261204-1`. O catálogo v3 usa uma nova chave de dados com leitura das cópias v2 e v1; os favoritos mantêm a chave existente. As respostas administrativas e as fotografias do editor nunca entram na cache do service worker.

## Identidade e duplicados (EletriGO fase 6)

A política de inventários continua a preferir a conta AutoValorPT em grupos com prova privada de VIN/matrícula ou confirmação do titular. Os pares históricos BMW X5/Porsche mantêm a decisão explícita das galerias aprovadas. A camada final do catálogo deixa de suprimir referências distintas só por coincidirem modelo, ano e quilometragem. A revisão do catálogo inclui a versão da política, para invalidar cópias anteriores. Nenhuma operação altera anúncios nas origens. Mudança preparada em ramo separado; não publicar sem a revisão do titular, uma vez que pode repor referências antes ocultadas pela regra antiga.
