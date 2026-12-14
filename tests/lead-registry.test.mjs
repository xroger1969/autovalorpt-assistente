import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createLeadRepository, leadIdForRequest, leadNamespace, normalizeLead, normalizeLeadPhone } from '../lib/lead-registry.js';
import { memoryBlob } from './helpers/memory-blob.mjs';

const validLead = () => normalizeLead({ name: 'Ana Teste', phone: '+351 912 345 678', observations: 'Qual é o horário de atendimento?' });

test('valida o contacto completo e aceita pedidos sem uma viatura escolhida', () => {
  for (const invalid of ['9123456789', '+3519123456789', '003519123456789', '91234567', '+44912345678', '912abc345678']) assert.equal(normalizeLeadPhone(invalid), '');
  for (const valid of ['912345678', '+351 912 345 678', '00351 912 345 678', '351912345678']) assert.equal(normalizeLeadPhone(valid), '912345678');
  assert.equal(validLead().vehicle, '');
  assert.equal(normalizeLead({ name: 'Ana', phone: '912345678' }), null);
  assert.equal(normalizeLead(null), null);
  assert.equal(normalizeLead({ name: '--', phone: '912345678', subjects: 'Informação' }), null);
});

test('identificadores são estáveis por pedido e isolados entre produção e previews', () => {
  const requestId = randomUUID();
  assert.equal(leadIdForRequest(requestId, 'production'), leadIdForRequest(requestId.toUpperCase(), 'production'));
  assert.notEqual(leadIdForRequest(requestId, 'production'), leadIdForRequest(requestId, 'preview-test'));
  assert.equal(leadIdForRequest('../bad', 'production'), '');
  assert.notEqual(leadNamespace({ VERCEL_ENV: 'preview', VERCEL_GIT_COMMIT_REF: 'one' }), leadNamespace({ VERCEL_ENV: 'preview', VERCEL_GIT_COMMIT_REF: 'two' }));
});

test('repetições concorrentes guardam um só contacto e todos os índices antes de devolver', async () => {
  const memory = memoryBlob();
  const repo = createLeadRepository({ storage: memory.storage, namespace: 'test' });
  const submission = { requestId: randomUUID(), lead: validLead() };
  const results = await Promise.all(Array.from({ length: 8 }, () => repo.saveSubmission(submission)));
  assert.equal(new Set(results.map((record) => record.id)).size, 1);
  assert.equal([...memory.records.keys()].filter((path) => path.includes('/records/')).length, 1);
  assert.equal([...memory.records.keys()].filter((path) => path.includes('/inbox/')).length, 1);
  assert.equal([...memory.records.keys()].filter((path) => path.includes('/outbox/')).length, 1);
  for (const call of memory.calls.filter((call) => call.method === 'get')) assert.equal(call.options.useCache, false);
});

test('uma reserva impede fotografias de pedidos concorrentes com dados diferentes', async () => {
  const memory = memoryBlob();
  const repo = createLeadRepository({ storage: memory.storage, namespace: 'test' });
  const requestId = randomUUID();
  let attachments = 0;
  const attachPhotos = async () => { attachments += 1; return { batchId: 'a'.repeat(32), count: 1 }; };
  const results = await Promise.allSettled([
    repo.saveSubmission({ requestId, lead: validLead(), photoSession: { batchId: 'a'.repeat(32) }, attachPhotos }),
    repo.saveSubmission({ requestId, lead: { ...validLead(), observations: 'Pedido diferente' }, photoSession: { batchId: 'b'.repeat(32) }, attachPhotos })
  ]);
  assert.equal(results.filter((item) => item.status === 'fulfilled').length, 1);
  assert.equal(results.find((item) => item.status === 'rejected').reason.status, 409);
  assert.equal(attachments, 1);
});

test('uma escrita parcial nunca deixa um contacto canónico sem índices e conserva o timestamp na repetição', async () => {
  const memory = memoryBlob();
  let clock = Date.now();
  const repo = createLeadRepository({ storage: memory.storage, namespace: 'test', now: () => clock });
  const submission = { requestId: randomUUID(), lead: validLead() };
  memory.faults.put = (path) => path.includes('/outbox/');
  await assert.rejects(repo.saveSubmission(submission));
  assert.equal([...memory.records.keys()].filter((path) => path.includes('/records/')).length, 0);
  const originalIndex = [...memory.records.keys()].find((path) => path.includes('/inbox/'));
  clock += 60_000;
  memory.faults.put = null;
  const record = await repo.saveSubmission(submission);
  assert.equal(Date.parse(record.createdAt), clock - 60_000);
  assert.deepEqual([...memory.records.keys()].filter((path) => path.includes('/inbox/')), [originalIndex]);
  assert.equal((await repo.page()).items[0].id, record.id);
});

test('um trabalhador antigo não apaga a recuperação criada por uma repetição mais recente', async () => {
  const memory = memoryBlob();
  const repo = createLeadRepository({ storage: memory.storage, namespace: 'test' });
  const record = await repo.saveSubmission({ requestId: randomUUID(), lead: validLead() });
  const oldClaim = await repo.ensureRecovery(record);
  await repo.ensureRecovery(record);
  await repo.settleOutbox(record, { onesignal: { status: 'accepted' }, slack: { status: 'unknown' }, whatsapp: { status: 'disabled' } }, oldClaim);
  assert.equal((await repo.page({ outbox: true })).items.length, 1);
});

test('cada canal só pode ser reclamado por um trabalhador de cada vez', async () => {
  const memory = memoryBlob();
  const repo = createLeadRepository({ storage: memory.storage, namespace: 'test' });
  const record = await repo.saveSubmission({ requestId: randomUUID(), lead: validLead() });
  const claims = await Promise.all(Array.from({ length: 8 }, () => repo.claimDelivery(record.id, 'slack')));
  assert.equal(claims.filter(Boolean).length, 1);
  await repo.finishDelivery(claims.find(Boolean), { status: 'accepted' });
  assert.equal(await repo.claimDelivery(record.id, 'slack', { manual: true, allowUnknown: true }), null);
});

test('um envio Slack interrompido torna-se incerto; só a repetição explícita o pode reenviar', async () => {
  const memory = memoryBlob();
  let clock = Date.now();
  const repo = createLeadRepository({ storage: memory.storage, namespace: 'test', now: () => clock });
  const record = await repo.saveSubmission({ requestId: randomUUID(), lead: validLead() });
  await repo.claimDelivery(record.id, 'slack');
  clock += 91_000;
  assert.equal(await repo.claimDelivery(record.id, 'slack'), null);
  assert.equal((await repo.notifications(record.id)).slack.status, 'unknown');
  assert.ok(await repo.claimDelivery(record.id, 'slack', { allowUnknown: true, manual: true }));
});

test('a recuperação mantém tentativas falhadas e pode ser recriada após configuração', async () => {
  const memory = memoryBlob();
  const repo = createLeadRepository({ storage: memory.storage, namespace: 'test' });
  const record = await repo.saveSubmission({ requestId: randomUUID(), lead: validLead() });
  await repo.settleOutbox(record, { onesignal: { status: 'failed', retryable: true }, slack: { status: 'accepted' }, whatsapp: { status: 'disabled' } });
  assert.equal((await repo.page({ outbox: true })).items.length, 1);
  await repo.settleOutbox(record, { onesignal: { status: 'accepted' }, slack: { status: 'unknown' }, whatsapp: { status: 'disabled' } });
  assert.equal((await repo.page({ outbox: true })).items.length, 0);
  await repo.ensureRecovery(record);
  assert.equal((await repo.page({ outbox: true })).items.length, 1);
});

test('alterações administrativas usam ETags e não reabrem um pedido por repetição do cliente', async () => {
  const memory = memoryBlob();
  const repo = createLeadRepository({ storage: memory.storage, namespace: 'test' });
  const submission = { requestId: randomUUID(), lead: validLead() };
  const record = await repo.saveSubmission(submission);
  await repo.setStatus(record.id, 'closed');
  assert.equal((await repo.saveSubmission(submission)).status, 'closed');
  await assert.rejects(repo.setStatus(record.id, 'arbitrary'), { status: 400 });
});


test('a paginação de recuperação tem um único lease e retoma os grupos pendentes depois de expirar', async () => {
  const memory = memoryBlob();
  let clock = Date.now();
  const repo = createLeadRepository({storage:memory.storage,namespace:'test',now:()=>clock});
  for (let i = 0; i < 9; i++) await repo.saveSubmission({requestId:randomUUID(),lead:validLead()});
  const claims = await Promise.all([repo.claimRecoveryScan(), repo.claimRecoveryScan()]);
  assert.equal(claims.filter(Boolean).length, 1);
  const first = claims.find(Boolean);
  const attempted = await repo.takeRecoveryItems(first, 2);
  assert.equal(attempted.length, 2);
  assert.equal(await repo.claimRecoveryScan(), null);
  clock += 91_000;
  const fresh = createLeadRepository({storage:memory.storage,namespace:'test',now:()=>clock});
  const resumed = await fresh.claimRecoveryScan();
  assert.equal(resumed.items.length, 6);
  assert.equal(resumed.items.some((record) => attempted.some((previous) => previous.id === record.id)), false);
  await repo.releaseRecoveryScan(first); // An old worker cannot clear the new lease.
  assert.equal(await repo.claimRecoveryScan(), null);
  await fresh.takeRecoveryItems(resumed, 8);
  await fresh.releaseRecoveryScan(resumed);
  const last = await fresh.claimRecoveryScan();
  assert.equal(last.items.length, 1);
  await fresh.releaseRecoveryScan(last);
});

test('um cursor após entradas removidas reinicia a volta e a recuperação é isolada por namespace', async () => {
  const memory = memoryBlob();
  const repo = createLeadRepository({storage:memory.storage,namespace:'one'});
  for (let i = 0; i < 10; i++) await repo.saveSubmission({requestId:randomUUID(),lead:validLead()});
  const first = await repo.claimRecoveryScan();
  const items = await repo.takeRecoveryItems(first, 8);
  for (const record of items) await repo.settleOutbox(record, {onesignal:{status:'accepted'},slack:{status:'accepted'},whatsapp:{status:'disabled'}});
  await repo.releaseRecoveryScan(first);
  const next = await repo.claimRecoveryScan();
  assert.equal(next.items.length, 2);
  const separate = createLeadRepository({storage:memory.storage,namespace:'two'});
  const independent = await separate.claimRecoveryScan();
  assert.ok(independent);
  assert.equal(independent.items.length, 0);
  await separate.releaseRecoveryScan(independent);
  await repo.releaseRecoveryScan(next);
});

test('alterar estados usa ETag forte mesmo quando a leitura devolve um validador fraco', async () => {
  const memory = memoryBlob();
  const repository = createLeadRepository({ storage: memory.storage, namespace: 'test' });
  const lead = await repository.saveSubmission({ requestId: randomUUID(), lead: validLead() });
  const originalGet = memory.storage.get;
  memory.storage.get = async (path, options) => {
    const result = await originalGet(path, options);
    if (result && path.includes('/records/')) {
      result.blob.etag = 'W/' + result.blob.etag;
    }
    return result;
  };
  assert.equal((await repository.setStatus(lead.id, 'contacted')).status, 'contacted');
  assert.equal((await repository.setStatus(lead.id, 'closed')).status, 'closed');
  const saved = await repository.loadRecord(lead.id);
  assert.equal(saved.status, 'closed');
  assert.equal(saved.name, lead.name);
  assert.equal(saved.fingerprint, lead.fingerprint);
  assert.deepEqual(saved.photos, lead.photos);
  const writes = memory.calls.filter(c => c.method === 'put' && c.path.includes('/records/') && c.options.allowOverwrite);
  assert.equal(writes.length, 2);
  assert.ok(writes.every(c => c.options.ifMatch && !c.options.ifMatch.startsWith('W/')));
});

test('alterar estado relê o pedido quando GET e HEAD pertencem a versões diferentes', async () => {
  const memory = memoryBlob();
  const repository = createLeadRepository({ storage: memory.storage, namespace: 'test' });
  const lead = await repository.saveSubmission({ requestId: randomUUID(), lead: validLead() });
  const originalHead = memory.storage.head;
  let changed = false;
  memory.storage.head = async (path, options) => {
    if (!changed && path.includes('/records/')) {
      changed = true;
      const previous = memory.records.get(path);
      await memory.storage.put(path, JSON.stringify({ ...JSON.parse(previous.text), observations: 'Atualização concorrente' }), {
        access: 'private', allowOverwrite: true, ifMatch: previous.etag
      });
    }
    return originalHead(path, options);
  };
  const saved = await repository.setStatus(lead.id, 'contacted');
  assert.equal(saved.observations, 'Atualização concorrente');
  assert.equal(saved.status, 'contacted');
  assert.equal((await repository.loadRecord(lead.id)).observations, 'Atualização concorrente');
});

test('não altera um pedido quando não é possível confirmar a versão forte', async () => {
  const memory = memoryBlob();
  const repository = createLeadRepository({ storage: memory.storage, namespace: 'test' });
  const lead = await repository.saveSubmission({ requestId: randomUUID(), lead: validLead() });
  const originalHead = memory.storage.head;
  memory.storage.head = async (path, options) => {
    const metadata = await originalHead(path, options);
    return { ...metadata, etag: 'W/' + metadata.etag };
  };
  await assert.rejects(repository.setStatus(lead.id, 'closed'), { code: 'blob_read_version_changed' });
  assert.equal((await repository.loadRecord(lead.id)).status, 'new');
});

test('elimina fotografias, manifesto, vínculo, avisos e dados; conserva só marcador opaco', async () => {
  const memory = memoryBlob();
  const clock = Date.now();
  const repo = createLeadRepository({ storage:memory.storage, namespace:'test', now:()=>clock });
  const batch = 'a'.repeat(32);
  const other = 'b'.repeat(32);
  const prefix = 'retomas/' + batch + '/';
  const paths = [prefix + 'fotografias/01',prefix + 'fotografias/02'];
  const createdAt = new Date(clock - 120000).toISOString();
  const request = { requestId:randomUUID(), lead:validLead(), photoSession:{batchId:batch}, attachPhotos:async()=>({batchId:batch, count:2, paths, createdAt}) };
  const record = await repo.saveSubmission(request);
  const put = (path,value)=>memory.storage.put(path,JSON.stringify(value),{allowOverwrite:false});
  await put(prefix+'manifest.json',{batchId:batch});
  await put(prefix+'attachment.json',{batchId:batch,leadId:record.id,paths,createdAt});
  await put(paths[0],{photo:1});
  await put(paths[1],{photo:2});
  await put(prefix+'fotografias/03',{orphan:3});
  await put('retomas/'+other+'/fotografias/01',{other:true});
  const claim = await repo.claimDelivery(record.id,'slack');
  await assert.rejects(repo.deleteLead(record.id),{code:'lead_delivery_in_progress'});
  await repo.finishDelivery(claim,{status:'accepted'});
  assert.equal(await repo.deleteLead(record.id),true);
  assert.equal(await repo.loadRecord(record.id),null);
  assert.equal((await repo.page()).items.length,0);
  assert.equal((await repo.page({outbox:true})).items.length,0);
  assert.equal([...memory.records.keys()].some(path=>path.startsWith(prefix)),false);
  assert.ok(memory.records.has('retomas/'+other+'/fotografias/01'));
  assert.deepEqual(JSON.parse(memory.records.get('leads/v1/test/records/'+record.id+'.json').text),{deleted:true});
  assert.equal([...memory.records.keys()].filter(path=>path.includes(record.id)).length,1);
  assert.equal(await repo.deleteLead(record.id),true);
  await assert.rejects(repo.saveSubmission(request),{code:'lead_deleted'});
});

test('não apaga anexos pertencentes a outro pedido e permite concluir após falha transitória', async () => {
  const memory = memoryBlob();
  const clock=Date.now();
  const repo=createLeadRepository({storage:memory.storage,namespace:'test',now:()=>clock});
  const batch='c'.repeat(32), prefix='retomas/'+batch+'/', path=prefix+'fotografias/01';
  const createdAt=new Date(clock-120000).toISOString();
  const record=await repo.saveSubmission({requestId:randomUUID(),lead:validLead(),photoSession:{batchId:batch},attachPhotos:async()=>({batchId:batch,count:1,paths:[path],createdAt})});
  const put=(key,value)=>memory.storage.put(key,JSON.stringify(value),{allowOverwrite:false});
  await put(prefix+'manifest.json',{batchId:batch});
  await put(prefix+'attachment.json',{batchId:batch,leadId:'d'.repeat(32),paths:[path]});
  await put(path,{photo:1});
  await assert.rejects(repo.deleteLead(record.id),{code:'photo_ownership_conflict'});
  assert.ok(memory.records.has(path));
  await memory.storage.del(prefix+'attachment.json');
  await put(prefix+'attachment.json',{batchId:batch,leadId:record.id,paths:[path]});
  const del=memory.storage.del;
  memory.storage.del=async(key,options)=>{if(key===path)throw Error('transient');return del(key,options);};
  await assert.rejects(repo.deleteLead(record.id),/transient/);
  assert.equal((await repo.loadRecord(record.id)).deleting,true);
  memory.storage.del=del;
  assert.equal(await repo.deleteLead(record.id),true);
  assert.equal(memory.records.has(path),false);
});
