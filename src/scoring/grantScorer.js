const Anthropic = require("@anthropic-ai/sdk");

const GRANT_TIERS = [
  { minScore: 0,  maxScore: 20,  label: "Not Recommended",  minGrant: 0,      maxGrant: 0 },
  { minScore: 21, maxScore: 35,  label: "Seed",             minGrant: 500,    maxGrant: 2000 },
  { minScore: 36, maxScore: 55,  label: "Early Growth",     minGrant: 2000,   maxGrant: 10000 },
  { minScore: 56, maxScore: 70,  label: "Growth",           minGrant: 10000,  maxGrant: 25000 },
  { minScore: 71, maxScore: 85,  label: "Scaling",          minGrant: 25000,  maxGrant: 50000 },
  { minScore: 86, maxScore: 100, label: "Flagship",         minGrant: 50000,  maxGrant: 100000 },
];

function calculateGrantAmount(totalScore, poolSize = null) {
  const tier = GRANT_TIERS.find((t) => totalScore >= t.minScore && totalScore <= t.maxScore)
    || GRANT_TIERS[0];

  if (tier.maxGrant === 0) {
    return { tier: tier.label, recommendedAmount: 0, minGrant: 0, maxGrant: 0 };
  }

  const tierRange = tier.maxScore - tier.minScore;
  const scoreInTier = totalScore - tier.minScore;
  const ratio = tierRange > 0 ? scoreInTier / tierRange : 0.5;
  const recommendedAmount = Math.round((tier.minGrant + ratio * (tier.maxGrant - tier.minGrant)) / 100) * 100;
  const poolShare = poolSize ? Math.round((totalScore / 100) * poolSize * 0.1) : null;

  return { tier: tier.label, recommendedAmount, minGrant: tier.minGrant, maxGrant: tier.maxGrant, poolShare };
}

async function generateFinalReport(scores, projectInfo, grantRecommendation) {
  // Instantiate client here so dotenv has already run
  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
  const { github, onchain, sentiment, nlp } = scores;

  try {
    const response = await client.messages.create({
      model: "claude-sonnet-4-20250514",
      max_tokens: 800,
      messages: [{
        role: "user",
        content: `You are a public goods grant evaluator. Based on these evaluation results, write a concise grant evaluation report.

Project: ${projectInfo.projectUrl || projectInfo.projectName || "Unknown"}
Grant Application: ${projectInfo.grantText ? projectInfo.grantText.substring(0, 500) : "Not provided"}

Scores:
- GitHub Activity: ${github.score}/25 — ${github.reason}
- Onchain Activity: ${onchain.score}/25 — ${onchain.reason}
- Community Sentiment: ${sentiment.score}/25 — ${sentiment.reason}
- Grant Text Quality: ${nlp.score}/25 — ${nlp.reason}
- TOTAL: ${github.score + onchain.score + sentiment.score + nlp.score}/100

Grant Recommendation: ${grantRecommendation.tier} — $${grantRecommendation.recommendedAmount.toLocaleString()}

Return ONLY a JSON object:
{
  "executiveSummary": "<3-4 sentence summary>",
  "keyStrengths": ["<strength 1>", "<strength 2>", "<strength 3>"],
  "keyRisks": ["<risk 1>", "<risk 2>"],
  "conditions": ["<condition if applicable>"],
  "confidence": "<low|medium|high>",
  "rationale": "<2 sentence explanation>"
}`,
      }],
    });

    const text = response.content[0].text.trim();
    const clean = text.replace(/```json|```/g, "").trim();
    return JSON.parse(clean);
  } catch (err) {
    return {
      executiveSummary: "Evaluation complete based on available data.",
      keyStrengths: [], keyRisks: [], conditions: [],
      confidence: "low",
      rationale: "Automated scoring applied.",
    };
  }
}

function scoreToConfidence(totalScore, dataCompleteness) {
  if (dataCompleteness < 0.5) return "low";
  if (totalScore < 30 || totalScore > 85) return "high";
  return "medium";
}

module.exports = { calculateGrantAmount, generateFinalReport, scoreToConfidence };
