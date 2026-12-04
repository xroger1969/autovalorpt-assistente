// Only a job started after a saved edit may confirm that edit. A running job
// reused by the server is followed first, then a fresh job is requested.
export function assessEditSync(data, intent) {
  if (!intent) return { mode: 'history' };
  if (!data?.jobId) return { mode: 'pending' };
  const started = Date.parse(data.startedAt);
  const saved = intent.savedAt ? Date.parse(intent.savedAt) : 0;
  const current = data.jobId !== intent.baselineJobId && Number.isFinite(started) && Number.isFinite(saved) && started >= saved;
  if (current) return { mode: 'current', jobId: data.jobId };
  if (data.status === 'running') return { mode: 'waiting', jobId: data.jobId };
  if (intent.waitingJobId === data.jobId && ['finished', 'partial', 'failed'].includes(data.status)) return { mode: 'restart' };
  return { mode: 'pending' };
}
