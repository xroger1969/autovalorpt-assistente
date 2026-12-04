import { STOCK_INVENTORIES } from './stock-inventories.js';

export const STOCK_SOURCE_POLICY_VERSION = 'autovalorpt-first-v1';
export const AUTHORIZED_RESTORED_IDS = Object.freeze(['ID8Q1n7N']);

// The owner confirmed this exact pair and the account-specific prices on
// 2026-12-04. This is an identity assertion, not a model/price matching rule.
export const CONFIRMED_STOCK_RELATIONS = Object.freeze([
  Object.freeze({ id: 'peugeot-e2008-2021-confirmed-2026-12-04',
    members: Object.freeze([
      Object.freeze({ id: 'ID8Q1n7N', sources: Object.freeze(['autovalorpt']) }),
      Object.freeze({ id: 'ID8Q1qR4', sources: Object.freeze(['samucar']) }),
    ]) }),
]);

const sourceIds = new Set(STOCK_INVENTORIES.map(source => source.id));
const advertId = /^ID[A-Za-z0-9]{5,30}$/;
const bases = new Set(['vin', 'plate', 'user_confirmation']);
const confirmationIds = new Set(CONFIRMED_STOCK_RELATIONS.map(relation => relation.id));
const fail = code => Object.assign(new Error(code), { code });
const invalid = () => fail('stock_source_policy_invalid');
const conflict = () => fail('stock_source_policy_conflict');
const sorted = values => [...new Set(values)].sort((a, b) => a.localeCompare(b));

export function stockVehicleIdentifiers(item) {
  const vin = String(item.vin || '').trim().toUpperCase();
  const plate = String(item.plate || '').trim().toUpperCase().replace(/[ .-]/g, '');
  return {
    vin: /^[A-HJ-NPR-Z0-9]{17}$/.test(vin) && !/^(.)\1+$/.test(vin) ? vin : '',
    plate: /^[A-Z0-9]{5,9}$/.test(plate) && /[A-Z]/.test(plate) && /\d/.test(plate) ? plate : '',
  };
}

export const stockSourcePriority = sources => sources.includes('autovalorpt') ? 0 : 1;

function assertConnectedEvidence(members, confirmations) {
  const parent = new Map(members.map(member => [member.id, member.id]));
  const root = id => { let node = id; while (parent.get(node) !== node) node = parent.get(node); return node; };
  const join = ids => { for (const id of ids.slice(1)) parent.set(root(id), root(ids[0])); };
  const vinsByPlate = new Map(), exact = new Map();
  for (const member of members) {
    if (!member.vin || !member.plate) continue;
    if (!vinsByPlate.has(member.plate)) vinsByPlate.set(member.plate, new Set());
    vinsByPlate.get(member.plate).add(member.vin);
  }
  for (const member of members) {
    const vins = vinsByPlate.get(member.plate);
    const vin = member.vin || (vins?.size === 1 ? vins.values().next().value : '');
    const key = vin ? 'vin:' + vin : member.plate && !(vins?.size > 1) ? 'plate:' + member.plate : '';
    if (!key) continue;
    if (!exact.has(key)) exact.set(key, []);
    exact.get(key).push(member.id);
  }
  for (const ids of exact.values()) join(ids);
  for (const id of confirmations) {
    const relation = CONFIRMED_STOCK_RELATIONS.find(candidate => candidate.id === id);
    if (!relation || relation.members.some(expected => !members.some(member => member.id === expected.id &&
      expected.sources.some(source => member.sources.includes(source))))) throw invalid();
    join(relation.members.map(member => member.id));
  }
  if (new Set(members.map(member => root(member.id))).size !== 1) throw invalid();
}

// These records are private identity evidence. Never include them in a public
// review or log; the safe projection below contains only listing IDs/reasons.
export function normalizeConfirmedStockGroups(value = []) {
  if (!Array.isArray(value) || value.length > 2000) throw invalid();
  const seen = new Set();
  const groups = value.map(group => {
    if (!group || !Array.isArray(group.members) || group.members.length < 2 || group.members.length > 2000 ||
        !Array.isArray(group.basis) || !group.basis.length || group.basis.some(basis => !bases.has(basis)) ||
        !Array.isArray(group.confirmationIds) || group.confirmationIds.some(id => !confirmationIds.has(id))) throw invalid();
    const members = group.members.map(member => {
      if (!member || !advertId.test(member.id || '') || seen.has(member.id) ||
          !Array.isArray(member.sources) || !member.sources.length || member.sources.length > sourceIds.size ||
          new Set(member.sources).size !== member.sources.length || member.sources.some(source => !sourceIds.has(source)) ||
          typeof member.vin !== 'string' || typeof member.plate !== 'string') throw invalid();
      const identity = stockVehicleIdentifiers(member);
      if (identity.vin !== member.vin || identity.plate !== member.plate) throw invalid();
      seen.add(member.id);
      if (seen.size > 2000) throw invalid();
      return { id: member.id, sources: sorted(member.sources), ...identity };
    }).sort((a, b) => a.id.localeCompare(b.id));
    if (new Set(members.map(member => member.vin).filter(Boolean)).size > 1) throw conflict();
    if (group.basis.includes('vin') && !members.some(member => member.vin) ||
        group.basis.includes('plate') && !members.some(member => member.plate) ||
        group.basis.includes('user_confirmation') !== (group.confirmationIds.length > 0)) throw invalid();
    assertConnectedEvidence(members, group.confirmationIds);
    return { members, basis: sorted(group.basis), confirmationIds: sorted(group.confirmationIds) };
  });
  return groups.sort((a, b) => a.members[0].id.localeCompare(b.members[0].id));
}

function currentRows(inventory) {
  if (!inventory || !Array.isArray(inventory.items) || inventory.items.length > 2000 || !Array.isArray(inventory.sources)) throw invalid();
  const memberships = new Map();
  for (const source of inventory.sources) {
    if (!sourceIds.has(source.id) || !Array.isArray(source.ids) || source.ids.length > 2000 ||
        source.ids.some(id => !advertId.test(id))) throw invalid();
    for (const id of source.ids) {
      if (!memberships.has(id)) memberships.set(id, new Set());
      memberships.get(id).add(source.id);
    }
  }
  const rows = new Map();
  for (const item of inventory.items) {
    if (!item || !advertId.test(item.id || '') || rows.has(item.id) || !memberships.has(item.id)) throw invalid();
    rows.set(item.id, { id: item.id, sources: sorted(memberships.get(item.id)), ...stockVehicleIdentifiers(item) });
  }
  return rows;
}

function mergeEvidence(current, previous) {
  if (!current) return { ...previous, sources: [...previous.sources] };
  if (!current.sources.some(source => previous.sources.includes(source)) ||
      current.vin && previous.vin && current.vin !== previous.vin ||
      current.plate && previous.plate && current.plate !== previous.plate &&
        !(current.vin && current.vin === previous.vin)) throw conflict();
  return { ...current, sources: sorted([...current.sources, ...previous.sources]),
    vin: current.vin || previous.vin, plate: current.plate || previous.plate };
}

// Only exact VIN/plate evidence or a specifically confirmed listing relation
// can join IDs. Past evidence survives a source omitting identifiers later.
export function confirmedStockSourceGroups(inventory, { confirmedGroups = [] } = {}) {
  const rows = currentRows(inventory);
  const evidence = new Map([...rows].map(([id, row]) => [id, { ...row, sources: [...row.sources] }]));
  const parent = new Map([...rows.keys()].map(id => [id, id]));
  const links = [];
  const root = id => {
    let node = id;
    while (parent.get(node) !== node) node = parent.get(node);
    return node;
  };
  const join = (members, basis, confirmations = []) => {
    const ids = members.map(member => member.id);
    for (const member of members) {
      evidence.set(member.id, mergeEvidence(evidence.get(member.id), member));
      if (!parent.has(member.id)) parent.set(member.id, member.id);
    }
    const first = root(ids[0]);
    for (const id of ids.slice(1)) parent.set(root(id), first);
    links.push({ ids, basis, confirmationIds: confirmations });
  };
  for (const group of normalizeConfirmedStockGroups(confirmedGroups)) join(group.members, group.basis, group.confirmationIds);
  for (const relation of CONFIRMED_STOCK_RELATIONS) {
    join(relation.members.map(member => ({ ...member, vin: '', plate: '' })), ['user_confirmation'], [relation.id]);
  }

  const vinsByPlate = new Map();
  for (const row of rows.values()) {
    if (!row.vin || !row.plate) continue;
    if (!vinsByPlate.has(row.plate)) vinsByPlate.set(row.plate, new Set());
    vinsByPlate.get(row.plate).add(row.vin);
  }
  const exact = new Map();
  for (const row of rows.values()) {
    const vins = vinsByPlate.get(row.plate);
    const vin = row.vin || (vins?.size === 1 ? vins.values().next().value : '');
    const key = vin ? 'vin:' + vin : row.plate && !(vins?.size > 1) ? 'plate:' + row.plate : '';
    if (!key) continue;
    if (!exact.has(key)) exact.set(key, []);
    exact.get(key).push(row);
  }
  for (const [key, members] of exact) if (members.length > 1) join(members, [key.startsWith('vin:') ? 'vin' : 'plate']);

  const components = new Map();
  for (const [id, member] of evidence) {
    const key = root(id);
    if (!components.has(key)) components.set(key, []);
    components.get(key).push(member);
  }
  const groups = [], saved = [];
  for (const members of components.values()) {
    members.sort((a, b) => a.id.localeCompare(b.id));
    const ids = members.map(member => member.id);
    const vinValues = new Set(members.map(member => member.vin).filter(Boolean));
    if (vinValues.size > 1) throw conflict();
    const evidenceLinks = links.filter(link => root(link.ids[0]) === root(ids[0]));
    const basis = sorted(evidenceLinks.flatMap(link => link.basis));
    const confirmations = sorted(evidenceLinks.flatMap(link => link.confirmationIds));
    const liveIds = ids.filter(id => rows.has(id));
    const priority = id => stockSourcePriority(rows.get(id).sources);
    const preferredId = [...liveIds].sort((a, b) => priority(a) - priority(b) || a.localeCompare(b))[0] || null;
    groups.push({ ids, liveIds, preferredId, basis, confirmationIds: confirmations });
    if (members.length > 1) saved.push({ members, basis, confirmationIds: confirmations });
  }
  return { groups: groups.sort((a, b) => a.ids[0].localeCompare(b.ids[0])),
    confirmedGroups: normalizeConfirmedStockGroups(saved) };
}

function selectedSet(ids) {
  if (!Array.isArray(ids) && !(ids instanceof Set)) throw invalid();
  const values = [...ids];
  if (values.length > 2000 || values.some(id => !advertId.test(id)) || new Set(values).size !== values.length) throw invalid();
  return new Set(values);
}

export function applyStockSourcePolicy(inventory, selectedIds, ignoredIds = [], options = {}) {
  const selected = selectedSet(selectedIds), ignored = selectedSet(ignoredIds);
  const restore = selectedSet(options.restoreAuthorizedIds || []);
  if ([...restore].some(id => !AUTHORIZED_RESTORED_IDS.includes(id))) throw invalid();
  const { groups, confirmedGroups } = confirmedStockSourceGroups(inventory, options);
  const rows = currentRows(inventory);
  const changes = [];
  for (const group of groups) {
    const previousIds = group.ids.filter(id => selected.has(id));
    const restoredIds = group.liveIds.filter(id => restore.has(id));
    if ((!previousIds.length && !restoredIds.length) || !group.liveIds.length) continue;
    const bestPriority = stockSourcePriority(rows.get(group.preferredId).sources);
    const eligible = group.liveIds.filter(id => stockSourcePriority(rows.get(id).sources) === bestPriority);
    // Keep an existing representative within the same account. Account priority
    // does not change an unrelated choice between two adverts of that account.
    const chosen = eligible.find(id => restore.has(id)) || eligible.find(id => selected.has(id)) || group.preferredId;
    const excludedIds = group.liveIds.filter(id => id !== chosen);
    const changed = !selected.has(chosen) || ignored.has(chosen) ||
      group.ids.some(id => id !== chosen && selected.has(id)) || excludedIds.some(id => !ignored.has(id));
    for (const id of group.ids) if (id !== chosen) selected.delete(id);
    selected.add(chosen); ignored.delete(chosen);
    for (const id of excludedIds) ignored.add(id);
    if (changed) changes.push({ reason: restoredIds.length ? 'authorized_restoration' :
        rows.get(chosen).sources.includes('autovalorpt') ? 'autovalorpt_priority' : 'confirmed_counterpart',
      selectedId: chosen, previousIds, excludedIds, confirmationIds: [...group.confirmationIds] });
  }
  return { selectedIds: sorted(selected), ignoredIds: sorted(ignored), changes, groups, confirmedGroups };
}
