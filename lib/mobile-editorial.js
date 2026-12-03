// Offline edition for the mobile catalogue. Reuse the original AutoValorPT advice.
import { ELECTRIC_TIPS } from './electric-editorial-content.js';

const reviewed = '2026-11-30';
const acp = { source: 'ACP', url: 'https://www.acp.pt/veiculos/eletricos/comprar-carro-eletrico/comprar-um-carro-eletrico-usado' };
const charging = { source: 'AutoValorPT · Calculadora de carregamento', url: 'https://xroger1969.github.io/CARREGADOR/' };
function tip(id, topic, reference) {
  const { title, body } = ELECTRIC_TIPS.find(item => item.id === id);
  return { id, topic, title, body, date: reviewed, ...reference };
}
export const mobileEdition = [
  { id: 'mercado-outubro-2026', topic: 'Notícia', date: '2026-11-02', title: 'Os elétricos chegaram a 44,9% das matrículas de ligeiros novos em outubro',
    body: 'A ACAP apurou esta quota para os ligeiros de passageiros novos em Portugal. A estatística diz respeito às matrículas de outubro de 2026.',
    source: 'ACAP', url: 'https://acap.pt/pt/noticia/1411/mercado-automovel-em-portugal-com-crescimento-de-24-por-cento-em-outubro-de-2026' },
  { id: 'avisos', topic: 'Apoios', date: reviewed, title: 'Que aviso se aplica à tua compra?',
    body: 'Consulta o aviso do Fundo Ambiental antes de contar com um incentivo. Verifica a data da compra, os prazos e se a tua categoria de viatura é elegível.',
    source: 'Fundo Ambiental', url: 'https://www.fundoambiental.pt/apoios-2026.aspx' },
  tip('eletrico-casa-posto-custo', 'Carregamento', { source: 'ERSE', url: 'https://www.erse.pt/mobilidade-eletrica/tarifas-e-precos/' }),
  tip('eletrico-poupanca-anual', 'Custos', charging),
  tip('eletrico-plug-in-custos', 'Elétrico ou híbrido', charging),
  { id: 'revisoes', topic: 'Manutenção', date: reviewed, title: 'O que procurar no histórico de manutenção?',
    body: 'Confere as datas e os quilómetros das revisões. Pergunta pelas intervenções fora do plano e inclui pneus, suspensão e travões na inspeção do usado.', ...acp },
  { id: 'bateria-usado', topic: 'Comprar usado', date: reviewed, title: 'Que comprovativos pedir sobre a bateria?',
    body: 'Pede um diagnóstico datado e as condições da garantia associada à viatura. Verifica também se a bateria está incluída na compra.', ...acp },
];
