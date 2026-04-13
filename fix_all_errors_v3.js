const fs = require('fs');
const filePath = '/home/serge/Cloud-Telegram-MCP/src/index.js';
let content = fs.readFileSync(filePath, 'utf8');

// 1. Fix prompt escaping
content = content.replace('spawn("cline", [\n      promptContext,', 'spawn("cline", [\n      JSON.stringify(promptContext),');

// 2. Fix error message syntax error
content = content.replace('⚠️ Failed to start Cline: ${{err.message}', '⚠️ Failed to start Cline: ${err.message}');

fs.writeFileSync(filePath, content);
console.log('Fixed prompt escaping and syntax error on VM');
