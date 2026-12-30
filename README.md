# Lxfe: A Real Life Simulator

Lxfe is a simulation of life itself. You step into a person's life and live it: work, relationships, health, money, and the choices that follow. A Groq game master runs the world, the people in it, and the consequences of what you do. Portraits follow how someone looks right now, and the devices you carry connect back to that same world.

## Play

```bash
npm install
npm run dev
```

Open the local address Vite prints. On the title screen, save a Groq API key from [console.groq.com/keys](https://console.groq.com/keys) (starts with `gsk_`). Google Gemini keys will not work. The key stays in this browser only and is sent with your actions to Groq as a Bearer header — never in the URL. New life, Random life, and continue unlock as soon as the key is saved. If a later call fails, the life pauses instead of inventing a scene. Scene images use Pollinations `flux`. The world uses Groq `openai/gpt-oss-20b` / `openai/gpt-oss-120b` (free-tier production models).

Run the life-generation and character-creation tests with `npm test`.

## What you can do

- Choose New life to author a whole person: world and year, identity, appearance, personality, skills, work, home, money, health, family, friends, goals, secrets, and history. Start with a rolled life and change anything. Continue a saved life on this device.
- Choose Random life, pick a year and place, and step into a generated adult's life in the middle of their day. Their Life tab holds a full profile: work, hustle, housing, finances, health, addiction, family, friends, skills, goals, secrets, and history. Family and friends are real people in that world.
- Act in plain language. Suggested actions sit above the command line.
- Open Profile to see yourself and everyone you know. The portrait is the current face: clothes, injuries, and condition update as life changes them.
- Open your device. Messages, calls, RideCity, maps, the browser, PayNet, and the rest go to the same game master and write back into the world. A ride can move you. A text can come back while the device is still open. The scene behind it updates with you.

Saves live in this browser. Open Tools and choose Export Lxfe save if you want a JSON backup. Saves and Groq keys stored by earlier versions still load.
