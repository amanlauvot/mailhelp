const subjectInput = document.querySelector('#subject');
const bodyInput = document.querySelector('#emailBody');
const analyzeBtn = document.querySelector('#analyzeBtn');
const clearBtn = document.querySelector('#clearBtn');
const charCount = document.querySelector('#charCount');
const emptyState = document.querySelector('#emptyState');
const resultState = document.querySelector('#resultState');
const PYTHON_API_PORTS = [8005, 8006, 8007, 8008, 8009];
let PYTHON_API = null;
async function resolvePythonApi() {
  for (const port of PYTHON_API_PORTS) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/api/health`, { cache: 'no-store' });
      if (!response.ok) continue;
      const status = await response.json();
      if (status.build === 'mailhelp-multiscreen-20261116') {
        PYTHON_API = `http://127.0.0.1:${port}`;
        return PYTHON_API;
      }
    } catch { /* Try the next local API port. */ }
  }
  throw new Error('No current Mailhelp Python service was found on local ports 8005–8009. Start Mailhelp.command, then try again.');
}

// Transparent phrase rules for a first prototype. Matching is case-insensitive
// and uses word boundaries when the phrase starts or ends with a word character.
const rules = [
  { phrase: 'verify your account', type: 'scam', weight: 3, reason: 'Asks you to verify account access' },
  { phrase: 'confirm your password', type: 'scam', weight: 4, reason: 'Requests a password' },
  { phrase: 'share your password', type: 'scam', weight: 4, reason: 'Requests a password' },
  { phrase: 'social security number', type: 'scam', weight: 4, reason: 'Requests sensitive identity information' },
  { phrase: 'one-time code', type: 'scam', weight: 4, reason: 'Requests a security code' },
  { phrase: 'one time code', type: 'scam', weight: 4, reason: 'Requests a security code' },
  { phrase: 'gift cards', type: 'scam', weight: 3, reason: 'Gift card payment is a common scam signal' },
  { phrase: 'wire transfer', type: 'scam', weight: 3, reason: 'Requests an unusual payment method' },
  { phrase: 'crypto wallet', type: 'scam', weight: 3, reason: 'Mentions cryptocurrency payment' },
  { phrase: 'urgent action required', type: 'scam', weight: 2, reason: 'Creates pressure to act quickly' },
  { phrase: 'account will be suspended', type: 'scam', weight: 3, reason: 'Threatens account suspension' },
  { phrase: 'click here immediately', type: 'scam', weight: 2, reason: 'Pressures you to follow a link' },
  { phrase: 'unclaimed prize', type: 'spam', weight: 2, reason: 'Prize claim language is often unsolicited' },
  { phrase: 'you have won', type: 'spam', weight: 2, reason: 'Unexpected winnings can signal spam' },
  { phrase: 'limited time offer', type: 'spam', weight: 1, reason: 'Promotional urgency language' },
  { phrase: 'act now', type: 'spam', weight: 1, reason: 'Promotional urgency language' },
  { phrase: 'free gift', type: 'spam', weight: 1, reason: 'Common unsolicited promotion phrase' },
  { phrase: 'unsubscribe', type: 'spam', weight: 0, reason: 'Often appears in mailing lists' },
  { phrase: '100% free', type: 'spam', weight: 2, reason: 'Common unsolicited promotion phrase' },
  { phrase: 'congratulations', type: 'spam', weight: 1, reason: 'Can appear in unsolicited prize messages' },
];

function findMatches(text) {
  const lower = text.toLowerCase();
  return rules.filter(rule => {
    const escaped = rule.phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
    return new RegExp(`(^|[^a-z0-9])${escaped}($|[^a-z0-9])`, 'i').test(lower);
  });
}

// An extractive, browser-only summary: select the first substantive sentences.
// This keeps the message private and avoids presenting a heuristic as generative AI.
function summarizeEmail(subject, body) {
  const cleaned = String(body || '')
    .replace(/\r/g, '\n')
    .split(/\n(?:(?:On .{3,120}wrote:)|(?:-{2,}\s*Original Message\s*-{2,})|(?:From:\s*[^\n]+))\s*\n/i)[0]
    .replace(/https?:\/\/\S+/gi, 'a link')
    .trim();
  const ignored = /^(hi|hello|dear|thanks|thank you|best|regards|sincerely|cheers|yours)[\s,!.:;-]*$/i;
  const sentences = (cleaned.match(/[^.!?\n]+[.!?]?/g) || [])
    .map(sentence => sentence.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').trim())
    .filter(sentence => sentence.length > 24 && !ignored.test(sentence) && !/^sent from my /i.test(sentence));
  if (!sentences.length) return cleaned ? cleaned.slice(0, 240).trim() : (subject ? `The message is about: ${subject}.` : 'No readable message text was available to summarize.');
  let summary = sentences.slice(0, 2).join(' ');
  if (summary.length > 280) summary = `${summary.slice(0, 277).trimEnd()}…`;
  return summary;
}

function analyze() {
  const text = `${subjectInput.value}\n${bodyInput.value}`.trim();
  if (!bodyInput.value.trim()) {
    bodyInput.focus();
    bodyInput.setCustomValidity('Paste the email content first.');
    bodyInput.reportValidity();
    bodyInput.addEventListener('input', () => bodyInput.setCustomValidity(''), { once: true });
    return;
  }

  const result = classify(text);
  result.summary = summarizeEmail(subjectInput.value, bodyInput.value);
  showResult(result.kind, result.matches, result);
}

function classify(text) {
  const matches = findMatches(text);
  const scamScore = matches.filter(m => m.type === 'scam').reduce((sum, m) => sum + m.weight, 0);
  const spamScore = matches.filter(m => m.type === 'spam').reduce((sum, m) => sum + m.weight, 0);
  let kind = 'ham';
  if (scamScore >= 3) kind = 'scam';
  else if (spamScore >= 2 || scamScore > 0) kind = 'spam';
  const score = kind === 'scam' ? scamScore : kind === 'spam' ? Math.max(spamScore, scamScore) : 0;
  const strength = score >= 4 ? 'Strong' : score >= 2 ? 'Moderate' : 'Weak';
  const review = kind === 'ham' || (scamScore > 0 && scamScore < 3) || (spamScore > 0 && scamScore > 0 && Math.abs(spamScore - scamScore) <= 1);
  return { kind, matches, spamScore, scamScore, strength, review };
}

function showResult(kind, matches, assessment = {}) {
  const config = {
    ham: { label: 'Ham', sub: 'No strong risk signals found', badge: 'LOW RISK', icon: '✓', summary: 'This email did not match the high-risk phrases in this starter checker. That does not prove the sender or links are safe.' },
    spam: { label: 'Spam', sub: 'Unsolicited-message patterns found', badge: 'CAUTION', icon: '!', summary: 'This email contains language often found in unsolicited or promotional messages. Check the sender and links before responding.' },
    scam: { label: 'Scam', sub: 'High-risk scam patterns found', badge: 'HIGH CAUTION', icon: '!', summary: 'This email includes requests or pressure tactics often used in phishing and scams. Don’t share passwords, codes, or payment details.' },
  }[kind];

  emptyState.hidden = true;
  resultState.hidden = false;
  resultState.className = `result-state ${kind}`;
  document.querySelector('#verdictIcon').textContent = config.icon;
  document.querySelector('#verdictLabel').textContent = config.label;
  document.querySelector('#verdictSub').textContent = config.sub;
  document.querySelector('#confidence').textContent = config.badge;
  document.querySelector('#summary').textContent = config.summary;
  document.querySelector('#mailSummary').textContent = assessment.summary || 'No readable message text was available to summarize.';
  document.querySelector('#ruleStrength').textContent = `Rule signal: ${(assessment.strength || (kind === 'ham' ? 'Weak' : 'Moderate')).toLowerCase()}`;
  const reviewStatus = document.querySelector('#reviewStatus');
  reviewStatus.hidden = !assessment.review;
  reviewStatus.textContent = 'Needs review';

  const list = document.querySelector('#signalList');
  list.replaceChildren();
  const scoredMatches = matches.filter(m => m.weight > 0);
  document.querySelector('#signalCount').textContent = `${scoredMatches.length} FOUND`;
  document.querySelector('#noSignals').hidden = scoredMatches.length > 0;
  scoredMatches.forEach(match => {
    const row = document.createElement('div');
    row.className = `signal ${match.type}`;
    const word = document.createElement('span');
    word.className = 'signal-word';
    word.textContent = match.phrase;
    const reason = document.createElement('span');
    reason.className = 'signal-reason';
    reason.textContent = match.reason;
    row.append(word, reason);
    list.append(row);
  });
}

const emailDialog = document.querySelector('#emailDialog');
let currentDetailEmail = null;
const REVIEW_QUEUE_KEY = 'mailhelp.reviewQueue.v1';

function openEmailDetail(email) {
  currentDetailEmail = { ...email };
  const assessmentMatches = email.matches || (email.signals || []).map(phrase => ({ phrase, weight: 1, type: email.kind, reason: 'Matched keyword signal' }));
  showResult(email.kind, assessmentMatches, {
    summary: email.summary || summarizeEmail(email.subject, email.body),
    strength: email.strength,
    review: email.review,
  });
  document.querySelector('#detailSubject').textContent = email.subject || '(No subject)';
  document.querySelector('#detailSender').textContent = email.sender || 'Sender unavailable';
  document.querySelector('#detailBody').textContent = email.body || '(No message text was available.)';
  document.querySelector('#detailSummary').textContent = email.summary || summarizeEmail(email.subject, email.body);
  const category = document.querySelector('#detailCategory');
  category.className = `category-pill ${email.kind}`;
  category.textContent = email.kind[0].toUpperCase() + email.kind.slice(1);
  const signals = document.querySelector('#detailSignals');
  signals.replaceChildren();
  const phrases = assessmentMatches;
  document.querySelector('#detailSignalsSection').hidden = phrases.length === 0;
  document.querySelector('#detailReview').textContent = email.review ? `Needs review · ${email.strength || 'Weak'} rule signal` : `${email.strength || 'Moderate'} rule signal`;
  phrases.filter(match => match.weight === undefined || match.weight > 0).forEach(match => {
    const item = document.createElement('div');
    item.className = 'detail-signal-item';
    const chip = document.createElement('span');
    chip.className = `detail-signal ${email.kind}`;
    chip.textContent = match.phrase;
    const reason = document.createElement('span');
    reason.textContent = match.reason || 'This phrase contributed to the rule-based result.';
    item.append(chip, reason);
    signals.append(item);
  });
  if (!emailDialog.open) emailDialog.showModal();
}

function closeEmailDetail() {
  if (emailDialog.open) emailDialog.close();
}

document.querySelector('#closeEmailDialog').addEventListener('click', closeEmailDetail);
document.querySelector('#closeEmailDialogBottom').addEventListener('click', closeEmailDetail);
emailDialog.addEventListener('click', event => { if (event.target === emailDialog) closeEmailDetail(); });
document.querySelector('#saveToReviewQueue').addEventListener('click', () => {
  if (!currentDetailEmail) return;
  const id = globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const queue = loadReviewQueue();
  if (queue.length >= 200) {
    document.querySelector('#queueActionStatus').textContent = 'Queue limit reached. Remove some saved messages first.';
    return;
  }
  queue.unshift({
    id, sender: currentDetailEmail.sender || '', subject: currentDetailEmail.subject || '',
    body: currentDetailEmail.body || '', kind: currentDetailEmail.kind || 'ham',
    summary: currentDetailEmail.summary || summarizeEmail(currentDetailEmail.subject, currentDetailEmail.body),
    signals: (currentDetailEmail.matches || []).map(match => match.phrase),
    corrected: '', note: '', savedAt: new Date().toISOString(),
  });
  if (saveReviewQueue(queue)) document.querySelector('#queueActionStatus').textContent = 'Saved on this device.';
});
document.querySelector('#copyMailSummary').addEventListener('click', async () => {
  const summary = document.querySelector('#detailSummary').textContent;
  try {
    await navigator.clipboard.writeText(summary);
    document.querySelector('#queueActionStatus').textContent = 'Summary copied.';
  } catch { document.querySelector('#queueActionStatus').textContent = 'Clipboard access is unavailable in this browser.'; }
});

const samples = {
  ham: { subject: 'Notes from our project check-in', body: 'Hi Maya,\n\nThanks for meeting today. I have attached the notes and the updated timeline. Let me know if Thursday afternoon works for a quick follow-up.\n\nBest,\nJordan' },
  spam: { subject: 'You have won a free gift!', body: 'Congratulations! You have won an unclaimed prize in our limited time offer. This is 100% free. Act now to claim your free gift.' },
  scam: { subject: 'Urgent action required: account will be suspended', body: 'Dear customer, urgent action required. Your account will be suspended unless you verify your account immediately. Click here immediately and confirm your password. For your protection, send your one-time code.' },
};

let batchRows = [];
let explorerSignal = '';
const csvFileInput = document.querySelector('#csvFile');
const batchStatus = document.querySelector('#batchStatus');
const batchResults = document.querySelector('#batchResults');

function setBatchStatus(message, isError = false) {
  batchStatus.hidden = !message;
  batchStatus.className = `batch-status${isError ? ' error' : ''}`;
  batchStatus.textContent = message;
}

async function analyzeCsvWithPython(csvText) {
  let response;
  try {
    const apiUrl = await resolvePythonApi();
    response = await fetch(`${apiUrl}/api/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'text/csv;charset=utf-8' },
      body: csvText,
    });
  } catch {
    throw new Error('Python analysis is not running or is an older version. Start Mailhelp with Start Mailhelp.command, then try again.');
  }
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Python could not analyze this CSV.');
  return result;
}

function renderBatchResults(filename, chartData) {
  const counts = { ham: 0, spam: 0, scam: 0 };
  batchRows.forEach(row => { counts[row.kind] += 1; });
  document.querySelector('#batchTitle').textContent = filename;
  document.querySelector('#totalCount').textContent = batchRows.length.toLocaleString();
  document.querySelector('#hamCount').textContent = counts.ham.toLocaleString();
  document.querySelector('#spamCount').textContent = counts.spam.toLocaleString();
  document.querySelector('#scamCount').textContent = counts.scam.toLocaleString();
  document.querySelector('#pythonCategoryChart').src = chartData;

  const labeledRows = batchRows.filter(row => row.correct !== null);
  const accuracyCard = document.querySelector('#accuracyCard');
  const errorCard = document.querySelector('#errorCard');
  const metricNote = document.querySelector('#metricNote');
  accuracyCard.hidden = labeledRows.length === 0;
  errorCard.hidden = labeledRows.length === 0;
  metricNote.hidden = labeledRows.length === 0;
  if (labeledRows.length) {
    const correctCount = labeledRows.filter(row => row.correct).length;
    document.querySelector('#accuracyValue').textContent = `${Math.round(correctCount / labeledRows.length * 100)}%`;
    document.querySelector('#accuracyDetail').textContent = `${correctCount}/${labeledRows.length} labels matched`;
    document.querySelector('#errorValue').textContent = `${labeledRows.length - correctCount}`;
    metricNote.textContent = filename === 'sample_emails.csv'
      ? 'These included examples were written to demonstrate the rules. Their label match is not a measure of real-world accuracy.'
      : 'Label match compares predictions with the expected_category labels in this file. It is a dataset metric, not a guarantee of real-world performance.';
  }

  const displayLimit = 500;
  const tableBody = document.querySelector('#resultsBody');
  tableBody.replaceChildren();
  batchRows.slice(0, displayLimit).forEach(row => {
    const tr = document.createElement('tr');
    tr.className = 'clickable-row';
    tr.tabIndex = 0;
    tr.setAttribute('role', 'button');
    tr.setAttribute('aria-label', `Open email: ${row.subject || 'no subject'}`);
    const openRow = () => openEmailDetail(row);
    tr.addEventListener('click', openRow);
    tr.addEventListener('keydown', event => {
      if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); openRow(); }
    });
    const addCell = (value, className = '') => {
      const td = document.createElement('td');
      td.textContent = value || '—';
      if (className) td.className = className;
      tr.append(td);
      return td;
    };
    addCell(row.subject || row.body.slice(0, 90));
    addCell(row.sender);
    const prediction = document.createElement('td');
    tr.append(prediction);
    const pill = document.createElement('span');
    pill.className = `category-pill ${row.kind}`;
    pill.textContent = row.kind[0].toUpperCase() + row.kind.slice(1);
    prediction.append(pill);
    const strength = document.createElement('td');
    strength.textContent = row.strength;
    tr.append(strength);
    const review = document.createElement('td');
    review.textContent = row.review ? 'Needs review' : '—';
    if (row.review) review.className = 'needs-review-cell';
    tr.append(review);
    addCell(row.signals.join(', '), 'table-signals');
    const expected = document.createElement('td');
    tr.append(expected);
    if (row.expected) {
      const status = document.createElement('span');
      status.className = row.correct ? 'expected-match' : 'expected-miss';
      status.textContent = `${row.expected[0].toUpperCase()}${row.expected.slice(1)}${row.correct ? ' ✓' : ' · mismatch'}`;
      expected.append(status);
    }
    tableBody.append(tr);
  });
  document.querySelector('#resultsNote').textContent = batchRows.length > displayLimit
    ? `Showing first ${displayLimit} of ${batchRows.length.toLocaleString()} emails · download includes all rows`
    : `${batchRows.length.toLocaleString()} email${batchRows.length === 1 ? '' : 's'} · predictions and matching keywords`;
  batchResults.hidden = false;
  refreshDataScreens();
}

let datasetRequest = 0;
async function loadDataset(source, origin = 'lab') {
  const request = ++datasetRequest;
  const uploaded = source instanceof File;
  const name = uploaded ? source.name : source.split('/').pop();
  setBatchStatus('Analyzing ' + name + '…');
  try {
    let csv;
    if (uploaded) {
      if (source.size > 5 * 1024 * 1024) throw new Error('Please choose a CSV smaller than 5 MB.');
      csv = await source.text();
    } else {
      const response = await fetch(source);
      if (!response.ok) throw new Error('Could not open ' + name);
      csv = await response.text();
    }
    if (request !== datasetRequest) return;
    const result = await analyzeCsvWithPython(csv);
    if (request !== datasetRequest) return;
    explorerSignal = '';
    batchRows = result.rows.map(row => ({ ...row, summary: summarizeEmail(row.subject, row.body) }));
    document.querySelector('#fileName').textContent = name;
    renderBatchResults(name, result.chart);
    document.dispatchEvent(new CustomEvent('mailhelp:dataset', { detail: origin }));
    setBatchStatus('Analyzed ' + batchRows.length + ' emails from ' + name + '.');
    return result;
  } catch (error) {
    if (request !== datasetRequest) return;
    setBatchStatus(error.message, true);
    return { error: error.message };
  }
}
csvFileInput.addEventListener('change', () => {
  if (csvFileInput.files[0]) loadDataset(csvFileInput.files[0]);
});
document.querySelector('#runSampleData').addEventListener('click', () => loadDataset('sample_emails.csv'));
document.querySelectorAll('[data-dataset]').forEach(button => {
  button.addEventListener('click', () => loadDataset(button.dataset.dataset));
});

function csvCell(value) {
  const text = String(value ?? '');
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

document.querySelector('#downloadResults').addEventListener('click', () => {
  if (!batchRows.length) return;
  const output = [['sender', 'subject', 'body', 'mail_summary', 'predicted_category', 'rule_signal_strength', 'needs_review', 'keyword_signals', 'expected_category', 'correct']];
  batchRows.forEach(row => output.push([row.sender, row.subject, row.body, row.summary, row.kind, row.strength, row.review, row.signals.join('; '), row.expected, row.correct === null ? '' : String(row.correct)]));
  const blob = new Blob([output.map(line => line.map(csvCell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = 'mailhelp-analysis-results.csv';
  link.click();
  URL.revokeObjectURL(link.href);
});

bodyInput.addEventListener('input', () => { charCount.textContent = `${bodyInput.value.length.toLocaleString()} / 12,000 characters`; });
analyzeBtn.addEventListener('click', analyze);
document.querySelectorAll('[data-sample]').forEach(button => button.addEventListener('click', () => {
  const sample = samples[button.dataset.sample];
  subjectInput.value = sample.subject;
  bodyInput.value = sample.body;
  charCount.textContent = `${bodyInput.value.length.toLocaleString()} / 12,000 characters`;
  analyze();
}));
clearBtn.addEventListener('click', () => {
  subjectInput.value = '';
  bodyInput.value = '';
  charCount.textContent = '0 / 12,000 characters';
  resultState.hidden = true;
  emptyState.hidden = false;
  bodyInput.focus();
});
bodyInput.addEventListener('keydown', event => { if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') analyze(); });

// Gmail access is requested only after the user presses Connect. The short-lived
// access token remains in memory and is never saved in local storage or sent to a server.
let gmailSearchRows = null;
let gmailAccessToken = null;
let gmailTokenClient = null;
const gmailStatus = document.querySelector('#gmailStatus');
const gmailInbox = document.querySelector('#gmailInbox');
const gmailMessages = document.querySelector('#gmailMessages');

function connectGmail() {
  if (!window.MAILGUARD_GOOGLE_CLIENT_ID || window.MAILGUARD_GOOGLE_CLIENT_ID.includes('PASTE_')) {
    gmailStatus.textContent = 'Add your Google OAuth client ID to config.js, then open this app from localhost.';
    document.querySelector('#connectGmail').textContent = 'Setup needed';
    return;
  }
  if (!window.google?.accounts?.oauth2) {
    gmailStatus.textContent = 'Google sign-in is still loading. Please try again in a moment.';
    return;
  }
  gmailTokenClient = window.google.accounts.oauth2.initTokenClient({
    client_id: window.MAILGUARD_GOOGLE_CLIENT_ID,
    scope: 'https://www.googleapis.com/auth/gmail.readonly',
    callback: async response => {
      if (response.error) {
        gmailStatus.textContent = `Google authorization failed: ${response.error}`;
        return;
      }
      gmailAccessToken = response.access_token;
      document.querySelector('#connectGmail').textContent = 'Connected';
      document.querySelector('.gmail-card div:nth-child(2) span').textContent = 'Connected · read-only';
      document.querySelector('.status-dot').style.background = '#27a58e';
      await loadGmailMessages();
    },
  });
  gmailTokenClient.requestAccessToken({ prompt: '' });
}

async function gmailRequest(path) {
  const response = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/${path}`, {
    headers: { Authorization: `Bearer ${gmailAccessToken}` },
  });
  if (!response.ok) throw new Error(response.status === 401 ? 'Your Gmail access expired. Connect again.' : `Gmail API error (${response.status}). Check that Gmail API is enabled.`);
  return response.json();
}

function decodeBody(data) {
  if (!data) return '';
  const normalized = data.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(normalized);
  const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

function extractMessage(payload) {
  const headers = payload.headers || [];
  const subject = headers.find(h => h.name.toLowerCase() === 'subject')?.value || '(No subject)';
  const from = headers.find(h => h.name.toLowerCase() === 'from')?.value || 'Unknown sender';
  let body = '';
  function visit(part) {
    if (part.mimeType === 'text/plain' && part.body?.data && !body) body = decodeBody(part.body.data);
    (part.parts || []).forEach(visit);
  }
  visit(payload);
  if (!body && payload.body?.data) body = decodeBody(payload.body.data);
  return { subject, from, body: body.slice(0, 12000) };
}

async function loadGmailMessages() {
  gmailStatus.textContent = 'Loading recent messages…';
  document.querySelector('#refreshGmail').disabled = true;
  try {
    const list = await gmailRequest('messages?maxResults=15&labelIds=INBOX');
    const items = await Promise.all((list.messages || []).map(async item => {
      const full = await gmailRequest(`messages/${encodeURIComponent(item.id)}?format=full`);
      return { id: item.id, ...extractMessage(full.payload), snippet: full.snippet || '' };
    }));
    gmailMessages.replaceChildren();
    if (!items.length) {
      gmailMessages.textContent = 'No recent inbox messages found.';
    }
    gmailSearchRows = items.map(message => {
      const messageText = message.body || message.snippet;
      const result = classify(`${message.subject}\n${messageText}`);
      const row = document.createElement('button');
      row.type = 'button';
      row.className = `gmail-message ${result.kind}`;
      const details = document.createElement('span');
      details.className = 'gmail-message-details';
      const subject = document.createElement('strong');
      subject.textContent = message.subject;
      const sender = document.createElement('small');
      sender.textContent = message.from;
      const snippet = document.createElement('span');
      snippet.className = 'gmail-snippet';
      snippet.textContent = message.snippet;
      details.append(subject, sender, snippet);
      const verdict = document.createElement('span');
      verdict.className = `message-verdict ${result.kind}`;
      verdict.textContent = result.kind === 'ham' ? 'Ham' : result.kind === 'spam' ? 'Spam' : 'Scam';
      row.append(details, verdict);
      const email = {
        sender: message.from,
        subject: message.subject,
        body: messageText,
        kind: result.kind,
        summary: summarizeEmail(message.subject, messageText || message.snippet),
        matches: result.matches,
        strength: result.strength,
        review: result.review,
      };
      row.addEventListener('click', () => openEmailDetail(email));
      gmailMessages.append(row);
      return email;
    });
    document.dispatchEvent(new Event('mailhelp:gmail'));
    gmailStatus.textContent = 'Connected · read-only · showing up to 15 recent inbox messages';
    gmailInbox.hidden = false;
  } catch (error) {
    gmailStatus.textContent = error.message;
    if (error.message.includes('expired')) {
      gmailAccessToken = null;
      gmailSearchRows = null;
      document.dispatchEvent(new Event('mailhelp:gmail'));
      document.querySelector('#connectGmail').textContent = 'Reconnect Gmail';
      document.querySelector('.gmail-card div:nth-child(2) span').textContent = 'Access expired';
      document.querySelector('.status-dot').style.background = '#b8c0c6';
    }
  } finally {
    document.querySelector('#refreshGmail').disabled = false;
  }
}

document.querySelector('#connectGmail').addEventListener('click', connectGmail);
document.querySelector('#refreshGmail').addEventListener('click', loadGmailMessages);

// Show the included demonstration chart immediately when the interface opens.
document.querySelector('#runSampleData').click();

// Screen routing keeps the app local and turns the project into a multi-page workspace.
const pages = [...document.querySelectorAll('.app-page')];
const pageNames = new Set(pages.map(page => page.id.replace('page-', '')));
function activatePage(name, updateHash = true) {
  if (!pageNames.has(name)) name = 'dashboard';
  pages.forEach(page => page.classList.toggle('active', page.id === `page-${name}`));
  document.querySelectorAll('.nav-item[data-page]').forEach(link => link.classList.toggle('active', link.dataset.page === name));
  for (const group of document.querySelectorAll('details.nav-group')) {
    group.open = Boolean(group.querySelector('[data-page="' + name + '"]'));
  }
  document.querySelector('#mobilePage').value = name;
  const active = document.querySelector(`#page-${name}`);
  document.querySelector('#pageTitle').textContent = active?.dataset.title || 'Overview';
  if (updateHash && location.hash !== `#${name}`) history.replaceState(null, '', `#${name}`);
  window.scrollTo({ top: 0, behavior: 'smooth' });
  if (name === 'settings') checkApiHealth();
}
document.querySelectorAll('.nav-item[data-page]').forEach(link => link.addEventListener('click', event => {
  event.preventDefault(); activatePage(link.dataset.page);
}));
document.querySelectorAll('[data-go-page]').forEach(button => button.addEventListener('click', () => activatePage(button.dataset.goPage)));
document.querySelectorAll('.brand,.mobile-brand').forEach(link => link.addEventListener('click', event => { event.preventDefault(); activatePage('dashboard'); }));
const initialPage = location.hash.slice(1);
activatePage(pageNames.has(initialPage) ? initialPage : (initialPage === 'batch-analysis' ? 'dataset' : initialPage === 'how-it-works' ? 'method' : 'dashboard'), false);

function appendTextCell(row, value, className = '') {
  const cell = document.createElement('td'); cell.textContent = value || '—';
  if (className) cell.className = className;
  row.append(cell); return cell;
}
function wireEmailRow(tr, email) {
  tr.tabIndex = 0; tr.setAttribute('aria-label', `Open email: ${email.subject || 'no subject'}`);
  const open = () => openEmailDetail(email);
  tr.addEventListener('click', open);
  tr.addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); open(); } });
}
function renderExplorer() {
  const chip = document.querySelector('#activeSignal');
  chip.hidden = !explorerSignal;
  chip.textContent = 'Matched signal: ' + explorerSignal + ' ×';
  chip.setAttribute('aria-label', 'Clear matched signal filter: ' + explorerSignal);
  const tbody = document.querySelector('#explorerRows'); tbody.replaceChildren();
  const rows = getFilteredRows();
  const reviewOnly = document.querySelector('#reviewOnly').checked;
  document.querySelector('#explorerCount').textContent = batchRows.length
    ? `Showing ${rows.length.toLocaleString()} of ${batchRows.length.toLocaleString()} emails${reviewOnly ? ' · review queue only' : ''}`
    : 'Run a dataset analysis to explore rows.';
  rows.slice(0, 500).forEach(email => {
    const tr = document.createElement('tr');
    appendTextCell(tr, email.subject || email.body?.slice(0, 70)); appendTextCell(tr, email.sender);
    const pillCell = document.createElement('td'); const pill = document.createElement('span');
    pill.className = `category-pill ${email.kind}`; pill.textContent = email.kind[0].toUpperCase() + email.kind.slice(1); pillCell.append(pill); tr.append(pillCell);
    appendTextCell(tr, email.strength); appendTextCell(tr, email.review ? 'Needs review' : '—');
    appendTextCell(tr, (email.signals || []).join(', '), 'table-signals'); wireEmailRow(tr, email); tbody.append(tr);
  });
  if (rows.length > 500) document.querySelector('#explorerCount').textContent += ' · showing first 500 for performance';
}
function getFilteredRows() {
  const query = document.querySelector('#explorerSearch').value.trim().toLowerCase();
  const category = document.querySelector('#explorerCategory').value;
  const reviewOnly = document.querySelector('#reviewOnly').checked;
  return batchRows.filter(row => {
    const haystack = [row.subject, row.sender, row.body, ...(row.signals || [])].join(' ').toLowerCase();
    return (!explorerSignal || row.signals.includes(explorerSignal)) && (!query || haystack.includes(query)) && (category === 'all' || row.kind === category) && (!reviewOnly || row.review);
  });
}
function pct(n, d) { return d ? `${(100 * n / d).toFixed(1)}%` : '—'; }
function renderEvaluation() {
  const classes = ['ham', 'spam', 'scam'];
  const labeled = batchRows.filter(row => classes.includes(row.expected));
  const empty = document.querySelector('#evaluationEmpty'); const content = document.querySelector('#evaluationContent');
  empty.hidden = labeled.length > 0; content.hidden = labeled.length === 0;
  if (!labeled.length) return;
  const matrix = Object.fromEntries(classes.map(actual => [actual, Object.fromEntries(classes.map(predicted => [predicted, 0]))]));
  labeled.forEach(row => matrix[row.expected][classes.includes(row.kind) ? row.kind : 'ham']++);
  const totalCorrect = classes.reduce((sum, label) => sum + matrix[label][label], 0);
  const metrics = classes.map(label => {
    const tp = matrix[label][label];
    const support = classes.reduce((sum, pred) => sum + matrix[label][pred], 0);
    const predicted = classes.reduce((sum, actual) => sum + matrix[actual][label], 0);
    const precision = predicted ? tp / predicted : 0;
    const recall = support ? tp / support : 0;
    const f1 = precision + recall ? (2 * precision * recall) / (precision + recall) : 0;
    return { label, precision, recall, f1, support };
  });
  document.querySelector('#evalAccuracy').textContent = pct(totalCorrect, labeled.length);
  document.querySelector('#evalLabeled').textContent = labeled.length.toLocaleString();
  document.querySelector('#evalMacroF1').textContent = `${(100 * metrics.reduce((sum, m) => sum + m.f1, 0) / classes.length).toFixed(1)}%`;
  const confusion = document.querySelector('#confusionRows'); confusion.replaceChildren();
  classes.forEach(actual => {
    const tr = document.createElement('tr'); const head = document.createElement('td'); head.className = 'metric-label'; head.textContent = actual.toUpperCase(); tr.append(head);
    classes.forEach(predicted => appendTextCell(tr, matrix[actual][predicted].toLocaleString())); confusion.append(tr);
  });
  const metricBody = document.querySelector('#classMetrics'); metricBody.replaceChildren();
  metrics.forEach(metric => {
    const tr = document.createElement('tr'); appendTextCell(tr, metric.label[0].toUpperCase() + metric.label.slice(1));
    appendTextCell(tr, `${(metric.precision * 100).toFixed(1)}%`); appendTextCell(tr, `${(metric.recall * 100).toFixed(1)}%`);
    appendTextCell(tr, `${(metric.f1 * 100).toFixed(1)}%`); appendTextCell(tr, metric.support.toLocaleString()); metricBody.append(tr);
  });
}
function domainOf(sender) {
  const address = String(sender || '').match(/[A-Z0-9._%+-]+@([A-Z0-9.-]+\.[A-Z]{2,})/i);
  return address ? address[1].toLowerCase() : 'Unknown domain';
}
function renderSenders() {
  const groups = new Map();
  batchRows.forEach(row => {
    const domain = domainOf(row.sender);
    if (!groups.has(domain)) groups.set(domain, { domain, total: 0, ham: 0, spam: 0, scam: 0, review: 0 });
    const group = groups.get(domain); group.total++; group[row.kind]++; if (row.review) group.review++;
  });
  const empty = document.querySelector('#senderEmpty'), content = document.querySelector('#senderContent');
  const hasSender = batchRows.some(row => row.sender);
  empty.hidden = batchRows.length > 0 && hasSender; content.hidden = !(batchRows.length > 0 && hasSender);
  const tbody = document.querySelector('#senderRows'); tbody.replaceChildren();
  [...groups.values()].sort((a, b) => b.total - a.total).forEach(group => {
    const tr = document.createElement('tr'); appendTextCell(tr, group.domain); appendTextCell(tr, group.total.toLocaleString());
    appendTextCell(tr, group.ham.toLocaleString()); appendTextCell(tr, group.spam.toLocaleString()); appendTextCell(tr, group.scam.toLocaleString()); appendTextCell(tr, group.review.toLocaleString()); tbody.append(tr);
  });
}
function drawBars(targetId, values, colorKey) {
  const target = document.querySelector(`#${targetId}`); target.replaceChildren();
  const max = Math.max(1, ...Object.values(values));
  Object.entries(values).forEach(([label, value]) => {
    const row = document.createElement('div'); row.className = 'bar-row';
    const name = document.createElement('span'); name.textContent = label[0].toUpperCase() + label.slice(1);
    const track = document.createElement('div'); track.className = 'bar-track';
    const fill = document.createElement('div'); fill.className = `bar-fill ${colorKey(label)}`; fill.style.width = `${value ? Math.max(2, value / max * 100) : 0}%`; track.append(fill);
    const number = document.createElement('strong'); number.className = 'bar-value'; number.textContent = value.toLocaleString();
    row.append(name, track, number); target.append(row);
  });
}
function renderAnalytics() {
  document.querySelector('#analyticsEmpty').hidden = batchRows.length > 0;
  const counts = Object.fromEntries(['ham', 'spam', 'scam'].map(kind => [kind, batchRows.filter(row => row.kind === kind).length]));
  const strengths = Object.fromEntries(['strong', 'moderate', 'weak'].map(value => [value, batchRows.filter(row => String(row.strength).toLowerCase() === value).length]));
  drawBars('distributionChart', counts, label => label); drawBars('strengthChart', strengths, label => label);
}
function renderSignals() {
  const query = document.querySelector('#signalSearch').value.trim().toLowerCase();
  const category = document.querySelector('#signalCategory').value;
  const tbody = document.querySelector('#signalRows'); tbody.replaceChildren();
  rules.filter(rule => (category === 'all' || rule.type === category) && (!query || `${rule.phrase} ${rule.reason}`.toLowerCase().includes(query)))
    .forEach(rule => {
      const tr = document.createElement('tr'); appendTextCell(tr, rule.phrase);
      const typeCell = document.createElement('td'); const pill = document.createElement('span'); pill.className = `category-pill ${rule.type}`; pill.textContent = rule.type[0].toUpperCase() + rule.type.slice(1); typeCell.append(pill); tr.append(typeCell);
      appendTextCell(tr, rule.weight); appendTextCell(tr, rule.reason); tbody.append(tr);
    });
}
document.querySelector('#activeSignal').addEventListener('click', () => {
  explorerSignal = '';
  renderExplorer();
  document.querySelector('#explorerSearch').focus();
});

function showSignalMatches(phrase) {
  explorerSignal = phrase;
  document.querySelector('#explorerSearch').value = '';
  document.querySelector('#explorerCategory').value = 'all';
  document.querySelector('#reviewOnly').checked = false;
  renderExplorer();
  activatePage('explorer');
  document.querySelector('#activeSignal').focus();
}

function renderDatasetInsights() {
  const frequency = new Map();
  for (const row of batchRows) {
    for (const signal of row.signals) frequency.set(signal, (frequency.get(signal) || 0) + 1);
  }
  const ranked = [...frequency].sort((a, b) => b[1] - a[1]).slice(0, 5);
  const signals = document.querySelector('#topSignals');
  signals.replaceChildren();
  for (const [phrase, count] of ranked) {
    const rule = rules.find(item => item.phrase === phrase);
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'signal-drill ' + (rule?.type || '');
    const label = document.createElement('strong');
    label.textContent = phrase;
    const total = document.createElement('span');
    total.textContent = count + (count === 1 ? ' email' : ' emails') + ' →';
    const track = document.createElement('span');
    track.className = 'signal-meter';
    const fill = document.createElement('i');
    fill.style.width = (100 * count / ranked[0][1]) + '%';
    track.append(fill);
    track.setAttribute('aria-hidden', 'true');
    button.append(label, total, track);
    button.addEventListener('click', () => showSignalMatches(phrase));
    signals.append(button);
  }
  if (!ranked.length) signals.textContent = 'No weighted phrases in the current results.';
  const list = document.querySelector('#inspectMessages');
  list.replaceChildren();
  const examples = batchRows.filter(row => row.correct === false || row.kind === 'scam' || row.review);
  const priority = row => row.correct === false ? 0 : row.kind === 'scam' ? 1 : 2;
  examples.sort((a, b) => priority(a) - priority(b));
  document.querySelector('#inspectCaption').textContent = examples.length
    ? 'Showing up to four messages, with label disagreements first.'
    : 'No messages flagged for inspection.';
  for (const row of examples.slice(0, 4)) {
    const button = document.createElement('button');
    button.className = 'inspect-row';
    const title = document.createElement('strong');
    title.textContent = row.subject || 'Untitled message';
    const detail = document.createElement('span');
    detail.textContent = row.correct === false ? 'Expected ' + row.expected + ' · predicted ' + row.kind : 'Predicted ' + row.kind;
    button.append(title, detail);
    button.addEventListener('click', () => openEmailDetail(row));
    list.append(button);
  }
  const labeled = batchRows.filter(row => row.expected).length;
  document.querySelector('#qualitySummary').textContent = batchRows.length
    ? labeled + ' of ' + batchRows.length + ' messages have evaluation labels. Missing subjects: ' +
      batchRows.filter(row => !row.subject).length + '. Missing senders: ' + batchRows.filter(row => !row.sender).length + '.'
    : 'Load a CSV to inspect label coverage and missing fields.';
}
function refreshDataScreens() {
  const counts = Object.fromEntries(['ham', 'spam', 'scam'].map(kind => [kind, batchRows.filter(row => row.kind === kind).length]));
  document.querySelector('#overviewTotal').textContent = batchRows.length.toLocaleString();
  document.querySelector('#overviewHam').textContent = counts.ham.toLocaleString();
  document.querySelector('#overviewSpam').textContent = counts.spam.toLocaleString();
  document.querySelector('#overviewScam').textContent = counts.scam.toLocaleString();
  renderDatasetInsights(); renderExplorer(); renderEvaluation(); renderSenders(); renderAnalytics(); renderSignals(); renderReviewQueue();
}
['explorerSearch', 'explorerCategory', 'reviewOnly'].forEach(id => document.querySelector(`#${id}`).addEventListener('input', renderExplorer));
['signalSearch', 'signalCategory'].forEach(id => document.querySelector(`#${id}`).addEventListener('input', renderSignals));
async function checkApiHealth() {
  const label = document.querySelector('#apiHealthLabel'), detail = document.querySelector('#apiHealthDetail');
  label.textContent = 'Checking service status';
  try {
    const apiUrl = await resolvePythonApi();
    const response = await fetch(`${apiUrl}/api/health`, { cache: 'no-store' });
    const status = await response.json(); label.textContent = 'Python analysis service is running'; detail.textContent = `${status.engine || 'Local analysis API ready'} · ${apiUrl}`;
  } catch { label.textContent = 'Python analysis service is unavailable'; detail.textContent = 'Start Mailhelp.command to enable CSV analysis and charts.'; }
}
document.querySelector('#checkApiHealth').addEventListener('click', checkApiHealth);
document.querySelector('#exportFilteredRows').addEventListener('click', () => {
  const rows = getFilteredRows();
  if (!rows.length) return;
  downloadCsv('mailhelp-filtered-emails.csv', [
    ['sender','subject','body','mail_summary','predicted_category','rule_signal_strength','needs_review','keyword_signals','expected_category','correct'],
    ...rows.map(row => [row.sender,row.subject,row.body,row.summary,row.kind,row.strength,row.review,(row.signals || []).join('; '),row.expected,row.correct === null ? '' : String(row.correct)]),
  ]);
});
document.querySelector('#clearReviewQueue').addEventListener('click', () => {
  const queue = loadReviewQueue();
  if (!queue.length || !window.confirm(`Delete all ${queue.length} saved review messages from this browser?`)) return;
  localStorage.removeItem(REVIEW_QUEUE_KEY); renderReviewQueue();
});
document.querySelector('#exportReviewQueue').addEventListener('click', () => {
  const queue = loadReviewQueue(); if (!queue.length) return;
  downloadCsv('mailhelp-review-queue.csv', [
    ['sender','subject','body','summary','predicted_category','corrected_category','review_note','signals','saved_at'],
    ...queue.map(row => [row.sender,row.subject,row.body,row.summary,row.kind,row.corrected,row.note,(row.signals || []).join('; '),row.savedAt]),
  ]);
});
renderSignals();
renderReviewQueue();
checkApiHealth();

function loadReviewQueue() {
  try {
    const parsed = JSON.parse(localStorage.getItem(REVIEW_QUEUE_KEY) || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch { return []; }
}
function saveReviewQueue(queue) {
  try { localStorage.setItem(REVIEW_QUEUE_KEY, JSON.stringify(queue)); renderReviewQueue(); return true; }
  catch { document.querySelector('#queueActionStatus').textContent = 'Browser storage is full. Export or remove saved messages.'; return false; }
}
function renderReviewQueue() {
  const queue = loadReviewQueue();
  document.querySelector('#reviewQueueBadge').textContent = queue.length.toLocaleString();
  document.querySelector('#reviewQueueCount').textContent = `${queue.length.toLocaleString()} saved message${queue.length === 1 ? '' : 's'}`;
  document.querySelector('#reviewQueueEmpty').hidden = queue.length > 0;
  document.querySelector('#reviewQueueTable').hidden = queue.length === 0;
  const tbody = document.querySelector('#reviewQueueRows'); tbody.replaceChildren();
  queue.forEach(item => {
    const tr = document.createElement('tr');
    const mail = document.createElement('td');
    const openButton = document.createElement('button'); openButton.type = 'button'; openButton.className = 'queue-open'; openButton.textContent = item.subject || '(No subject)';
    openButton.addEventListener('click', () => openEmailDetail({ ...item, matches: (item.signals || []).map(phrase => ({ phrase, type: item.kind, weight: 1, reason: 'Saved review signal' })) }));
    const sender = document.createElement('small'); sender.textContent = item.sender || 'Sender unavailable'; mail.append(openButton, sender); tr.append(mail);
    appendTextCell(tr, item.kind[0].toUpperCase() + item.kind.slice(1));
    const correctedCell = document.createElement('td'); const select = document.createElement('select'); select.className = 'queue-select'; select.setAttribute('aria-label', 'Corrected category');
    [['','Not reviewed'],['ham','Ham'],['spam','Spam'],['scam','Scam']].forEach(([value,label]) => { const option = document.createElement('option'); option.value = value; option.textContent = label; select.append(option); });
    select.value = item.corrected || ''; select.addEventListener('change', () => updateQueueItem(item.id, { corrected: select.value })); correctedCell.append(select); tr.append(correctedCell);
    const noteCell = document.createElement('td'); const note = document.createElement('input'); note.className = 'queue-note'; note.type = 'text'; note.maxLength = 240; note.placeholder = 'Add a short note'; note.value = item.note || ''; note.setAttribute('aria-label', 'Reviewer note');
    note.addEventListener('change', () => updateQueueItem(item.id, { note: note.value })); noteCell.append(note); tr.append(noteCell);
    appendTextCell(tr, item.savedAt ? new Date(item.savedAt).toLocaleDateString() : '—');
    const action = document.createElement('td'); const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'text-button queue-remove'; remove.textContent = 'Remove'; remove.addEventListener('click', () => saveReviewQueue(loadReviewQueue().filter(row => row.id !== item.id))); action.append(remove); tr.append(action);
    tbody.append(tr);
  });
}
function updateQueueItem(id, changes) {
  saveReviewQueue(loadReviewQueue().map(item => item.id === id ? { ...item, ...changes } : item));
}
function downloadCsv(filename, rows) {
  const csv = rows.map(row => row.map(csvCell).join(',')).join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob); const link = document.createElement('a');
  link.href = url; link.download = filename; link.click(); URL.revokeObjectURL(url);
}

const comparisonButton = document.querySelector('#compareRun');
const comparisonThreshold = document.querySelector('#compareThreshold');
let comparisonMailboxes = [];

function renderComparison() {
  const threshold = Number(comparisonThreshold.value);
  const metrics = document.querySelector('#compareMetrics');
  const evidence = document.querySelector('#compareEvidence');
  metrics.replaceChildren();
  evidence.replaceChildren();

  for (const mailbox of comparisonMailboxes) {
    let correct = 0, missed = 0, falseAlerts = 0, changed = 0;
    for (const email of mailbox.rows) {
      const scores = { spam: 0, scam: 0 };
      for (const match of email.matches) scores[match.type] += match.weight;
      let predicted = 'ham';
      if (scores.scam >= threshold) predicted = 'scam';
      else if (scores.spam >= 2 || scores.scam > 0) predicted = 'spam';

      if (predicted === email.expected) correct++;
      if (email.expected === 'scam' && predicted !== 'scam') missed++;
      if (email.expected !== 'scam' && predicted === 'scam') falseAlerts++;
      if (predicted !== email.kind) changed++;
      if (predicted === email.expected && predicted === email.kind) continue;

      const tr = document.createElement('tr');
      for (const value of [mailbox.name, email.subject, email.expected, email.kind, predicted]) {
        appendTextCell(tr, value);
      }
      wireEmailRow(tr, email);
      evidence.append(tr);
    }
    const tr = document.createElement('tr');
    for (const value of [mailbox.name, correct + ' / ' + mailbox.rows.length, missed, falseAlerts, changed]) {
      appendTextCell(tr, String(value));
    }
    metrics.append(tr);
  }
  document.querySelector('#compareEmpty').hidden = evidence.childElementCount > 0;
}

comparisonThreshold.addEventListener('change', renderComparison);
comparisonButton.addEventListener('click', async () => {
  const status = document.querySelector('#compareStatus');
  comparisonButton.disabled = true;
  comparisonThreshold.disabled = true;
  try {
    const results = [];
    for (const [name, file] of [['Campus', 'campus_mail'], ['Finance', 'finance_threads']]) {
      status.textContent = 'Analyzing ' + name + ' mailbox…';
      const response = await fetch('datasets/' + file + '.csv');
      if (!response.ok) throw new Error('Could not load the ' + name + ' mailbox.');
      const result = await analyzeCsvWithPython(await response.text());
      results.push({ name, rows: result.rows });
    }
    comparisonMailboxes = results;
    renderComparison();
    document.querySelector('#compareResults').hidden = false;
    status.textContent = 'Both mailboxes are ready. Threshold changes apply only to this experiment.';
  } catch (error) {
    status.textContent = error.message;
  } finally {
    comparisonButton.disabled = false;
    comparisonThreshold.disabled = !comparisonMailboxes.length;
  }
});

document.querySelector('#mobilePage').addEventListener('change', event => activatePage(event.target.value));
