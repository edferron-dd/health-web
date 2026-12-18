// Scripted chat turns for the mock server. Emits the SSE events from docs/02-contracts.md#chatbot-service.

const TOKEN_DELAY_MS = Number(process.env.MOCK_TOKEN_DELAY_MS ?? 30);
const TOOL_DELAY_MS = Number(process.env.MOCK_TOOL_DELAY_MS ?? 400);

const WALK_PROGRAM_ID = 1;
const CATEGORY_WORDS = {
  fitness: 'Fitness',
  nutrition: 'Nutrition',
  'mental health': 'Mental Health',
  sleep: 'Sleep',
  'preventive care': 'Preventive Care',
  tobacco: 'Tobacco Cessation',
};
const PROVIDER_WORDS = [
  { type: 'dentist', pattern: /dentist|dental/ },
  { type: 'pharmacy', pattern: /pharmac|prescription|drugstore/ },
  { type: 'vision', pattern: /vision|optomet|eye doctor|glasses/ },
  { type: 'medical', pattern: /doctor|primary care|physician|medical/ },
];

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function writeEvent(res, event, data) {
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

async function streamText(res, text, isAborted) {
  const tokens = text.match(/\S+\s*/g) ?? [];
  for (const token of tokens) {
    if (isAborted()) return;
    writeEvent(res, 'token', { text: token });
    await delay(TOKEN_DELAY_MS);
  }
}

async function runTool(res, name, isAborted, fn) {
  if (isAborted()) return { status: 'failed', result: null };
  writeEvent(res, 'tool_call', { name, status: 'started' });
  await delay(TOOL_DELAY_MS);
  try {
    const result = fn();
    writeEvent(res, 'tool_call', { name, status: 'completed' });
    return { status: 'completed', result };
  } catch (err) {
    writeEvent(res, 'tool_call', { name, status: 'failed' });
    return { status: 'failed', result: null, message: err.message };
  }
}

function extractZip(message) {
  return message.match(/\b(\d{5})\b/)?.[1] ?? null;
}

function providerTypeFor(lower) {
  return PROVIDER_WORDS.find((entry) => entry.pattern.test(lower))?.type ?? null;
}

function categoryFor(lower) {
  for (const [word, category] of Object.entries(CATEGORY_WORDS)) {
    if (lower.includes(word)) return category;
  }
  return null;
}

// Returns a plan describing the scripted turn: tool calls to run, then the reply text.
export function planTurn(message, session, member, tools) {
  const lower = message.toLowerCase().trim();

  if (session.pendingProgramId !== null && /^(yes|yep|yeah|sure|confirm|go ahead)\b/.test(lower)) {
    const programId = session.pendingProgramId;
    session.pendingProgramId = null;
    return {
      calls: [{ name: 'enroll_in_wellness_program', run: () => tools.enroll(member, programId) }],
      reply: (results) => {
        const [call] = results;
        if (call.status === 'completed') {
          return `You're enrolled in ${call.result.programName}. Check the Wellness page to see your progress.`;
        }
        return "I couldn't complete that enrollment. You may already be enrolled in this program.";
      },
    };
  }

  if (/id card|insurance card|member card/.test(lower)) {
    return {
      calls: [{ name: 'get_id_card', run: () => tools.getIdCard(member) }],
      reply: ([call]) => {
        if (call.status !== 'completed') return "I couldn't load your ID card right now. Please try again.";
        const card = call.result;
        return `Your member number is ${card.memberNumber} on the ${card.planName} (${card.planType}) plan, group ${card.groupNumber}. Your primary care copay is $${card.copays.primaryCare}.`;
      },
    };
  }

  if (/\bprofile\b|my account|who am i|my plan/.test(lower)) {
    return {
      calls: [{ name: 'get_member_profile', run: () => tools.getMemberProfile(member) }],
      reply: ([call]) => {
        if (call.status !== 'completed') return "I couldn't load your profile right now.";
        return `You are ${call.result.firstName} ${call.result.lastName}, enrolled in ${call.result.plan.name}.`;
      },
    };
  }

  const providerType = providerTypeFor(lower);
  if (providerType) {
    const zip = extractZip(message) ?? member.zip;
    const label = providerType === 'medical' ? 'doctors' : `${providerType}s`;
    return {
      calls: [{
        name: 'search_providers',
        run: () => tools.searchProviders({ type: providerType, zip, radius: 25 }),
      }],
      reply: ([call]) => {
        if (call.status !== 'completed') {
          return `I couldn't search for ${label} near ${zip}. Check the ZIP code and try again.`;
        }
        const { total, items } = call.result;
        if (total === 0) return `I didn't find any ${label} within 25 miles of ${zip}.`;
        const top = items.slice(0, 3).map((p) => `${p.name} (${p.distanceMiles} mi)`).join(', ');
        return `I found ${total} ${label} within 25 miles of ${zip}. The closest are ${top}.`;
      },
    };
  }

  if (/wellness|program|walk|enroll|sign me up|sign up/.test(lower)) {
    if (/walk|10k/.test(lower) && /sign me up|enroll|join|sign up/.test(lower)) {
      session.pendingProgramId = WALK_PROGRAM_ID;
      return {
        calls: [],
        reply: () => 'The Walk 10K Challenge is an 8-week fitness program with a $50 gift card reward. Should I enroll you now? Reply "yes" to confirm.',
      };
    }
    const category = categoryFor(lower);
    return {
      calls: [{ name: 'list_wellness_programs', run: () => tools.listPrograms(member, category) }],
      reply: ([call]) => {
        if (call.status !== 'completed') return "I couldn't load wellness programs right now.";
        const names = call.result.slice(0, 3).map((p) => p.name).join(', ');
        return `Here are some wellness programs${category ? ` in ${category}` : ''}: ${names}.`;
      },
    };
  }

  return {
    calls: [],
    reply: () => 'I can look up your ID card, find doctors, dentists, vision and pharmacy providers near you, browse wellness programs, or enroll you in one. What would you like to do?',
  };
}

export async function runChatTurn({ req, res, sessionId, session, member, message, tools }) {
  let aborted = false;
  req.on('close', () => { aborted = true; });
  const isAborted = () => aborted || res.destroyed;

  writeEvent(res, 'session', { sessionId });

  if (message.includes('[mock-error]')) {
    writeEvent(res, 'error', { code: 'upstream_error', message: 'Simulated upstream failure (mock).' });
    res.end();
    return;
  }

  const plan = planTurn(message, session, member, tools);
  const results = [];
  for (const call of plan.calls) {
    const outcome = await runTool(res, call.name, isAborted, call.run);
    results.push(outcome);
  }

  const reply = plan.reply(results);
  await streamText(res, reply, isAborted);

  if (isAborted()) return;

  const createdAt = new Date().toISOString();
  session.messages.push({ role: 'user', content: message, createdAt });
  session.messages.push({ role: 'assistant', content: reply, createdAt });

  writeEvent(res, 'done', {
    stopReason: 'end_turn',
    usage: { inputTokens: Math.ceil(message.length / 4) + 200, outputTokens: Math.ceil(reply.length / 4) },
  });
  res.end();
}
