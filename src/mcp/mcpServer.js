const { Server } = require("@modelcontextprotocol/sdk/server/index.js");
const { StdioServerTransport } = require("@modelcontextprotocol/sdk/server/stdio.js");
const { CallToolRequestSchema, ListToolsRequestSchema } = require("@modelcontextprotocol/sdk/types.js");
const { runEvaluation } = require("./evaluationEngine");

const server = new Server(
  { name: "impactlens", version: "1.0.0" },
  { capabilities: { tools: {} } }
);

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    {
      name: "evaluate_project",
      description:
        "Evaluate a public goods project and recommend a grant amount. Analyzes GitHub activity, onchain wallet data, community sentiment, and grant application text to produce a score (0-100) and recommended funding amount.",
      inputSchema: {
        type: "object",
        properties: {
          project_url: { type: "string", description: "Main project/website URL" },
          project_name: { type: "string", description: "Project name for sentiment search" },
          github_url: { type: "string", description: "GitHub repository URL" },
          wallet_address: { type: "string", description: "Ethereum wallet address of the project" },
          grant_application_text: { type: "string", description: "The grant application or project description text" },
          pool_size: { type: "number", description: "Total grant pool size in USD (optional, for proportional recommendation)" },
        },
      },
    },
    {
      name: "batch_evaluate",
      description: "Evaluate multiple projects at once and rank them by score. Returns a ranked list with grant recommendations.",
      inputSchema: {
        type: "object",
        required: ["projects"],
        properties: {
          projects: {
            type: "array",
            description: "Array of projects to evaluate",
            items: {
              type: "object",
              properties: {
                project_url: { type: "string" },
                project_name: { type: "string" },
                github_url: { type: "string" },
                wallet_address: { type: "string" },
                grant_application_text: { type: "string" },
              },
            },
          },
          pool_size: { type: "number", description: "Total pool to distribute across all projects" },
        },
      },
    },
    {
      name: "score_only",
      description: "Get just the numeric score (0-100) for a project without full report generation. Faster for bulk screening.",
      inputSchema: {
        type: "object",
        properties: {
          project_url: { type: "string" },
          github_url: { type: "string" },
          wallet_address: { type: "string" },
          grant_application_text: { type: "string" },
        },
      },
    },
  ],
}));

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;

  try {
    if (name === "evaluate_project") {
      const result = await runEvaluation({
        projectUrl: args.project_url,
        projectName: args.project_name,
        githubUrl: args.github_url,
        walletAddress: args.wallet_address,
        grantText: args.grant_application_text,
        poolSize: args.pool_size,
      });

      return {
        content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
      };
    }

    if (name === "batch_evaluate") {
      const results = await Promise.all(
        args.projects.map((p) =>
          runEvaluation({
            projectUrl: p.project_url,
            projectName: p.project_name,
            githubUrl: p.github_url,
            walletAddress: p.wallet_address,
            grantText: p.grant_application_text,
            poolSize: args.pool_size,
          })
        )
      );

      // Sort by total score descending
      const ranked = results
        .map((r, i) => ({ rank: 0, project: args.projects[i].project_url || args.projects[i].project_name, ...r }))
        .sort((a, b) => b.totalScore - a.totalScore)
        .map((r, i) => ({ ...r, rank: i + 1 }));

      // Distribute pool proportionally if provided
      if (args.pool_size) {
        const totalScore = ranked.reduce((sum, r) => sum + r.totalScore, 0);
        ranked.forEach((r) => {
          r.poolAllocation = totalScore > 0
            ? Math.round((r.totalScore / totalScore) * args.pool_size)
            : 0;
        });
      }

      return {
        content: [{ type: "text", text: JSON.stringify(ranked, null, 2) }],
      };
    }

    if (name === "score_only") {
      const result = await runEvaluation({
        projectUrl: args.project_url,
        githubUrl: args.github_url,
        walletAddress: args.wallet_address,
        grantText: args.grant_application_text,
        scoreOnly: true,
      });

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify({
              totalScore: result.totalScore,
              tier: result.grantRecommendation.tier,
              recommendedAmount: result.grantRecommendation.recommendedAmount,
              subscores: result.subscores,
            }),
          },
        ],
      };
    }

    throw new Error(`Unknown tool: ${name}`);
  } catch (err) {
    return {
      content: [{ type: "text", text: `Error: ${err.message}` }],
      isError: true,
    };
  }
});

async function startMCPServer() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("ImpactLens MCP server running on stdio");
}

module.exports = { startMCPServer };
