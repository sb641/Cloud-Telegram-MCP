const { exec } = require("child_process");
const fs = require("fs");
const path = require("path");
const axios = require("axios");

async function transcribeVoice(bot, fileId) {
  const whisperPath = process.env.WHISPER_PATH || "whisper-cpp";
  const whisperModel = process.env.WHISPER_MODEL || "base";
  const tempDir = path.join(__dirname, "../temp");
  
  if (!fs.existsSync(tempDir)) fs.mkdirSync(tempDir);

  try {
    const fileLink = await bot.telegram.getFileLink(fileId);
    const oggPath = path.join(tempDir, `${fileId}.ogg`);
    const wavPath = path.join(tempDir, `${fileId}.wav`);

    // Download
    const response = await axios({ url: fileLink.href, responseType: "stream" });
    await new Promise((resolve, reject) => {
      response.data.pipe(fs.createWriteStream(oggPath)).on("finish", resolve).on("error", reject);
    });

    // Convert to WAV (whisper-cpp requires 16kHz mono WAV)
    await new Promise((resolve, reject) => {
      exec(`ffmpeg -i ${oggPath} -ar 16000 -ac 1 -c:a pcm_s16le ${wavPath} -y`, (err) => {
        if (err) reject(err); else resolve();
      });
    });

    // Transcribe (using -l auto to detect Russian/English automatically)
    const transcription = await new Promise((resolve, reject) => {
      exec(`${whisperPath} -m models/ggml-${whisperModel}.bin -f ${wavPath} -nt -l auto`, (err, stdout) => {
        if (err) reject(err); else resolve(stdout.trim());
      });
    });

    // Cleanup
    fs.unlinkSync(oggPath);
    fs.unlinkSync(wavPath);

    return transcription;
  } catch (err) {
    console.error("Transcription error:", err);
    return `[Transcription Error: ${err.message}]`;
  }
}

module.exports = { transcribeVoice };
