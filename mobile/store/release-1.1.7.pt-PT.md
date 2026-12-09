# EletriGO 1.1.7 — candidata única (09/12/2026)

Base da última compilação iOS 1.1.6 (23): `1ea55c3b3ef3a9da40c4b057c5b48ef83f80f8be`. Base funcional da fase 9: `b14ab08b482276d6550867d719d1732f53b3a406`. A versão 1.1.7 usa o mesmo projeto Expo e identificadores iOS/Android; a numeração de compilação continua remota e automática. Não fundir o ramo de distribuição no main da AutoValorPT, que evolui separadamente.

## Novidades (PT-PT)
- Catálogo completo do EletriGO: veículos elétricos e híbridos de stands e particulares, com origem identificada e contactos do respetivo anunciante.
- Ligação segura à conta do portal e favoritos, pesquisas e avisos de novas correspondências partilhados.
- Fotografias, pesquisa e informação técnica melhoradas; capacidade de bateria e autonomia continuam opcionais.
- Mantém comparador, simulador de carregamento, guias, contacto, chat e acesso a anunciar. Crédito continua suspenso.

## Validação
- Portal publicado no commit `21f7ac8a5dd861e5b866bfff78635c9bdbc60927`, migração 026 e permissões confirmadas.
- Fase 9: 639 verificações web e 887 app/serviços aprovadas nas execuções 48408826883 e 48408862887. Revalidar a candidata final antes da distribuição.
- No dispositivo: verificar catálogo, fotografias, ordenação, contactos do anunciante, favoritos locais e de conta, vinculação temporária e revogação, pesquisa e avisos partilhados, funcionamento offline, anúncios, chat e suspensão do crédito. Confirmar também particular, stand e administrador no portal.
- Avisos partilhados por consulta/atualização, não push/e-mail. Ensaios físicos, entrega efetiva de e-mails e restauro independente não estão certificados.
- Não usar autoSubmit. Nenhuma submissão à Apple ou Google Play sem autorização distinta. Android será avaliado depois de iOS.

## Distribuição
Compilar apenas o commit exato aprovado da candidata, perfil production, sem submissão automática. A versão 1.1.6 (23) não contém as novas funções da fase 9.


## Complemento de validação final

Acesso direto a pedidos de apagamento de conta, dependente da publicação do complemento 027 do portal; denúncias de anúncios acessíveis da ficha, desduplicação por identidade na comparação, distinção de data de consulta e data de origem, expiração local da vinculação à conta. Não enviar à Apple enquanto o apagamento não estiver publicado e validado, nem enquanto os dados de privacidade e moderação não tiverem sido revistos. A app e os identificadores originais são preservados. Não executar build, submit ou OTA nesta preparação.

## Complemento de paridade solicitado antes de compilar
- Ordem inicial igual à do portal e ordenação nativa de bateria/autonomia, com campos desconhecidos no fim de cada grupo.
- Pesquisa avançada abre o portal oficial com critérios atuais; filtros adicionais são geridos no próprio site. Ferramentas, SalesFriend, carregamento, guias/notícias atuais, stands, termos e comunicações de problemas acessíveis a partir da app. Mantém guias offline e restantes funções nativas.
- O site integrado é a página real do EletriGO, não uma cópia estática. As vistas nativas mantêm apresentação própria. Favoritos da conta são partilhados mediante ligação explícita; seleção local e comparação não são sincronizadas automaticamente entre dispositivos. Crédito continua suspenso.
- Auditoria do consumidor nativo contra os dados reais: workflow dedicado em ramo QA; aprovação em dispositivo depende de uma compilação e de teste físico.
