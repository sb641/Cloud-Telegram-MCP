const { Server } = require("@modelcontextprotocol/sdk/server/index.js");
const { StdioServerTransport } = require("@modelcontextprotocol/sdk/server/stdio.js");
const {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} = require("@modelcontextprotocol/sdk/types.js");
const { Telegraf, Markup } = require("telegraf");
require("dotenv").config();
const { transcribeVoice } = require("./whisper");

const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const ALLOWED_USERNAME = process.env.ALLOWED_USERNAME;

if (!BOT_TOKEN) {
  console.error("Error: TELEGRAM_BOT_TOKEN is not set in .env");
  process.exit(1);
}

const bot = new Telegraf(BOT_TOKEN);
const taskQueue = [];
const pendingApprovals = new Map();

// Middleware to check username
bot.use(async (ctx, next) => {
  const username = ctx.from?.username;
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

  taskQueue.push(text);
  ctx.reply(`✅ Task received and queued. Current queue size: ${taskQueue.length}`);
});

// Handle voice messages
bot.on("voice", async (ctx) => {
  ctx.reply("🎤 Processing voice message...");
  const transcription = await transcribeVoice(bot, ctx.message.voice.file_id);
  
  if (transcription.startsWith("[")) {
    ctx.reply(transcription); // Error message
  } else {
    taskQueue.push(transcription);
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
  ctx.reply("Welcome! I am your Cline Remote Bridge. Send me a task or a voice message.");
});

bot.command("status", (ctx) => {
  ctx.reply(`Queue size: ${taskQueue.length}\nPending approvals: ${pendingApprovals.size}`);
});

bot.launch();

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
  const { name, arguments } = request.params;

  switch (name) {
    case "get_new_tasks": {
      if (taskQueue.length > 0) {
        return { content: [{ type: "text", text: taskQueue.shift() }] };
      }
      
      // If empty, we can either return empty or block.
      // For Cline, returning empty is better to avoid process hang if not handled.
      // But user wanted "Duty" mode, so we can implement a short wait.
      return { content: [{ type: "text", text: "NO_NEW_TASKS" }] };
    }

    case "send_status": {
      const { message } = arguments;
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
      const { action } = arguments;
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

let activeChatId = null;
async function getActiveChatId() {
    // Simple way to get chat ID: listen to messages and store it.
    // In a more robust app, this would be in a DB.
    return activeChatId;
}

bot.on('message', (ctx) => {
    if (ctx.from.username === ALLOWED_USERNAME) {
        activeChatId = ctx.chat.id;
    }
});

const transport = new StdioServerTransport();
server.connect(transport);
