# EletriGO 1.1.8 — TestFlight

Preparação de 11/12/2026. A autorização abrange uma única compilação iOS até 2,50 USD e o envio para validação no TestFlight. A revisão pública da Apple fica para depois do teste do titular. A condição confirmada pelo titular é ter as mesmas funções e informação do site, mantendo o aspeto da app.

**Atualização posterior:** essa autorização foi utilizada na `1.1.8 (25)`, já enviada à Apple. O titular identificou depois uma discrepância no separador Mais. O complemento descrito abaixo está desenvolvido e testado por código, mas ainda não foi compilado nem enviado; exige uma nova autorização de compilação. Ver `mobile/docs/correcao-menu-mais-20261211.md`.

## Auditoria integral posterior — por compilar

O pedido seguinte alargou a verificação a todas as funções e informação. A referência atual é `mobile/docs/auditoria-integral-site-ios-20261211.md`, com o resumo da execução em `mobile/docs/qa/auditoria-final-20261211.json`.

Verificação final: TypeScript, 133 testes da app, 1 568 cenários de pesquisa e 50 verificações de componentes aprovados; exportação iOS/Hermes concluída com 700 módulos. Estas contagens têm sobreposição documentada e não constituem validação num iPhone.

- Pesquisa literal e filtros com a mesma interpretação do site, também nos guardados e na navegação.
- Cartões com combustível e localização publicados; comparação apenas com dados técnicos anunciados e aviso WLTP visível.
- Galeria com miniaturas, setas circulares, seleção preservada e alternativas de capa perante erro.
- Contacto direto com o anunciante e mensagem comercial igual à do site.
- Chat com contexto público da viatura, mantendo a conversa durante a atualização do catálogo.
- Comunicação de problemas no formulário oficial, aberto diretamente dentro da ficha.
- Favoritos do dispositivo e da conta separados, com lista da conta e referências indisponíveis.
- Avisos opcionais por pesquisa, incluindo novas correspondências de viaturas existentes e leitura explícita.
- Pesquisas locais sem limite de doze, com âmbito Favoritos e identidade literal; limite da conta preservado.
- Ajuda atual e cópia offline datada dos sete artigos publicados.
- Catálogo parcial apresentado com aviso, sem substituir a cache completa nem apagar seleções.

Estas alterações ainda não foram instaladas nem validadas num iPhone. Os testes de componentes/DOM e contratos não comprovam a receção real do contexto no chat, os percursos autenticados, a câmara, o teclado ou os gestos nativos. A descrição abaixo é candidata e não foi enviada para publicação.

## Complemento do separador Mais — por compilar

- Menu com os mesmos rótulos do site: Para stands, Ferramentas, Notícias e guias e A minha conta.
- Acessos EletriGO com cartões separados de administração, stand e particular, incluindo os registos correspondentes.
- Quatro ferramentas com os títulos, descrições e destinos publicados no site.
- Favoritos, pesquisas, alertas e ligação à conta agrupados na respetiva área; apoio, contactos e guias offline numa área secundária.
- 88 testes e TypeScript aprovados; 15 verificações contra produção e 15 cliques em componentes renderizados aprovados; exportação iOS/Hermes de 694 módulos concluída.

No próximo teste instalado, abrir Mais → A minha conta, confirmar os três acessos, testar apenas a própria conta e regressar à app. Repetir em Mais → Ferramentas e confirmar os quatro cartões. Verificar também favoritos, alertas, guias offline e legibilidade com texto aumentado.

## Novidades

O catálogo EletriGO acompanha a informação publicada no site, mantendo a navegação própria do iPhone e do iPad.

- Pesquisa por modelo, intervalo de preço e ano, quilómetros, combustível anunciado, localidade, tipo de anunciante, bateria e autonomia.
- Modelo, versão e informação técnica nas fichas, a partir dos dados públicos do anúncio.
- Pesquisas guardadas e passagem para o site conservam os critérios escolhidos.
- Acesso às áreas de particular, stand e administração através do portal oficial.
- Abertura das ligações EletriGO recebidas no chat, com possibilidade de regressar à conversa.
- Modelos associados à marca selecionada e atualização conjunta dos guardados e do catálogo.
- Comparação com bateria, autonomia, localização e contacto; explicações técnicas iguais às do portal.
- Validação dos intervalos de pesquisa e importação dos guardados mesmo quando existe uma pesquisa antiga incompatível.

## O que testar no iPhone

1. Abrir o catálogo e comparar algumas viaturas com o site: preço, ano, quilómetros, modelo, fotografias e informação técnica.
2. Abrir Filtros, escolher marca/modelo, tipo de anunciante e limites de preço/ano/quilómetros. Confirmar que Mostrar apresenta os resultados esperados e que Limpar remove os critérios.
3. Experimentar bateria, autonomia e dados técnicos disponíveis. Os anúncios sem esses dados não devem aparecer quando o filtro os exige.
4. Guardar a pesquisa, fechar/reabrir a app e voltar a aplicá-la. Continuar a mesma pesquisa no site e confirmar os critérios.
5. Abrir Anunciar e a área da conta. Entrar apenas com a própria conta e confirmar a gestão correspondente ao perfil. Se fizer um ensaio de edição, não publicar dados fictícios.
6. Confirmar os favoritos e pesquisas da conta depois de ligar a app ao site. As seleções locais anteriores continuam disponíveis para importação.
7. Abrir o chat, consultar uma ligação EletriGO recebida e regressar à conversa e ao catálogo.
8. Confirmar ferramentas, carregamento, SalesFriend, notícias e guias. O financiamento permanece desativado.

O catálogo guardado pode ser consultado sem rede depois de uma leitura válida. Fotografias remotas, informação atual e páginas do portal dependem de ligação. Os percursos autenticados e a interface iOS exigem esta validação na aplicação instalada; os testes de código não os substituem.

## Descrição candidata para a App Store

Texto preparado para a próxima revisão pública, ainda não enviado à Apple:

Encontra carros elétricos e híbridos no EletriGO. Consulta anúncios, guarda as tuas opções e contacta diretamente o anunciante.

PESQUISA À TUA MEDIDA

Vê primeiro os 100% elétricos e depois os híbridos. Pesquisa por marca ou modelo e combina filtros de preço, ano, quilometragem, localidade e tipo de anunciante. Quando o anúncio indica esses dados, podes também pesquisar pela capacidade da bateria e autonomia WLTP.

CONHECE CADA VIATURA

Percorre as fotografias e consulta o preço, modelo, versão, descrição e dados disponíveis. Partilha o anúncio ou abre o contacto do vendedor para confirmar os detalhes e a disponibilidade.

GUARDA E COMPARA

Guarda favoritos e pesquisas no dispositivo e compara até três viaturas. Liga a app à tua conta EletriGO para partilhares favoritos e pesquisas com o site. Os alertas de stock são verificados quando consultas ou atualizas a app; não são notificações em segundo plano.

ANUNCIA COMO PARTICULAR OU STAND

Acede ao portal oficial para criar e gerir anúncios. Podes preencher os dados manualmente ou utilizar as ferramentas disponíveis de leitura de fotografias, revendo sempre a informação antes de a submeter. As áreas de particular, stand e administração apresentam os acessos correspondentes a cada conta.

FERRAMENTAS E INFORMAÇÃO

Consulta o simulador de carregamento, a comparação de custos entre elétrico e combustão, a avaliação de usados, a ligação à SalesFriend e as notícias e guias do portal. Estas páginas precisam de internet. O chat EletriGO também está disponível na app.

Podes explorar o catálogo sem criar conta. Se não for possível atualizar, a app pode apresentar a última cópia válida guardada, identificada como informação por confirmar. Confirma sempre o preço e a disponibilidade com o anunciante.

EletriGO — O teu próximo carro começa aqui.

## Verificação técnica e distribuição da build 25 — histórico

- 87 testes aprovados, sem falhas, repetidos na revisão de 11/12/2026.
- 1 188 comparações aprovadas entre pesquisa nativa e lógica publicada no site: 630 sobre o stock real, 546 com fixtures locais e 12 validações de proteção.
- Catálogo real conferido: 27 viaturas, 550 referências fotográficas e 27 modelos preservados.
- TypeScript e exportação iOS/Hermes concluídos sem erros.
- Dependências alinhadas com os patches recomendados do mesmo SDK 58: Expo 58.1.2, React Native 0.88.2 e expo-status-bar 58.0.6. A verificação de compatibilidade passou.
- Base desta revisão: candidata 1.1.8 `5898da548a0098f33036963f79f1fd746fc3d325`, consolidada em `release/eletrigo-1.1.8`. Evidência e limites em `mobile/docs/verificacao-site-ios-20261211.md`.
- Identificadores Expo, Apple, bundle e assinatura visual preservados.
- Perfil iOS `production`, distribuição `store`, numeração remota automática, classe `medium`.
- Preço base oficial da classe iOS medium: 2 USD por compilação; limite autorizado: 2,50 USD.
- Sem compilação Android, alteração do stock ou publicação do site por esta entrega.
- Comparação de filtros usa o JavaScript público do site verificado e fixtures locais para particulares/stands, porque o catálogo real consultado só continha stock AutoValorPT.

O número da build e o estado de processamento Apple devem ser confirmados no resultado da compilação e do envio; não estão antecipados neste documento.
