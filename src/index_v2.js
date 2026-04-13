const { Server } = require("@modelcontextprotocol/sdk/server/index.js");
const { StdioServerTransport } = require("@modelcontextprotocol/sdk/server/stdio.js");
const { CallToolRequestSchema, ListToolsRequestSchema } = require("@modelcontextprotocol/sdk/types.js");
const { Telegraf, Markup } = require("telegraf");
const { spawn, exec } = require("child_process");
const fs = require("fs");
const path = require("path");
require("dotenv").config();
const { transcribeVoice } = require("./whisper");

const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const ALLOWED_USERNAME = process.env.ALLOWED_USERNAME;
const STATE_DIR = path.join(__dirname, "../temp");
const CHAT_ID_FILE = path.join(STATE_DIR, "chatId.txt");
const APPROVALS_DIR = path.join(STATE_DIR, "approvals");

if (!fs.existsSync(STATE_DIR)) fs.mkdirSync(STATE_DIR, { recursive: true });
if (!fs.existsSync(APPROVALS_DIR)) fs.mkdirSync(APPROVALS_DIR, { recursive: true });

if (!BOT_TOKEN) {
  console.error("Error: TELEGRAM_BOT_TOKEN is not set in .env");
  process.exit(1);
}

const bot = new Telegraf(BOT_TOKEN);
const isMcpOnly = process.argv.includes("--mcp-only");

if (!isMcpOnly) {
  // ==========================================
  // MASTER MODE (TELEGRAM POLLING & TASK EXEC)
  // ==========================================
  let isAgentRunning = false;
  const taskQueue = [];

  bot.use(async (ctx, next) => {
    const username = ctx.from?.username;
    if (ALLOWED_USERNAME && username !== ALLOWED_USERNAME) {
      console.warn(`Unauthorized attempt from @${username}`);
      return ctx.reply("Unauthorized.");
    }
    if (ctx.chat?.id) {
      fs.writeFileSync(CHAT_ID_FILE, ctx.chat.id.toString());
    }
    return next();
  });

  bot.command("start", (ctx) => ctx.reply("Ready! Send me a text or voice task, and I will execute it immediately."));
  bot.command("status", (ctx) => ctx.reply(`Agent: ${isAgentRunning ? "🏃 Running" : "💤 Idle"}\nQueue: ${taskQueue.length}`));
  bot.command("stop", (ctx) => {
    exec("pkill -f 'cline '", () => {
      isAgentRunning = false;
      ctx.reply("🛑 Stopped current task.");
      processNextTask();
    });
  });

  function processNextTask() {
    if (isAgentRunning || taskQueue.length === 0) return;
    
    isAgentRunning = true;
    const task = taskQueue.shift();
    const chatId = fs.existsSync(CHAT_ID_FILE) ? fs.readFileSync(CHAT_ID_FILE, "utf8") : null;
    
    if (chatId) bot.telegram.sendMessage(chatId, `🚀 Starting task...`);

    const agentProcess = spawn("cline", [
      task,
      "--act",
      "--auto-approve-all",
      "--yolo"
    ]);

    agentProcess.on("close", (code) => {
      isAgentRunning = false;
      if (chatId) bot.telegram.sendMessage(chatId, `✅ Task finished (exit code ${code})`);
      processNextTask();
    });
  }

  bot.on("text", (ctx) => {
    if (ctx.message.text.startsWith("/")) return;
    taskQueue.push(ctx.message.text);
    ctx.reply("✅ Task queued.");
    processNextTask();
  });

  bot.on("voice", async (ctx) => {
    ctx.reply("🎤 Processing voice...");
    const transcription = await transcribeVoice(bot, ctx.message.voice.file_id);
    if (transcription.startsWith("[")) {
      ctx.reply(transcription);
    } else {
      taskQueue.push(transcription);
      ctx.reply(`📝 Transcribed: "${transcription}"\n✅ Task queued.`);
      processNextTask();
    }
  });

  bot.on("callback_query", (ctx) => {
    const data = ctx.callbackQuery.data;
    const [action, approvalId] = data.split(":");
    fs.writeFileSync(path.join(APPROVALS_DIR, `${approvalId}.result`), action === "approve" ? "APPROVED" : "REJECTED");
    ctx.editMessageReplyMarkup();
    ctx.reply(action === "approve" ? "✅ Approved" : "❌ Rejected");
  });

  bot.launch().then(() => console.log("Master bot started successfully"));

} else {
  // ==========================================
  // MCP ONLY MODE (CLINE TOOL PROVIDER)
  // ==========================================
  const server = new Server({ name: "claude-telegram-mcp", version: "1.0.0" }, { capabilities: { tools: {} } });

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: [
      {
        name: "send_status",
        description: "Sends a status update or message to the user via Telegram.",
        inputSchema: { type: "object", properties: { message: { type: "string" } }, required: ["message"] },
      },
      {
        name: "ask_telegram_permission",
        description: "Asks the user for permission to perform an action via Telegram. Blocks until response.",
        inputSchema: { type: "object", properties: { action: { type: "string" } }, required: ["action"] },
      }
    ],
  }));

  function getChatId() {
    return fs.existsSync(CHAT_ID_FILE) ? fs.readFileSync(CHAT_ID_FILE, "utf8") : null;
  }

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name, arguments } = request.params;
    const chatId = getChatId();

    if (name === "send_status") {
      if (!chatId) return { content: [{ type: "text", text: "No active chat found." }], isError: true };
      await bot.telegram.sendMessage(chatId, `🔔 Status: ${arguments.message}`);
      return { content: [{ type: "text", text: "Message sent successfully" }] };
    } 
    
    if (name === "ask_telegram_permission") {
      if (!chatId) return { content: [{ type: "text", text: "No active chat found." }], isError: true };
      const approvalId = Math.random().toString(36).substring(7);
      
      await bot.telegram.sendMessage(chatId, `⚠️ *Approval Required*\n\n\`${arguments.action}\``, {
        parse_mode: "Markdown",
        ...Markup.inlineKeyboard([
          Markup.button.callback("✅ Approve", `approve:${approvalId}`),
          Markup.button.callback("❌ Reject", `reject:${approvalId}`)
        ])
      });

      const resultFile = path.join(APPROVALS_DIR, `${approvalId}.result`);
      while (!fs.existsSync(resultFile)) {
        await new Promise(r => setTimeout(r, 1000));
      }
      const result = fs.readFileSync(resultFile, "utf8");
      fs.unlinkSync(resultFile);
      return { content: [{ type: "text", text: result }] };
    }

    throw new Error(`Unknown tool: ${name}`);
  });

  const transport = new StdioServerTransport();
  server.connect(transport);
}
