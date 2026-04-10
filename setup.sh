#!/bin/bash

# Update and install basic dependencies
sudo apt-get update
sudo apt-get install -y git ffmpeg build-essential cmake curl

# Install Node.js if not present
if ! command -v node &> /dev/null; then
    echo "Installing Node.js..."
    curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
    sudo apt-get install -y nodejs
fi

# Setup whisper-cpp
if [ ! -d "whisper-cpp" ]; then
    echo "Cloning whisper.cpp..."
    git clone https://github.com/ggerganov/whisper.cpp.git
    cd whisper.cpp
    make
    
    echo "Downloading base model..."
    bash ./models/download-ggml-model.sh base
    cd ..
fi

# Export paths to .env
WHISPER_PATH="$(pwd)/whisper.cpp/main"
echo "WHISPER_PATH=$WHISPER_PATH" >> .env
echo "WHISPER_MODEL=base" >> .env

# Install project dependencies
npm install

echo "------------------------------------------------"
echo "Setup Complete!"
echo "1. Edit .env with your TELEGRAM_BOT_TOKEN"
echo "2. Run 'npm start' to begin"
echo "------------------------------------------------"
