const axios = require("axios");

// ─── All chains supported by Alchemy (one API key covers all) ─────────────
// Full list: https://docs.alchemy.com/reference/supported-chains
const ALCHEMY_CHAINS = [
  { name: "Ethereum",        symbol: "ETH",    network: "eth-mainnet",          decimals: 18 },
  { name: "Polygon",         symbol: "POL",    network: "polygon-mainnet",      decimals: 18 },
  { name: "Base",            symbol: "ETH",    network: "base-mainnet",         decimals: 18 },
  { name: "Arbitrum One",    symbol: "ETH",    network: "arb-mainnet",          decimals: 18 },
  { name: "Arbitrum Nova",   symbol: "ETH",    network: "arb-nova",             decimals: 18 },
  { name: "Optimism",        symbol: "ETH",    network: "opt-mainnet",          decimals: 18 },
  { name: "Polygon zkEVM",   symbol: "ETH",    network: "polygonzkevm-mainnet", decimals: 18 },
  { name: "zkSync Era",      symbol: "ETH",    network: "zksync-mainnet",       decimals: 18 },
  { name: "Linea",           symbol: "ETH",    network: "linea-mainnet",        decimals: 18 },
  { name: "Blast",           symbol: "ETH",    network: "blast-mainnet",        decimals: 18 },
  { name: "Scroll",          symbol: "ETH",    network: "scroll-mainnet",       decimals: 18 },
  { name: "Mantle",          symbol: "MNT",    network: "mantle-mainnet",       decimals: 18 },
  { name: "opBNB",           symbol: "BNB",    network: "opbnb-mainnet",        decimals: 18 },
  { name: "Gnosis",          symbol: "xDAI",   network: "gnosis-mainnet",       decimals: 18 },
  { name: "Zora",            symbol: "ETH",    network: "zora-mainnet",         decimals: 18 },
  { name: "Fraxtal",         symbol: "frxETH", network: "frax-mainnet",         decimals: 18 },
  { name: "Worldchain",      symbol: "ETH",    network: "worldchain-mainnet",   decimals: 18 },
  { name: "Astar",           symbol: "ASTR",   network: "astar-mainnet",        decimals: 18 },
  { name: "Berachain",       symbol: "BERA",   network: "berachain-mainnet",    decimals: 18 },
  { name: "Fantom",          symbol: "FTM",    network: "fantom-mainnet",       decimals: 18 },
];

// ─── Fetch single chain via Alchemy ──────────────────────────────────────
async function fetchAlchemyChain(chain, walletAddress, apiKey) {
  const baseUrl = `https://${chain.network}.g.alchemy.com/v2/${apiKey}`;

  try {
    const [balanceRes, txFromRes, txToRes] = await Promise.allSettled([
      // Native balance
      axios.post(baseUrl, {
        jsonrpc: "2.0", id: 1, method: "eth_getBalance",
        params: [walletAddress, "latest"],
      }, { timeout: 8000 }),

      // Outgoing transfers (project is actively sending)
      axios.post(baseUrl, {
        jsonrpc: "2.0", id: 2,
        method: "alchemy_getAssetTransfers",
        params: [{ fromAddress: walletAddress, category: ["external", "erc20", "erc721", "erc1155"], maxCount: "0x64", order: "asc" }],
      }, { timeout: 8000 }),

      // Incoming transfers (project is receiving funding/usage)
      axios.post(baseUrl, {
        jsonrpc: "2.0", id: 3,
        method: "alchemy_getAssetTransfers",
        params: [{ toAddress: walletAddress, category: ["external", "erc20"], maxCount: "0x64", order: "asc" }],
      }, { timeout: 8000 }),
    ]);

    // Parse balance
    const balanceHex = balanceRes.status === "fulfilled" ? balanceRes.value.data?.result : "0x0";
    const balance = parseInt(balanceHex || "0x0", 16) / 10 ** chain.decimals;

    // Parse transfers
    const outTx = txFromRes.status === "fulfilled" ? (txFromRes.value.data?.result?.transfers || []) : [];
    const inTx  = txToRes.status === "fulfilled"   ? (txToRes.value.data?.result?.transfers  || []) : [];
    const allTx = [...outTx, ...inTx];

    const ninetyDaysAgo = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
    const recentTx = allTx.filter((tx) =>
      tx.metadata?.blockTimestamp ? new Date(tx.metadata.blockTimestamp) > ninetyDaysAgo : false
    ).length;

    const timestamps = allTx
      .map((tx) => tx.metadata?.blockTimestamp ? new Date(tx.metadata.blockTimestamp) : null)
      .filter(Boolean)
      .sort((a, b) => a - b);

    const walletAgeMonths = timestamps.length > 0
      ? (Date.now() - timestamps[0]) / (1000 * 60 * 60 * 24 * 30) : 0;

    return {
      chain: chain.name,
      symbol: chain.symbol,
      balance: Math.round(balance * 10000) / 10000,
      totalTx: allTx.length,
      recentTx,
      walletAgeMonths: Math.round(walletAgeMonths),
      active: allTx.length > 0,
    };
  } catch {
    return {
      chain: chain.name, symbol: chain.symbol,
      balance: 0, totalTx: 0, recentTx: 0, walletAgeMonths: 0, active: false,
    };
  }
}

// ─── Main analyzeOnchain ──────────────────────────────────────────────────
async function analyzeOnchain(walletAddress) {
  if (!walletAddress) return { score: 0, data: {}, reason: "No wallet address provided" };

  const apiKey = process.env.ALCHEMY_API_KEY;
  if (!apiKey) {
    return { score: 0, data: {}, reason: "ALCHEMY_API_KEY not set — onchain analysis skipped" };
  }

  // Scan all Alchemy chains in parallel
  const chainResults = await Promise.all(
    ALCHEMY_CHAINS.map((chain) => fetchAlchemyChain(chain, walletAddress, apiKey))
  );

  const activeChains      = chainResults.filter((c) => c.active);
  const totalTxAllChains  = chainResults.reduce((sum, c) => sum + c.totalTx, 0);
  const totalRecentTx     = chainResults.reduce((sum, c) => sum + c.recentTx, 0);
  const maxWalletAge      = Math.max(...chainResults.map((c) => c.walletAgeMonths), 0);
  const chainsWithActivity = activeChains.length;

  // Scoring (out of 25)
  let score = 0;
  score += Math.min(7, totalRecentTx * 0.3);                          // Recent cross-chain activity
  score += Math.min(5, Math.log10(totalTxAllChains + 1) * 2.5);       // Total tx history
  score += Math.min(5, maxWalletAge > 12 ? 5 : maxWalletAge / 2.4);  // Wallet maturity
  score += Math.min(5, chainsWithActivity * 0.8);                      // Multi-chain diversity
  score += Math.min(3, chainsWithActivity * 0.5);                      // Coverage bonus

  return {
    score: Math.round(score * 10) / 10,
    data: {
      chainsScanned: ALCHEMY_CHAINS.length,
      activeChains: chainsWithActivity,
      totalTransactionsAllChains: totalTxAllChains,
      recentTransactionsAllChains: totalRecentTx,
      oldestWalletAgeMonths: maxWalletAge,
      chainBreakdown: activeChains.map((c) => ({
        chain: c.chain,
        totalTx: c.totalTx,
        recentTx: c.recentTx,
        balance: `${c.balance} ${c.symbol}`,
        walletAgeMonths: c.walletAgeMonths,
      })),
      inactiveChains: chainResults.filter((c) => !c.active).map((c) => c.chain),
    },
    reason: `Active on ${chainsWithActivity}/${ALCHEMY_CHAINS.length} chains, ${totalTxAllChains} total txns, ${totalRecentTx} recent`,
  };
}

module.exports = { analyzeOnchain, ALCHEMY_CHAINS };
