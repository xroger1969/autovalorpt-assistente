# Regra permanente: 100% elétricos primeiro

Pedido do proprietário, reafirmado em 4 de dezembro de 2026: todas as listas de stock e saídas de sincronização devem colocar **100% elétricos primeiro e híbridos depois**, independentemente da conta ou site de origem. A regra aplica-se em cada atualização automática, manual e após uma seleção de viaturas. Não é uma configuração temporária nem depende da ordem de chegada dos anúncios.

## Critérios

- Classificar pelo combustível explícito. Um híbrido plug-in, um HEV ou um veículo que combine eletricidade e gasolina/gasóleo continua no grupo híbrido.
- Não inferir que um carro é elétrico por vir do Standvirtual, pela marca ou pelo título.
- Manter a ordenação escolhida (preço, ano, quilómetros ou título) **dentro de cada grupo**. Nenhuma dessas opções coloca híbridos antes de elétricos.
- Preservar a seleção aprovada, a deduplicação, os identificadores, os preços, as fotografias e os filtros. A prioridade não autoriza incluir novos anúncios sem a decisão existente.
- Listas de importação que também mostrem outros combustíveis colocam essas viaturas depois dos híbridos, sem alterar a elegibilidade de cada destino.

## Prioridade entre anúncios da mesma viatura

Em 4 de dezembro de 2026, o proprietário confirmou que as diferenças de preço entre a sua conta Standvirtual e a da Samucar são intencionais e determinou a prioridade da sua conta (`autovalorpt`, inventário `abigailbrito`). A política de origem escolhe um único anúncio completo para cada viatura identificada com segurança; só depois se aplica a ordenação por combustível. Não confundir esta escolha de origem com ordenar todos os anúncios da AutoValorPT antes dos elétricos de outras contas.

A relação confirmada entre os anúncios Peugeot `ID8Q1n7N` e `ID8Q1qR4` autoriza a reposição do primeiro, anteriormente excluído. As outras seleções e ocultações de fotografias mantêm-se. Esta decisão é específica e não altera a exigência de confirmação para anúncios novos sem relação com uma viatura já selecionada. Consultar `docs/catalog-sync.md` para o comportamento das futuras sincronizações.

## Aplicação

`app/catalogue-core.js` centraliza `fuelCategory`, `fuelPriority` e `sortElectricFirst`. O catálogo público da app e o XML Meta usam `catalogueVehicles`/`filterVehicles`, que aplicam a prioridade antes do critério secundário. A app iOS já aplica a mesma regra em `mobile/src/catalogue.ts`. As listas para escolher anúncios e criar vídeos também apresentam os elétricos primeiro; a conta de origem é informativa.

No portal `eletrigo.pt` (repositório `xroger1969/eletrigo-piloto`, ramo `site/catalogo-real`), a API reúne o stock sincronizado e os anúncios independentes com a mesma prioridade. O controlador `site-web/public/catalogo.js` conserva-a em todos os modos de ordenação e após cada atualização.

O CSV interno e os snapshots históricos continuam na representação canónica necessária à verificação dos seus hashes. Não são a ordenação visual do catálogo. Nunca reescrever bytes de um URL imutável para alterar a apresentação; os destinos atuais recebem a projeção ordenada. A sequência cronológica de publicações e os históricos de Instagram/Stories não são listas de stock e mantêm a sua lógica editorial.

## Verificação e limite do WhatsApp

O diagnóstico privado de site/app verifica a ordem real das respostas públicas através de `electricFirst`, além dos IDs e dados das viaturas. Não deve ordenar a resposta antes de a verificar nem converter campos ausentes em confirmação.

O feed XML manual e periódico enviado à Meta mantém os elétricos primeiro. **Isso não confirma a ordem da lista principal do WhatsApp.** Não há nesta integração uma operação pública comprovada que imponha essa apresentação. O menu do catálogo associado mostrado pelo proprietário não apresenta «Reordenar». Por pedido explícito do proprietário em 4 de dezembro de 2026, foi retirado o aviso fixo de ordem por confirmar do painel principal e da página do catálogo. Esta alteração de apresentação preserva a regra de ordenação e os diagnósticos reais dos dados e imagens na Meta; não representa uma confirmação da ordem dentro do WhatsApp.

Não prefixar títulos/IDs, apagar e recriar produtos, nem usar `ordering_index` ou conjuntos de produtos como garantia não documentada de ordenação da lista principal. Uma eventual solução futura deve demonstrar o efeito no catálogo real e manter a regra após novas sincronizações antes de declarar esse destino concluído.
