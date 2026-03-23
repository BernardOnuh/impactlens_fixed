const { analyzeGitHub } = require("./agents/githubAgent");
const { analyzeOnchain } = require("./agents/onchainAgent");
const { analyzeSentiment } = require("./agents/sentimentAgent");
const { analyzeGrantText } = require("./agents/nlpAgent");
const { calculateGrantAmount, generateFinalReport, scoreToConfidence } = require("./scoring/grantScorer");

async function runEvaluation(input) {
  const {
    projectUrl,
    projectName,
    githubUrl,
    walletAddress,
    grantText,
    poolSize,
    scoreOnly = false,
  } = input;

  const startTime = Date.now();

  // Run all 4 agents in parallel
  const [github, onchain, sentiment, nlp] = await Promise.all([
    analyzeGitHub(githubUrl),
    analyzeOnchain(walletAddress),
    analyzeSentiment(projectUrl, projectName),
    analyzeGrantText(grantText, projectUrl),
  ]);

  const totalScore = Math.round(github.score + onchain.score + sentiment.score + nlp.score);

  // Calculate data completeness (how many sources were provided)
  const sourcesProvided = [githubUrl, walletAddress, projectUrl || projectName, grantText].filter(Boolean).length;
  const dataCompleteness = sourcesProvided / 4;

  const grantRecommendation = calculateGrantAmount(totalScore, poolSize);
  const confidence = scoreToConfidence(totalScore, dataCompleteness);

  const subscores = {
    github: { score: github.score, max: 25, reason: github.reason, data: github.data },
    onchain: { score: onchain.score, max: 25, reason: onchain.reason, data: onchain.data },
    sentiment: { score: sentiment.score, max: 25, reason: sentiment.reason, data: sentiment.data },
    nlp: { score: nlp.score, max: 25, reason: nlp.reason, data: nlp.data },
  };

  if (scoreOnly) {
    return { totalScore, grantRecommendation, subscores, dataCompleteness, confidence };
  }

  // Generate full AI report
  const report = await generateFinalReport(
    { github, onchain, sentiment, nlp },
    { projectUrl, projectName, grantText },
    grantRecommendation
  );

  return {
    // Core output — what other agents care about
    totalScore,
    grantRecommendation: {
      ...grantRecommendation,
      confidence,
    },

    // Detailed breakdown
    subscores,

    // AI-generated report
    report,

    // Metadata
    meta: {
      evaluatedAt: new Date().toISOString(),
      processingTimeMs: Date.now() - startTime,
      dataCompleteness: Math.round(dataCompleteness * 100),
      sourcesAnalyzed: {
        github: !!githubUrl,
        onchain: !!walletAddress,
        sentiment: !!(projectUrl || projectName),
        grantText: !!grantText,
      },
    },
  };
}

module.exports = { runEvaluation };
