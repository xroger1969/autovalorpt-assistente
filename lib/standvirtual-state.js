// ACTIVE describes the advert, not the car. Only an explicit label on the
// validated source advert can override the secondary supplier's status.
const labels = new Map([
  ['vendido', 'sold'], ['vendida', 'sold'],
  ['reservado', 'reserved'], ['reservada', 'reserved'],
  ['disponivel', 'available'],
]);
const fold = text => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const marker = /\b(vendid[oa]|reservad[oa]|disponivel)\b/g;
const uncertain = /\?|\b(?:nao|nunca|nem|sem|caso|talvez|quase|sera|seria|pode|podera|ficara|foi|anteriormente|ja era)\b/;
const clean = text => text.replace(/^[\p{P}\p{S}\s]+|[\p{P}\p{S}\s]+$/gu, '').replace(/\s+/g, ' ');

function descriptionLines(description) {
  if (typeof description !== 'string' || description.length > 100_000) return [];
  return fold(description.replace(/<!--[\s\S]*?-->|<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<br\s*\/?>|<\/(?:p|div|li|h[1-6])\s*>/gi, '\n').replace(/<[^<>]*>/g, ' ')
    .replace(/&nbsp;|&#160;|&#xa0;/gi, ' ').replace(/&iacute;|&#237;|&#xed;/gi, 'i'))
    .split(/[\n\r]+/);
}

export function standvirtualState(title, description) {
  const states = new Set();
  const heading = typeof title === 'string' && title.length <= 500 ? fold(title) : '';
  const mentions = heading.match(marker) || [];
  if (mentions.length) {
    if (uncertain.test(heading) || mentions.length !== 1) return undefined;
    const word = mentions[0];
    const [before, , after] = clean(heading).split(marker);
    // Keep an optional label at either end of the vehicle name or in a badge.
    // A reference to financing, a service or separately sold equipment is not a badge.
    if (/\b(?:financiamento|credito|garantia|servico|equipamento|acessorio|bateria|cabo|preco|mais)\b/.test(before) ||
        /^\s*(?:por|com|sem|para|em|a|o|ao|sob|mediante|separadamente)\b/.test(after)) return undefined;
    if (!before || !after || /[[(|·*]\s*$/.test(before) && /^\s*[\])|·*]/.test(after))
      states.add(labels.get(word));
  }
  for (const line of descriptionLines(description)) {
    const words = line.match(marker);
    if (!words) continue;
    // Ignore prose such as "financiamento disponível", never deduce status
    // from a free sentence. Reject contradictory or negated vehicle labels.
    if (/\b(?:nao|nunca|nem|quase)\b.{0,30}\b(?:vendid[oa]|reservad[oa]|disponivel)\b/.test(line))
      return undefined;
    if (line.length > 200 || line.includes('?') || words.length !== 1) continue;
    const label = clean(line).replace(/^(?:estado|viatura|veiculo|carro)(?:\s*[:–-]\s*|\s+)/, '');
    if (labels.has(label)) states.add(labels.get(label));
  }
  return states.size === 1 ? [...states][0] : undefined;
}
