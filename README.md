# Claude-Telegram-MCP

This project transforms **Cline** (in VS Code) into an autonomous agent that can be controlled via **Telegram**.

It's perfect for when you leave your computer but want to be able to set tasks (via voice or text), receive status updates, and approve Cline's actions directly from your smartphone.

## ✨ Features
- 📱 **Remote Control**: Set tasks via a Telegram bot.
- 🎤 **Voice Input**: The bot automatically transcribes your voice messages using local `whisper-cpp` (for free).
- 🔐 **Security**: The bot only responds to your specific Telegram account.
- 🚦 **Approval Loop**: Cline won't touch the code without your confirmation in Telegram (Approve/Reject buttons).
- 🛠 **Global Skills**: Full support for your custom skills (`investigate`, `eng-planner`, etc.).
- ☁️ **Google Cloud Ready**: Automated setup script for VM deployment.

## 🚀 Quick Start on Google Cloud VM

1. **Clone the project to your VM:**
   ```bash
   git clone https://github.com/sb641/Cloud-Telegram-MCP.git
   cd Cloud-Telegram-MCP
   ```

2. **Run the setup script:**
   ```bash
   chmod +x setup.sh
   ./setup.sh
   ```

3. **Configure `.env`:**
   Insert your `TELEGRAM_BOT_TOKEN` and `ALLOWED_USERNAME`.

4. **Start the MCP server:**
   ```bash
   npm start
   ```

5. **Configure Cline in VS Code:**
   - Add a new MCP server in Cline settings:
     - **Name:** Telegram
     - **Command:** `node`
     - **Arguments:** `path/to/Claude-Telegram-MCP/src/index.js`
   - Enable **Auto-approve** for file/terminal/read-only tools.
   - Copy the content of `CLINE_INSTRUCTIONS.md` into **Custom Instructions**.

## 📖 How to Use
- Send `/start` to your bot.
- Before leaving your PC, tell Cline in VS Code: *"Start Duty Mode"*.
- You can now close your laptop and interact with it via Telegram!
- To stop, send *"Stop"* to the bot or cancel the task in VS Code.

## License
MIT
