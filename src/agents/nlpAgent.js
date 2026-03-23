const Anthropic = require("@anthropic-ai/sdk");

async function analyzeGrantText(grantText, projectUrl) {
  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
  if (!grantText && !projectUrl) {
    return { score: 0, data: {}, reason: "No grant text or project URL provided" };
  }

  const input = grantText || `Project URL: ${projectUrl}`;

  try {
    const response = await client.messages.create({
      model: "claude-sonnet-4-20250514",
      max_tokens: 1000,
      messages: [
        {
          role: "user",
          content: `You are an expert evaluator for public goods grants. Analyze the following grant application text and return ONLY a JSON object with no markdown, no explanation.

Grant Application:
"""
${input}
"""

Return this exact JSON structure:
{
  "score": <number 0-25>,
  "impactClarity": <"vague"|"moderate"|"specific">,
  "publicGoodsAlignment": <"weak"|"moderate"|"strong">,
  "teamCredibility": <"unknown"|"emerging"|"established">,
  "milestonesQuality": <"none"|"vague"|"clear">,
  "redFlags": [<list of concerns as strings>],
  "strengths": [<list of strengths as strings>],
  "summary": "<2-sentence evaluation>",
  "recommendedCategory": <"seed"|"growth"|"scaling">
}

Scoring guide:
- 0-8: Vague impact claims, no milestones, unclear public goods value
- 9-16: Moderate clarity, some milestones, plausible public goods case  
- 17-25: Specific measurable impact, clear milestones, strong public goods case, credible team`,
        },
      ],
    });

    const text = response.content[0].text.trim();
    const clean = text.replace(/```json|```/g, "").trim();
    const parsed = JSON.parse(clean);

    return {
      score: Math.min(25, Math.max(0, parsed.score || 0)),
      data: parsed,
      reason: parsed.summary || "Analysis complete",
    };
  } catch (err) {
    return { score: 0, data: {}, reason: `NLP analysis failed: ${err.message}` };
  }
}

module.exports = { analyzeGrantText };
