const axios = require("axios");

async function analyzeGitHub(githubUrl) {
  if (!githubUrl) return { score: 0, data: {}, reason: "No GitHub URL provided" };

  try {
    // Extract owner/repo from URL
    const match = githubUrl.match(/github\.com\/([^/]+)\/([^/]+)/);
    if (!match) return { score: 0, data: {}, reason: "Invalid GitHub URL" };

    const [, owner, repo] = match;
    const headers = process.env.GITHUB_TOKEN
      ? { Authorization: `token ${process.env.GITHUB_TOKEN}` }
      : {};

    const [repoRes, commitsRes, contributorsRes] = await Promise.allSettled([
      axios.get(`https://api.github.com/repos/${owner}/${repo}`, { headers }),
      axios.get(`https://api.github.com/repos/${owner}/${repo}/commits?per_page=100`, { headers }),
      axios.get(`https://api.github.com/repos/${owner}/${repo}/contributors?per_page=100`, { headers }),
    ]);

    const repoData = repoRes.status === "fulfilled" ? repoRes.value.data : {};
    const commits = commitsRes.status === "fulfilled" ? commitsRes.value.data : [];
    const contributors = contributorsRes.status === "fulfilled" ? contributorsRes.value.data : [];

    // Calculate repo age in months
    const createdAt = repoData.created_at ? new Date(repoData.created_at) : new Date();
    const ageMonths = Math.max(1, (Date.now() - createdAt) / (1000 * 60 * 60 * 24 * 30));

    // Recent activity: commits in last 90 days
    const ninetyDaysAgo = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
    const recentCommits = commits.filter(
      (c) => c.commit?.author?.date && new Date(c.commit.author.date) > ninetyDaysAgo
    ).length;

    const stars = repoData.stargazers_count || 0;
    const forks = repoData.forks_count || 0;
    const openIssues = repoData.open_issues_count || 0;
    const contributorCount = contributors.length;
    const totalCommits = commits.length;

    // Scoring (out of 25)
    let score = 0;
    score += Math.min(8, recentCommits * 0.5);           // Recent activity (max 8)
    score += Math.min(5, contributorCount * 0.5);         // Team size (max 5)
    score += Math.min(5, Math.log10(stars + 1) * 2.5);   // Stars (max 5)
    score += Math.min(4, Math.log10(forks + 1) * 2);     // Forks (max 4)
    score += Math.min(3, ageMonths > 6 ? 3 : ageMonths / 2); // Maturity (max 3)

    return {
      score: Math.round(score * 10) / 10,
      data: {
        stars,
        forks,
        contributors: contributorCount,
        recentCommits,
        totalCommits,
        ageMonths: Math.round(ageMonths),
        openIssues,
        language: repoData.language,
        description: repoData.description,
      },
      reason: `${recentCommits} commits in last 90 days, ${contributorCount} contributors, ${stars} stars`,
    };
  } catch (err) {
    return { score: 0, data: {}, reason: `GitHub fetch failed: ${err.message}` };
  }
}

module.exports = { analyzeGitHub };
