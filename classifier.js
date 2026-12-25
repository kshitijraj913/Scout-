function classifyHeuristic(message) {
  let score = 0;
  const reasons = [];
  const { from, subject, snippet } = message;

  const fromLower = (from || '').toLowerCase();
  const subjectLower = (subject || '').toLowerCase();
  const snippetLower = (snippet || '').toLowerCase();

  const urgent = ['urgent', 'important', 'action required', 'deadline', 'invoice', 'payment', 'meeting'];
  for (const word of urgent) {
    if (subjectLower.includes(word) || snippetLower.includes(word)) {
      score += 3;
      reasons.push(`keyword: ${word}`);
      break;
    }
  }

  if (/@(gmail|outlook|yahoo|icloud)\.com$/.test(fromLower)) {
    score += 2;
    reasons.push('personal sender');
  }

  if (score >= 4) return { importance: 'high', reason: reasons.join(', ') };
  if (score >= 2) return { importance: 'medium', reason: reasons.join(', ') };
  return { importance: 'low', reason: reasons.length ? reasons.join(', ') : 'routine' };
}

function parseLLMResponse(text) {
  const importanceMatch = text.match(/importance:\s*(high|medium|low)/i);
  const reasonMatch = text.match(/reason:\s*(.+)/i);
  return {
    importance: importanceMatch ? importanceMatch[1].toLowerCase() : 'medium',
    reason: reasonMatch ? reasonMatch[1].trim() : 'ai classified'
  };
}

async function classifyWithLLM(message, apiKey) {
  const isAnthropic = !!process.env.ANTHROPIC_API_KEY;
  const prompt = `Classify this email's importance as high/medium/low with a short reason:\nFrom: ${message.from}\nSubject: ${message.subject}\nSnippet: ${message.snippet}\nReply with:\nimportance: <level>\nreason: <short reason>`;

  if (isAnthropic) {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01'
      },
      body: JSON.stringify({
        model: 'claude-3-haiku-20240307',
        max_tokens: 100,
        messages: [{ role: 'user', content: prompt }]
      })
    });
    const data = await res.json();
    const text = data.content?.[0]?.text || '';
    return parseLLMResponse(text);
  }

  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model: 'gpt-3.5-turbo',
      messages: [{ role: 'user', content: prompt }],
      max_tokens: 100
    })
  });
  const data = await res.json();
  const text = data.choices?.[0]?.message?.content || '';
  return parseLLMResponse(text);
}

async function classify(message) {
  const apiKey = process.env.ANTHROPIC_API_KEY || process.env.OPENAI_API_KEY;
  if (apiKey) {
    try {
      return await classifyWithLLM(message, apiKey);
    } catch {
      // fall through to heuristic
    }
  }
  return classifyHeuristic(message);
}

module.exports = { classify };
