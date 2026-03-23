# ImpactLens 🔍
### Autonomous Public Goods Grant Evaluation API

ImpactLens evaluates public goods projects across 4 dimensions and recommends grant amounts. Built for the Octant hackathon — designed to be used by humans **and** other AI agents.

---

## How It Works

```
Input: project_url + github_url + wallet_address + grant_text
         ↓
  4 Parallel Agents (each scored 0–25):
  ├── GitHub Agent     → commit activity, contributors, stars
  ├── Onchain Agent    → wallet history, tx activity, age
  ├── Sentiment Agent  → web search for community presence
  └── NLP Agent        → Claude analyzes grant text quality
         ↓
  Total Score (0–100)
         ↓
  Grant Tier + Recommended Amount + AI Report
```

---

## Quick Start

```bash
# Install
npm install

# Configure
cp .env.example .env
# Add your ANTHROPIC_API_KEY (required)
# Add GITHUB_TOKEN and ETHERSCAN_API_KEY (optional but recommended)

# Run REST API
npm start

# Run as MCP server (for agent-to-agent)
npm run mcp
```

---

## REST API

### `POST /evaluate` — Full evaluation
```json
{
  "project_url": "https://myproject.xyz",
  "project_name": "My Project",
  "github_url": "https://github.com/org/repo",
  "wallet_address": "0x123...",
  "grant_application_text": "We are building...",
  "pool_size": 100000
}
```

**Response:**
```json
{
  "totalScore": 72,
  "grantRecommendation": {
    "tier": "Scaling",
    "recommendedAmount": 32000,
    "confidence": "high"
  },
  "subscores": {
    "github":    { "score": 18, "max": 25, "reason": "..." },
    "onchain":   { "score": 16, "max": 25, "reason": "..." },
    "sentiment": { "score": 20, "max": 25, "reason": "..." },
    "nlp":       { "score": 18, "max": 25, "reason": "..." }
  },
  "report": {
    "executiveSummary": "...",
    "keyStrengths": ["...", "..."],
    "keyRisks": ["..."],
    "conditions": [],
    "confidence": "high",
    "rationale": "..."
  }
}
```

### `POST /evaluate/batch` — Rank multiple projects
```json
{
  "projects": [
    { "project_url": "https://project1.xyz", "github_url": "..." },
    { "project_url": "https://project2.xyz", "github_url": "..." }
  ],
  "pool_size": 500000
}
```

### `POST /score` — Fast score only (no report)
```json
{
  "github_url": "https://github.com/org/repo",
  "grant_application_text": "..."
}
```

---

## Grant Tiers

| Score | Tier | Range |
|-------|------|-------|
| 0–20  | Not Recommended | $0 |
| 21–35 | Seed | $500–$2,000 |
| 36–55 | Early Growth | $2,000–$10,000 |
| 56–70 | Growth | $10,000–$25,000 |
| 71–85 | Scaling | $25,000–$50,000 |
| 86–100 | Flagship | $50,000–$100,000 |

---

## MCP Server (Agent-to-Agent)

For use with Claude and other MCP-compatible agents:

```json
{
  "mcpServers": {
    "impactlens": {
      "command": "node",
      "args": ["/path/to/impactlens/mcp.js"]
    }
  }
}
```

**Available MCP tools:**
- `evaluate_project` — Full evaluation
- `batch_evaluate` — Rank multiple projects  
- `score_only` — Fast numeric score

---

## Environment Variables

| Variable | Required | Description |
|----------|----------|-------------|
| `ANTHROPIC_API_KEY` | ✅ | Claude API key |
| `GITHUB_TOKEN` | Recommended | GitHub personal access token |
| `ETHERSCAN_API_KEY` | Recommended | Etherscan API key for onchain data |
| `PORT` | Optional | Server port (default: 3000) |

---

## Hackathon Tracks

This project targets all three Octant tracks:
- **Data Collection** — GitHub + onchain + sentiment agents
- **Data Analysis** — Scoring engine + NLP analysis  
- **Mechanism Design** — Tier-based grant allocation with confidence weighting
