const fs = require('fs');
const path = require('path');

const filePath = '/home/serge/Cloud-Telegram-MCP/src/index.js';
let content = fs.readFileSync(filePath, 'utf8');

// Fix typo
content = content.replace('arguuments.action', 'arguments.action');

// Add error handler
const oldSpawnEnd = `    agentProcess.on("close", (code) => {
      isAgentRunning = false;
      if (chatId) bot.telegram.sendMessage(chatId, \`✅ Task finished (exit code \${code})\`);
      processNextTask();
    });
  }`;

const newSpawnEnd = `    agentProcess.on("close", (code) => {
      isAgentRunning = false;
      if (chatId) bot.telegram.sendMessage(chatId, \`✅ Task finished (exit code \${code})\`);
      processNextTask();
    });

    agentProcess.on("error", (err) => {
      isAgentRunning = false;
      console.error(\`[Bot] Failed to start Cline: \${err.message}\`);
      if (chatId) bot.telegram.sendMessage(chatId, \`⚠️ Failed to start Cline: \${err.message}\`);
      processNextTask();
    });
  }`;

if (content.includes(oldSpawnEnd)) {
    content = content.replace(oldSpawnEnd, newSpawnEnd);
    fs.writeFileSync(filePath, content);
    console.log('Successfully patched index.js');
} else {
    console.error('Could not find spawn block in index.js');
    process.exit(1);
}
