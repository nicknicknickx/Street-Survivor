# Street Survivor

A living street RPG. The city, the people, and the consequences are run by a Groq game master. This app is that game, with a real title, a phone that behaves like a phone, and portraits that follow how someone looks right now.

## Play

```bash
npm install
npm run dev
```

Open the local address Vite prints. On the title screen, save a Groq API key from [console.groq.com/keys](https://console.groq.com/keys) (starts with `gsk_`). Google Gemini keys will not work. The key stays in this browser only and is sent with your actions to Groq as a Bearer header — never in the URL. New life, drop in, and continue unlock as soon as the key is saved. If a later call fails, the life pauses instead of inventing a scene. Scene images use Pollinations `flux`. The city uses Groq `openai/gpt-oss-20b` / `openai/gpt-oss-120b` (free-tier production models).

## What you can do

- Start a new life, drop in as a stranger, or continue a save on this device.
- Act in plain language. Suggested actions sit above the command line.
- Open Profile to see yourself and everyone you know. The portrait is the current face: clothes, injuries, and condition update when the city changes them.
- Open the phone. Messages, calls, RideCity, maps, the browser, PayNet, and the rest go to the same game master and write back into the world. A ride can move you. A text can come back while the phone is still open. The scene behind the phone updates with you.

Saves live in this browser. Open Tools and choose Export if you want a JSON backup.

## publish-preview

`publish-preview/` is a separate agent that only checks a preview URL and records the visibility you want (private, public, or team). It does not change the game. Run it from that folder with `npx @grok/agent-sdk dev` after `npx @grok/agent-sdk login`. Confirm the actual publish in Cursor’s Publish dialog.
