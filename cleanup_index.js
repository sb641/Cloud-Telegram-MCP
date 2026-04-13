const fs = require('fs');
const filePath = '/home/serge/Cloud-Telegram-MCP/src/index.js';
let content = fs.readFileSync(filePath, 'utf8');
let lines = content.split('\n');

// Remove my debug line
if (lines[0].includes('Starting bot...')) {
    lines.shift();
}

content = lines.join('\n');

// Change bot.launch() to drop pending updates
content = content.replace('bot.launch().then', 'bot.launch({ dropPendingUpdates: true }).then');

fs.writeFileSync(filePath, content);
console.log('Cleaned up and added dropPendingUpdates');
