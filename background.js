'use strict';

const BRIDGE = 'http://127.0.0.1:8765';
const JOBS_KEY = 'iwcsdJobs';
const MAX_RETRIES = 2;
const FIRST_TIMEOUT_MINUTES = 1;
const RETRY_TIMEOUT_MINUTES = 1;

async function getJobs() {
  const data = await chrome.storage.local.get(JOBS_KEY);
  return data[JOBS_KEY] || {};
}

async function saveJobs(jobs) {
  await chrome.storage.local.set({[JOBS_KEY]: jobs});
}

async function bridgeEvent(event) {
  try {
    await fetch(`${BRIDGE}/event`, {
      method: 'POST',
      headers: {'Content-Type': 'text/plain;charset=UTF-8'},
      body: JSON.stringify(event),
      cache: 'no-store'
    });
  } catch (_) {
    // The MO2 companion may not be running. Browser-side retry still works.
  }
}

function alarmName(jobId) { return `iwcsd-retry:${jobId}`; }

async function scheduleRetry(jobId, minutes = RETRY_TIMEOUT_MINUTES) {
  await chrome.alarms.create(alarmName(jobId), {delayInMinutes: minutes});
}

async function prepareClick(message, sender) {
  const jobs = await getJobs();
  let job = message.retryJobId ? jobs[message.retryJobId] : null;
  if (!job) {
    const jobId = crypto.randomUUID();
    job = {
      id: jobId,
      url: message.url,
      tabId: sender.tab?.id ?? null,
      attempts: 0,
      retryRequests: 0,
      status: 'prepared',
      createdAt: Date.now(),
      downloadId: null,
      filename: null
    };
    jobs[jobId] = job;
  }
  job.url = message.url || job.url;
  job.tabId = sender.tab?.id ?? job.tabId;
  job.status = 'prepared';
  jobs[job.id] = job;
  await saveJobs(jobs);
  return job.id;
}

async function handleClick(message) {
  const jobs = await getJobs();
  const job = jobs[message.jobId];
  if (!job) return;
  job.attempts += 1;
  job.lastClickAt = Date.now();
  job.status = job.downloadId !== null ? 'downloading' : 'waiting_for_download';
  jobs[job.id] = job;
  await saveJobs(jobs);
  if (job.downloadId === null) await scheduleRetry(job.id, FIRST_TIMEOUT_MINUTES);
  await bridgeEvent({
    type: 'clicked',
    jobId: job.id,
    url: job.url,
    attempts: job.attempts,
    timestamp: Date.now()
  });
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === 'IWCSD_PREPARE_CLICK') {
    prepareClick(message, sender)
      .then(jobId => sendResponse({ok: true, jobId}))
      .catch(error => sendResponse({ok: false, error: String(error)}));
    return true;
  }
  if (message?.type === 'IWCSD_CLICKED') {
    handleClick(message).catch(() => {});
  }
});

chrome.downloads.onCreated.addListener(async item => {
  const jobs = await getJobs();
  const candidates = Object.values(jobs)
    .filter(j => ['prepared', 'waiting_for_download'].includes(j.status) && j.tabId === item.tabId)
    .sort((a, b) => b.lastClickAt - a.lastClickAt);
  if (!candidates.length) return;

  const job = candidates[0];
  job.downloadId = item.id;
  job.filename = item.filename || '';
  job.status = item.state === 'complete' ? 'download_complete' : 'downloading';
  jobs[job.id] = job;
  await saveJobs(jobs);
  await chrome.alarms.clear(alarmName(job.id));
  await bridgeEvent({
    type: 'download_created',
    jobId: job.id,
    downloadId: item.id,
    filename: item.filename || '',
    url: item.url || '',
    timestamp: Date.now()
  });
});

chrome.downloads.onChanged.addListener(async delta => {
  if (!delta.state) return;
  const jobs = await getJobs();
  const job = Object.values(jobs).find(j => j.downloadId === delta.id);
  if (!job) return;

  if (delta.state.current === 'complete') {
    job.status = 'download_complete';
    job.completedAt = Date.now();
    jobs[job.id] = job;
    await saveJobs(jobs);
    await chrome.alarms.clear(alarmName(job.id));
    const results = await chrome.downloads.search({id: delta.id});
    const item = results[0];
    await bridgeEvent({
      type: 'download_complete',
      jobId: job.id,
      downloadId: delta.id,
      filename: item?.filename || job.filename || '',
      fileSize: item?.fileSize || 0,
      timestamp: Date.now()
    });
  } else if (delta.state.current === 'interrupted') {
    job.status = 'download_interrupted';
    job.downloadId = null;
    jobs[job.id] = job;
    await saveJobs(jobs);
    await bridgeEvent({
      type: 'download_interrupted',
      jobId: job.id,
      error: delta.error?.current || 'interrupted',
      timestamp: Date.now()
    });
    await scheduleRetry(job.id, 0.15);
  }
});

async function retryJob(jobId) {
  const jobs = await getJobs();
  const job = jobs[jobId];
  if (!job || ['download_complete', 'received_by_mo2', 'stopped'].includes(job.status)) return;
  if (job.downloadId !== null && job.status === 'downloading') return;

  if ((job.retryRequests || 0) >= MAX_RETRIES) {
    job.status = 'retry_limit_reached';
    jobs[jobId] = job;
    await saveJobs(jobs);
    await bridgeEvent({type: 'retry_limit_reached', jobId, timestamp: Date.now()});
    return;
  }

  let tabId = job.tabId;
  try {
    if (tabId !== null) await chrome.tabs.get(tabId);
    else throw new Error('missing tab');
  } catch (_) {
    const tab = await chrome.tabs.create({url: job.url, active: false});
    tabId = tab.id;
    job.tabId = tabId;
    job.retryRequests = (job.retryRequests || 0) + 1;
    job.status = 'retry_waiting_for_tab';
    jobs[jobId] = job;
    await saveJobs(jobs);
    await scheduleRetry(jobId, RETRY_TIMEOUT_MINUTES);
    const listener = (updatedTabId, info) => {
      if (updatedTabId !== tabId || info.status !== 'complete') return;
      chrome.tabs.onUpdated.removeListener(listener);
      chrome.tabs.sendMessage(tabId, {type: 'IWCSD_RETRY_CLICK', jobId})
        .catch(() => {});
    };
    chrome.tabs.onUpdated.addListener(listener);
    await bridgeEvent({type: 'retry_navigation', jobId, attempt: job.attempts + 1});
    return;
  }

  try {
    await chrome.tabs.sendMessage(tabId, {type: 'IWCSD_RETRY_CLICK', jobId});
    job.retryRequests = (job.retryRequests || 0) + 1;
    job.status = 'retry_requested';
    jobs[jobId] = job;
    await saveJobs(jobs);
    await bridgeEvent({type: 'retry_requested', jobId, attempt: job.retryRequests, timestamp: Date.now()});
    await scheduleRetry(jobId, RETRY_TIMEOUT_MINUTES);
  } catch (_) {
    job.retryRequests = (job.retryRequests || 0) + 1;
    job.status = 'retry_waiting_for_tab';
    jobs[jobId] = job;
    await saveJobs(jobs);
    await scheduleRetry(jobId, RETRY_TIMEOUT_MINUTES);
  }
}

chrome.alarms.onAlarm.addListener(alarm => {
  if (!alarm.name.startsWith('iwcsd-retry:')) return;
  retryJob(alarm.name.slice('iwcsd-retry:'.length)).catch(() => {});
});

chrome.runtime.onInstalled.addListener(() => {
  chrome.alarms.create('iwcsd-keepalive', {periodInMinutes: 1});
});

chrome.alarms.onAlarm.addListener(async alarm => {
  if (alarm.name !== 'iwcsd-keepalive') return;
  // Recreate a lost retry alarm after service-worker suspension/restart.
  const jobs = await getJobs();
  for (const job of Object.values(jobs)) {
    if (['waiting_for_download', 'download_interrupted', 'retry_waiting_for_tab'].includes(job.status)) {
      const existing = await chrome.alarms.get(alarmName(job.id));
      if (!existing) await scheduleRetry(job.id);
    }
  }
});

chrome.runtime.onStartup.addListener(async () => {
  const jobs = await getJobs();
  for (const job of Object.values(jobs)) {
    if (['waiting_for_download', 'download_interrupted', 'retry_waiting_for_tab'].includes(job.status)) {
      await scheduleRetry(job.id);
    }
  }
});