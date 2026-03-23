require("dotenv").config();
require("./src/telegramBot");

// Prevent silent crashes from unhandled async errors
process.on("unhandledRejection", (reason, promise) => {
  console.error("⚠️  Unhandled promise rejection:", reason);
});
process.on("uncaughtException", (err) => {
  console.error("💥 Uncaught exception (bot will continue):", err.message);
});
