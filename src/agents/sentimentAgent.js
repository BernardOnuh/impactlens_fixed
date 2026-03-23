const Anthropic = require("@anthropic-ai/sdk");

async function analyzeSentiment(projectUrl, projectName) {
  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
  if (!projectUrl && !projectName) {
    return { score: 0, data: {}, reason: "No project URL or name provided" };
  }

  const query = projectName || projectUrl;

  try {
    const response = await client.messages.create({
      model: "claude-sonnet-4-20250514",
      max_tokens: 1000,
      tools: [{ type: "web_search_20250305", name: "web_search" }],
      messages: [
        {
          role: "user",
          content: `Search for information about this public goods project: "${query}"
          
Find evidence of:
1. Community mentions, discussions, or social media presence
2. Press coverage or blog posts
3. User testimonials or reviews
4. Forum discussions (Reddit, Discord mentions, Twitter/X)
5. Any controversy or concerns

After searching, return ONLY a JSON object with no markdown:
{
  "score": <number 0-25>,
  "communityPresence": <"none"|"small"|"moderate"|"large">,
  "sentimentOverall": <"negative"|"neutral"|"positive"|"very_positive">,
  "mentionsFound": <number>,
  "pressCovarage": <boolean>,
  "communityEngagement": <"none"|"low"|"medium"|"high">,
  "concerns": [<list of any concerns found>],
  "highlights": [<list of positive signals>],
  "summary": "<2-sentence social proof summary>"
}

Scoring guide (0-25):
- Active community + press coverage + positive sentiment = 18-25
- Some mentions, neutral to positive = 10-17
- Minimal presence = 4-9
- No presence found = 0-3`,
        },
      ],
    });

    // Extract the final text response
    const textBlock = response.content.find((b) => b.type === "text");
    if (!textBlock) return { score: 5, data: {}, reason: "No sentiment data found" };

    const clean = textBlock.text.replace(/```json|```/g, "").trim();

    // Find JSON in the response
    const jsonMatch = clean.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return { score: 5, data: { summary: clean }, reason: "Could not parse sentiment data" };

    const parsed = JSON.parse(jsonMatch[0]);

    return {
      score: Math.min(25, Math.max(0, parsed.score || 5)),
      data: parsed,
      reason: parsed.summary || "Sentiment analysis complete",
    };
  } catch (err) {
    return { score: 5, data: {}, reason: `Sentiment analysis failed: ${err.message}` };
  }
}

module.exports = { analyzeSentiment };
