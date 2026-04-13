const fs = require('fs');
const filePath = '/home/serge/Cloud-Telegram-MCP/src/index.js';
let content = fs.readFileSync(filePath, 'utf8');

// Fix the syntax error: ${{err.message} -> ${err.message}
content = content.replace(/\${{err\.message}/g, '${err.message}');

// Fix the typo: arguuments.action -> arguments.action
content = content.replace(/arguuments\.action/g, 'arguments.action');

fs.writeFileSync(filePath, content);
console.log('Fixed syntax error and typo');
