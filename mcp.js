require("dotenv").config();
const { startMCPServer } = require("./src/mcp/mcpServer");
startMCPServer().catch(console.error);
