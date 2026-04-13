const { Server } = require("@modelcontextprotocol/sdk/server/index.js");
const { StdioServerTransport } = require("@modelcontextprotocol/sdk/server/stdio.js");
const {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} = require("@modelcontextprotocol/sdk/types.js");
const { Telegraf, Markup } = require("telegraf");
const { exec, spawn } = require("child_process");
require("dotenv").config();
const { transcribeVoice } = require("./whisper");
const path = require("path");
const fs = require("fs");

let agentProcess = null;
const pendingApprovals = new Map();
let activeChatId = null;

const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const ALLOWED_USERNAME = process.env.ALLOWED_USERNAME;

if (!BOT_TOKEN) {
  console.error("Error: TELEGRAM_BOT_TOKEN is not set in .env");
  process.exit(1);
}

const bot = new Telegraf(BOT_TOKEN);
const QUEUE_FILE = path.join(__dirname, "../temp/queue.json");
const APPROVALS_FILE = path.join(__dirname, "../temp/approvals.json");

function readQueue() {
  try {
    if (!fs.existsSync(QUEUE_FILE)) return [];
    return JSON.parse(fs.readFileSync(QUEUE_FILE, "utf8"));
  } catch (e) { return []; }
}

function writeQueue(queue) {
  if (!fs.existsSync(path.dirname(QUEUE_FILE))) fs.mkdirSync(path.dirname(QUEUE_FILE), { recursive: true });
  fs.writeFileSync(QUEUE_FILE, JSON.stringify(queue));
}

const isMcpOnly = process.argv.includes("--mcp-only");

if (!isMcpOnly) {
  bot.launch().then(() => console.error("Bot started successfully"));
} else {
  console.error("Running in MCP-only mode (no Telegram polling)");
}

// Middleware to check username
bot.use(async (ctx, next) => {
  const username = ctx.from?.username;
  console.log(`Received message from @${username}: ${ctx.message?.text || '[non-text message]'}`);
  if (ALLOWED_USERNAME && username !== ALLOWED_USERNAME) {
    console.warn(`Unauthorized access attempt from @${username}`);
    return ctx.reply("Unauthorized. Access denied.");
  }
  return next();
});

// Handle text messages
bot.on("text", (ctx) => {
  const text = ctx.message.text;
  if (text.startsWith("/")) return; // Ignore commands

  const queue = readQueue();
  queue.push(text);
  writeQueue(queue);
  ctx.reply(`✅ Task received and queued. Current queue size: ${queue.length}`);
});

// Handle voice messages
bot.on("voice", async (ctx) => {
  ctx.reply("🎤 Processing voice message...");
  const transcription = await transcribeVoice(bot, ctx.message.voice.file_id);
  
  if (transcription.startsWith("[")) {
    ctx.reply(transcription); // Error message
  } else {
    const queue = readQueue();
    queue.push(transcription);
    writeQueue(queue);
    ctx.reply(`📝 Transcribed: "${transcription}"\n✅ Task queued.`);
  }
});

// Handle callback queries for approvals
bot.on("callback_query", (ctx) => {
  const data = ctx.callbackQuery.data;
  const [action, approvalId] = data.split(":");
  
  if (pendingApprovals.has(approvalId)) {
    const { resolve } = pendingApprovals.get(approvalId);
    pendingApprovals.delete(approvalId);
    
    ctx.editMessageReplyMarkup(); // Remove buttons
    ctx.reply(action === "approve" ? "✅ Approved" : "❌ Rejected");
    
    resolve(action === "approve" ? "APPROVED" : "REJECTED");
  }
});

bot.command("start", (ctx) => {
  ctx.reply("Welcome! I am your Cline Remote Bridge. Commands:\n/start_agent - Launch Cline\n/stop_agent - Kill Cline\n/agent_status - Check if running");
});

bot.command("status", (ctx) => {
  const agentStatus = agentProcess ? "✅ Running" : "❌ Stopped";
  const queue = readQueue();
  ctx.reply(`Bot Status:\nQueue size: ${queue.length}\nPending approvals: ${pendingApprovals.size}\nAgent: ${agentStatus}`);
});

bot.command("start_agent", (ctx) => {
  console.log("Command /start_agent received");
  if (agentProcess) {
    return ctx.reply("Agent is already running.");
  }

  ctx.reply("🚀 Starting Cline Agent in Duty Mode...");
  
  const prompt = "Опрашивай Telegram через инструмент get_new_tasks. Если пришла задача — выполняй её. Если задач нет — подожди 2 минуты и проверь снова. Будь полностью автономен.";
  
  agentProcess = spawn("cline", [
    JSON.stringify(prompt),
    "--act",
    "--auto-approve-all",
    "--yolo"
  ], {
    env: { ...process.env, PATH: `${process.env.PATH}:/home/serge` }
  });

  agentProcess.stdout.on("data", (data) => {
    console.log(`Agent: ${data}`);
  });

  agentProcess.on("error", (error) => {
    console.error(`Agent spawn failed: ${error.message}`);
    bot.telegram.sendMessage(ctx.chat.id, `⚠️ Failed to start Cline: ${error.message}`);
    agentProcess = null;
  });

  agentProcess.stderr.on("data", (data) => {
    console.error(`Agent Error: ${data}`);
  });

  agentProcess.on("close", (code) => {
    isAgentRunning = false;
    if (chatId) bot.telegram.sendMessage(chatId, `✅ Task finished (exit code ${code})`);
    processNextTask();
  });

  agentProcess.on("error", (err) => {
    isAgentRunning = false;
    console.error(`[Bot] Failed to start Cline: ${err.message}`);
    if (chatId) bot.telegram.sendMessage(chatId, `⚠️ Failed to start Cline: ${err.message}`);
    processNextTask();
  });

  ctx.reply("✅ Cline Agent started successfully.");
});

bot.command("stop_agent", (ctx) => {
  if (!agentProcess) {
    return ctx.reply("Agent is not running.");
  }

  ctx.reply("🛑 Stopping Cline Agent...");
  agentProcess.kill();
  agentProcess = null;
  ctx.reply("✅ Agent stopped.");
});

bot.command("agent_status", (ctx) => {
  if (agentProcess) {
    ctx.reply(`✅ Agent is running (PID: ${agentProcess.pid})`);
  } else {
    ctx.reply("❌ Agent is not running.");
  }
});

/**
 * MCP Server Implementation
 */
const server = new Server(
  {
    name: "claude-telegram-mcp",
    version: "1.0.0",
  },
  {
    capabilities: {
      tools: {},
    },
  }
);

server.setRequestHandler(ListToolsRequestSchema, async () => {
  return {
    tools: [
      {
        name: "get_new_tasks",
        description: "Checks for new tasks sent via Telegram. Blocks if queue is empty.",
        inputSchema: {
          type: "object",
          properties: {
            timeout_ms: { type: "number", description: "Optional timeout in milliseconds" }
          }
        },
      },
      {
        name: "send_status",
        description: "Sends a status update or message to the user via Telegram.",
        inputSchema: {
          type: "object",
          properties: {
            message: { type: "string", description: "The message to send" }
          },
          required: ["message"]
        },
      },
      {
        name: "ask_telegram_permission",
        description: "Asks the user for permission to perform an action via Telegram. Blocks until response.",
        inputSchema: {
          type: "object",
          properties: {
            action: { type: "string", description: "Description of the action to be approved" }
          },
          required: ["action"]
        },
      },
    ],
  };
});

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: toolArgs } = request.params;

  switch (name) {
    case "get_new_tasks": {
      const timeoutMs = toolArgs?.timeout_ms || 120000;
      console.log(`Tool get_new_tasks called, waiting up to ${timeoutMs}ms for a task`);
      const task = await waitForTask(timeoutMs);
      if (task) {
        console.log(`Delivering queued task to agent: ${task}`);
        return { content: [{ type: "text", text: task }] };
      }
      console.log("No tasks available after wait period");
      return { content: [{ type: "text", text: "NO_NEW_TASKS" }] };
    }

    case "send_status": {
      const { message } = toolArgs;
      try {
        // We need a chat ID. The bot will send to the first authorized user it knows.
        // In a single-user setup, we can track the last chat ID.
        // For now, we'll wait for a /start command to get the chat ID.
        // Alternatively, use a hardcoded chat ID if known, but tracking is better.
        // For this MVP, we assume the bot has been interacted with.
        const chatId = await getActiveChatId(); 
        if (!chatId) throw new Error("No active chat found. Please send /start to the bot.");
        
        await bot.telegram.sendMessage(chatId, `🔔 Status: ${message}`);
        return { content: [{ type: "text", text: "Message sent successfully" }] };
      } catch (err) {
        return { content: [{ type: "text", text: `Error: ${err.message}` }], isError: true };
      }
    }

    case "ask_telegram_permission": {
      const { action } = toolArgs;
      const approvalId = Math.random().toString(36).substring(7);
      const chatId = await getActiveChatId();
      
      if (!chatId) return { content: [{ type: "text", text: "Error: No active chat" }], isError: true };

      return new Promise((resolve) => {
        pendingApprovals.set(approvalId, { resolve });
        
        bot.telegram.sendMessage(chatId, `⚠️ *Action Approval Required*\n\nCline wants to:\n\`${action}\``, {
          parse_mode: "Markdown",
          ...Markup.inlineKeyboard([
            Markup.button.callback("✅ Approve", `approve:${approvalId}`),
            Markup.button.callback("❌ Reject", `reject:${approvalId}`)
          ])
        });
      }).then(result => ({ content: [{ type: "text", text: result }] }));
    }

    default:
      throw new Error(`Unknown tool: ${name}`);
  }
});

async function getActiveChatId() {
    // Simple way to get chat ID: listen to messages and store it.
    // In a more robust app, this would be in a DB.
    return activeChatId;
}

async function waitForTask(timeoutMs = 120000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const queue = readQueue();
    if (queue.length > 0) {
      const task = queue.shift();
      writeQueue(queue);
      return task;
    }
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
  return null;
}

bot.on('message', (ctx) => {
    if (!ALLOWED_USERNAME || ctx.from.username === ALLOWED_USERNAME) {
        activeChatId = ctx.chat.id;
    }
});

const transport = new StdioServerTransport();
server.connect(transport);
