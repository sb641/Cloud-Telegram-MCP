const fs = require('fs');
const filePath = '/home/serge/Cloud-Telegram-MCP/src/index.js';
let content = fs.readFileSync(filePath, 'utf8');
let lines = content.split('\n');

// Ensure the first line is our debug log and the rest is correct
lines[0] = 'console.log("Starting bot...");';

fs.writeFileSync(filePath, lines.join('\n'));
console.log('Fixed first line correctly');
