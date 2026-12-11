# Auditoria funcional de componentes — 11 de dezembro de 2026

Este runner importa os componentes reais da app. Compila apenas um módulo de teste **em memória**, renderiza os componentes com React e React Native Web em jsdom e executa o JavaScript real do chat e da abertura do formulário. Não produz um binário, não usa EAS, não publica alterações e não abre o site.

## Reproduzir

É necessário Node.js 22.13 ou superior e o `node_modules` normal da app para resolver os seus módulos de código. As ferramentas de DOM ficam num diretório separado, sem alterações ao `package.json` ou lockfile do produto:

```bash
ELETRIGO_QA_TOOLS=/tmp/eletrigo-component-qa
npm install --prefix "$ELETRIGO_QA_TOOLS" --no-save react@19.3.0 react-dom@19.3.0 react-native-web@0.21.4 esbuild@0.28.2 jsdom@26.1.0
ELETRIGO_QA_DEPENDENCIES="$ELETRIGO_QA_TOOLS/node_modules" node --experimental-strip-types qa/component-audit.mjs
```

Executar o último comando a partir de `mobile`. Se estas dependências já estiverem disponíveis num diretório de QA separado, basta indicar esse `node_modules` na variável. Não é necessário instalá-las novamente.

O resultado é gravado em `docs/qa/auditoria-componentes-20261211.json`, com versões das ferramentas, hashes dos ficheiros de origem, contagem, verificações e limites. Um erro de asserção interrompe o runner antes de escrever um resultado de sucesso.

Para conservar a evidência de uma execução anterior, `ELETRIGO_QA_OUTPUT` pode indicar outro caminho de resultado relativo a `mobile`.

## Cobertura

- **VehicleImage:** ordem das fotografias alternativas, estado indisponível, repetição explícita, erro atrasado de outra viatura e preservação da fotografia escolhida.
- **VehicleGallery:** seleção pelas miniaturas, contador acessível, passagem circular das setas, preservação da seleção por URI quando a ordem muda e retorno à primeira fotografia se a selecionada for removida.
- **VehicleDetailPages:** regressão observada no simulador: abrir e fechar chat/denúncia conserva a instância da ScrollView e a fotografia escolhida na galeria real. O ensaio verifica também opacidade e bloqueio de toques sem `display:none`. A posição DOM `scrollTop` é modelada; não prova o posicionamento nativo nem VoiceOver.
- **HelpContent:** oito destinos oficiais, callback do chat, ausência das referências antigas a crédito e apresentação do chat apenas quando existe callback.
- **PortalReport:** execução de `revealPortalReportScript` com um formulário já existente ou inserido assincronamente, cancelamento de observadores, timeout e isolamento por origem/identidade. Os valores do formulário mantêm-se. `fetch`, XHR e submissão são vigiados e devem permanecer a zero.
- **Chat:** os dois ficheiros `tests/live-chat*.test.ts` executam o script incorporado com uma API Tawk simulada. Verificam contexto público, limites, escape, fila, atributos, evento inicial, tratamento de falhas e navegação. Nenhuma mensagem ou identidade de utilizador é enviada.

## Adaptações e limites

O código de seleção, os eventos dos botões, os componentes e os scripts são os reais. Só as fronteiras de plataforma são adaptadas: `expo-image` apresenta um elemento DOM com o callback de erro; o carregamento de fontes é omitido; safe areas tornam-se contentores e a status bar não é renderizada. Nenhum destes adaptadores faz parte da app.

Os testes da galeria verificam o controlador e as miniaturas. jsdom não calcula geometria de um ecrã nativo: paginação, gestos, zoom, safe areas, teclado, VoiceOver e apresentação em ecrã inteiro precisam de verificação em iPhone. A tradução de `accessibilityState` em React Native Web 0.21 difere da implementação nativa; o teste observa a borda de seleção e o contador renderizados, sem inventar atributos DOM.

Não há capturas de ecrã nem verificação visual nativa. Não foi enviado um formulário real, aberta uma conversa de teste ou efetuada qualquer alteração de produção. O carregamento real do widget Tawk, os cookies, a receção dos atributos pela equipa e a recuperação de conversas precisam de teste na app. A alternativa no navegador não possui transferência automática suportada do contexto ou da conversa da WebView.

A revisão de montagem dos Modals indicada no relatório é leitura estática de `App.tsx`, separada dos testes de DOM. O relatório não representa equivalência total entre o site e um binário iOS instalado.
