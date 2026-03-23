require("dotenv").config();
const TelegramBot = require("node-telegram-bot-api");
const { runEvaluation } = require("./evaluationEngine");
const Anthropic = require("@anthropic-ai/sdk");

const token = process.env.TELEGRAM_BOT_TOKEN;
if (!token) { console.error("❌ TELEGRAM_BOT_TOKEN not set in .env"); process.exit(1); }

const bot = new TelegramBot(token, { polling: true });
const client = new Anthropic();
const HTML = { parse_mode: "HTML" };

// ─── Octant Knowledge Base ────────────────────────────────────────────────
const OCTANT_CONTEXT = `
You are an expert on Octant's public goods grant program. Here is everything you need to know:

WHAT IS OCTANT:
Octant is a community-governed grants program by the Golem Foundation. It runs in 90-day "epochs" where ETH staking rewards are distributed to public goods projects via community voting. Projects must be nominated and approved by the community.

CURRENT PRIZES (Hackathon tracks):
- Total: $5,000 from Octant ($2,000 open track)
- Track A - Mechanism Design for Public Goods Evaluation: $1,000
  * Novel mechanisms to make DPI capital allocation faster, fairer, more transparent
- Track B - Agents for Public Goods Data Analysis: $1,000  
  * Agents extracting patterns from messy public goods data (especially qualitative)
- Track C - Agents for Public Goods Data Collection: $1,000
  * Agents gathering richer signals about project impact and legitimacy

OCTANT GRANT ELIGIBILITY REQUIREMENTS:
1. Must be a public goods project (open source, free to use, benefits the public)
2. Must have a working product or clear MVP (not just an idea)
3. Must have demonstrable community usage or support
4. Must be transparent (open source code, public team)
5. Must not be for-profit focused
6. Categories: open source dev tools, public infrastructure, education, research, community tools

OCTANT APPLICATION PROCESS:
1. Monitor Octant's Discord (discord.gg/octant) for epoch announcements
2. Projects are nominated by community members in Discord
3. Community votes on which projects to include in each epoch
4. Approved projects receive ETH from staking rewards proportional to votes
5. Apply via: octant.build or their Discord
6. Contact: @OctantApp on Twitter/X

WHO IS BEST TO REACH OUT TO:
- @OctantApp on Twitter/X
- Octant Discord: discord.gg/octant  
- Golem Foundation team members who run Octant
- Community members who have previously nominated projects

HOW PROJECTS IMPROVE ELIGIBILITY:
- Build in public (regular updates, public commits)
- Grow community (Discord, Twitter following, users)
- Document impact clearly (metrics, testimonials, case studies)  
- Be active in the Octant community before applying
- Show sustainability plan (how project continues without grants)
- Get endorsements from known Ethereum ecosystem contributors

SCORING TIERS FOR OCTANT READINESS:
- 0-30: Not ready — need significant development and community building
- 31-50: Early stage — promising but needs 3-6 months more work  
- 51-70: Eligible — can apply, moderate chance of approval
- 71-85: Strong candidate — good chance, focus on community votes
- 86-100: Flagship candidate — excellent chance, prioritize voter outreach
`;

// ─── Sessions ─────────────────────────────────────────────────────────────
const sessions = {};
function getSession(chatId) {
  if (!sessions[chatId]) sessions[chatId] = { state: "idle", data: {}, history: [] };
  return sessions[chatId];
}
function resetSession(chatId) {
  sessions[chatId] = { state: "idle", data: {}, history: [] };
}

// ─── Helpers ──────────────────────────────────────────────────────────────
function esc(text) {
  return String(text ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
function tierEmoji(score) {
  if (score >= 86) return "🏆";
  if (score >= 71) return "🚀";
  if (score >= 51) return "🌳";
  if (score >= 31) return "🌱";
  return "🔴";
}
function scoreBar(score, max = 25) {
  const filled = Math.round(((score || 0) / max) * 8);
  return "█".repeat(Math.max(0, filled)) + "░".repeat(Math.max(0, 8 - filled));
}
function octantReadiness(score) {
  if (score >= 86) return { label: "Flagship Candidate", emoji: "🏆", chance: "Excellent" };
  if (score >= 71) return { label: "Strong Candidate",   emoji: "🚀", chance: "Good" };
  if (score >= 51) return { label: "Eligible",           emoji: "🌳", chance: "Moderate" };
  if (score >= 31) return { label: "Early Stage",        emoji: "🌱", chance: "Low — needs work" };
  return                  { label: "Not Ready Yet",      emoji: "🔴", chance: "Not yet" };
}

// ─── AI helpers ───────────────────────────────────────────────────────────
async function askOctantAI(question, history = []) {
  const messages = [
    ...history,
    { role: "user", content: question }
  ];
  const res = await client.messages.create({
    model: "claude-sonnet-4-20250514",
    max_tokens: 600,
    system: OCTANT_CONTEXT + "\n\nAnswer concisely for Telegram. Use plain text, no markdown symbols. Be specific and actionable.",
    messages,
  });
  return res.content[0].text;
}

async function generateImprovementPlan(evalResult, projectName) {
  const { totalScore, subscores, report } = evalResult;
  const readiness = octantReadiness(totalScore);

  const prompt = `
Project: ${projectName}
Total Score: ${totalScore}/100 (${readiness.label})
GitHub Score: ${subscores.github.score}/25 — ${subscores.github.reason}
Onchain Score: ${subscores.onchain.score}/25 — ${subscores.onchain.reason}
Sentiment Score: ${subscores.sentiment.score}/25 — ${subscores.sentiment.reason}
NLP Score: ${subscores.nlp.score}/25 — ${subscores.nlp.reason}
Key Risks: ${report?.keyRisks?.join(", ") || "none identified"}

Give a specific 3-step improvement plan to maximize this project's chances of getting an Octant grant.
For each step: what to do, why it matters for Octant, and a realistic timeframe.
Format as plain numbered list. Be specific and actionable, not generic.
`;
  const res = await client.messages.create({
    model: "claude-sonnet-4-20250514",
    max_tokens: 500,
    system: OCTANT_CONTEXT + "\n\nBe specific and actionable. Plain text only.",
    messages: [{ role: "user", content: prompt }],
  });
  return res.content[0].text;
}

async function generateApplicationDraft(evalResult, projectName, grantText) {
  const prompt = `
Project: ${projectName}
Score: ${evalResult.totalScore}/100
Summary: ${evalResult.report?.executiveSummary || ""}
Strengths: ${evalResult.report?.keyStrengths?.join(", ") || ""}
Original grant text: ${grantText || "not provided"}

Write a polished Octant grant application for this project. Include:
1. Project description (2-3 sentences, clear public goods value)
2. Impact achieved so far (specific metrics if possible)
3. How Octant funding will be used (3 specific items)
4. Why this is a public good (clear argument)
5. Team/project credibility

Keep it under 300 words. Plain text only.
`;
  const res = await client.messages.create({
    model: "claude-sonnet-4-20250514",
    max_tokens: 600,
    system: OCTANT_CONTEXT,
    messages: [{ role: "user", content: prompt }],
  });
  return res.content[0].text;
}

// ─── Format evaluation for Octant context ─────────────────────────────────
function formatOctantEval(result, projectName) {
  const { totalScore, subscores, report, meta } = result;
  const { github, onchain, sentiment, nlp } = subscores;
  const readiness = octantReadiness(totalScore);

  let msg = `🎯 <b>Octant Readiness: ${esc(projectName)}</b>\n\n`;
  msg += `${readiness.emoji} <b>${esc(readiness.label)}</b>\n`;
  msg += `📊 Score: <b>${totalScore}/100</b>\n`;
  msg += `✅ Octant chance: <b>${esc(readiness.chance)}</b>\n\n`;

  msg += `<b>Score Breakdown:</b>\n`;
  msg += `🐙 GitHub    [${scoreBar(github.score)}] ${github.score}/25\n`;
  msg += `⛓ Onchain   [${scoreBar(onchain.score)}] ${onchain.score}/25\n`;
  msg += `💬 Community [${scoreBar(sentiment.score)}] ${sentiment.score}/25\n`;
  msg += `📝 Application [${scoreBar(nlp.score)}] ${nlp.score}/25\n\n`;

  if (report?.executiveSummary) {
    msg += `<b>Assessment:</b>\n${esc(report.executiveSummary)}\n\n`;
  }

  if (report?.keyStrengths?.length) {
    msg += `<b>✅ What's working:</b>\n`;
    report.keyStrengths.slice(0, 3).forEach((s) => { msg += `• ${esc(s)}\n`; });
    msg += "\n";
  }
  if (report?.keyRisks?.length) {
    msg += `<b>⚠️ Needs improvement:</b>\n`;
    report.keyRisks.slice(0, 3).forEach((r) => { msg += `• ${esc(r)}\n`; });
    msg += "\n";
  }

  msg += `<i>Use /improve to get a step-by-step improvement plan\nUse /apply to generate your Octant application\nUse /ask to ask any question about Octant</i>`;

  if (meta) msg += `\n\n<i>⏱ ${meta.processingTimeMs}ms | ${meta.dataCompleteness}% data coverage</i>`;
  return msg;
}

// ─── Bot commands (set in Telegram menu) ──────────────────────────────────
bot.setMyCommands([
  { command: "start",    description: "Welcome & overview" },
  { command: "check",    description: "Check if your project qualifies for Octant" },
  { command: "improve",  description: "Get improvement plan for last evaluated project" },
  { command: "apply",    description: "Generate your Octant grant application" },
  { command: "ask",      description: "Ask anything about Octant grants" },
  { command: "howto",    description: "How to apply to Octant step-by-step" },
  { command: "tracks",   description: "View current Octant hackathon tracks & prizes" },
  { command: "compare",  description: "Compare & rank multiple projects" },
  { command: "cancel",   description: "Cancel current operation" },
]);

// ─── /start ───────────────────────────────────────────────────────────────
bot.onText(/\/start/, (msg) => {
  resetSession(msg.chat.id);
  bot.sendMessage(msg.chat.id,
    `🎯 <b>ImpactLens — Octant Grant Assistant</b>\n\n` +
    `I help public goods projects understand their chances of getting an Octant grant and how to improve.\n\n` +
    `<b>What I can do:</b>\n` +
    `/check — Evaluate if your project qualifies\n` +
    `/improve — Get a personalized improvement plan\n` +
    `/apply — Generate your Octant application\n` +
    `/ask — Ask anything about Octant\n` +
    `/howto — Step-by-step application guide\n` +
    `/tracks — Current prizes &amp; tracks\n` +
    `/compare — Rank multiple projects\n\n` +
    `<i>Start with /check to evaluate your project 👇</i>`,
    HTML
  );
});

// ─── /tracks ──────────────────────────────────────────────────────────────
bot.onText(/\/tracks/, (msg) => {
  bot.sendMessage(msg.chat.id,
    `🏆 <b>Octant Hackathon Tracks</b>\n\n` +
    `<b>Total Prize Pool: $5,000</b>\n` +
    `($2,000 open track + $3,000 partner track)\n\n` +
    `<b>Track A — Mechanism Design</b> 💰 $1,000\n` +
    `Novel mechanisms to make public goods capital allocation faster, fairer &amp; more transparent.\n\n` +
    `<b>Track B — Data Analysis Agents</b> 💰 $1,000\n` +
    `Agents that extract patterns from messy public goods data that humans can't scale to.\n\n` +
    `<b>Track C — Data Collection Agents</b> 💰 $1,000\n` +
    `Agents that gather richer signals about a project's real-world impact and legitimacy.\n\n` +
    `<b>Open Track</b> 💰 $2,000\n` +
    `Best overall submission across all categories.\n\n` +
    `🔗 Learn more: octant.build\n` +
    `🐦 Follow: @OctantApp\n\n` +
    `<i>Use /check to see which track your project fits best</i>`,
    HTML
  );
});

// ─── /howto ───────────────────────────────────────────────────────────────
bot.onText(/\/howto/, (msg) => {
  bot.sendMessage(msg.chat.id,
    `📋 <b>How to Apply to Octant</b>\n\n` +
    `<b>Step 1: Join the Community</b>\n` +
    `• Join Octant Discord: discord.gg/octant\n` +
    `• Follow @OctantApp on Twitter/X\n` +
    `• Introduce your project in #project-showcase\n\n` +
    `<b>Step 2: Get Nominated</b>\n` +
    `• Community members nominate projects each epoch\n` +
    `• Build relationships BEFORE the epoch starts\n` +
    `• Share your work regularly so people know you\n\n` +
    `<b>Step 3: Community Vote</b>\n` +
    `• Octant community votes on approved projects\n` +
    `• More votes = larger share of ETH rewards\n` +
    `• Campaign actively during voting period\n\n` +
    `<b>Step 4: Receive Funding</b>\n` +
    `• Funding distributed in ETH at epoch end\n` +
    `• Must continue delivering to stay in future epochs\n\n` +
    `<b>Key contacts:</b>\n` +
    `• Twitter: @OctantApp\n` +
    `• Website: octant.build\n` +
    `• Discord: discord.gg/octant\n\n` +
    `<i>Use /check to see if your project is ready to apply</i>`,
    HTML
  );
});

// ─── /ask ─────────────────────────────────────────────────────────────────
bot.onText(/\/ask/, (msg) => {
  const chatId = msg.chat.id;
  const session = getSession(chatId);
  session.state = "asking";
  bot.sendMessage(chatId,
    `💬 <b>Ask me anything about Octant</b>\n\nWhat would you like to know?\n\n<i>Examples:\n• "Does my DeFi tool qualify?"\n• "What's the best time to apply?"\n• "How much funding can I get?"\n• "What do voters look for?"</i>`,
    HTML
  );
});

// ─── /check ───────────────────────────────────────────────────────────────
bot.onText(/\/check/, (msg) => {
  const chatId = msg.chat.id;
  const session = getSession(chatId);
  session.state = "check_name";
  session.data = {};
  bot.sendMessage(chatId,
    `🔍 <b>Octant Eligibility Check</b>\n\nI'll evaluate your project across 4 dimensions to tell you:\n• Whether you qualify for Octant\n• Your strongest and weakest areas\n• Exactly what to improve\n\nType <b>skip</b> for any field you don't have yet.\n\n<b>Step 1/5:</b> What's your project name?`,
    HTML
  );
});

// ─── /improve ─────────────────────────────────────────────────────────────
bot.onText(/\/improve/, async (msg) => {
  const chatId = msg.chat.id;
  const session = getSession(chatId);

  if (!session.data.lastEval) {
    return bot.sendMessage(chatId,
      `⚠️ No evaluation found. Run /check first to evaluate your project, then use /improve to get your plan.`, HTML
    );
  }

  const waitMsg = await bot.sendMessage(chatId, "🔄 Generating your personalized improvement plan...", HTML);
  try {
    const plan = await generateImprovementPlan(session.data.lastEval, session.data.projectName || "Your project");
    await bot.deleteMessage(chatId, waitMsg.message_id).catch(() => {});
    await bot.sendMessage(chatId,
      `📈 <b>Improvement Plan for ${esc(session.data.projectName || "Your Project")}</b>\n\n${esc(plan)}\n\n<i>Use /apply to generate your Octant application</i>`,
      HTML
    );
  } catch (err) {
    await bot.deleteMessage(chatId, waitMsg.message_id).catch(() => {});
    await bot.sendMessage(chatId, `❌ Failed: ${esc(err.message)}`, HTML);
  }
});

// ─── /apply ───────────────────────────────────────────────────────────────
bot.onText(/\/apply/, async (msg) => {
  const chatId = msg.chat.id;
  const session = getSession(chatId);

  if (!session.data.lastEval) {
    return bot.sendMessage(chatId,
      `⚠️ No evaluation found. Run /check first, then use /apply to generate your application.`, HTML
    );
  }

  const waitMsg = await bot.sendMessage(chatId, "✍️ Drafting your Octant grant application...", HTML);
  try {
    const draft = await generateApplicationDraft(
      session.data.lastEval,
      session.data.projectName || "Project",
      session.data.grantText
    );
    await bot.deleteMessage(chatId, waitMsg.message_id).catch(() => {});
    await bot.sendMessage(chatId,
      `📄 <b>Octant Grant Application Draft</b>\n\n${esc(draft)}\n\n<i>Copy and customize this for your Octant submission.\nJoin discord.gg/octant to submit.</i>`,
      HTML
    );
  } catch (err) {
    await bot.deleteMessage(chatId, waitMsg.message_id).catch(() => {});
    await bot.sendMessage(chatId, `❌ Failed: ${esc(err.message)}`, HTML);
  }
});

// ─── /compare ─────────────────────────────────────────────────────────────
bot.onText(/\/compare/, (msg) => {
  const chatId = msg.chat.id;
  const session = getSession(chatId);
  session.state = "compare_pool";
  session.data = { projects: [] };
  bot.sendMessage(chatId,
    `📊 <b>Compare &amp; Rank Projects</b>\n\nEvaluate multiple projects and see which is most ready for Octant.\n\n<b>Step 1:</b> Total Octant grant pool to distribute? (in USD)\n<i>Example: 50000 — or type skip</i>`,
    HTML
  );
});

// ─── /cancel ─────────────────────────────────────────────────────────────
bot.onText(/\/cancel/, (msg) => {
  resetSession(msg.chat.id);
  bot.sendMessage(msg.chat.id, "✅ Cancelled. Use /start to see all commands.", HTML);
});

// ─── Message router ───────────────────────────────────────────────────────
bot.on("message", async (msg) => {
  const chatId = msg.chat.id;
  const text = msg.text?.trim();
  if (!text || text.startsWith("/")) return;

  const session = getSession(chatId);
  const skip = text.toLowerCase() === "skip";

  // ── ASK flow (conversational Q&A) ────────────────────────────────────
  if (session.state === "asking") {
    const waitMsg = await bot.sendMessage(chatId, "🤔 Looking that up...", HTML);
    try {
      const answer = await askOctantAI(text, session.history);
      session.history.push({ role: "user", content: text });
      session.history.push({ role: "assistant", content: answer });
      if (session.history.length > 10) session.history = session.history.slice(-10);

      await bot.deleteMessage(chatId, waitMsg.message_id).catch(() => {});
      await bot.sendMessage(chatId,
        `💬 ${esc(answer)}\n\n<i>Ask another question or use /check to evaluate your project</i>`,
        HTML
      );
    } catch (err) {
      await bot.deleteMessage(chatId, waitMsg.message_id).catch(() => {});
      await bot.sendMessage(chatId, `❌ Failed: ${esc(err.message)}\n\n<i>Try asking again, or use /cancel to exit.</i>`, HTML);
      // Keep state as "asking" so the user can retry without re-running /ask
    }
    return;
  }

  // ── CHECK flow ────────────────────────────────────────────────────────
  if (session.state === "check_name") {
    session.data.projectName = skip ? "My Project" : text;
    session.state = "check_github";
    return bot.sendMessage(chatId, `<b>Step 2/5:</b> GitHub repo URL?\n<i>e.g. https://github.com/org/repo — or skip</i>`, HTML);
  }
  if (session.state === "check_github") {
    session.data.githubUrl = skip ? undefined : text;
    session.state = "check_wallet";
    return bot.sendMessage(chatId, `<b>Step 3/5:</b> Project wallet address? (0x...)\n<i>We check activity across 20 EVM chains — or skip</i>`, HTML);
  }
  if (session.state === "check_wallet") {
    session.data.walletAddress = skip ? undefined : text;
    session.state = "check_url";
    return bot.sendMessage(chatId, `<b>Step 4/5:</b> Project website URL?\n<i>Type skip to skip</i>`, HTML);
  }
  if (session.state === "check_url") {
    session.data.projectUrl = skip ? undefined : text;
    session.state = "check_text";
    return bot.sendMessage(chatId,
      `<b>Step 5/5:</b> Paste your grant application text or project description.\n<i>This is the most important input — the more detail the better. Or skip.</i>`,
      HTML
    );
  }
  if (session.state === "check_text") {
    session.data.grantText = skip ? undefined : text;

    if (!session.data.githubUrl && !session.data.walletAddress && !session.data.projectUrl && !session.data.grantText) {
      resetSession(chatId);
      return bot.sendMessage(chatId, "❌ Please provide at least one input. Use /check to try again.", HTML);
    }

    const waitMsg = await bot.sendMessage(chatId,
      `⏳ Evaluating <b>${esc(session.data.projectName)}</b> for Octant eligibility...\n\nChecking GitHub, onchain activity, community presence &amp; application quality. Takes 15-20 seconds.`,
      HTML
    );

    try {
      const result = await runEvaluation({
        projectName: session.data.projectName,
        projectUrl: session.data.projectUrl,
        githubUrl: session.data.githubUrl,
        walletAddress: session.data.walletAddress,
        grantText: session.data.grantText,
      });

      session.data.lastEval = result;
      await bot.deleteMessage(chatId, waitMsg.message_id).catch(() => {});
      await bot.sendMessage(chatId, formatOctantEval(result, session.data.projectName), HTML);
      session.state = "idle";
    } catch (err) {
      await bot.deleteMessage(chatId, waitMsg.message_id).catch(() => {});
      await bot.sendMessage(chatId, `❌ Evaluation failed: ${esc(err.message)}`, HTML);
      resetSession(chatId);
    }
    return;
  }

  // ── COMPARE flow ──────────────────────────────────────────────────────
  if (session.state === "compare_pool") {
    session.data.poolSize = skip ? undefined : parseFloat(text.replace(/[^0-9.]/g, ""));
    session.state = "compare_collecting";
    session.data.projects = [];
    session.data.currentProject = {};
    session.data.projectStep = "name";
    return bot.sendMessage(chatId,
      `<b>Project 1 name?</b>\n<i>Type done when you've added all projects (max 5)</i>`,
      HTML
    );
  }

  if (session.state === "compare_collecting") {
    const step = session.data.projectStep;
    const cp = session.data.currentProject;

    if (text.toLowerCase() === "done") {
      if (cp.projectName || cp.githubUrl || cp.grantText) session.data.projects.push({ ...cp });
      if (session.data.projects.length === 0) {
        resetSession(chatId);
        return bot.sendMessage(chatId, "❌ No projects added. Use /compare to try again.", HTML);
      }

      const waitMsg = await bot.sendMessage(chatId,
        `⏳ Evaluating ${session.data.projects.length} projects for Octant readiness...`, HTML
      );

      try {
        const results = await Promise.all(session.data.projects.map((p) => runEvaluation(p)));
        const ranked = results
          .map((r, i) => ({ ...r, name: session.data.projects[i].projectName || `Project ${i + 1}`, rank: 0 }))
          .sort((a, b) => b.totalScore - a.totalScore)
          .map((r, i) => ({ ...r, rank: i + 1 }));

        if (session.data.poolSize) {
          const totalScore = ranked.reduce((sum, r) => sum + r.totalScore, 0);
          ranked.forEach((r) => {
            r.poolAllocation = totalScore > 0 ? Math.round((r.totalScore / totalScore) * session.data.poolSize) : 0;
          });
        }

        await bot.deleteMessage(chatId, waitMsg.message_id).catch(() => {});

        let summary = `🏆 <b>Octant Readiness Rankings</b>\n\n`;
        ranked.forEach((r) => {
          const readiness = octantReadiness(r.totalScore);
          summary += `<b>${r.rank}. ${esc(r.name)}</b>\n`;
          summary += `   ${readiness.emoji} ${esc(readiness.label)} — ${r.totalScore}/100\n`;
          summary += `   Octant chance: ${esc(readiness.chance)}\n`;
          if (r.poolAllocation !== undefined) summary += `   Pool share: $${esc(r.poolAllocation.toLocaleString())}\n`;
          summary += `\n`;
        });

        summary += `<i>Use /check on individual projects for full analysis\nUse /improve for a personalized improvement plan</i>`;
        await bot.sendMessage(chatId, summary, HTML);
      } catch (err) {
        await bot.deleteMessage(chatId, waitMsg.message_id).catch(() => {});
        await bot.sendMessage(chatId, `❌ Compare failed: ${esc(err.message)}`, HTML);
      }

      resetSession(chatId);
      return;
    }

    if (step === "name") {
      cp.projectName = skip ? `Project ${session.data.projects.length + 1}` : text;
      session.data.projectStep = "github";
      return bot.sendMessage(chatId, `GitHub URL for <b>${esc(cp.projectName)}</b>?\n<i>skip to skip</i>`, HTML);
    }
    if (step === "github") {
      cp.githubUrl = skip ? undefined : text;
      session.data.projectStep = "text";
      return bot.sendMessage(chatId, `Grant description for <b>${esc(cp.projectName)}</b>?\n<i>skip to skip</i>`, HTML);
    }
    if (step === "text") {
      cp.grantText = skip ? undefined : text;
      session.data.projects.push({ ...cp });
      session.data.currentProject = {};
      session.data.projectStep = "name";
      const count = session.data.projects.length;
      if (count >= 5) return bot.sendMessage(chatId, `Maximum 5 projects reached. Type <b>done</b> to run comparison.`, HTML);
      return bot.sendMessage(chatId,
        `✅ <b>${esc(cp.projectName)}</b> added!\n\n<b>Project ${count + 1} name?</b>\n<i>Or type done to compare the ${count} project(s) added</i>`,
        HTML
      );
    }
  }

  // idle fallback
  if (session.state === "idle") {
    bot.sendMessage(chatId,
      `Use the menu commands to get started:\n/check — Evaluate your project\n/ask — Ask about Octant\n/howto — Application guide`,
      HTML
    );
  }
});

bot.on("polling_error", (err) => console.error("Polling error:", err.message));
console.log("🤖 ImpactLens Octant Bot running...");
module.exports = bot;
