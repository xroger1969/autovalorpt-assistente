# Sincronização automática e imediata do stock

## Prioridade automática — 11/12/2026

A prioridade automática é o site EletriGO e o catálogo Meta / WhatsApp. O cron existente chama `GET /api/stock?integration=catalog-sync&action=scheduled` com o `CRON_SECRET` existente, de 15 em 15 minutos, durante as 24 horas. A atualização das origens mantém a janela das 08h00 às 20h00 Europe/Lisbon: uma sincronização completa bem-sucedida volta a procurar alterações nas origens de hora a hora. Nos intervalos, um resultado confirmado não gera nova importação; um destino pendente é acompanhado automaticamente, sem depender de um navegador aberto.

Fora dessa janela, o coordenador só acompanha o catálogo Meta quando há um resultado pendente e uma snapshot de origem/app já validada. A verificação usa `auditCached`, lê a última snapshot guardada, aplica as edições do proprietário e compara textos, fotografias e estados na Meta. Não consulta Standvirtual/Samucar, não descarrega ou processa fotografias, não sincroniza o site e não pede uma importação. Conserva a data da última leitura real da origem (`sourceCheckedAt`) separada da nova consulta à Meta (`checkedAt`). A aprovação comunicada pela Meta limpa o aviso numa verificação posterior. Uma diferença concreta nos dados pode ser corrigida pelo percurso normal, com uma nova auditoria da origem antes de importar.

Os estados `PENDING`, `NO_REVIEW`, `OUTDATED`, `REJECTED` e informação ausente são distinguidos por viatura. Uma aprovação de outro canal não substitui `WHATSAPP=APPROVED`. A indicação de acompanhamento automático e a próxima janela prevista são fornecidas pelo servidor apenas em produção com cron configurado. Uma rejeição ou falta de autorização é apresentada como ação necessária; esta rotina não apresenta recursos nem aceita decisões em nome da Meta. Não envia notificações externas novas.

A recuperação reutiliza apenas a revisão da app anteriormente confirmada. Uma alteração concorrente invalida a confirmação anterior; uma falha de origem ou execução interrompida pode ser repetida no tick seguinte. Os registos ETag/CAS e a proteção de 330 segundos impedem duas execuções simultâneas. A Meta é consultada para confirmar importações pendentes, preservando o seu registo contra duplicações. O modo automático preserva as escolhas e exclusões locais e nunca executa `fullImport`.

Este agendamento substitui o arranque automático do fluxo antigo que incluía publicações. Os controlos manuais e o histórico continuam disponíveis. O cron próprio do portal EletriGO continua independente. Fotografias novas sujeitas à revisão existente permanecem identificadas como tal; a rotina não transforma uma revisão pendente em aprovação. A ordem elétrica é verificada separadamente das galerias.

## Pedido manual

O botão **Sincronizar agora** procura alterações nas duas contas Standvirtual e no site Samucar a cada novo pedido. Atualiza o catálogo da app, solicita a importação do site EletriGO no mesmo trabalho e sincroniza o catálogo Meta / WhatsApp. Não depende da rotina das 08h00 nem do cron horário do portal. Pedidos terminados podem ser repetidos no mesmo dia.

## Prioridade da conta AutoValorPT

Por instrução do proprietário em 4 de dezembro de 2026, quando a mesma viatura está anunciada nas duas contas Standvirtual, prevalece o anúncio de `abigailbrito.standvirtual.com` (origem `autovalorpt`) sobre o de `spremium.standvirtual.com` (origem `samucar`). A diferença de preços pode ser intencional: a regra escolhe a conta, nunca o preço mais baixo. O ID, preço, quilometragem e galeria pertencem integralmente ao anúncio escolhido.

A identidade comum exige VIN/matrícula coerentes ou uma relação confirmada pelo proprietário. Marca, modelo, ano e preços semelhantes não autorizam uma fusão. O par Peugeot e-2008 `ID8Q1n7N` (AutoValorPT) / `ID8Q1qR4` (Samucar) foi confirmado expressamente neste pedido. A primeira aplicação da política repõe apenas o anúncio próprio anteriormente excluído; as restantes escolhas são preservadas. O marcador da política e os grupos confirmados ficam no estado privado, na mesma gravação condicional do catálogo.

A regra é aplicada às sincronizações manuais e automáticas e ao stock que alimenta as futuras publicações. Os anúncios históricos e os snapshots imutáveis são preservados. Se o anúncio próprio sair da origem, uma contraparte confirmada ainda ativa pode ser usada; quando ambos saem, a viatura fica indisponível. A ordenação de 100% elétricos antes dos híbridos continua a aplicar-se ao resultado.

## Site da Samucar como fonte secundária

O EletriGO e o XML do catálogo WhatsApp usam a mesma seleção. Para uma viatura identificada nas três fontes, a ordem é Standvirtual de Carlos Vasconcelos (AutoValorPT), Standvirtual da Samucar Premium e site próprio da Samucar. Uma diferença de preço entre anúncios não altera esta ordem. Uma ficha já aprovada pode manter o ID e a galeria do site próprio e receber o preço e a quilometragem do anúncio Standvirtual ativo. As medições de bateria e autonomia conservam a respetiva fonte. Uma edição manual expressa continua a aplicar-se.

Os elétricos exclusivos do site próprio passam por revisão individual no painel de stock. Uma possível correspondência por marca, modelo e ano precisa de confirmação. Uma leitura falhada ou incompleta do inventário Standvirtual não comprova a saída das viaturas. O operador consegue distinguir a seleção para o feed, a publicação no portal e o estado comunicado pela Meta.

## Percurso e confirmação

1. Ler o catálogo anterior e executar a sincronização validada de ambas as contas Standvirtual. Preservar escolhas, exclusões, IDs, fotografias e verificações de inventário completo.
2. Atualizar o site Samucar com `force: true`, ultrapassando apenas o intervalo de 60 segundos entre consultas. Uma origem inválida bloqueia as operações seguintes.
3. Ler diretamente o feed v2 guardado, comparar todos os campos comerciais com a origem auditada e apurar entradas/retiradas. O servidor confirma o feed da app, não a leitura num iPhone específico.
4. Enviar ao endereço fixo `https://eletrigo.pt/api/sincronizar` a revisão e data acabadas de verificar. O portal consulta a origem sem cache e valida ambas antes da reconciliação. Segue-se uma comparação do catálogo público do site.
5. Executar a sincronização Meta com os registos de importação existentes e uma verificação limitada pelo tempo disponível. Uma importação pedida ou pendente não equivale a catálogo confirmado.
6. Voltar a ler a revisão da app antes de concluir. Uma alteração concorrente impede declarar o resultado integralmente confirmado. Só `finished` confirma todos os destinos; `partial` identifica confirmações em falta e permite novo pedido.

Os 100% elétricos permanecem antes dos híbridos. Os clientes e os dois APIs públicos não reutilizam a cache HTTP da lista após a escrita. A app conserva a última cópia offline se a leitura falhar e consulta novamente quando regressa ao primeiro plano; não é necessário publicar outra versão na App Store para atualizar o stock.

## Acesso e execução

- `GET /api/stock?integration=catalog-sync&action=status`: estado privado, apenas leitura.
- `POST /api/stock?integration=catalog-sync&action=start`: sessão administrativa válida e mesma origem, cria ou acompanha um trabalho ativo.
- Registo privado: `catalog-sync/v1/production/latest.json`, com ETag/CAS. Toques simultâneos não iniciam duas importações. A execução decorre no servidor com `waitUntil`; fechar o painel não cancela o pedido.
- Uma execução interrompida permanece por confirmar. A proteção do trabalho dura mais do que o limite de execução da plataforma; terminado esse prazo, uma nova ação explícita pode iniciar outro pedido. Os registos próprios da Meta continuam a impedir a repetição de importações incertas.
- `AUTOVALOR_SYNC_SECRET`: segredo sensível de produção, configurado em ambos os projetos, exclusivamente no servidor. Nunca deve ir para JavaScript público, URL, diagnóstico ou repositório. O portal aceita este segredo apenas em POST e mantém o seu `CRON_SECRET` separado.

A sincronização não publica fotografia, Story, conteúdo editorial ou mensagens. O ciclo extra de publicações existente continua disponível em **Detalhes da atualização** com os seus limites e registos anteriores. O estado e a ordem efetivamente visíveis na aplicação WhatsApp continuam distintos da confirmação dos dados pela Meta.

## Validação

Os testes cobrem retirada de um Zoe e nova sincronização no mesmo dia, duplo toque concorrente, inventário incompleto, falha independente do portal, revisão alterada durante o trabalho, autenticação, confirmação dos dados públicos, leitura imediatamente seguinte sem cache e resposta antiga do painel ainda em curso. A verificação de produção deve comparar o anúncio retirado e os totais em cada destino; a hora da consulta por si só não comprova atualização.
