(() => {
  const el = id => document.getElementById(id);
  const toggle = el('botToggle'), panel = el('botPanel'), history = el('botHistory');
  const source = el('botSource'), input = el('botInput');
  let lastResults = null;
  let choosingDataset = false;
  const catalog = [...document.querySelectorAll('[data-dataset]')].map(button => {
    const title = button.closest('article').querySelector('h3').textContent;
    const aliases = [title.toLowerCase(), title.toLowerCase().split(' ')[0], ...(button.dataset.aliases || '').split(',')].filter(Boolean);
    return { title, file: button.dataset.dataset, aliases };
  });
  catalog.push({ title: 'Starter sample', file: 'sample_emails.csv', aliases: ['sample','starter'] });

  function offerDatasets(turn) {
    choosingDataset = true;
    say(turn, 'Choose a mailbox below, or reply with its name or number.');
    const choices = document.createElement('div');
    choices.className = 'bot-catalog';
    catalog.forEach((item, i) => {
      const button = say(choices, (i + 1) + '. ' + item.title, 'button');
      button.onclick = () => ask('Analyze ' + item.title);
    });
    turn.append(choices);
  }

  async function datasetCommand(q, question) {
    const list = /\b(?:list|available|which|what|show|choose|select)\b/.test(q) && /\bdata\s?sets\b/.test(q);
    const command = /\b(?:analy[sz]e|analyse|analysis|switch|load|use|select|choose|run)\b/.test(q);
    const numeric = q.match(/^(?:(?:analy[sz]e|choose|select|dataset|number|option)\s+)*(\d+)[.!?]?$/);
    const matches = catalog.map(item => ({item, length: Math.max(0, ...item.aliases.filter(alias => (' ' + q.replace(/[^a-z0-9]+/g, ' ') + ' ').includes(' ' + alias + ' ')).map(a => a.length))})).sort((a,b) => b.length - a.length);
    const named = matches[0].length ? matches[0].item : null;
    if (!(list || (choosingDataset && (named || numeric)) || (command && (named || numeric || /data\s?set/.test(q))) || /^data\s?sets$/.test(q))) return false;
    const turn = document.createElement('section');
    history.append(turn);
    say(turn, question, 'strong');
    input.value = '';
    const selected = numeric ? catalog[Number(numeric[1]) - 1] : named;
    if (list || !selected) {
      offerDatasets(turn);
    } else {
      choosingDataset = false;
      const reply = say(turn, '🔍 Analyzing ' + selected.title + '…');
      reply.className = 'bot-working';
      const result = await loadDataset(selected.file, 'bot');
      reply.className = '';
      if (!result) reply.textContent = 'Another dataset request replaced this one.';
      else if (result.error) reply.textContent = result.error;
      else if (turn.isConnected) {
        source.value = 'dataset';
        el('botScope').textContent = selected.title + ' · ' + result.rows.length + ' loaded';
        lastResults = batchRows;
        const c = result.counts, m = result.metrics;
        reply.textContent = selected.title + ' · ' + m.total + ' emails analyzed';
        say(turn, c.ham + ' ham · ' + c.spam + ' spam · ' + c.scam + ' scam');
        say(turn, m.labeled ? 'Predictions agreed with ' + m.matched + ' of ' + m.labeled + ' supplied labels.' : 'This mailbox has no expected labels.');
        const follow = say(turn, 'Show scam emails', 'button');
        follow.onclick = () => ask('Show scam emails');
      }
    }
    if (turn.isConnected) history.scrollTop = turn.offsetTop;
    return true;
  }
  const topics = [
    [/\b(?:payments?|billing|invoices?|refunds?)\b/i, /\b(?:payments?|billing|invoices?|refunds?|receipts?|credit memo)\b/i],
    [/\b(?:interviews?|placements?)\b/i, /\b(?:interviews?|placements?|recruitment|recruiter)\b/i],
    [/\b(?:orders?|purchases?|deliver(?:y|ies)|shipments?|shipping|tracking)\b/i, /\b(order(?:s|ed)?|purchas(?:e|ed)|deliver(?:y|ies|ed)|ship(?:ped|ment|ping)|tracking|dispatch(?:ed)?)\b/i],
    [/\b(?:admissions?|admisi+ons?|enroll?ment|enrolment)\b/i, /\b(admissions?|admitted|applicant|enroll?ment|enrolment|offer letter|application status|acceptance letter)\b/i]
  ];
  const filler = new Set(('a an the to of in on for me my i did do you can could please whether have has had got get getting received receive show tell find list search check give any all there is are or and regarding about related with mail mails email emails messages message male inbox gmail data dataset set used current loaded ones from by sent subject particular updates how many what am that contains containing named only which those these them among just also within').split(' '));
  function rows() { return source.value === 'gmail' ? gmailSearchRows : batchRows; }
  function say(parent, text, tag = 'p') {
    const node = document.createElement(tag);
    node.textContent = text;
    parent.append(node);
    return node;
  }
  function reset() {
    lastResults = null;
    choosingDataset = false;
    history.replaceChildren();
    const gmail = source.value === 'gmail';
    const name = gmail ? 'Gmail · up to 15 recent inbox messages' : (el('fileName').textContent || 'Current dataset');
    el('botScope').textContent = name + ' · ' + (rows()?.length || 0) + ' loaded';
    say(history, 'Ask about orders, admissions, a sender, or a subject. Then ask “Only ham” or “Summarize those” to explore the results.');
  }
  function show(open) {
    panel.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
    if (open) input.focus(); else toggle.focus();
  }
  async function ask(question) {
    const q = question.trim().toLowerCase();
    if (!q) return;
    if (/^(start over|clear chat|reset)[.!?]*$/.test(q)) {
      reset();
      input.value = '';
      input.focus();
      return;
    }
    if (await datasetCommand(q, question)) return;
    choosingDataset = false;
    const previousSource = source.value;
    if (/\bgmail\b/.test(q)) source.value = 'gmail';
    else if (/\bdata\s?set\b/.test(q)) source.value = 'dataset';
    if (previousSource !== source.value) reset();
    const name = source.value === 'gmail' ? 'loaded Gmail inbox' : 'current dataset';
    const data = rows();
    el('botScope').textContent = (source.value === 'gmail' ? 'Gmail · latest 15' : el('fileName').textContent) + ' · ' + (data?.length || 0) + ' loaded';
    const turn = document.createElement('section');
    history.append(turn);
    say(turn, question, 'strong');
    const followUp = /\b(those|them|these|of those|among them|only)\b/.test(q);
    const selection = followUp && lastResults !== null ? lastResults : data;
    const ordinal = q.match(/^open (?:the )?(first|second|third|last|\d+)(?: one| result| email| message)?[.!?]*$/);
    if (ordinal) {
      const indexes = { first: 0, second: 1, third: 2, last: (lastResults?.length || 0) - 1 };
      const index = indexes[ordinal[1]] ?? Number(ordinal[1]) - 1;
      const email = lastResults?.[index];
      if (email) { say(turn, email.subject || 'Untitled message'); openEmailDetail(email); }
      else say(turn, 'Search for messages first, then choose a result number from the list.');
    } else if (followUp && lastResults === null && !/\bonly\b/.test(q)) {
      say(turn, 'Search for a topic or category first so I know which emails you mean.');
    } else if (!data?.length) {
      say(turn, data === null ? 'Open Gmail Inbox and connect your account to search recent messages.' : 'There are no messages loaded in the ' + name + '.');
    } else if (/^(summary|overview|summari[sz]e|what am i getting|what.s in my inbox)\b/.test(q)) {
      const totals = ['ham','spam','scam'].map(k => selection.filter(r => r.kind === k).length + ' ' + k);
      lastResults = selection;
      say(turn, selection.length + ' emails in ' + (followUp ? 'these results' : 'your ' + name) + ': ' + totals.join(', ') + '.');
      if (followUp) {
        for (const email of selection.slice(0, 3)) {
          say(turn, (email.subject || 'Untitled') + ' — ' + (email.summary || summarizeEmail(email.subject, email.body)));
        }
      }
    } else {
      const categories = q.match(/\b(ham|spam|scam)\b/g) || [];
      const review = /\breview\b/.test(q);
      let remainder = q.replace(/\bor not\b/g, '').replace(/\b(ham|spam|scam|needs? review|review)\b/g, ' ');
      const filters = [];
      for (const [trigger, match] of topics) {
        if (trigger.test(remainder)) {
          filters.push(match);
          remainder = remainder.replace(new RegExp(trigger.source, 'gi'), ' ');
        }
      }
      const words = (remainder.match(/[\p{L}\p{N}@._+-]+/gu) || []).map(w => w.replace(/^[.]+|[.]+$/g,'')).filter(w => w && !filler.has(w));
      const matches = selection.filter(row => {
        const text = [row.sender,row.subject,row.body].join(' ').toLowerCase();
        return (!categories.length || categories.includes(row.kind)) && (!review || row.review) &&
          filters.every(pattern => pattern.test(text)) && words.every(word => text.includes(word));
      });
      lastResults = matches;
      say(turn, matches.length + ' matching ' + (matches.length === 1 ? 'email' : 'emails') + ' in your ' + name + '.');
      let offset = 0;
      const more = document.createElement('button');
      function next() {
        more.remove();
        for (const email of matches.slice(offset, offset + 20)) {
          const button = document.createElement('button');
          button.className = 'bot-match';
          say(button, email.subject || '(No subject)', 'b');
          say(button, email.kind.toUpperCase() + ' · ' + (email.sender || 'Unknown sender'), 'small');
          button.onclick = () => openEmailDetail(email);
          turn.append(button);
        }
        offset += 20;
        if (offset < matches.length) { more.textContent = 'Show next ' + Math.min(20, matches.length - offset); turn.append(more); }
      }
      more.onclick = next;
      next();
    }
    input.value = '';
    history.scrollTop = turn.offsetTop;
  }
  toggle.onclick = () => show(panel.hidden);
  el('botClose').onclick = () => show(false);
  panel.onkeydown = e => { if (e.key === 'Escape') show(false); };
  source.onchange = reset;
  el('botForm').onsubmit = e => { e.preventDefault(); ask(input.value); };
  for (const button of el('botPrompts').children) button.onclick = () => ask(button.textContent);
  for (const key of ['gmail','dataset']) document.addEventListener('mailhelp:' + key, event => { if (source.value === key && event.detail !== 'bot') reset(); });
  reset();
})();
