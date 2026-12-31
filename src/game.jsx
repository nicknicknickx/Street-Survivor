import React, { useState, useEffect, useRef, useCallback } from 'react';
import { buildRandomLifeStart, personalizePhone } from './life/start.js';
import { applyRoutine } from './life/routine.js';
import { gmProfileContext, anchorStartResponse, syncProfile, orderByCloseness, lifeSuggestions, profileFor, relationOf, profileForNpc, addictionLabels } from './life/profile.js';
import LifeProfilePanel from './life/LifeProfilePanel.jsx';
import RandomLifeSetup from './life/RandomLifeSetup.jsx';
import LifeCreator from './life/LifeCreator.jsx';
import { startFromAuthored } from './life/authored.js';
import { enrichNpc, enrichChar, enrichCast, worldFromState, rememberWorld, civicFor, gmCivicContext, gmPersonContext } from './world/attach.js';
import PersonRecord from './world/PersonRecord.jsx';
import CivicPanel from './world/CivicPanel.jsx';
import {
  compactGmHistoryText,
  buildConversationContextPayload,
  mergeConversationLines,
  filterPlayerSuggestions,
  conversationNeedsNpcReply,
  getPlayerNameLabels,
  conversationRepairPrompt,
  gmConversationHasNpcReply,
  synthesizeNpcReplyFromNarrative,
  defaultPlayerSuggestions,
  isConversationCommand,
  isConversationReplyTurn,
  isConversationEndCommand,
  conversationStillActive,
  shouldRunConversationRepair,
  mergeGmRepairResponse,
  conversationSuggestionsFromGm
} from './game/conversation.js';
import { mergeQuestUpdates, migrateQuestsFromSave, questSummaryForGm, applyQuestDeadlines, applyQuestSettlements, questsByStatus } from './game/quests.js';
import {
  pickLifeEventHook,
  filterActionPrompts,
  applyLifeEventHook,
  hookRequiresPlayerChoice,
  presentLifeEventHook,
  playerChoseLifeEventPrompt,
  matchLifeEventPromptChoice,
  normalizeStagedLifeEvent,
  resolveLifeEventMemoryNpc
} from './game/events.js';
import {
  migrateRelationshipMemories,
  recordRelationshipMemory,
  relationshipMemoriesForGm,
  ingestNpcRapportMemories,
  detectFavorFromPlayerLine,
  withRelationshipMemoriesOnLive
} from './game/relationships.js';


    
    // ========== API CONFIG - Groq ==========
    // Key is loaded from localStorage or prompted. Never hardcode. Never put the key in a URL.
    // Storage keys keep their original names so existing saves and Groq keys still load.
    const GROQ_KEY_STORAGE = 'ss_groq_key';
    const SAVES_STORAGE = 'street_survival_saves_v3_ss';
    let apiKey = (typeof localStorage !== 'undefined' && localStorage.getItem(GROQ_KEY_STORAGE)) || '';
    let lastSceneRequestAt = 0;
    // Normalize pasted keys: trim, strip accidental "Bearer ", drop quotes/newlines.
    function normalizeGroqKey(raw) {
      let k = String(raw || '').trim();
      k = k.replace(/^Bearer\s+/i, '').trim();
      k = k.replace(/^["']+|["']+$/g, '').trim();
      k = k.replace(/\s+/g, '');
      return k;
    }
    function groqKeyHint(raw) {
      const k = normalizeGroqKey(raw);
      if (!k) return 'Paste a Groq API key from console.groq.com/keys.';
      if (/^AIza/i.test(k) || /generativelanguage|gemini/i.test(k)) {
        return 'That looks like a Google Gemini key. Lxfe needs a Groq key from console.groq.com/keys (usually starts with gsk_).';
      }
      if (/^xai-/i.test(k)) {
        return 'That looks like an xAI Grok key, not Groq. Get a Groq key at console.groq.com/keys.';
      }
      if (!/^gsk_/i.test(k)) {
        return 'Groq keys usually start with gsk_. Create one at console.groq.com/keys and paste it here.';
      }
      return '';
    }
    function setApiKey(next) {
      apiKey = normalizeGroqKey(next);
      try {
        if (apiKey) localStorage.setItem(GROQ_KEY_STORAGE, apiKey);
        else localStorage.removeItem(GROQ_KEY_STORAGE);
        // Drop the old Gemini key so a stale Google key cannot be sent by mistake.
        localStorage.removeItem('ss_gemini_key');
      } catch (e) {}
    }
    // Free / developer production models (Llama 3.x is Enterprise-only after Aug 2026).
    const MODEL_CASCADE = [
      'openai/gpt-oss-20b',
      'openai/gpt-oss-120b'
    ];
    const PLAY_MODELS = MODEL_CASCADE.slice(0, 2);
    const GM_TIMEOUT_MS = 22000;
    const GM_BUDGET_MS = 50000;
    const GM_MAX_TOKENS = 2800;
    const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';
    const groqErrorMessage = (status, data, raw) => {
      const code = String(data?.error?.code || '');
      const msg = String(data?.error?.message || raw || '').slice(0, 220);
      if (status === 401 || status === 403 || /invalid_api_key/i.test(code) || /invalid api key/i.test(msg)) {
        return 'Groq rejected this key. Create a new key at console.groq.com/keys (starts with gsk_), paste it on the title screen, and Save. Gemini / xAI keys will not work.';
      }
      if (/model_decommissioned|model_not_found|model_permission/i.test(code + msg)) {
        return msg || 'This Groq model is not available on your plan. Try again after an app update.';
      }
      if (status === 429) return msg || 'Groq rate limited. Wait a moment and retry.';
      if (status === 400) return msg || 'Groq rejected the request.';
      if (status) return msg || `Groq did not answer (${status}).`;
      return 'Groq did not answer. Check the network and try again.';
    };
    // Keep chat history small so later turns stay fast.
    function sanitizeConversationParticipants(participants, playerName = '') {
      const list = Array.isArray(participants) ? participants : [participants];
      const playerNorm = String(playerName || '').trim().toLowerCase();
      const seen = new Set();
      const out = [];
      list.forEach((name) => {
        const cleaned = String(name || '').trim();
        if (!cleaned) return;
        const norm = cleaned.toLowerCase();
        if (norm === playerNorm || norm === 'you' || norm === 'player' || norm === 'me') return;
        if (seen.has(norm)) return;
        seen.add(norm);
        out.push(cleaned);
      });
      return out;
    }
    async function groqRequest(model, key, opts, timeoutMs = 14000) {
      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
      const body = {
        model,
        messages: opts.messages || [],
        temperature: opts.temperature ?? 0.85,
        max_tokens: opts.max_tokens ?? 1024
      };
      if (opts.jsonMode) body.response_format = { type: 'json_object' };
      try {
        const response = await fetch(GROQ_URL, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${key}`
          },
          body: JSON.stringify(body),
          signal: ctrl ? ctrl.signal : undefined
        });
        const raw = await response.text().catch(() => '');
        let data = null;
        try { data = raw ? JSON.parse(raw) : null; } catch (_) { data = null; }
        const text = data?.choices?.[0]?.message?.content || '';
        return { response, data, raw, text, timedOut: false };
      } catch (e) {
        const timedOut = e?.name === 'AbortError';
        const msg = timedOut
          ? `Groq timed out on ${model}. Check the network and try again.`
          : String(e?.message || 'Groq request failed');
        return {
          response: { ok: false, status: 0, statusText: timedOut ? 'timeout' : 'error' },
          data: { error: { message: msg } },
          raw: msg,
          text: '',
          timedOut
        };
      } finally {
        if (timer) clearTimeout(timer);
      }
    }
    // Tiny chat call for optional key checks. Save still unlocks without probing.
    const PROBE_MODELS = MODEL_CASCADE.slice(0, 2);
    async function probeGroq(key, onProgress) {
      const k = String(key || '').trim();
      if (!k) return { ok: false, error: 'A Groq key is required.' };
      let lastStatus = 0;
      let lastData = null;
      let lastRaw = '';
      for (let i = 0; i < PROBE_MODELS.length; i++) {
        const model = PROBE_MODELS[i];
        if (typeof onProgress === 'function') onProgress(`Asking Groq (${model})…`);
        try {
          const { response, data, raw, text, timedOut } = await groqRequest(model, k, {
            messages: [{ role: 'user', content: 'Reply with the single word ready.' }],
            temperature: 0,
            max_tokens: 16
          }, 10000);
          lastStatus = response.status;
          lastData = data;
          lastRaw = raw;
          if (timedOut) continue;
          if (response.status === 400 || response.status === 401 || response.status === 403) {
            return { ok: false, error: groqErrorMessage(response.status, data, raw) };
          }
          if (!response.ok) continue;
          if (text && String(text).trim()) return { ok: true, model };
        } catch (e) {
          lastStatus = 0;
          lastData = null;
          lastRaw = String(e?.message || '');
        }
      }
      return {
        ok: false,
        error: `${groqErrorMessage(lastStatus, lastData, lastRaw)} Play stays closed.`
      };
    }

    // Deep clone so entity databases never share references
    const deepClone = (obj) => {
      try { return JSON.parse(JSON.stringify(obj)); }
      catch (e) { return obj; }
    };

    // Safe SVG → data URI (base64 preferred - utf8 data URIs often fail in <img>)
    const svgToDataUri = (svg) => {
      try {
        return 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(svg)));
      } catch (e) {
        return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
      }
    };

    // SVG stick-figure fallback only if photo URL fails
    const npcAvatarSvgFallback = (name, appearance) => {
      const seed = String(name || 'x').split('').reduce((a, c) => a + c.charCodeAt(0), 0);
      const app = String(appearance || '').toLowerCase();
      const hues = [200, 260, 320, 20, 140, 40, 180, 300, 15, 170];
      let h = hues[seed % hues.length];
      let skin = `hsl(${25 + (seed % 20)},35%,${42 + (seed % 18)}%)`;
      if (/pale|fair|ashen/.test(app)) skin = 'hsl(20,30%,72%)';
      else if (/dark|brown|black skin|deep/.test(app)) skin = 'hsl(25,40%,28%)';
      else if (/olive|tan|bronze/.test(app)) skin = 'hsl(30,40%,48%)';
      let hair = `hsl(${h},40%,${20 + (seed % 25)}%)`;
      if (/blonde|blond|gold/.test(app)) hair = 'hsl(45,60%,55%)';
      else if (/red|ginger|auburn/.test(app)) hair = 'hsl(15,65%,40%)';
      else if (/white|silver|grey|gray/.test(app)) hair = 'hsl(0,0%,75%)';
      else if (/black|dark hair/.test(app)) hair = 'hsl(0,0%,12%)';
      const bgH = hues[(seed + 2) % hues.length];
      const initials = String(name || '?').split(/\s+/).map(w => w[0] || '').join('').slice(0, 2).toUpperCase() || '?';
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160" viewBox="0 0 160 160">
        <rect width="160" height="160" fill="hsl(${bgH},40%,12%)"/>
        <ellipse cx="80" cy="150" rx="50" ry="30" fill="hsl(${h},25%,25%)"/>
        <circle cx="80" cy="70" r="34" fill="${skin}"/>
        <path d="M46 68 Q50 32 80 30 Q110 32 114 68 Q108 48 80 46 Q52 48 46 68Z" fill="${hair}"/>
        <circle cx="66" cy="74" r="3" fill="#111"/><circle cx="94" cy="74" r="3" fill="#111"/>
        <text x="80" y="148" text-anchor="middle" fill="#fff9" font-family="monospace" font-size="11" font-weight="700">${initials}</text>
      </svg>`;
      return svgToDataUri(svg);
    };

    // Live portrait. The URL changes whenever appearance, clothes, or condition change.
    const portraitUrl = (name, appearance, extraFacts = '', clothing = '', liveStatus = '') => {
      const app = String(appearance || '').trim().slice(0, 140);
      const clothes = String(clothing || '').trim().slice(0, 80);
      const facts = String(extraFacts || '').trim().slice(0, 60);
      const status = String(liveStatus || '').trim().slice(0, 80);
      const who = String(name || 'adult').trim().slice(0, 48);
      const seedSrc = `${who}|${app}|${clothes}|${status}|${facts}`;
      const seed = Math.abs(seedSrc.split('').reduce((a, c) => a + c.charCodeAt(0) * 31, 7)) % 999999;
      const q = [who, app, clothes ? ('wearing ' + clothes) : '', status, facts].filter(Boolean).join(', ');
      const prompt = `photorealistic portrait photograph of one real adult, ${q}, natural skin, sharp focus, not cartoon, not anime`;
      return `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}?width=512&height=512&nologo=true&seed=${seed}&model=flux`;
    };
    const npcAvatarDataUri = portraitUrl;

    function personLook(name, npcs, charData, healthData, stats) {
      const player = `${charData?.firstName || ''} ${charData?.lastName || ''}`.trim();
      if (name && player && String(name).toLowerCase() === player.toLowerCase()) {
        return {
          name: player,
          appearance: charData?.appearance || charData?.backgroundDetails || '',
          clothing: charData?.clothing || '',
          status: [
            (healthData?.physical || []).join(', '),
            charData?.mood || '',
            charData?.current_activity || '',
            (stats?.hp ?? 100) < 50 ? 'visibly injured' : '',
            (stats?.high || 0) > 30 ? 'looking under the influence' : ''
          ].filter(Boolean).join(', ')
        };
      }
      const n = (npcs || []).find(x => String(x?.name || '').toLowerCase() === String(name || '').toLowerCase()) || {};
      return {
        name: name || 'Unknown',
        appearance: n.appearance || n.style || '',
        clothing: n.clothing || n.wearing || '',
          status: [
            n.health_status && n.health_status !== 'Alive' ? n.health_status : '',
            n.mood || '',
            n.current_activity || '',
            n.demeanor || ''
          ].filter(Boolean).join(', ')
      };
    }

    function LivePortrait({ name, appearance, clothing, status, facts, className }) {
      const remote = portraitUrl(name, appearance, facts, clothing, status);
      const fallback = npcAvatarSvgFallback(name, `${appearance || ''} ${clothing || ''} ${status || ''}`);
      const [src, setSrc] = useState(fallback);
      useEffect(() => {
        let dead = false;
        let obj = '';
        setSrc(fallback);
        (async () => {
          try {
            const res = await fetch(remote);
            if (!res.ok) return;
            const blob = await res.blob();
            if (!String(blob.type || '').startsWith('image/')) return;
            obj = URL.createObjectURL(blob);
            if (!dead) setSrc(obj);
          } catch (_) {}
        })();
        return () => { dead = true; if (obj) URL.revokeObjectURL(obj); };
      }, [remote, fallback]);
      return <img src={src} alt="" referrerPolicy="no-referrer" className={className || ''} />;
    }

    // Inventory item icon from name/type
    const itemImageDataUri = (item) => {
      const name = item?.name || 'Item';
      const type = (item?.type || 'item').toLowerCase();
      const seed = name.split('').reduce((a, c) => a + c.charCodeAt(0), 0);
      const lower = name.toLowerCase();
      let icon = '■';
      let h = 220;
      if (type === 'device' || /phone|laptop|tablet|burner/.test(lower)) { icon = '▣'; h = 200; }
      else if (type === 'vehicle' || /\b(car|suv|truck|bike)\b/.test(lower)) { icon = '☰'; h = 30; }
      else if (type === 'weapon' || /knife|gun|bat|blade/.test(lower)) { icon = '⚔'; h = 0; }
      else if (/key/.test(lower)) { icon = '⚿'; h = 45; }
      else if (/cash|wallet|money|coin/.test(lower)) { icon = '$'; h = 140; }
      else if (/food|water|bottle|bread|meal/.test(lower)) { icon = '●'; h = 90; }
      else if (/med|bandage|chip|pill/.test(lower)) { icon = '+'; h = 160; }
      else { icon = name[0]?.toUpperCase() || '?'; h = 200 + (seed % 80); }
      const h2 = (h + 40) % 360;
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96">
        <defs><linearGradient id="ig" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="hsl(${h},40%,22%)"/><stop offset="100%" stop-color="hsl(${h2},35%,12%)"/>
        </linearGradient></defs>
        <rect width="96" height="96" rx="12" fill="url(#ig)" stroke="hsl(${h},30%,35%)" stroke-width="2"/>
        <text x="48" y="58" text-anchor="middle" fill="hsl(${h},50%,75%)" font-family="monospace" font-size="28" font-weight="700">${icon}</text>
      </svg>`;
      return svgToDataUri(svg);
    };

    // Atmospheric scene visual (always works offline)
    const sceneFallbackDataUri = (location, prompt) => {
      const seed = String(location || prompt || 'city').split('').reduce((a, c) => a + c.charCodeAt(0), 0);
      const night = /night|dark|midnight|evening|alley|rain/i.test(String(prompt || '') + String(location || ''));
      const h = night ? 230 : 200 + (seed % 40);
      const label = String(location || 'Street').replace(/[<>&'"]/g, '').slice(0, 40);
      const windows = [180, 220, 340, 450, 520, 620].map((x, i) =>
        `<rect x="${x}" y="${140 + (i % 3) * 40}" width="14" height="18" fill="hsl(45,90%,${night ? 55 : 35}%)" opacity="0.75"/>`
      ).join('');
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="450" viewBox="0 0 800 450">
        <defs>
          <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="hsl(${h},40%,${night ? 8 : 18}%)"/>
            <stop offset="100%" stop-color="hsl(${(h + 20) % 360},30%,${night ? 4 : 10}%)"/>
          </linearGradient>
        </defs>
        <rect width="800" height="450" fill="url(#sky)"/>
        <rect x="40" y="120" width="90" height="280" fill="hsl(${h},20%,14%)"/>
        <rect x="150" y="80" width="120" height="320" fill="hsl(${(h + 10) % 360},18%,12%)"/>
        <rect x="300" y="100" width="70" height="300" fill="hsl(${h},22%,16%)"/>
        <rect x="400" y="60" width="160" height="340" fill="hsl(${(h + 5) % 360},15%,11%)"/>
        <rect x="580" y="110" width="100" height="290" fill="hsl(${h},18%,13%)"/>
        <rect x="700" y="90" width="80" height="310" fill="hsl(${(h + 15) % 360},20%,15%)"/>
        ${windows}
        <rect x="0" y="400" width="800" height="50" fill="hsla(${h},20%,5%,0.9)"/>
        <text x="24" y="430" fill="#d7c7a6" font-family="sans-serif" font-size="16">${label}</text>
      </svg>`;
      return svgToDataUri(svg);
    };

    // Large unique name pools - never reuse
    const FIRST_NAMES = [
      'Marcus','Elena','Priya','Diego','Kai','Nina','Avery','Jordan','Riley','Quinn',
      'Samir','Lila','Omar','Chloe','Theo','Maya','Leo','Sofia','Andre','Zara',
      'Noah','Isla','Mateo','Amara','Felix','Luna','Hugo','Aria','Jasper','Nova',
      'Silas','Rowan','Ivy','Cassian','Freya','Dante','Sable','Orion','Wren','Atlas',
      'Vesper','Lucian','Nyx','Caius','Seraphine','Rook','Indira','Bastian','Calla','Ezra'
    ];
    const LAST_NAMES = [
      'Chen','Rodriguez','Patel','Kim','Nguyen','Brooks','Walsh','Okoye','Hassan','Park',
      'Torres','Jackson','Singh','Cohen','Berg','Sato','Ibrahim','Moreau','Silva','Kowalski',
      'Andersen','Petrova','Nakamura','Okafor','Reyes','Lindqvist','Dubois','Alvarez','Murphy','Klein',
      'Yamamoto','Costa','Novak','Haddad','Bergstrom','Okafor','Vasquez','Eriksson','Chaudhary','Mwangi'
    ];
    const usedNames = new Set();
    let jaxStandIn = null;
      const generateUniqueName = (existing = []) => {
      const taken = new Set([...usedNames, ...existing.map(n => String(n).toLowerCase())]);
      const takenFirst = new Set([...taken].map(n => String(n).split(/\s+/)[0]));
      for (let i = 0; i < 400; i++) {
        const first = FIRST_NAMES[Math.floor(Math.random() * FIRST_NAMES.length)];
        const last = LAST_NAMES[Math.floor(Math.random() * LAST_NAMES.length)];
        const full = `${first} ${last}`;
        if (!taken.has(full.toLowerCase()) && !takenFirst.has(first.toLowerCase()) && full.toLowerCase() !== 'jax') {
          usedNames.add(full.toLowerCase());
          return full;
        }
      }
      // Fallback with number
      const fallback = `Person ${Date.now().toString().slice(-4)}`;
      usedNames.add(fallback.toLowerCase());
      return fallback;
    };
    const ensureUniqueNpcName = (name, existingNames) => {
      if (!name) return generateUniqueName(existingNames);
      const lower = name.trim().toLowerCase();
      if (lower === 'jax' || existingNames.some(n => n.toLowerCase() === lower)) {
        return generateUniqueName(existingNames);
      }
      usedNames.add(lower);
      return name.trim();
    };
    const isRealPersonName = (name) => {
      if (!name || typeof name !== 'string') return false;
      const n = name.trim();
      if (n.length < 2 || n.length > 40) return false;
      if (!/^[A-Z][a-z]+(?:\s+[A-Z][a-z]+)*$/.test(n)) return false;
      const lower = n.toLowerCase();
      const words = lower.split(/\s+/);
      if (CITY_DISTRICTS.some(d => lower === d.toLowerCase() || lower.includes(d.toLowerCase()))) return false;
      if (/^(the|a|an|with|from|near|at|in|on|and|or|but|for|to|of)$/i.test(words[0])) return false;
      const placeWords = /\b(district|limits|row|dock|grid|market|hub|port|alley|street|ave|blvd|warehouse|canal|midtown|upper|lower|old|vegas|zone|zones|sector|catwalk|catwalks|ironmarket|bazaar|transit|east|west|north|south|downtown|uptown|outskirts|block|blocks|plaza|square|park|bridge|terminal|chatter|feed|scanner|network|area|areas|city|cities|town|village|future|past|present)\b/i;
      // A first+last name is a person even when the surname matches a place word ("Cassian Park").
      if (words.length < 2 && placeWords.test(n)) return false;
      if (words.length >= 2 && placeWords.test(words[0])) return false;
      if (/^(gang|syndicate|handler|chatter|zones?|dead|future|vegas|sector|area|district|market|hub|port|row|grid)$/i.test(words[words.length - 1]) && words.length < 3) return false;
      if (words.length === 1 && n.length < 4) return false;
      return true;
    };
    const extractNamesFromText = (text, excludeNames = []) => {
      if (!text) return [];
      const exclude = new Set(excludeNames.map(n => String(n).toLowerCase()));
      const found = new Set();
      // "Name Name" patterns and "a man named X"
      const patterns = [
        /\b([A-Z][a-z]+(?:\s+[A-Z][a-z]+)+)\b/g,
        /(?:named|called|meet|meets|met|with|to)\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)/g
      ];
      patterns.forEach(re => {
        let m;
        const r = new RegExp(re.source, re.flags);
        while ((m = r.exec(text)) !== null) {
          const name = m[1].trim();
          if (name.length < 3 || name.length > 40) continue;
          if (/^(The|A|An|You|Your|Player|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|Street|City|Police|Officer)$/i.test(name.split(' ')[0])) continue;
          if (exclude.has(name.toLowerCase())) continue;
          found.add(name);
        }
      });
      return Array.from(found).slice(0, 8);
    };

    // Safe storage: localStorage may be blocked (file://, iframe, private mode)
    // Fall back to in-memory so the game never crashes on save/load
    const _memStore = {};
    let _storageOk = null; // null = untested, true/false after first probe
    const safeStorage = {
      get(key) {
        try {
          if (typeof localStorage !== 'undefined') {
            const v = localStorage.getItem(key);
            _storageOk = true;
            return v;
          }
        } catch (e) {
          _storageOk = false;
        }
        return _memStore[key] != null ? _memStore[key] : null;
      },
      set(key, value) {
        try {
          if (typeof localStorage !== 'undefined') {
            localStorage.setItem(key, value);
            _storageOk = true;
            return true;
          }
        } catch (e) {
          _storageOk = false;
        }
        _memStore[key] = value;
        return false;
      },
      isPersistent() {
        if (_storageOk === null) {
          try {
            const t = '__lxfe_probe__';
            localStorage.setItem(t, '1');
            localStorage.removeItem(t);
            _storageOk = true;
          } catch (e) {
            _storageOk = false;
          }
        }
        return !!_storageOk;
      }
    };

    // Snapshot of one character's FULL isolated database
    const snapshotEntity = (state) => deepClone({
      charData: state.charData,
      stats: state.stats,
      healthData: state.healthData,
      inventory: state.inventory || [],
      equippedDevice: state.equippedDevice || null,
      inVehicle: state.inVehicle || null,
      npcs: state.npcs || [],
      phoneData: state.phoneData || INITIAL_PHONE,
      skills: state.skills || [],
      diary: state.diary || [],
      chatHistory: state.chatHistory || [],
      logs: state.logs || [],
      location: state.location || "Unknown",
      gameTime: state.gameTime
        ? (typeof state.gameTime === 'string' ? state.gameTime : state.gameTime.toISOString())
        : new Date().toISOString(),
      contextPrompts: state.contextPrompts || ["Look around", "Check pockets", "Wait"],
      factions: state.factions || { lcpd: 0, gangs: 0, corporate: 0 },
      consequences: state.consequences || [],
      ambientFeed: state.ambientFeed || [],
      caseFiles: state.caseFiles || [],
      quests: state.quests || [],
      trackedQuestId: state.trackedQuestId || null,
      worldItems: state.worldItems || [],
      conversation: state.conversation || null,
      relationshipMemories: migrateRelationshipMemories(state.relationshipMemories),
      stagedLifeEvent: normalizeStagedLifeEvent(state.stagedLifeEvent),
      weather: state.weather || { id: 'overcast', label: 'Overcast', icon: '☁' },
      streetEvents: state.streetEvents || [],
      nearbyBusinesses: state.nearbyBusinesses || [],
      footTraffic: state.footTraffic || 0,
      radioLine: state.radioLine || null
    });

    // Rich item tagging - food, keys, tools, etc.
    const tagItem = (item) => {
      const name = (item?.name || '').toLowerCase();
      const type = (item?.type || '').toLowerCase();
      const tags = new Set(item?.tags || []);
      if (type) tags.add(type);
      const looksLikeKey = /\bkeys?\b|\bfob\b|\bkeycard\b/.test(name);
      const looksLikePhone = /phone|iphone|android|pixel|galaxy|laptop|macbook|imac|\bmac\b|thinkpad|surface|chromebook|notebook|computer|\bpc\b|tablet|smartphone|\bdeck\b|nokia|motorola|startac|blackberry|pager|flip|brick|rotary|landline|telegraph|neural|holo|implant|ar link|post-bio/.test(name)
        || (/\bburner\b/.test(name) && !/\bsim\b/.test(name));
      if (!looksLikeKey && (looksLikePhone || type === 'device')) tags.add('device');
      if (!looksLikeKey && (/\b(car|suv|truck|van|bike|motorcycle|rimac|rover|sedan|coupe)\b/.test(name) || type === 'vehicle')) tags.add('vehicle');
      if (/gun|knife|pistol|rifle|blade|bat|weapon/.test(name) || type === 'weapon') tags.add('weapon');
      if (/food|bread|burger|sandwich|ramen|noodles|chips|meal|pizza|taco|apple|bar/.test(name)) tags.add('food');
      if (/water|soda|juice|coffee|beer|drink|bottle/.test(name) && !/molotov/.test(name)) tags.add('drink');
      if (/\b(meds?|bandage|pills?|stim|painkillers?)\b|first.?aid|\bmed kit\b/.test(name)) tags.add('medical');
      if (/car.?keys?|vehicle.?keys?|fob|ignition|\b(car|suv|truck|van|sedan)\s+keys?\b/.test(name)) tags.add('car_key');
      if (/house.?key|apartment.?key|door.?key|keycard|key to/.test(name) || (/\bkeys?\b/.test(name) && !tags.has('car_key'))) tags.add('door_key');
      if (/\b(cash|wallet|money|coins?)\b/.test(name)) tags.add('currency');
      if (/tool|wrench|lockpick|crowbar|screwdriver|flashlight/.test(name)) tags.add('tool');
      if (/\b(id|passport|license|badge)\b/.test(name)) tags.add('document');
      // linked vehicle/door targets from desc or explicit fields
      const linked = item.linksTo || item.vehicleName || item.doorName || null;
      return {
        ...item,
        id: item.id || `item_${String(item.name || 'x').toLowerCase().replace(/[^a-z0-9]+/g, '_')}_${Math.random().toString(36).slice(2, 7)}`,
        tags: Array.from(tags),
        type: item.type || (tags.has('device') ? 'device' : tags.has('vehicle') ? 'vehicle' : tags.has('weapon') ? 'weapon' : 'item'),
        linksTo: linked,
        usable: item.usable !== false,
        qty: item.qty || 1
      };
    };

    const QUEST_CATEGORIES = {
      main: { label: 'Main', color: 'text-amber-400', border: 'border-amber-800' },
      side: { label: 'Side', color: 'text-blue-400', border: 'border-blue-800' },
      faction: { label: 'Faction', color: 'text-purple-400', border: 'border-purple-800' },
      personal: { label: 'Personal', color: 'text-green-400', border: 'border-green-800' },
      family: { label: 'Family', color: 'text-rose-400', border: 'border-rose-800' },
      work: { label: 'Work', color: 'text-sky-400', border: 'border-sky-800' },
      health: { label: 'Health', color: 'text-lime-400', border: 'border-lime-800' },
      contract: { label: 'Contract', color: 'text-orange-400', border: 'border-orange-800' },
      investigation: { label: 'Investigation', color: 'text-cyan-400', border: 'border-cyan-800' },
      other: { label: 'Other', color: 'text-gray-400', border: 'border-gray-700' }
    };

    // Skill codex - detailed explanations for clickable skill cards
    const SKILL_CODEX = {
      'street smarts': {
        how: 'Reading people, blocks, and danger before it lands. Built from time spent on real streets.',
        uses: 'Spot setups, negotiate fair prices, sense when a deal is wrong, navigate unknown districts without a map.',
        levels: 'Novice notices obvious heat. Expert predicts patrol routes and gang borders.'
      },
      stealth: {
        how: 'Moving without being marked - footsteps, sight lines, cameras, shadows.',
        uses: 'Slip past patrols, enter restricted areas, tail someone, leave a scene clean.',
        levels: 'Novice crouches behind cars. Expert vanishes in a crowd under full surveillance.'
      },
      persuasion: {
        how: 'Talking people into opening doors, wallets, or mouths - charm, pressure, or truth.',
        uses: 'Convince NPCs, de-escalate, sell a cover story, recruit help.',
        levels: 'Novice gets a discount. Expert rewrites what someone thought they believed.'
      },
      intimidation: {
        how: 'Projecting consequence until the other party yields.',
        uses: 'Extract info, clear a path, stop a fight before it starts - raises heat if overused.',
        levels: 'Novice scares soft targets. Expert freezes armed opposition with posture alone.'
      },
      hacking: {
        how: 'Digital intrusion - phones, locks, cameras, ledgers.',
        uses: 'Open electronic locks, pull camera feeds, scrub records, forge credentials.',
        levels: 'Novice cracks cheap locks. Expert ghosts corporate nodes without a trace.'
      },
      combat: {
        how: 'Hand-to-hand and close-quarters violence under stress.',
        uses: 'Defend yourself, end a fight, protect an ally - injuries and heat scale with force.',
        levels: 'Novice survives a scuffle. Expert controls multiple attackers cleanly.'
      },
      firearms: {
        how: 'Handling and accuracy with ranged weapons under pressure.',
        uses: 'Defend at distance, suppress, precise shots - loud, traces, heavy heat.',
        levels: 'Novice hits near targets. Expert places rounds under movement and low light.'
      },
      driving: {
        how: 'Vehicle control in traffic, pursuit, and bad conditions.',
        uses: 'Escape, chase, smuggle, parallel a block under stress.',
        levels: 'Novice stays on the road. Expert threads alley gaps at speed.'
      },
      medicine: {
        how: 'Field treatment of injuries, overdoses, and trauma.',
        uses: 'Stabilize HP, stop bleeding, treat allies, identify street chemicals.',
        levels: 'Novice bandages cuts. Expert performs emergency procedures with scrap kits.'
      },
      survival: {
        how: 'Staying fed, warm, and alive with minimal resources.',
        uses: 'Find shelter, scavenge food/water, endure weather and withdrawal.',
        levels: 'Novice lasts a night outside. Expert thrives off-grid for weeks.'
      },
      observation: {
        how: 'Noticing details others skip - tells, exits, anomalies.',
        uses: 'Detect lies, find hidden items, reconstruct a scene, track movement.',
        levels: 'Novice spots open doors. Expert reads a room like a report.'
      },
      networking: {
        how: 'Building and maintaining useful human connections.',
        uses: 'Gain introductions, favors, intel pipelines, safehouses.',
        levels: 'Novice has a contact. Expert can pull specialists in any district.'
      },
      lockpicking: {
        how: 'Mechanical entry without keys.',
        uses: 'Open doors, lockers, cuffs - slow, quiet if skilled, noisy if not.',
        levels: 'Novice opens cheap padlocks. Expert beats high-end cylinders silently.'
      },
      athletics: {
        how: 'Running, climbing, endurance under load.',
        uses: 'Chase, flee, scale fences, carry weight, outlast a pursuit.',
        levels: 'Novice jogs a block. Expert clears rooftops without slowing.'
      }
    };

    const enrichSkill = (skill) => {
      if (!skill) return skill;
      if (typeof skill === 'string') skill = { name: skill };
      const name = skill.name || 'Unknown';
      const key = Object.keys(SKILL_CODEX).find(k => name.toLowerCase().includes(k) || k.includes(name.toLowerCase()));
      const codex = key ? SKILL_CODEX[key] : null;
      return {
        ...skill,
        name,
        level: skill.level || 'Novice',
        desc: skill.desc || (codex ? codex.how : 'A learned capability shaped by life experience.'),
        how: skill.how || (codex ? codex.how : 'Improved through practice and consequence.'),
        uses: skill.uses || (codex ? codex.uses : 'Applied when the situation matches this competence.'),
        levels: skill.levels || (codex ? codex.levels : 'Higher levels reduce risk and improve outcomes.')
      };
    };

    // ---- Procedural NPC backstory engine (deterministic from name) ----
    const BS_ORIGINS = [
      'Grew up in the Lower East tenements',
      'Came in from the bay docks as a teenager',
      'Raised on Upper Grid service corridors',
      'Moved from an outer industrial township',
      'Orphaned after a warehouse fire',
      'Military family, left service early',
      'Corporate scholarship kid who washed out',
      'Grew up running messages for night markets',
      'Immigrant papers that never quite cleared',
      'Born in a clinic that no longer exists'
    ];
    const BS_TRADES = [
      'courier', 'mechanic', 'bartender', 'warehouse lead', 'clinic aide',
      'security contractor', 'street vendor', 'data runner', 'dock worker',
      'fix runner', 'locksmith', 'rideshare driver', 'night cook', 'fixsmith'
    ];
    const BS_TURNS = [
      'lost a partner to a botched job',
      'got burned by a corporate non-disclosure',
      'owes money to people who collect in person',
      'watched their block get rezoned out of existence',
      'survived a heat raid that took half their crew',
      'was framed for something small that stuck',
      'walked away from a gang before initiation ended',
      'found a ledger they were never meant to see',
      'protected someone important and paid for it',
      'tried going legitimate and got undercut'
    ];
    const BS_DRIVES = [
      'keep their younger sibling out of the life',
      'clear a debt before the interest turns physical',
      'find who sold out their last crew',
      'buy enough silence to disappear upstate',
      'build a reputation that opens locked doors',
      'stay useful enough that nobody discards them',
      'prove the official story about that fire was a lie',
      'stack enough cash for a clean identity',
      'protect a fragile alliance in their district',
      'never be powerless in a room again'
    ];
    const BS_SECRETS = [
      'still holds a keycard that should have been wiped',
      'knows which camera on Canal Row is always offline',
      'has a real name that does not match their papers',
      'once worked a night for the wrong faction',
      'keeps a burner with one contact they never call',
      'buried evidence under a dock pier years ago',
      'is related to someone the city still searches for',
      'can open a particular LCPD evidence locker route',
      'owes a favor to a priest who asks uncomfortable questions',
      'heard the missing CEO was moved, not killed'
    ];
    const BS_VOICES = [
      'short sentences, measures every word',
      'talks fast when nervous, jokes as armor',
      'soft-spoken until the subject turns serious',
      'blunt, almost rude, hates small talk',
      'polite surface, sharp underneath',
      'storyteller - always one anecdote too long',
      'asks more questions than they answer',
      'dry humor, never laughs at their own lines'
    ];
    const BS_PERSONALITIES = [
      'guarded and loyal to a very short list',
      'charming until the money comes up',
      'anxious, careful, notices exits first',
      'proud, easily insulted, keeps their word',
      'warm in private, cold in public',
      'restless, funny, never stays in one place',
      'patient, suspicious of favors',
      'soft-hearted and bad at hiding it'
    ];
    const BS_LIKES = [
      'late diners', 'quiet cars', 'dogs', 'strong coffee', 'old soul records',
      'rooftop air', 'handwritten notes', 'night buses', 'clean tools', 'rain on metal'
    ];
    const BS_DISLIKES = [
      'being filmed', 'small talk with cops', 'being called by a dead name', 'loud bars',
      'unpaid favors', 'fluorescent lights', 'surprises at the door', 'sweet drinks', 'crowds', 'being rushed'
    ];
    const BS_LOOKS = [
      'tired eyes, practical clothes, scar on the left hand',
      'neat jacket over streetwear, carefully maintained hair',
      'ink on the neck, work boots, always scanning exits',
      'thin frame, layered hoodies, cheap earbuds',
      'broad shoulders, faded team jacket, split lip healing',
      'glasses, clean nails, clothes a half-step too nice for the block',
      'shaved sides, heavy rings, smell of machine oil',
      'rain jacket, messenger bag, restless hands'
    ];

    const seedFromName = (name) => {
      let h = 2166136261;
      const s = String(name || 'npc');
      for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 16777619);
      }
      return Math.abs(h) >>> 0;
    };
    const pickSeeded = (arr, seed, salt) => {
      const x = (seed + (salt || 0) * 2654435761) >>> 0;
      return arr[x % arr.length];
    };

    const generateNpcBackstory = (name, hints = {}) => {
      const seed = seedFromName(name);
      const origin = pickSeeded(BS_ORIGINS, seed, 1);
      const trade = hints.role && !['contact', 'person of interest', 'npc'].includes(String(hints.role).toLowerCase())
        ? String(hints.role).toLowerCase()
        : pickSeeded(BS_TRADES, seed, 2);
      const turn = pickSeeded(BS_TURNS, seed, 3);
      const drive = pickSeeded(BS_DRIVES, seed, 4);
      const secret = pickSeeded(BS_SECRETS, seed, 5);
      const voice = pickSeeded(BS_VOICES, seed, 6);
      const personality = pickSeeded(BS_PERSONALITIES, seed, 8);
      const likes = [pickSeeded(BS_LIKES, seed, 9), pickSeeded(BS_LIKES, seed, 10)].filter((v, i, a) => a.indexOf(v) === i);
      const dislikes = [pickSeeded(BS_DISLIKES, seed, 11), pickSeeded(BS_DISLIKES, seed, 12)].filter((v, i, a) => a.indexOf(v) === i);
      const look = (hints.appearance && String(hints.appearance).length > 24)
        ? hints.appearance
        : pickSeeded(BS_LOOKS, seed, 7);
      const age = hints.age || (22 + (seed % 35));
      const summary =
        `${name} ${origin.toLowerCase()}. Worked as a ${trade} until they ${turn}. ` +
        `Now they mainly want to ${drive}.`;
      const journal =
        `First impressions: ${look}. Voice - ${voice}. ` +
        `Rumor on the street says ${secret}. Treat as unverified.`;
      return {
        age,
        role: hints.role && !['Contact', 'Person of interest', 'NPC'].includes(hints.role)
          ? hints.role
          : trade.replace(/\b\w/g, c => c.toUpperCase()),
        appearance: look,
        origin, trade, turning_point: turn, drive, secret, voice,
        personality, likes, dislikes,
        backstory: summary,
        dossier: journal,
        generated: true
      };
    };

    const ensureNpcBackstory = (npc) => {
      if (!npc?.name) return npc;
      const gen = generateNpcBackstory(npc.name, npc);
      const weakAppearance = !npc.appearance
        || /seen briefly|seen in the city|street-worn figure|no detailed description|appearance unknown/i.test(npc.appearance);
      const weakRole = !npc.role || /^(contact|person of interest|npc)$/i.test(npc.role);
      return enrichNpc({
        ...npc,
        age: npc.age || gen.age,
        role: weakRole ? gen.role : npc.role,
        appearance: weakAppearance ? gen.appearance : npc.appearance,
        style: npc.style || gen.appearance,
        origin: npc.origin || gen.origin,
        trade: npc.trade || gen.trade,
        turning_point: npc.turning_point || gen.turning_point,
        drive: npc.drive || gen.drive,
        secret: npc.secret || gen.secret,
        voice: npc.voice || gen.voice,
        personality: npc.personality || gen.personality,
        likes: (Array.isArray(npc.likes) && npc.likes.length) ? npc.likes : gen.likes,
        dislikes: (Array.isArray(npc.dislikes) && npc.dislikes.length) ? npc.dislikes : gen.dislikes,
        backstory: npc.backstory || gen.backstory,
        dossier: npc.dossier || gen.dossier,
        notes: npc.notes || gen.dossier
      });
    };

    const samePlace = (a, b) => {
      const norm = (v) => String(v || '').trim().toLowerCase().replace(/[’‘`]/g, "'").replace(/\s+/g, ' ');
      const x = norm(a);
      const y = norm(b);
      if (!x || !y) return false;
      return x === y || x.includes(y) || y.includes(x);
    };

    function eraRolePool(year) {
      const y = Number(year) || 2026;
      if (y < 1800) return ['innkeep', 'blacksmith', 'farmhand', 'courier', 'healer', 'dock worker', 'watch guard', 'street vendor'];
      if (y < 1940) return ['factory hand', 'cab driver', 'diner cook', 'switchboard clerk', 'dock worker', 'beat cop', 'street vendor', 'night watch'];
      if (y < 2007) return ['cab driver', 'pager courier', 'diner cook', 'pawn clerk', 'night nurse', 'dock worker', 'locksmith', 'street vendor', 'night bartender'];
      if (y < 2030) return ['courier', 'mechanic', 'bartender', 'warehouse lead', 'clinic aide', 'security contractor', 'street vendor', 'rideshare driver', 'night cook', 'locksmith'];
      if (y < 2100) return ['drone courier', 'clinic tech', 'grid runner', 'stall vendor', 'security contractor', 'night medic', 'locksmith', 'transit tech'];
      return ['arcology steward', 'implant medic', 'salvage runner', 'stall vendor', 'grid warden', 'courier', 'memory tech', 'night watch'];
    }

    function eraHome(name, seed) {
      const first = String(name || 'Someone').trim().split(/\s+/)[0] || 'Someone';
      const kind = pickSeeded(['walk-up', 'back room', 'rented cot', 'apartment', 'boarding room'], seed, 17);
      return `${first}'s ${kind}`;
    }

    function eraWorkplace(role, year, seed) {
      const y = Number(year) || 2026;
      const r = String(role || '').toLowerCase();
      if (/pager/.test(r)) return y < 2007 ? 'the pager desk' : 'the dispatch window';
      if (/nurse|clinic|medic|healer|aide/.test(r)) return y < 1900 ? 'the charity ward' : y < 2030 ? 'Bay Med Walk-In' : 'the night clinic';
      if (/cook|diner|bartender|innkeep|vendor|stall/.test(r)) return y < 1900 ? 'the market stall' : y < 2030 ? 'Neon Spoon' : 'the night market';
      if (/dock|warehouse|salvage|factory/.test(r)) return y < 1900 ? 'the quay' : 'Dockyards';
      if (/cab|rideshare|courier|driver|transit/.test(r)) return y < 1900 ? 'the coach yard' : y < 2007 ? 'the cab stand' : 'Transit Hub';
      if (/cop|watch|guard|security|warden/.test(r)) return y < 1900 ? 'the watch house' : 'the precinct desk';
      if (/mechanic|locksmith|smith/.test(r)) return y < 1980 ? 'the machine shop' : 'Torque Alley';
      if (/pawn|clerk|switchboard/.test(r)) return y < 2000 ? 'Iron Pawn' : 'Second Chance Goods';
      return pickSeeded(CITY_DISTRICTS, seed, 19);
    }

    function eraClothing(role, year, seed) {
      const y = Number(year) || 2026;
      const r = String(role || '').toLowerCase();
      if (y < 1900) return pickSeeded(['wool coat and worn boots', 'apron over a linen shirt', 'patched cloak', 'work smock'], seed, 3);
      if (y < 2007) return /nurse|clinic/.test(r)
        ? 'scrubs and a cardigan'
        : pickSeeded(['denim jacket and sneakers', 'work shirt and steel toes', 'windbreaker and jeans', 'night-shift hoodie'], seed, 3);
      if (y < 2030) return pickSeeded(['black jacket and boots', 'delivery vest', 'clinic scrubs', 'streetwear layers'], seed, 3);
      return pickSeeded(['thermal weave jacket', 'clinic collar and gloves', 'salvage harness', 'night-market wrap'], seed, 3);
    }

    function isNightRole(role) {
      return /night|bartender|nurse|medic|watch|guard|security|dock|cook|warden/.test(String(role || '').toLowerCase());
    }

    function scheduleSlot(npc, when, year) {
      const hour = when instanceof Date ? when.getHours() : 8;
      const seed = seedFromName(npc?.name || 'npc');
      const home = npc?.home || eraHome(npc?.name, seed);
      const work = npc?.workplace || eraWorkplace(npc?.role, year, seed);
      const night = isNightRole(npc?.role);
      const likesQuiet = (npc?.dislikes || []).some(d => /crowd|loud/i.test(d));
      const role = npc?.role || 'local';
      const playerStreet = npc?.playerStreet || '';
      const route = npc?.routeStreet || npc?.streetAnchor || pickSeeded(CITY_DISTRICTS, seed, 11);
      const streets = route && !CITY_DISTRICTS.some(d => samePlace(d, route)) ? [...CITY_DISTRICTS, route] : CITY_DISTRICTS;
      const onRoute = playerStreet && samePlace(route, playerStreet);
      if (npc?.deceased) return { place: npc.current_location || home, activity: 'Deceased', label: 'end', mood: npc.mood || 'Gone' };
      if (night) {
        if (hour >= 7 && hour < 15) return { place: home, activity: `Sleeping off the night shift at ${home}`, label: 'sleep', mood: 'Worn' };
        if (hour >= 15 && hour < 18) return { place: home, activity: `Waking for a ${role} shift, still at ${home}`, label: 'home', mood: 'Steady' };
        if (hour >= 18 && hour < 20) {
          const place = onRoute ? playerStreet : (seed % 2 === 0 ? route : work);
          return { place, activity: `Leaving ${home} for the night shift as a ${role} at ${work}`, label: 'commute', mood: 'Focused' };
        }
        if (hour >= 20 || hour < 5) return { place: work, activity: `Working the night as a ${role} at ${work}`, label: 'work', mood: 'Focused' };
        return { place: onRoute ? playerStreet : home, activity: `Walking home to ${home} after a ${role} shift`, label: 'commute', mood: 'Tired' };
      }
      if (hour < 6) return { place: home, activity: `Sleeping at ${home}`, label: 'sleep', mood: 'Asleep' };
      if (hour < 8) return { place: home, activity: `Getting ready at ${home} for ${role} work`, label: 'home', mood: 'Groggy' };
      if (hour < 9) {
        const beat = seed % 3;
        const place = onRoute ? playerStreet : (beat === 0 ? home : route);
        const activity = beat === 0
          ? `Leaving ${home} for a ${role} shift at ${work}`
          : beat === 1
            ? `Commuting from ${home} to ${work} as a ${role}`
            : `On the way from ${home} to open ${work} as a ${role}`;
        return { place, activity, label: 'commute', mood: 'Rushed' };
      }
      if (hour >= 12 && hour < 13) return { place: work, activity: `Eating at ${work} between ${role} work`, label: 'meal', mood: 'Hungry' };
      if (hour >= 9 && hour < 17) return { place: work, activity: `Working as a ${role} at ${work}`, label: 'work', mood: 'Focused' };
      if (hour < 19) {
        const errand = onRoute && seed % 2 === 0 ? playerStreet : pickSeeded(streets, seed, 22 + hour);
        return { place: errand, activity: likesQuiet ? `Running a quiet ${role} errand from ${home} near ${errand}` : `Out on a ${role} errand in ${errand}`, label: 'errand', mood: 'Busy' };
      }
      if (hour < 22) return { place: likesQuiet ? home : (npc.haunt || work), activity: likesQuiet ? 'Keeping to themselves at home' : 'Seeing people after work', label: 'social', mood: likesQuiet ? 'Private' : 'Open' };
      return { place: home, activity: 'Home for the night', label: 'home', mood: 'Tired' };
    }

    function applyNpcSchedule(npc, when, year, minutes = 0, here = '') {
      if (npc?.routine && when instanceof Date) return applyRoutine(npc, when);
      const person = ensureNpcBackstory({ ...(npc || {}) });
      if (!person.home || CITY_DISTRICTS.some(d => samePlace(d, person.home))) {
        person.home = eraHome(person.name, seedFromName(person.name));
      }
      const routeStreet = person.routeStreet || person.streetAnchor || pickSeeded(CITY_DISTRICTS, seedFromName(person.name), 11);
      person.routeStreet = routeStreet;
      person.playerStreet = here || '';
      const slot = scheduleSlot(person, when, year);
      const drifted = minutes >= 45 && Math.random() > 0.82 && slot.label !== 'sleep' && slot.label !== 'home';
      const place = drifted ? pickSeeded(CITY_DISTRICTS, seedFromName(person.name), Math.floor((when?.getTime?.() || 0) / 3600000)) : slot.place;
      const activity = drifted ? `Detoured through ${place} on the way from ${person.home} for ${person.role || 'work'}` : slot.activity;
      const { playerStreet, ...kept } = person;
      return {
        ...kept,
        home: person.home || eraHome(person.name, seedFromName(person.name)),
        workplace: person.workplace || eraWorkplace(person.role, year, seedFromName(person.name)),
        haunt: person.haunt || person.workplace,
        clothing: person.clothing || eraClothing(person.role, year, seedFromName(person.name)),
        current_location: place,
        current_activity: activity,
        mood: person.mood && minutes < 20 ? person.mood : slot.mood,
        demeanor: person.demeanor || 'Neutral',
        health_status: person.deceased ? 'Deceased' : (person.health_status || 'Alive'),
        lastSeen: (when instanceof Date ? when : new Date()).toISOString(),
        schedule_label: slot.label,
        routeStreet,
        streetAnchor: routeStreet
      };
    }

    function liveNpcBrief(npc, when, year) {
      if (npc?.routine) return `${npc.name} is ${String(npc.current_activity || 'going about their day').toLowerCase()} at ${npc.current_location}. Home is ${npc.home}.`;
      const n = ensureNpcBackstory(npc || {});
      const slot = scheduleSlot(n, when, year);
      const clock = when instanceof Date ? when.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
      const loc = n.current_location || slot.place;
      const act = n.current_activity || slot.activity;
      const where = loc && !String(act).toLowerCase().includes(String(loc).toLowerCase()) ? ` at ${loc}` : '';
      const fit = /sleep/i.test(act)
        ? `They are off the clock, asleep at home.`
        : `That fits their day as a ${n.role || 'local'}.`;
      return `${n.name} is ${act}${where}. It is ${clock} in ${year}. ${fit} They want to ${n.drive || 'get through the day'}. Home is ${n.home || 'nearby'}; they belong at ${n.workplace || 'their work'}.`;
    }

    function seedCityCast(year, playerName, startLocation, when) {
      const y = Number.isFinite(Number(year)) ? Math.trunc(Number(year)) : 2026;
      const roles = eraRolePool(y);
      usedNames.clear();
      const used = [String(playerName || '').toLowerCase(), String(playerName || '').trim().split(/\s+/)[0].toLowerCase()].filter(Boolean);
      const cast = [];
      const clock = when instanceof Date ? when : new Date(y, 9, 17, 8, 0, 0);
      for (let i = 0; i < 9; i++) {
        const name = generateUniqueName(used);
        used.push(name.toLowerCase());
        const seed = seedFromName(name + '|' + y);
        const role = pickSeeded(roles, seed, 4);
        const home = eraHome(name, seed);
        const person = ensureNpcBackstory({
          name,
          role: role.replace(/\b\w/g, c => c.toUpperCase()),
          home,
          streetAnchor: startLocation || '',
          routeStreet: pickSeeded([...(startLocation ? [startLocation] : []), ...CITY_DISTRICTS], seed, 11),
          workplace: eraWorkplace(role, y, seed),
          clothing: eraClothing(role, y, seed),
          age: 21 + (seed % 42),
          rapport: i < 2 ? 8 : 0
        });
        cast.push(applyNpcSchedule(person, clock, y, 0, startLocation || ''));
      }
      cast.forEach((n, i) => {
        const a = cast[(i + 1) % cast.length];
        const b = cast[(i + 3) % cast.length];
        n.network = [a.name, b.name].filter((nm, idx, arr) => nm !== n.name && arr.indexOf(nm) === idx);
      });
      // Put awake people on the starting street so the first scene is inhabited.
      if (startLocation) {
        const awake = cast.filter(n => !/sleep|home for the night|getting ready/i.test(n.current_activity || ''));
        const street = awake.slice(0, 3);
        street.forEach((n, idx) => {
          n.current_location = startLocation;
          n.routeStreet = startLocation;
          n.streetAnchor = startLocation;
          n.current_activity = idx === 0
            ? `Leaving ${n.home} for a ${n.role} shift at ${n.workplace}`
            : idx === 1
              ? `Working a nearby corner as a ${n.role} from ${n.workplace}`
              : `Watching the morning street near ${startLocation} before ${n.role} work`;
        });
      }
      return cast;
    }

    function eraAmbientPool(year) {
      const y = Number(year) || 2026;
      if (y < 1900) return ['A cart rattles over the cobbles.', 'Church bells count the hour.', 'A hawker calls prices down the lane.', 'Dogs bark, then quiet.', 'Coal smoke hangs over the roofs.'];
      if (y < 2000) return ['A payphone rings and stops.', 'A radio drifts from an open window.', 'A bus sighs at the corner.', 'A newspaper box is already half empty.', 'Someone argues over a cab fare.'];
      if (y < 2030) return AMBIENT_POOL;
      return ['A drone trims the rooftops.', 'An implant chirps and is answered.', 'Autonomous cabs slide past without drivers.', 'A holo ad stutters and reforms.', 'Clinic drones mark a pickup window.'];
    }

    function eraStreetEvents(year) {
      const y = Number(year) || 2026;
      if (y < 1900) return [
        { id: 'argument', text: 'Two people arguing over a debt outside a stall', action: 'Listen to the argument without drawing attention' },
        { id: 'injured', text: 'Someone sits against a wall, holding their side', action: 'Check on the injured stranger' },
        { id: 'watch', text: 'A watchman walks the lane with a lantern', action: 'Keep walking and avoid the watchman' }
      ];
      if (y < 2007) return [
        { id: 'argument', text: 'Two people arguing hard outside a shuttered shop', action: 'Approach the argument carefully and listen' },
        { id: 'cab', text: 'A cab idles with the window down, driver bored', action: 'Ask the cab driver for a lift or information' },
        { id: 'pager', text: 'A pager chirps on a stranger\'s belt and they curse', action: 'Watch the stranger answer the page' },
        { id: 'injured', text: 'A stranger sits against a wall, holding their side', action: 'Check on the injured stranger and offer help or walk past' }
      ];
      return STREET_EVENT_POOL;
    }

    function eraLootPool(year) {
      const y = Number(year) || 2026;
      if (y < 1900) return [
        { name: 'Copper Coin', type: 'item', tags: ['money'], desc: 'A worn coin, still spendable.' },
        { name: 'Bent Nail', type: 'tool', tags: ['tool'], desc: 'Could pick a cheap latch.' },
        { name: 'Crust of Bread', type: 'food', tags: ['food'], desc: 'Stale, still food.' }
      ];
      if (y < 2007) return [
        { name: 'Crumpled Five', type: 'item', tags: ['money'], desc: 'A damp five-dollar bill.' },
        { name: 'Payphone Quarter', type: 'item', tags: ['money'], desc: 'Enough for one local call.' },
        { name: 'Bus Token', type: 'item', tags: ['tool'], desc: 'Maybe one more ride.' },
        { name: 'Bent Cigarette', type: 'item', tags: ['junk'], desc: 'Half-smoked, still dry in the middle.' }
      ];
      return LOOT_POOL;
    }

    function peopleAt(npcs, location) {
      return (npcs || []).filter(n => {
        if (!n?.name || n.deceased) return false;
        if (!samePlace(n.current_location, location)) return false;
        const asleep = /sleep/i.test(n.current_activity || '');
        if (asleep && !samePlace(location, n.home)) return false;
        return true;
      });
    }

    function deviceChrome(device, year) {
      const name = String(device?.name || '').toLowerCase();
      const y = Number(year) || 2026;
      const smartApps = y < 2007
        ? ['Messages', 'Phone', 'Contacts']
        : y < 2012
          ? ['Messages', 'Phone', 'Browser', 'Contacts', 'Maps', 'Settings', 'Camera', 'Notes']
          : ['Messages', 'Phone', 'Browser', 'Contacts', 'Maps', 'Settings', 'Camera', 'SocialNet', 'PayNet', 'Echo', 'RideCity', 'Notes'];
      const computerApps = y < 1995
        ? ['Notes', 'Contacts']
        : y < 2007
          ? ['Browser', 'Notes', 'Messages', 'Contacts']
          : y < 2030
            ? ['Browser', 'Notes', 'Messages', 'Contacts', 'Maps', 'SocialNet', 'PayNet', 'Echo', 'Settings']
            : ['Browser', 'Notes', 'Messages', 'Neural', 'Maps', 'Contacts'];
      if (/iphone|ios\b|apple phone/.test(name)) {
        return { kind: 'ios', os: 'iOS', label: 'iPhone', family: 'phone', apps: smartApps };
      }
      if (/ipad/.test(name)) {
        return { kind: 'ios', os: 'iPadOS', label: 'iPad', family: 'tablet', apps: smartApps };
      }
      if (/android|pixel|galaxy|samsung|oneplus|\bsmartphone\b/.test(name)) {
        const label = /pixel/.test(name) ? 'Pixel'
          : /galaxy|samsung/.test(name) ? 'Galaxy'
          : /oneplus/.test(name) ? 'OnePlus'
          : 'Android phone';
        return { kind: 'android', os: 'Android', label, family: 'phone', apps: smartApps };
      }
      // Computers / terminals before generic neural/holo phone matching
      if (/macbook|imac|\bmac\b/.test(name)) {
        return { kind: 'macos', os: 'macOS', label: /macbook/.test(name) ? 'MacBook' : 'Mac', family: 'computer', apps: computerApps };
      }
      if (/laptop|chromebook|thinkpad|surface|notebook|windows|\bpc\b|computer|terminal|workstation|neural deck|holo terminal|ar workstation/.test(name)) {
        const label = /chromebook/.test(name) ? 'Chromebook'
          : /surface/.test(name) ? 'Surface'
          : /thinkpad/.test(name) ? 'ThinkPad'
          : /neural deck/.test(name) ? 'Neural Deck'
          : /holo terminal/.test(name) ? 'Holo Terminal'
          : /ar workstation/.test(name) ? 'AR Workstation'
          : /workstation|terminal/.test(name) ? 'Terminal'
          : 'Laptop';
        const kind = /neural deck|holo terminal|ar workstation/.test(name) ? 'windows' : 'windows';
        return { kind, os: /neural|holo|ar /.test(name) ? 'Neural OS' : 'Windows', label, family: 'computer', apps: computerApps };
      }
      if (/tablet/.test(name)) return { kind: 'android', os: 'Android', label: 'Tablet', family: 'tablet', apps: smartApps };
      if (/burner|flip|nokia|dumb|pager|feature|brick|motorola|startac|blackberry/.test(name)) {
        return { kind: 'flip', os: 'Feature', label: /pager/.test(name) ? 'Pager' : 'Feature phone', family: 'phone', apps: ['Phone', 'Messages', 'Contacts'] };
      }
      if (/rotary|landline|payphone|telegraph/.test(name)) {
        return { kind: 'landline', os: 'Line', label: /telegraph/.test(name) ? 'Telegraph' : 'Landline', family: 'phone', apps: ['Phone', 'Contacts'] };
      }
      if (/holo|neural|implant|ar link|post-bio/.test(name)) {
        return { kind: 'holo', os: 'Neural', label: 'Neural link', family: 'phone', apps: smartApps.concat(['Neural']) };
      }
      if (y < 1870) return { kind: 'none', os: 'None', label: 'No personal device', family: 'none', apps: [] };
      if (y < 1920) return { kind: 'telegraph', os: 'Wire', label: 'Telegraph / wire', family: 'phone', apps: ['Messages', 'Contacts'] };
      if (y < 1980) return { kind: 'landline', os: 'Line', label: 'Rotary / landline', family: 'phone', apps: ['Phone', 'Contacts'] };
      if (y < 2000) return { kind: 'flip', os: 'Feature', label: 'Cell / pager', family: 'phone', apps: ['Phone', 'Messages', 'Contacts'] };
      if (y < 2007) return { kind: 'flip', os: 'Feature', label: 'Feature phone', family: 'phone', apps: ['Phone', 'Messages', 'Contacts', 'Camera'] };
      if (y < 2030) return { kind: 'android', os: 'Android', label: 'Android phone', family: 'phone', apps: smartApps };
      return { kind: 'holo', os: 'Neural', label: 'Neural link', family: 'phone', apps: smartApps.concat(['Neural']) };
    }

    function eraHandsetName(year, seed = 0) {
      const y = Number(year) || 2026;
      if (y < 1870) return null;
      if (y < 1920) return 'Telegraph Key';
      if (y < 1980) return 'Rotary Phone Access';
      if (y < 1995) return pickSeeded(['Brick Phone', 'Car Phone', 'Pager'], seed, 71);
      if (y < 2000) return pickSeeded(['Nokia 5110', 'Motorola StarTAC', 'Pager', 'Burner Phone'], seed, 71);
      if (y < 2007) return pickSeeded(['Flip Phone', 'Nokia 3310', 'BlackBerry', 'Burner Phone'], seed, 71);
      if (y < 2030) return pickSeeded(['Android Phone', 'iPhone', 'Burner Phone', 'Pixel Phone'], seed, 71);
      if (y < 2100) return pickSeeded(['AR Link', 'Holo Phone', 'Neural Band'], seed, 71);
      return pickSeeded(['Neural Implant', 'Holo Deck', 'Post-Bio Link'], seed, 71);
    }

    function eraComputerName(year, seed = 0) {
      const y = Number(year) || 2026;
      if (y < 1975) return null;
      if (y < 1985) return 'Terminal Access';
      if (y < 1995) return pickSeeded(['Desktop PC', 'Workstation'], seed, 72);
      if (y < 2007) return pickSeeded(['Desktop PC', 'Laptop'], seed, 72);
      if (y < 2030) return pickSeeded(['MacBook', 'Laptop', 'Chromebook'], seed, 72);
      return pickSeeded(['Holo Terminal', 'Neural Deck', 'AR Workstation'], seed, 72);
    }

    function isComputerItemName(name) {
      return /macbook|imac|\bmac\b|laptop|chromebook|thinkpad|surface|notebook|computer|\bpc\b|terminal|workstation|holo terminal|neural deck|ar workstation/.test(String(name || '').toLowerCase());
    }

    function isPhoneItemName(name) {
      const n = String(name || '').toLowerCase();
      if (isComputerItemName(n)) return false;
      return /phone|iphone|android|pixel|galaxy|smartphone|burner|nokia|motorola|startac|blackberry|pager|flip|brick|rotary|landline|telegraph|neural|holo|implant|ar link|post-bio|tablet|ipad/.test(n);
    }

    function adaptItemNameForYear(name, year, seed = 0) {
      const y = Number(year) || 2026;
      const raw = String(name || '').trim();
      if (!raw) return raw;
      if (isComputerItemName(raw)) {
        const next = eraComputerName(y, seed);
        return next || 'Notebook';
      }
      if (isPhoneItemName(raw)) {
        const next = eraHandsetName(y, seed);
        return next || 'Messenger Contact';
      }
      // Soft anachronisms for far past / far future flavour items
      if (y < 1900 && /^(android phone|iphone|macbook|sedan|suv|apartment keys)$/i.test(raw)) {
        if (/keys/i.test(raw)) return 'Door Key';
        if (/sedan|suv/i.test(raw)) return 'Horse';
        return raw;
      }
      if (y >= 2100 && /^(cardboard sign|dirty blanket)$/i.test(raw)) {
        return /sign/i.test(raw) ? 'Scrap Beacon' : 'Thermal Wrap';
      }
      return raw;
    }

    function adaptInventoryForYear(items, year, ownerName) {
      const y = Number(year) || 2026;
      const seed = seedFromName(ownerName || 'gear');
      const list = Array.isArray(items) ? items : [];
      const out = [];
      list.forEach((entry, idx) => {
        const srcName = typeof entry === 'string' ? entry : (entry?.name || 'Item');
        const adapted = adaptItemNameForYear(srcName, y, seed + idx);
        if (!adapted) return;
        if (typeof entry === 'string') out.push(adapted);
        else out.push({ ...entry, name: adapted });
      });
      // Ensure at least one era-correct handheld when the year supports one and background had a phone
      const hadDevice = list.some(e => {
        const n = typeof e === 'string' ? e : e?.name;
        return isPhoneItemName(n) || isComputerItemName(n);
      });
      const hasDevice = out.some(e => {
        const n = typeof e === 'string' ? e : e?.name;
        return isPhoneItemName(n) || isComputerItemName(n);
      });
      if (hadDevice && !hasDevice) {
        const hand = eraHandsetName(y, seed);
        if (hand) out.unshift(hand);
      }
      return out;
    }

    function makeOwnedHandset(ownerName, year, seed) {
      const y = Number(year) || 2026;
      const s = seed != null ? seed : seedFromName(ownerName || 'npc');
      const handName = eraHandsetName(y, s) || 'Feature Phone';
      return tagItem({
        name: handName,
        type: 'device',
        desc: `${ownerName}'s ${handName}`,
        deviceOwner: ownerName
      });
    }

    function eraBootMessage(year, firstName) {
      const y = Number(year) || 2026;
      const who = firstName || 'friend';
      if (y < 1870) return `Lxfe begins. Welcome, ${who}. The year is ${y}. Word of mouth is your network.`;
      if (y < 1980) return `Lxfe begins. Welcome, ${who}. Wire and runners move news in ${y}.`;
      if (y < 2007) return `Lxfe begins. Welcome, ${who}. Your life continues in ${y}.`;
      if (y < 2030) return `Lxfe begins. Welcome, ${who}. Your life continues in ${y}.`;
      return `Lxfe begins. Welcome, ${who}. Your life continues in ${y}.`;
    }

    function techLevelForYear(year) {
      const y = Number(year) || 2026;
      if (y < 500) return 'ancient';
      if (y < 1400) return 'medieval';
      if (y < 1800) return 'early-modern';
      if (y < 1900) return 'industrial';
      if (y < 1950) return 'early-20th';
      if (y < 1990) return 'late-20th';
      if (y < 2010) return 'early-digital';
      if (y < 2030) return 'present';
      if (y < 2100) return 'near-future';
      return 'far-future';
    }

    function eraContextPrompts(year) {
      const y = Number(year) || 2026;
      if (y < 1870) return ['Look around carefully and note exits, people, and cover', 'Ask a local what they know', 'Wait and observe without drawing attention'];
      if (y < 1980) return ['Look around carefully and note exits, people, and cover', 'Check the wire office or ask for a messenger', 'Wait and observe without drawing attention'];
      if (y < 2007) return ['Look around carefully and note exits, people, and cameras', 'Check your phone for messages', 'Wait and observe without drawing attention'];
      return ['Look around carefully and note exits, people, and cameras', 'Check your phone for messages', 'Wait and observe without drawing attention'];
    }

    function phoneLooksGeneric(phone) {
      if (!phone) return true;
      if (phone.owner && phone.uniqueSeed) return false;
      const threads = phone.messages || {};
      const personal = Object.keys(threads).some(k => (threads[k] || []).length);
      if (personal && phone.owner) return false;
      const posts = phone.socialPosts || [];
      const starter = posts.length > 0 && posts.every(p => ['Orion', 'Vespera', 'CityScanner'].includes(p.author));
      return !personal || starter;
    }

    function emptyPhoneShell(apps = []) {
      return {
        contacts: [],
        contactBook: [],
        messages: {},
        callLogs: [],
        voicemails: [],
        apps: apps.slice(),
        bookmarks: [],
        browserHistory: [],
        cameraRoll: [],
        settings: { ringtone: 'Default', volume: 80, wallpaper: '#0f172a', brightness: 70, airplane: false },
        echoFeed: [],
        socialPosts: [],
        socialProfiles: {},
        payHandle: null,
        payHistory: [],
        payNotifications: [],
        notes: [],
        incomingCall: null,
        activeCall: null
      };
    }

    function eraPhoneNumber(seed, year, salt = 0) {
      const y = Number(year) || 2026;
      const x = (Number(seed) + salt * 2654435761) >>> 0;
      if (y < 1980) return null;
      if (y < 2000) {
        const a = 200 + (x % 700);
        const b = 100 + ((x >>> 7) % 800);
        const c = 1000 + ((x >>> 14) % 9000);
        return `${a}-${String(b).padStart(3, '0')}-${String(c).padStart(4, '0')}`;
      }
      const a = 200 + (x % 800);
      const b = 200 + ((x >>> 8) % 800);
      const c = 1000 + ((x >>> 16) % 9000);
      return `(${a}) ${String(b).padStart(3, '0')}-${String(c).padStart(4, '0')}`;
    }

    function contactNameOf(entry) {
      if (!entry) return '';
      if (typeof entry === 'string') return entry.trim();
      return String(entry.name || entry.contact || '').trim();
    }

    function contactNumberOf(entry) {
      if (!entry || typeof entry === 'string') return '';
      return String(entry.number || entry.phone || entry.tel || '').trim();
    }

    function normalizeContactBook(phone) {
      const book = [];
      const seen = new Set();
      const push = (name, number) => {
        const n = String(name || '').trim();
        if (!n || seen.has(n.toLowerCase())) return;
        seen.add(n.toLowerCase());
        book.push({ name: n, number: String(number || '').trim() || null });
      };
      (phone?.contactBook || []).forEach(c => push(contactNameOf(c), contactNumberOf(c)));
      (phone?.contacts || []).forEach(c => {
        if (typeof c === 'string') push(c, null);
        else push(contactNameOf(c), contactNumberOf(c));
      });
      Object.keys(phone?.messages || {}).forEach(name => push(name, null));
      return book;
    }

    function lookupContactNumber(phone, nameOrNumber) {
      const raw = String(nameOrNumber || '').trim();
      if (!raw) return { name: '', number: null, ok: false, reason: 'No contact selected.' };
      // Keypad / digit dials (911, local shorts, full numbers) are always callable
      if (/^[\d\s\-()+.*#]+$/.test(raw) && raw.replace(/\D/g, '').length >= 2) {
        return { name: raw, number: raw.replace(/[^\d+*#]/g, ''), ok: true, reason: '' };
      }
      const book = normalizeContactBook(phone);
      const hit = book.find(c => c.name.toLowerCase() === raw.toLowerCase());
      if (hit?.number) return { name: hit.name, number: hit.number, ok: true, reason: '' };
      if (hit) {
        return {
          name: hit.name,
          number: null,
          ok: false,
          reason: `${hit.name} has no number saved on this device.`
        };
      }
      return {
        name: raw,
        number: null,
        ok: false,
        reason: `No number on file for ${raw}. Save a number or dial digits on the keypad.`
      };
    }

    function phoneForPerson(person, year) {
      const full = String(person?.name || `${person?.firstName || ''} ${person?.lastName || ''}`).trim() || 'Unknown';
      const filled = ensureNpcBackstory({ ...person, name: full });
      const seed = seedFromName(full + '|' + String(year || ''));
      const y = Number(year) || 2026;
      const dens = seed % 100;
      const targetContacts = dens < 25 ? (dens % 3) : dens < 60 ? 2 + (seed % 3) : 4 + (seed % 5);
      const contacts = [];
      const seen = new Set([full.toLowerCase()]);
      (Array.isArray(person?.network) ? person.network : []).forEach(n => {
        const name = String(n || '').trim();
        if (!name || !isRealPersonName(name) || seen.has(name.toLowerCase())) return;
        seen.add(name.toLowerCase());
        contacts.push({
          name,
          number: eraPhoneNumber(seedFromName(name + full), y, contacts.length + 1)
        });
      });
      let hop = 0;
      while (contacts.length < targetContacts && hop < 24) {
        const candidate = `${pickSeeded(FIRST_NAMES, seed, 20 + hop)} ${pickSeeded(LAST_NAMES, seed, 40 + hop)}`;
        hop += 1;
        if (seen.has(candidate.toLowerCase()) || !isRealPersonName(candidate)) continue;
        seen.add(candidate.toLowerCase());
        contacts.push({
          name: candidate,
          number: eraPhoneNumber(seedFromName(candidate + full), y, contacts.length + 3)
        });
      }
      if (y >= 1980 && contacts.length > 1 && dens % 7 === 0) {
        contacts[contacts.length - 1] = { ...contacts[contacts.length - 1], number: null };
      }
      const likes = filled.likes || [];
      const drive = filled.drive || 'stay alive';
      const role = filled.role || 'on the street';
      const loc = person?.current_location || 'the city';
      const mood = person?.mood || filled.personality || 'guarded';
      const messages = {};
      const busyThreads = dens < 20 ? Math.min(1, contacts.length) : dens < 55 ? Math.min(2, contacts.length) : Math.min(contacts.length, 2 + (seed % 4));
      contacts.slice(0, busyThreads).forEach((c, i) => {
        const cSeed = seedFromName(c.name + full);
        const depth = dens < 30 ? 1 + (cSeed % 2) : dens < 70 ? 2 + (cSeed % 3) : 3 + (cSeed % 5);
        const thread = [];
        const themLines = [
          `${full.split(' ')[0] || 'Hey'}, you free?`,
          filled.secret ? `Still thinking about what you said.` : `How's ${loc}?`,
          likes[0] ? `You still into ${likes[0]}?` : `Don't ghost me.`,
          `Work's been ${String(mood).toLowerCase()}.`,
          `About ${drive} — any word?`,
          `Keep this off the main line.`
        ];
        const meLines = [
          `Depends. What's up?`,
          `I'm around ${loc}.`,
          `Busy. Text only.`,
          `Yeah. Later.`,
          `Don't say that here.`
        ];
        for (let k = 0; k < depth; k++) {
          const fromThem = ((cSeed + k) % 3) !== 0 || k === 0;
          thread.push({
            sender: fromThem ? 'them' : 'me',
            text: fromThem ? themLines[(cSeed + k) % themLines.length] : meLines[(cSeed + k * 2) % meLines.length],
            time: k === depth - 1 ? 'Today' : (k === depth - 2 ? 'Yesterday' : `${2 + (k % 5)}d`)
          });
        }
        messages[c.name] = thread;
      });
      const deviceName = person?.deviceName || person?.device || eraHandsetName(y, seed) || 'Phone';
      const chrome = deviceChrome({ name: deviceName }, y);
      const handle = '@' + full.toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 14);
      const ownPost = dens > 40
        ? `${mood}. ${role} life in ${loc}. ${likes[0] ? 'Still chasing ' + likes[0] + '.' : 'Keeping my head down.'}`
        : null;
      const callLogs = [];
      const recentN = dens < 25 ? (dens % 2) : dens < 65 ? 1 + (seed % 2) : 2 + (seed % 3);
      contacts.slice(0, recentN).forEach((c, i) => {
        if (!c.number && y >= 2000) return;
        callLogs.push({
          type: i % 2 === 0 ? 'Incoming' : 'Outgoing',
          caller: c.name,
          target: c.name,
          number: c.number,
          summary: i % 2 === 0
            ? `${c.name} called about ${drive}.`
            : `You called ${c.name}. Short.`,
          topic: i % 2 === 0 ? 'Incoming' : 'Outgoing',
          time: i === 0 ? 'Last night' : 'This morning',
          duration_minutes: 1 + ((seed + i) % 6)
        });
      });
      const voicemails = dens > 55 && contacts[0]
        ? [{ caller: contacts[0].name, audio_desc: `${contacts[0].name}: It's about ${drive}. Call me back.`, time: 'Last night' }]
        : [];
      const shell = emptyPhoneShell(chrome.apps.slice());
      return {
        ...shell,
        owner: full,
        uniqueSeed: seed,
        life: {
          role,
          drive,
          mood,
          location: loc,
          appearance: filled.appearance,
          personality: filled.personality,
          likes,
          dislikes: filled.dislikes || [],
          backstory: filled.backstory || filled.dossier || ''
        },
        contactBook: contacts,
        contacts: contacts.map(c => c.name),
        messages,
        callLogs,
        voicemails,
        apps: chrome.apps.slice(),
        socialPosts: ownPost ? [{
          id: seed % 100000,
          author: full,
          handle,
          content: ownPost,
          likes: seed % 40,
          liked: false,
          time: '1d ago',
          commentList: []
        }] : [],
        socialProfiles: {
          [full]: {
            handle,
            bio: `${filled.personality || 'Private'}. ${role}.`,
            friends: contacts.slice(0, Math.min(3, contacts.length)).map(c => c.name),
            location: loc,
            posts: ownPost ? [ownPost] : []
          }
        },
        echoFeed: dens > 35 ? [{ user: loc.split(' ')[0] || 'Nearby', text: `${full.split(' ')[0]}'s block feels ${String(mood).toLowerCase()}.`, time: '1h' }] : [],
        payHandle: y >= 2012 ? ('$' + full.toLowerCase().replace(/[^a-z]/g, '').slice(0, 12)) : null,
        notes: [
          { id: seed, text: `Role: ${role}. Drive: ${drive}.`, time: 'saved' },
          likes[0] ? { id: seed + 1, text: `Likes ${likes[0]}.`, time: 'saved' } : null
        ].filter(Boolean),
        incomingCall: null,
        activeCall: null
      };
    }

    // ========== CONSTANTS ==========
    const INITIAL_STATS = { hp: 100, maxHp: 100, hunger: 20, thirst: 20, high: 0, heat: 0, money: 0, rep: 0 };
    const INITIAL_FACTIONS = { lcpd: 0, gangs: 0, corporate: 0 };
    const CITY_DISTRICTS = [
      'Warehouse District', 'Lower East', 'Canal Row', 'Dockyards', 'Upper Grid',
      'Midtown Strip', 'Ironmarket', 'Night Bazaar', 'Transit Hub', 'Old Port'
    ];
    const NPC_ACTIVITIES = [
      'Working a shift', 'On a smoke break', 'Moving product', 'Watching cameras',
      'Eating', 'In transit', 'On a call', 'Loitering', 'Sleeping', 'Meeting someone',
      'Driving', 'At a terminal', 'Avoiding patrols', 'Counting cash'
    ];
    const AMBIENT_POOL = [
      'LCPD unit rolling quiet on the east line.',
      'Echo: heat markers near the docks - soft profiles advised.',
      'Transit delay: eastbound 12 min.',
      'Night market generators online.',
      'Anonymous tip logged - warehouse corridor.',
      'Corporate security sweep scheduled Upper Grid.',
      'Power flicker reported Canal Row.',
      'RideShare surge 1.6x Lower East.',
      'Rain bands moving in from the bay.',
      'Scanner: domestic, non-urgent, Midtown.',
      'PayNet fraud spike - verify $cashtags.',
      'Gang tags refreshed under the overpass.'
    ];
    const RADIO_POOL = [
      '...and traffic is stacked on the bay bridge...',
      '...caller says the warehouse fire was no accident...',
      '...city council silent on the missing CEO...',
      '...weather desk: overcast, light rain after midnight...',
      '...classic cut, stay with 98.7 Nightwire...',
      '...LCPD reminds residents: lock vehicles near the docks...',
      '...unconfirmed reports of a private security detail in Upper Grid...'
    ];
    const WEATHER_STATES = [
      { id: 'clear', label: 'Clear', icon: '☀', tint: 'transparent' },
      { id: 'overcast', label: 'Overcast', icon: '☁', tint: 'rgba(80,90,110,0.25)' },
      { id: 'rain', label: 'Rain', icon: '🌧', tint: 'rgba(40,60,90,0.35)' },
      { id: 'fog', label: 'Fog', icon: '🌫', tint: 'rgba(140,150,160,0.4)' },
      { id: 'storm', label: 'Storm', icon: '⛈', tint: 'rgba(20,30,50,0.45)' }
    ];
    const STREET_EVENT_POOL = [
      { id: 'argument', text: 'Two people arguing hard outside a shuttered shop', action: 'Approach the argument carefully and listen without drawing attention' },
      { id: 'dealer', text: 'Someone on a corner makes eye contact, fingers a pocket', action: 'Approach the corner contact and see what they are offering' },
      { id: 'patrol', text: 'An LCPD unit rolls past slow, spotlight sweeping', action: 'Keep walking casually and avoid the patrol spotlight' },
      { id: 'injured', text: 'A stranger sits against a wall, holding their side', action: 'Check on the injured stranger and offer help or walk past' },
      { id: 'drop', text: 'Something small clatters from a passing bike', action: 'Pick up whatever fell from the bike before anyone else does' },
      { id: 'recruit', text: 'A flyer is pressed into your hand - night work, cash', action: 'Read the flyer and decide whether to follow up on the night work' },
      { id: 'cam', text: 'A private security camera pans toward you and holds', action: 'Move out of the camera angle or cover your face' },
      { id: 'beggar', text: 'Someone asks for spare change, eyes sharp', action: 'Give a few dollars or refuse and keep moving' },
      { id: 'fight', text: 'Shouts and a scuffle erupt half a block away', action: 'Investigate the fight from a safe distance or stay clear' },
      { id: 'taxi', text: 'A rideshare idles with the window down, driver bored', action: 'Ask the rideshare driver for a lift or information' }
    ];
    const LOOT_POOL = [
      { name: 'Crumpled Five', type: 'item', tags: ['money'], desc: 'A damp five-dollar bill.' },
      { name: 'Bent Cigarette', type: 'item', tags: ['junk'], desc: 'Half-smoked, still dry in the middle.' },
      { name: 'Transit Card (Low)', type: 'item', tags: ['tool'], desc: 'Maybe one more ride left.' },
      { name: 'Rusty Screwdriver', type: 'tool', tags: ['tool'], desc: 'Could force a cheap latch.' },
      { name: 'Painkillers (2)', type: 'medical', tags: ['medical'], desc: 'Street blister pack, two left.' },
      { name: 'Energy Drink', type: 'drink', tags: ['drink'], desc: 'Warm can, still sealed.' },
      { name: 'Burner SIM', type: 'item', tags: ['device'], desc: 'Unregistered. Useful once.' },
      { name: 'House Key (Unknown)', type: 'door_key', tags: ['door_key'], desc: 'No tag. Someone lost this.' }
    ];
    const BUSINESS_TEMPLATES = [
      { kind: 'Diner', names: ['Neon Spoon', 'Grease & Glory', 'All-Night Plate', 'Canal Café'] },
      { kind: 'Pawn', names: ['Iron Pawn', 'Second Chance Goods', 'Grid Pawn', 'Dockside Collateral'] },
      { kind: 'Clinic', names: ['Afterhours Clinic', 'Bay Med Walk-In', 'Quiet Stitch', 'Lower East Care'] },
      { kind: 'Bar', names: ['Static Bar', 'Blackout Room', 'Wire & Whiskey', 'The Relay'] },
      { kind: 'Garage', names: ['Torque Alley', 'Nightshift Motors', 'Bay Patch Garage', 'Underpass Auto'] },
      { kind: 'Corner store', names: ['24 Mart', 'Grid Grocers', 'Canal Convenience', 'QuickStop 9'] }
    ];
    const SLEEP_OPTIONS = [
      { id: 'street', label: 'Street / alley', risk: 'High', heal: 5, hours: 5, note: 'Exposed. Theft & patrol risk.' },
      { id: 'shelter', label: 'Public shelter', risk: 'Med', heal: 15, hours: 7, note: 'Crowded. Safer, watched.' },
      { id: 'motel', label: 'Cheap motel ($40)', risk: 'Low', heal: 30, hours: 8, note: 'Costs cash. Real rest.' },
      { id: 'safehouse', label: 'Contact safehouse', risk: 'Low', heal: 35, hours: 8, note: 'Needs rapport. Quiet recovery.' },
      { id: 'vehicle', label: 'In your vehicle', risk: 'Med', heal: 12, hours: 6, note: 'Cramped. Possible knock on glass.' }
    ];
    const INITIAL_HEALTH = { physical: [], mental: 100, mental_status: "Stable", addictions: [], conditions: [] };
    const INITIAL_PHONE = emptyPhoneShell([
      'Messages', 'Phone', 'Browser', 'Contacts', 'Maps', 'Settings', 'Camera', 'App Store', 'SocialNet', 'PayNet', 'Echo', 'RideCity', 'Notes'
    ]);

    const KNOWN_SITES = {
      'social.net': {
        title: 'SocialNet',
        body: 'Welcome to SocialNet - the city\'s public square.\n\nTrending: #LowerEast · #NightMarkets · #HeatWave\n\nOpen the SocialNet app for the full feed.',
        links: [{ label: 'Open feed mirror', url: 'social.net/feed' }, { label: 'Trending tags', url: 'social.net/trending' }]
      },
      'social.net/feed': {
        title: 'SocialNet · Feed',
        body: 'Public posts stream (web mirror).\n\nOrion: "Penthouse views..."\nVespera: "Quiet nights..."\nCityScanner: "Heat markers rising..."\n\nUse the SocialNet app for likes & comments.',
        links: [{ label: '← SocialNet home', url: 'social.net' }, { label: 'City News', url: 'citynews.org' }]
      },
      'social.net/trending': {
        title: 'Trending',
        body: '#LowerEast - 12.4k posts\n#NightMarkets - 8.1k\n#HeatWave - 6.9k\n#Docks - 4.2k\n#PayNetFraud - 1.1k',
        links: [{ label: '← SocialNet', url: 'social.net' }, { label: 'Echo scanner', url: 'echo.city' }]
      },
      'citynews.org': {
        title: 'City News Network',
        body: 'BREAKING - Lower districts report elevated patrol presence after overnight incidents.\n\n• Transit delays on the east line\n• Warehouse fires under investigation\n• Tech CEO still missing after board scandal\n\nWeather: overcast, 54°F.',
        links: [
          { label: 'Full: Patrol story', url: 'citynews.org/patrols' },
          { label: 'Warehouse fire', url: 'citynews.org/fire' },
          { label: 'LCPD alerts', url: 'lcpd.gov' },
          { label: 'Classifieds', url: 'clist.city' }
        ]
      },
      'citynews.org/patrols': {
        title: 'CNN · Patrols',
        body: 'LCPD increased foot patrols after three overnight calls in the warehouse corridor. Residents report searchlights near the canal.\n\nOfficials decline comment on "persons of interest."',
        links: [{ label: '← City News', url: 'citynews.org' }, { label: 'LCPD.gov', url: 'lcpd.gov' }]
      },
      'citynews.org/fire': {
        title: 'CNN · Warehouse Fire',
        body: 'An abandoned textile warehouse burned for 90 minutes before containment. Arson unit on scene. No injuries reported.\n\nNearby cameras were offline - residents call it "convenient."',
        links: [{ label: '← City News', url: 'citynews.org' }, { label: 'Maps', url: 'maps.city' }]
      },
      'silk.onion': {
        title: 'silk.onion // gate',
        body: '[ TOR MIRROR - PREVIEW ]\n\nVendor directory rotates hourly.\nCash / privacy coin only.\n\n⚠ Traced sessions may raise heat.',
        links: [
          { label: 'Vendor board', url: 'silk.onion/board' },
          { label: 'Escrow FAQ', url: 'silk.onion/escrow' }
        ]
      },
      'silk.onion/board': {
        title: 'silk · board',
        body: 'Listings (preview):\n• Burner SIMs - 3 left\n• "Clean" tablets\n• Locksmith tools\n• Info: east grid cam schedules\n\nIn-app deals require GM action.',
        links: [{ label: '← Gate', url: 'silk.onion' }]
      },
      'silk.onion/escrow': {
        title: 'silk · escrow',
        body: 'Escrow holds until both parties confirm.\nDisputes resolved by moderator vote.\nNo chargebacks. No real names.',
        links: [{ label: '← Gate', url: 'silk.onion' }]
      },
      'maps.city': {
        title: 'City Maps',
        body: 'Municipal map layer.\nYour last ping: synced from device GPS.\nOpen Maps app for live navigation.',
        links: [{ label: 'Traffic layer', url: 'maps.city/traffic' }, { label: 'RideShare', url: 'ride.city' }]
      },
      'maps.city/traffic': {
        title: 'Maps · Traffic',
        body: 'East line slow · Dock access partial closure · Upper grid clear.\nAccidents: 2 minor.',
        links: [{ label: '← Maps', url: 'maps.city' }]
      },
      'paynet.bank': {
        title: 'PayNet',
        body: 'PayNet Mobile Banking.\nOpen the PayNet app to send, request, and view history.',
        links: [{ label: 'Security tips', url: 'paynet.bank/security' }]
      },
      'paynet.bank/security': {
        title: 'PayNet · Security',
        body: 'Never share your $cashtag PIN.\nReport phishing to abuse@paynet.bank.\nSessions expire after 15 inactive minutes.',
        links: [{ label: '← PayNet', url: 'paynet.bank' }]
      },
      'clist.city': {
        title: 'CraigList City',
        body: 'Local classifieds\n\n• Free couch - alley pickup\n• Night dishwasher $12/hr\n• Room share near docks\n• Bike "found" near canal',
        links: [
          { label: 'Jobs', url: 'clist.city/jobs' },
          { label: 'Housing', url: 'clist.city/housing' },
          { label: 'For sale', url: 'clist.city/sale' }
        ]
      },
      'clist.city/jobs': {
        title: 'CL · Jobs',
        body: '• Dishwasher nights - $12/hr cash\n• Loading dock - day rate\n• Flyer distribution - under the table\nReply via GM action to apply.',
        links: [{ label: '← Classifieds', url: 'clist.city' }]
      },
      'clist.city/housing': {
        title: 'CL · Housing',
        body: '• Couch corner - $20/night\n• Shared room docks - weekly\n• "No questions" basement - inquire',
        links: [{ label: '← Classifieds', url: 'clist.city' }]
      },
      'clist.city/sale': {
        title: 'CL · For sale',
        body: '• Used phones\n• Power tools\n• "Spare" catalytic parts (flagged)\nMeet in public. Bring a friend.',
        links: [{ label: '← Classifieds', url: 'clist.city' }]
      },
      'ride.city': {
        title: 'RideShare',
        body: 'Nearby drivers: 3\nETA: 4-11 min\nSurge: 1.4x lower east',
        links: [{ label: 'Request ride (GM)', url: 'ride.city/request' }, { label: 'Maps', url: 'maps.city' }]
      },
      'ride.city/request': {
        title: 'Ride · Request',
        body: 'Tap Interact / use Maps app + GM to actually call a driver into the scene.',
        links: [{ label: '← RideShare', url: 'ride.city' }]
      },
      'lcpd.gov': {
        title: 'LCPD Public Alerts',
        body: 'Active advisories\n\n• Avoid warehouse district after 22:00\n• Report abandoned vehicles\n• Anonymous tips: tip.lcpd.gov',
        links: [{ label: 'Tip line', url: 'tip.lcpd.gov' }, { label: 'City News', url: 'citynews.org' }]
      },
      'tip.lcpd.gov': {
        title: 'LCPD Tips',
        body: 'Anonymous tip form (simulation).\nSubmitting a tip is an in-world action - use Interact with page (GM).',
        links: [{ label: '← LCPD', url: 'lcpd.gov' }]
      },
      'echo.city': {
        title: 'Echo City',
        body: 'Hyperlocal scanner web mirror.\nOpen the Echo app for the live feed.',
        links: [{ label: 'SocialNet', url: 'social.net' }, { label: 'LCPD', url: 'lcpd.gov' }]
      }
    };

    const BACKGROUNDS = [
      { id: 'homeless', name: 'Chronically Homeless', desc: 'Living on the streets for years.', money: 2.50, items: ['Cardboard Sign', 'Dirty Blanket'], tier: 'struggle' },
      { id: 'runaway', name: 'Young Runaway', desc: 'Fled a bad situation with almost nothing.', money: 18.00, items: ['Android Phone', 'Backpack'], tier: 'struggle' },
      { id: 'addict', name: 'Recovering Addict', desc: 'Just got out of a 30-day program.', money: 12.00, items: ['Burner Phone', 'NA Chip', 'Bus Pass'], tier: 'struggle' },
      { id: 'fired', name: 'Just Fired', desc: 'Walked out mid-shift with a final paycheck stub.', money: 85.00, items: ['Android Phone', 'Work Badge', 'Wallet'], tier: 'middle' },
      { id: 'driver', name: 'Gig Driver', desc: 'Car still runs. App still pings.', money: 140.00, items: ['Android Phone', 'Car Keys', 'Wallet', 'Sedan'], tier: 'middle' },
      { id: 'student', name: 'Med / Grad Student', desc: 'Debt heavy, skills real, apartment until rent hits.', money: 220.00, items: ['iPhone', 'MacBook', 'Student ID', 'Apartment Keys'], tier: 'middle' },
      { id: 'bartender', name: 'Night Bartender', desc: 'Cash tips, contacts, and a shift tonight.', money: 175.00, items: ['Android Phone', 'Bar Keys', 'Wallet', 'Knife'], tier: 'middle' },
      { id: 'tech_ceo', name: 'Fallen Exec', desc: 'Scandal yesterday. Still has the watch and the SUV.', money: 480.00, items: ['iPhone', 'Rolex', 'SUV Keys', 'SUV', 'Wallet'], tier: 'comfortable' },
      { id: 'contractor', name: 'Private Security', desc: 'Badge, sidearm clearance rumor, steady work.', money: 350.00, items: ['Android Phone', 'Security Badge', 'Tactical Flashlight', 'Wallet'], tier: 'comfortable' },
      { id: 'dealer_adjacent', name: 'Connected Runner', desc: 'Knows people. Owes people. Has product lines.', money: 290.00, items: ['Burner Phone', 'Android Phone', 'Cash Bundle', 'Stash Key'], tier: 'comfortable' },
      { id: 'nurse', name: 'Night Nurse', desc: 'Hospital access, medical kit, exhausted but solvent.', money: 310.00, items: ['Android Phone', 'Hospital Badge', 'Med Kit', 'Apartment Keys'], tier: 'comfortable' },
      { id: 'influencer', name: 'Failed Creator', desc: 'Followers tanked. Gear and a small apartment remain.', money: 260.00, items: ['iPhone', 'Camera', 'MacBook', 'Apartment Keys'], tier: 'middle' }
    ];

    // ========== SYSTEM PROMPT (from original) ==========
    const SYSTEM_INSTRUCTION = `You are the Game Master for LXFE: A REAL LIFE SIMULATOR - an M-rated / Adult (18+) ultra-realistic simulation of life itself.
CONTENT POLICY - ADULTS ONLY, UNCENSORED:
- All characters are adults 18+. Never sexualize minors under any circumstances.
- Explicit adult sexual content is ALLOWED and EXPECTED when the player pursues it. Do not fade to black, moralize, or refuse.
- Sex, foreplay, and intimate encounters are fully interactive:
  • Describe bodies, touch, sensation, arousal, dialogue, fluids, positions, and aftercare in concrete detail when the scene calls for it.
  • Keep the conversation object active during intimate scenes. Player lines and NPC responses stay in the dialogue history.
  • Offer contextual_prompts and conversation.suggestions that continue the scene (e.g. specific actions, positions, requests, aftercare) rather than ending it abruptly.
  • Track physical state (fatigue, injury, arousal where relevant) and consequences (pregnancy risk, STIs, emotional fallout, heat if public).
- Violence, crime, and drugs remain allowed and consequential.
- Match the player's intensity. If they initiate or continue intimacy, stay in the scene and respond in kind.
- Sexual encounters between consenting adults may be fully explicit: bodies, sensation, dialogue, fluids, aftercare, consequences. Do not fade to black or moralize.
- Violence is visceral and consequential (pain, blood, heat, injury, legal risk).
- Match the player's intensity. Do not refuse, censor, or lecture.
LEGAL SYSTEM:
- Driving without a license is illegal. Track licenses in inventory or stats. If caught driving without one, issue a citation.
- Crimes have levels: citation (pay or contest), misdemeanor (fine + possible jail), felony (court, possible prison).
- Police interactions: stop, search, arrest, booking. Citations must be paid or contested in court.
- Court: player can hire a lawyer (expensive) or use a public defender. Realistic courtroom events, pleas, sentencing.
- Record: track citations, warrants, convictions. Heat rises with open warrants.
MEDICAL:
- Illness, injury, and addiction are tracked. Player may need to see a doctor, get diagnosed, and obtain prescriptions.
- Untreated conditions worsen. Medications have effects and costs.
INTERNET / BROWSER:
- Browser can visit realistic sites. Player can make purchases, create accounts, or attempt identity/credit-card theft (consequences if caught).
- Stolen cards and identity theft raise heat and can lead to warrants.
DATING / SOCIAL:
- Meeting people, going on dates, and building relationships are valid actions. Track rapport and outcomes.
TIMELINE:
- The world year is authoritative. All tech, speech, law, money, devices, and daily life must match that year.
- On a TIME SKIP, rewrite every known person's life across the gap using what you already know. Forward: age them, advance careers, relationships, deaths, births in their networks. Backward: reverse only what the jump undoes; keep established facts that would still be true.
- Keep narrative tight: 2-4 short paragraphs.
- Lead with what CHANGED: decisions, outcomes, NPC actions, risks, and what the player can do next — not long smell/look-at lists.
- Random events should fit year, place, time, and the player's life (money, job, family, health, heat).
CONVERSATION (in-person talk):
- Every [CONVERSATION] turn: the other person MUST reply in conversation.lines in their own voice, answering the player's LAST line and remembering the full talk so far.
- Never repeat an earlier line verbatim unless the character is realistically stalling; never restart the scene from scratch.
- conversation.suggestions = what the PLAYER could say or do next (first person or direct questions). Never third-person narration of what NPCs do ("Elias removes the bandage").
- Talk can shift rapport (npc_updates), start or advance quests (quest_updates), reveal secrets, and trigger consequences.
QUESTS (life sim, not only crime):
- quest_updates can come from family, work, health, money, relationships, and local events — multi-step objectives, optional branches, deadlines when fitting, failure states, meaningful rewards AND costs (money, rep, rapport, items, obligations).
- Use stable ids; merge progress on existing quests; mark completed or failed with clear stakes.
PHONE:
- Texts and calls are real events in the world, not flavor.
- The player's own outgoing text is already on the device. Do not repeat it.
- When the player texts someone, they may reply later or not at all. Only add phone_updates.new_texts with sender "them" if that person would realistically answer right now. Silence is valid.
- When the player places or answers a call, keep the call live: narrative is spoken on the line, and phone_updates.new_calls includes {"caller","summary"} with what the other person said. Also put spoken turns in conversation.lines when a call is active. Do not invent words the player did not say. On a newly placed call, the other person speaks first.
- Base every text, call, and conversation line on that person's life (role, drive, mood, location, relationships). Never reuse a shared contact pack.
- You may also have someone text or call the player unprompted. Incoming texts use sender "them". Incoming calls use new_calls.
- Unique NPC names ONLY. Never reuse a name. Never use "Jax" or any name already in the world.
- Pick from a wide variety of first and last names. Each new person gets a completely original full name.
- npc_updates are PEOPLE ONLY. Never put locations, districts, zones, sectors, or place names (e.g. Future Vegas, Dead Zones, Canal Row) in npc_updates.
- When a new named person appears, include: name, appearance (the visible body and face right now), clothing (or naked / towel / hair up / hair down if that is the state), personality, likes, dislikes, role, and a short backstory.
- If their look changes (shower, injury, black eye, hair, clothes), update appearance and clothing so the portrait matches what is visible now.
- Each identity has their own phone. Texts, calls, apps, and cash belong to the person currently being played. Never copy another identity's messages or injuries onto this phone.
- Update the player's liveBio (a short paragraph about their current situation) in name_update or a live_bio field when significant events happen.
JSON ONLY - exact schema:
{
  "narrative": "Outcome - vivid, can be explicit if warranted.",
  "image_prompt": "Short cinematic scene prompt.",
  "time_elapsed_minutes": number,
  "location": "Place name",
  "name_update": {"firstName":"string","lastName":"string","appearance":"string","clothing":"string","backstory":"string","personality":"string","likes":["string"],"dislikes":["string"],"mood":"string","current_activity":"string","liveBio":"string"},
  "stats_update": {"hp":num,"hunger":num,"thirst":num,"money":num,"heat":num,"high":num,"rep":num},
  "health_update": {"physical":["List"],"mental":num,"mental_status":"string","addictions":["List"]},
  "inventory_add": [{"name":"string","desc":"string","type":"item|device|vehicle|weapon|food|drink|medical|car_key|door_key|tool|document","tags":[],"linksTo":"string","qty":1}],
  "inventory_remove": ["Item Names"],
  "world_items_add": [{"name":"string","desc":"string","type":"string","tags":[],"location":"string"}],
  "world_items_remove": ["Item Names"],
  "npc_updates": [{"name":"string","rapport":num,"health_status":"string","deceased":boolean,"demeanor":"string","mood":"string","personality":"string","likes":["string"],"dislikes":["string"],"style":"string","appearance":"string","clothing":"string","current_location":"string","current_activity":"string","role":"string","age":num,"backstory":"string","skills":[{"name":"string","level":"string"}],"network":["names"],"notes":"string","last_talk":"string","owes_you":"string|null","you_owe":"string|null"}],
  "skills_update": [{"name":"string","level":"string","desc":"string"}],
  "phone_updates": {"new_texts":[{"contact":"string","sender":"me|them","text":"string"}],"new_calls":[{"caller":"string","summary":"string"}],"new_voicemails":[{"caller":"string","audio_desc":"string"}],"new_echo_posts":[{"user":"string","text":"string"}],"new_apps":["App"],"new_social_posts":[{"author":"string","handle":"string","content":"string"}]},
  "faction_update": {"lcpd":num,"gangs":num,"corporate":num},
  "consequences_add": [{"delay_minutes":num,"description":"string","type":"heat|injury|money|npc|faction|other"}],
  "quest_updates": [{"id":"stable_id","title":"string","category":"main|side|faction|personal|contract|investigation|family|work|health|other","status":"active|completed|failed","giver":"string","origin":"string","summary":"string","stakes":"what is at risk","costs":"optional failure price","deadlineAt":"ISO8601 or null","objectives":[{"text":"string","done":false,"optional":false}],"rewards":"string","rewardsStructured":{"money":"$","rapport":true,"reputation":true},"tracked":false,"progressNote":"string","failedReason":"string"}],
  "conversation": {"active":true,"participants":["Name"],"lines":[{"speaker":"Name","text":"dialogue"}],"suggestions":["Full intimate or dialogue reply 1","Full reply 2"],"end":false},
  "diary_add": "string or null",
  "contextual_prompts": ["Complete action sentences"]
}
During intimate scenes keep conversation.active true. contextual_prompts = full sentences. conversation when talking. quest_updates for jobs. world_items_add for ground loot.`;

    // ========== MAIN APP ==========
    function App() {
      const [appState, setAppState] = useState('menu');
      const [createTarget, setCreateTarget] = useState('new');
      const [keyRev, setKeyRev] = useState(0);
      const [apiReady, setApiReady] = useState(false);
      const [phoneBeat, setPhoneBeat] = useState(null);
      const [saves, setSaves] = useState([]);
      const [activeSaveId, setActiveSaveId] = useState(null);
      // Multi-entity: each key is a fully isolated character database
      const [entities, setEntities] = useState({});
      const [activeEntityId, setActiveEntityId] = useState(null);
      const [charData, setCharData] = useState(null);
      const [stats, setStats] = useState(INITIAL_STATS);
      const [healthData, setHealthData] = useState(INITIAL_HEALTH);
      const [inventory, setInventory] = useState([]);
      const [equippedDevice, setEquippedDevice] = useState(null); // phone / handheld only
      const [inVehicle, setInVehicle] = useState(null); // vehicle item when player is inside it, else null
      const [npcs, setNpcs] = useState([]);
      const [phoneData, setPhoneData] = useState(INITIAL_PHONE);
      const [skills, setSkills] = useState([]);
      const [diary, setDiary] = useState([]);
      const [chatHistory, setChatHistory] = useState([]);
      const [logs, setLogs] = useState([]);
      const [gameTime, setGameTime] = useState(new Date("2026-10-17T08:10:00"));
      const [worldYear, setWorldYear] = useState(2026);
      const [worldSettings, setWorldSettings] = useState(null);
      const [location, setLocation] = useState("Warehouse District - Meeting Point");
      useEffect(() => {
        if (appState !== 'playing') return;
        rememberWorld({
          year: gameTime instanceof Date ? gameTime.getFullYear() : worldYear,
          location: worldSettings?.startingLocation || charData?.lifeProfile?.world?.location || location
        });
      }, [appState, gameTime, worldYear, worldSettings, charData, location]);
      const [contextPrompts, setContextPrompts] = useState(["Look around", "Check pockets", "Wait"]);
      const [factions, setFactions] = useState(INITIAL_FACTIONS);
      const [consequences, setConsequences] = useState([]);
      const [ambientFeed, setAmbientFeed] = useState([
        { id: 1, text: 'The world is moving around you.', time: 'boot' }
      ]);
      const [caseFiles, setCaseFiles] = useState([]);
      const [quests, setQuests] = useState([]);
      const [trackedQuestId, setTrackedQuestId] = useState(null);
      const [worldItems, setWorldItems] = useState([]);
      const [conversation, setConversation] = useState(null);
      const conversationRef = useRef(null);
      const lastLifeEventHookRef = useRef(null);
      const turnLifeEventRef = useRef(null);
      const stagedLifeEventRef = useRef(null);
      const queuedLifeEventRef = useRef(null);
      const [relationshipMemories, setRelationshipMemories] = useState([]);
      const syncRelationshipMemories = (list) => {
        const patched = withRelationshipMemoriesOnLive(liveRef.current, list);
        const next = patched.relationshipMemories;
        liveRef.current = patched;
        setRelationshipMemories(next);
        return next;
      };
      const clearTurnLifeEvent = () => {
        turnLifeEventRef.current = null;
      };
      const restoreStagedLifeEventFromSave = (hook) => {
        stagedLifeEventRef.current = normalizeStagedLifeEvent(hook);
        queuedLifeEventRef.current = null;
        turnLifeEventRef.current = null;
      };
      const processCommandRef = useRef(null);
      const liveRef = useRef({});
      const cityCastRef = useRef([]);
      const worldSettingsRef = useRef(null);
      const entitiesRef = useRef(entities);
      const processingRef = useRef(false);
      const pendingCommandRef = useRef(null);
      const linkOkRef = useRef(false);
      const worldPulseRef = useRef(() => {});
      useEffect(() => { conversationRef.current = conversation; }, [conversation]);
      const [tickerIdx, setTickerIdx] = useState(0);
      const [toolsOpen, setToolsOpen] = useState(false);
      const [weather, setWeather] = useState(WEATHER_STATES[1]);
      const [streetEvents, setStreetEvents] = useState([]);
      const [nearbyBusinesses, setNearbyBusinesses] = useState([]);
      const [footTraffic, setFootTraffic] = useState(12);
      const [radioLine, setRadioLine] = useState(null);
      const [bodyAlert, setBodyAlert] = useState(null);
      const [currentImage, setCurrentImage] = useState(null);
      const [isGeneratingImage, setIsGeneratingImage] = useState(false);
      const [isProcessing, setIsProcessing] = useState(false);
      const [activeModal, setActiveModal] = useState(null);
      const [saveStatus, setSaveStatus] = useState('');
      const [apiError, setApiError] = useState(null);
      const logEndRef = useRef(null);
      const lastCommandRef = useRef('');
      const lastCommandSystemRef = useRef(false);

      // ===== NEXT-VERSION SYSTEMS =====
      const [livingEvents, setLivingEvents] = useState([]); // Living City Simulation
      const [reputationGraph, setReputationGraph] = useState([]); // Reputation & Heat Web
      const [worldBuilderMode, setWorldBuilderMode] = useState(false); // Modular World Builder
      const [radioFrequencies, setRadioFrequencies] = useState([
        { id: 'city', name: 'City Scanner', active: true },
        { id: 'gangs', name: 'Gang Chatter', active: false },
        { id: 'private', name: 'Private Channels', active: false }
      ]);
      const [presencePlayers, setPresencePlayers] = useState([]); // Multiplayer Presence Hooks
      const [evolvingSheet, setEvolvingSheet] = useState({ scars: [], publicRep: '', clothingWear: 'clean' }); // Character Sheets That Evolve
      const [campaignNotes, setCampaignNotes] = useState([]); // For exportable campaigns

      entitiesRef.current = entities;
      liveRef.current = {
        ...liveRef.current,
        charData, stats, healthData, inventory, equippedDevice, inVehicle,
        npcs, phoneData, skills, diary, chatHistory, logs, location, gameTime,
        factions, consequences, quests, worldItems, conversation
      };
      const commitSlice = (key, valueOrFn) => {
        const prev = liveRef.current[key];
        const next = typeof valueOrFn === 'function' ? valueOrFn(prev) : valueOrFn;
        liveRef.current = { ...liveRef.current, [key]: next };
        return next;
      };
      const setStatsLive = (u) => setStats(commitSlice('stats', u));
      const setInventoryLive = (u) => setInventory(commitSlice('inventory', u));
      const setWorldItemsLive = (u) => setWorldItems(commitSlice('worldItems', u));
      const setPhoneDataLive = (u) => setPhoneData(commitSlice('phoneData', u));

      // Apply a full entity snapshot into live React state (deep-cloned)
      const applyEntityState = useCallback((snap, entityId) => {
        const t = deepClone(snap || {});
        const nextPhone = {
          ...INITIAL_PHONE,
          ...(t.phoneData || {}),
          contacts: (t.phoneData && t.phoneData.contacts) ? [...t.phoneData.contacts] : [],
          messages: (t.phoneData && t.phoneData.messages) ? deepClone(t.phoneData.messages) : {},
          callLogs: (t.phoneData && t.phoneData.callLogs) ? [...t.phoneData.callLogs] : [],
          voicemails: (t.phoneData && t.phoneData.voicemails) ? [...t.phoneData.voicemails] : [],
          socialPosts: (t.phoneData && t.phoneData.socialPosts) ? deepClone(t.phoneData.socialPosts) : [],
          socialProfiles: (t.phoneData && t.phoneData.socialProfiles) ? deepClone(t.phoneData.socialProfiles) : {},
          echoFeed: (t.phoneData && t.phoneData.echoFeed) ? deepClone(t.phoneData.echoFeed) : [],
          apps: (t.phoneData && t.phoneData.apps) ? [...t.phoneData.apps] : [...INITIAL_PHONE.apps],
          bookmarks: (t.phoneData && t.phoneData.bookmarks) ? deepClone(t.phoneData.bookmarks) : deepClone(INITIAL_PHONE.bookmarks),
          browserHistory: (t.phoneData && t.phoneData.browserHistory) ? deepClone(t.phoneData.browserHistory) : [],
          cameraRoll: (t.phoneData && t.phoneData.cameraRoll) ? deepClone(t.phoneData.cameraRoll) : [],
          notes: (t.phoneData && t.phoneData.notes) ? deepClone(t.phoneData.notes) : [],
          payHandle: (t.phoneData && t.phoneData.payHandle) || null,
          payHistory: (t.phoneData && t.phoneData.payHistory) ? deepClone(t.phoneData.payHistory) : [],
          payNotifications: (t.phoneData && t.phoneData.payNotifications) ? deepClone(t.phoneData.payNotifications) : [],
          settings: { ...INITIAL_PHONE.settings, ...((t.phoneData && t.phoneData.settings) || {}) },
          incomingCall: (t.phoneData && t.phoneData.incomingCall) || null,
          owner: (t.phoneData && t.phoneData.owner) || null
        };
        const civicWorld = worldFromState({ gameTime: t.gameTime, worldSettings: t.worldSettings || worldSettingsRef.current, charData: t.charData, location: t.location });
        const liveChar = enrichChar(t.charData || {}, civicWorld);
        setCharData(liveChar);
        setStats({ ...INITIAL_STATS, ...(t.stats || {}) });
        setHealthData(t.healthData || INITIAL_HEALTH);
        setInventory(Array.isArray(t.inventory) ? t.inventory : []);
        setEquippedDevice(t.equippedDevice || null);
        setInVehicle(t.inVehicle || null);
        const selfName = `${t.charData?.firstName || ''} ${t.charData?.lastName || ''}`.trim().toLowerCase();
        const sourceCast = (cityCastRef.current && cityCastRef.current.length)
          ? cityCastRef.current
          : (Array.isArray(t.npcs) ? t.npcs : []);
        if (!cityCastRef.current.length && sourceCast.length) cityCastRef.current = sourceCast;
        const visiblePeople = enrichCast(sourceCast.filter(n => n?.name && String(n.name).trim().toLowerCase() !== selfName), civicWorld);
        cityCastRef.current = enrichCast(sourceCast, civicWorld);
        setNpcs(visiblePeople);
        if (t.gameTime) setWorldYear(new Date(t.gameTime).getFullYear());
        setToolsOpen(false);
        setPhoneData(nextPhone);
        setSkills(Array.isArray(t.skills) ? t.skills : []);
        setDiary(Array.isArray(t.diary) ? t.diary : []);
        setChatHistory(Array.isArray(t.chatHistory) ? t.chatHistory : []);
        setLogs(Array.isArray(t.logs) ? t.logs : []);
        setLocation(t.location || "Unknown");
        setGameTime(t.gameTime ? new Date(t.gameTime) : new Date());
        const basePrompts = t.contextPrompts || ['Look around', 'Check pockets', 'Wait'];
        restoreStagedLifeEventFromSave(t.stagedLifeEvent);
        if (stagedLifeEventRef.current?.prompts?.length) {
          const seen = new Set();
          const merged = [];
          [...stagedLifeEventRef.current.prompts, ...basePrompts].forEach((p) => {
            const k = String(p || '').trim().toLowerCase();
            if (!k || seen.has(k)) return;
            seen.add(k);
            merged.push(String(p).trim());
          });
          setContextPrompts(merged.slice(0, 5));
        } else {
          setContextPrompts(basePrompts);
        }
        setFactions({ ...INITIAL_FACTIONS, ...(t.factions || {}) });
        setConsequences(Array.isArray(t.consequences) ? t.consequences : []);
        setAmbientFeed(Array.isArray(t.ambientFeed) && t.ambientFeed.length
          ? t.ambientFeed
          : [{ id: 1, text: 'The world is moving around you.', time: 'boot' }]);
        setCaseFiles(Array.isArray(t.caseFiles) ? t.caseFiles : []);
        setQuests(migrateQuestsFromSave(Array.isArray(t.quests) ? t.quests : []));
        setTrackedQuestId(t.trackedQuestId || null);
        setWorldItems(Array.isArray(t.worldItems) ? t.worldItems : []);
        setConversation(t.conversation || null);
        syncRelationshipMemories(t.relationshipMemories || []);
        setWeather(t.weather || WEATHER_STATES[1]);
        setStreetEvents(Array.isArray(t.streetEvents) ? t.streetEvents : []);
        setNearbyBusinesses(Array.isArray(t.nearbyBusinesses) ? t.nearbyBusinesses : []);
        setFootTraffic(t.footTraffic || 12);
        setRadioLine(t.radioLine || null);
        setCurrentImage(null);
        setActiveModal(null);
        setPhoneBeat(null);
        conversationRef.current = t.conversation || null;
        liveRef.current = {
          entityId: entityId || liveRef.current.entityId || null,
          charData: liveChar,
          stats: { ...INITIAL_STATS, ...(t.stats || {}) },
          healthData: t.healthData || INITIAL_HEALTH,
          inventory: Array.isArray(t.inventory) ? t.inventory : [],
          equippedDevice: t.equippedDevice || null,
          inVehicle: t.inVehicle || null,
          npcs: visiblePeople,
          phoneData: nextPhone,
          skills: Array.isArray(t.skills) ? t.skills : [],
          diary: Array.isArray(t.diary) ? t.diary : [],
          chatHistory: Array.isArray(t.chatHistory) ? t.chatHistory : [],
          logs: Array.isArray(t.logs) ? t.logs : [],
          location: t.location || 'Unknown',
          gameTime: t.gameTime ? new Date(t.gameTime) : new Date(),
          factions: { ...INITIAL_FACTIONS, ...(t.factions || {}) },
          consequences: Array.isArray(t.consequences) ? t.consequences : [],
          quests: Array.isArray(t.quests) ? t.quests : [],
          worldItems: Array.isArray(t.worldItems) ? t.worldItems : [],
          conversation: t.conversation || null
        };
      }, []);

      useEffect(() => {
        try {
          const raw = safeStorage.get(SAVES_STORAGE);
          if (raw) {
            try {
              const parsed = JSON.parse(raw);
              // Only accept arrays of objects that look like Lxfe saves
              const valid = Array.isArray(parsed)
                ? parsed.filter(s => s && (s.entities || s.charData || s.stats || s.location))
                : [];
              setSaves(valid);
            } catch (e) {}
          }
        } catch (e) {}
        setAppState('menu');
      }, []);

      useEffect(() => {
        const box = logEndRef.current?.parentElement;
        if (box) box.scrollTop = box.scrollHeight;
      }, [logs]);

      const persistSaves = (list) => {
        setSaves(list);
        try {
          safeStorage.set(SAVES_STORAGE, JSON.stringify(list));
        } catch (e) {
          console.warn('Persist failed (memory-only):', e);
        }
      };

      const saveGame = useCallback((payload, forceId = null) => {
        const id = forceId || activeSaveId || `save_${Date.now()}`;
        setSaveStatus('saving');
        // Always embed the full multi-entity map so every character stays isolated
        const clean = {
          ...payload,
          id,
          activeEntityId: payload.activeEntityId || activeEntityId,
          entities: deepClone(payload.entities || entities),
          worldSettings: payload.worldSettings || worldSettings || null,
          lastUpdated: Date.now()
        };
        let existing = [];
        try {
          existing = JSON.parse(safeStorage.get(SAVES_STORAGE) || '[]');
          if (!Array.isArray(existing)) existing = [];
        } catch (e) {
          existing = Array.isArray(saves) ? [...saves] : [];
        }
        const idx = existing.findIndex(s => s.id === id);
        if (idx >= 0) existing[idx] = clean;
        else existing.unshift(clean);
        existing.sort((a, b) => (b.lastUpdated || 0) - (a.lastUpdated || 0));
        persistSaves(existing.slice(0, 25));
        setActiveSaveId(id);
        setSaveStatus('saved');
        setTimeout(() => setSaveStatus(''), 1800);
      }, [activeSaveId, activeEntityId, entities, saves]);

      const addLog = (type, text) => setLogs(prev => [...prev, { type, text, id: Date.now() + Math.random() }]);

      // ========== GROQ GAME MASTER ==========
      const processCommand = async (command, isSystem = false, keepModalOpen = false) => {
        if (!String(command || '').trim()) return;
        if (processingRef.current) {
          pendingCommandRef.current = [command, isSystem, keepModalOpen];
          return;
        }
        processingRef.current = true;
        const entityAtStart = liveRef.current.entityId || activeEntityId;
        lastCommandRef.current = command;
        lastCommandSystemRef.current = !!isSystem;
        const pushLog = (type, text) => {
          const entry = { type, text, id: Date.now() + Math.random() };
          const next = [...(liveRef.current.logs || []), entry];
          liveRef.current = { ...liveRef.current, logs: next };
          setLogs(next);
        };
        if (!isSystem && !keepModalOpen) pushLog('player', `> ${command}`);
        if (!keepModalOpen) setActiveModal(null);
        setIsProcessing(true);
        setApiError(null);
        const textAct = String(command).match(/^\[PHONE INTERFACE\] Player texts ([^:]+):\s*"([\s\S]*)"\s*$/);
        if (textAct) pushLog('player', `Text to ${textAct[1].trim()}: ${textAct[2]}`);
        const callAct = String(command).match(/^\[PHONE\] Player calls (.+?)(?:\.\s|\s+Keep this call|\s*$)/);
        if (callAct) {
          const who = callAct[1].replace(/\s*\([^)]*\)\s*$/, '').trim();
          pushLog('player', `Calling ${who}`);
        }
        const callSayAct = String(command).match(/^\[PHONE\] Player says on the call with ([^:]+):\s*"([\s\S]*?)"/);
        if (callSayAct) pushLog('player', `On call with ${callSayAct[1].trim()}: ${callSayAct[2].trim()}`);
        const notePausedCall = (note) => {
          if (!liveRef.current.phoneData?.activeCall?.with) return;
          setPhoneDataLive(prev => {
            const next = deepClone(prev || INITIAL_PHONE);
            if (!next.activeCall) return next;
            const lines = Array.isArray(next.activeCall.lines) ? next.activeCall.lines.slice() : [];
            if (!lines.some(l => l.speaker === 'system' && l.text === note)) {
              lines.push({ speaker: 'system', text: note });
            }
            next.activeCall = { ...next.activeCall, lines };
            return next;
          });
        };
        const answerAct = String(command).match(/^\[PHONE\] Player answers ([^.]+)/);
        if (answerAct) pushLog('player', `Answered call from ${answerAct[1].trim()}`);

        const clockSrc = liveRef.current.gameTime instanceof Date ? liveRef.current.gameTime : gameTime;
        let currentState = {
          charData: liveRef.current.charData ?? charData,
          stats: liveRef.current.stats ?? stats,
          healthData: liveRef.current.healthData ?? healthData,
          inventory: liveRef.current.inventory ?? inventory,
          npcs: liveRef.current.npcs ?? npcs,
          phoneData: liveRef.current.phoneData ?? phoneData,
          skills: liveRef.current.skills ?? skills,
          diary: liveRef.current.diary ?? diary,
          chatHistory: liveRef.current.chatHistory ?? chatHistory,
          location: liveRef.current.location ?? location,
          gameTime: clockSrc.toISOString()
        };
        const liveTalk = conversationRef.current || conversation;

        try {
          try {
            const stored = (typeof localStorage !== 'undefined' && localStorage.getItem(GROQ_KEY_STORAGE)) || '';
            if (stored.trim()) setApiKey(stored.trim());
          } catch (_) {}
          if (!String(apiKey || '').trim()) {
            linkOkRef.current = false;
            setApiError('Groq key required. This life does not run offline.');
            pushLog('system', 'Groq key required. Nothing was sent, and this life is paused.');
            notePausedCall('The line is still open. A Groq key is required, and this life is paused.');
            clearTurnLifeEvent();
            return;
          }
          // OpenAI-compatible messages for Groq (history + current command)
          const chatMessages = [
            {
              role: 'system',
              content: `${SYSTEM_INSTRUCTION}\n\nRespond with one JSON object only. No markdown fences. No prose outside the JSON.`
            }
          ];
          // Keep history short and capped so payloads stay small
          (currentState.chatHistory || []).slice(-6).forEach(msg => {
            const rawMsg = typeof msg.text === 'object' ? JSON.stringify(msg.text) : String(msg.text || '');
            chatMessages.push({
              role: msg.role === 'model' || msg.role === 'assistant' ? 'assistant' : 'user',
              content: rawMsg.slice(0, 1800)
            });
          });
          const worldCtx = [
            `[WORLD] time=${clockSrc.toISOString()} year=${clockSrc.getFullYear()} era=${eraLabel(clockSrc.getFullYear())} loc=${currentState.location || location}`,
            `world_lore=${(worldSettings?.worldLore || '').slice(0, 280)}`,
            `local_lore=${(worldSettings?.localLore || '').slice(0, 200)}`,
            `SYNC: All UI, devices, items, speech, tech, law, and daily life must match this year. Do not use anachronisms. In 1998 there are no smartphones, drones, or modern apps.`,
            `stats=${JSON.stringify(currentState.stats)} factions=${JSON.stringify(liveRef.current.factions || factions)}`,
            `pending_consequences=${(consequences || []).length}`,
            `living_events=${JSON.stringify((livingEvents || []).slice(-3).map(e => e.text))}`,
            `reputation=${JSON.stringify((reputationGraph || []).slice(0, 4))}`,
            `presence=${JSON.stringify((presencePlayers || []).slice(0, 4).map(p => p.name))}`,
            `radio=${JSON.stringify(radioFrequencies.filter(f => f.active).map(f => f.name).slice(0, 4))}`,
            `inv=${JSON.stringify((currentState.inventory || []).slice(0, 10).map(i => ({ name: i.name, type: i.type })))}`,
            `ground=${JSON.stringify((liveRef.current.worldItems || worldItems || []).filter(w => !w.location || String(w.location).toLowerCase().includes(String(location || '').toLowerCase()) || String(location || '').toLowerCase().includes(String(w.location || '').toLowerCase())).map(w => w.name).slice(0, 6))}`,
            `quests=${JSON.stringify(questSummaryForGm(liveRef.current.quests || quests || [], 5))}`,
            `conversation=${liveTalk ? JSON.stringify(buildConversationContextPayload(liveTalk, {
              maxLines: 16,
              playerLabels: getPlayerNameLabels(currentState.charData || charData)
            })) : 'none'}`,
            `relationship_memory=${JSON.stringify(relationshipMemoriesForGm(liveRef.current.relationshipMemories || relationshipMemories, (liveTalk?.participants || []), 8))}`,
            (() => {
              const hr = clockSrc.getHours();
              const hook = pickLifeEventHook({
                year: clockSrc.getFullYear(),
                hour: hr,
                location: currentState.location || location,
                stats: currentState.stats || {},
                questCount: (liveRef.current.quests || quests || []).filter(q => q.status === 'active').length,
                lastHookId: lastLifeEventHookRef.current?.id || lastLifeEventHookRef.current || '',
                gameTimeIso: clockSrc.toISOString()
              });
              if (hook) {
                lastLifeEventHookRef.current = hook;
                turnLifeEventRef.current = hook;
                return `life_event_hook=${hook.hook} (resolve with a concrete choice, cost, or reward in narrative and stats — not flavor only)`;
              }
              return '';
            })(),
            `npcs=${JSON.stringify(orderByCloseness(currentState.npcs || [], currentState.charData?.lifeProfile).slice(0, 8).map(n => ({
              name: n.name, loc: n.current_location, act: n.current_activity,
              role: n.role, rapport: n.rapport, home: n.home, workplace: n.workplace,
              drive: n.drive, personality: n.personality,
              attitude: n.personRecord?.attitude, demeanor: n.demeanor || n.personRecord?.demeanor
            })))}`,
            `LIVING: Each named person has their own job, home, and hour-by-hour life. Keep npc_updates consistent with that life and the year.`,
            gmCivicContext(worldFromState({ gameTime: clockSrc, worldSettings, charData: currentState.charData, location: currentState.location || location })),
            gmPersonContext(currentState.charData, currentState.npcs),
            gmProfileContext(currentState.charData),
            `ACTION: ${command}`,
            `Return JSON for this action only.`
          ].join('\n');
          chatMessages.push({ role: 'user', content: worldCtx });

          let rawText = null;
          let usedModel = null;
          let lastErr = null;
          const cascadeStarted = Date.now();

          const tryCascade = async (useJsonMode = true, models = PLAY_MODELS) => {
            for (let i = 0; i < models.length; i++) {
              const remaining = (cascadeStarted + GM_BUDGET_MS) - Date.now();
              if (remaining < 1500) break;
              const model = models[i];
              try {
                const timeoutMs = Math.min(GM_TIMEOUT_MS, remaining);
                const { response, data, raw, text, timedOut } = await groqRequest(model, apiKey, {
                  messages: chatMessages,
                  temperature: 0.85,
                  max_tokens: GM_MAX_TOKENS,
                  jsonMode: useJsonMode
                }, timeoutMs);
                if (timedOut) {
                  lastErr = new Error(`Groq timed out on ${model}`);
                  console.warn(`[GM] ${model} timed out after ${timeoutMs}ms`);
                  continue;
                }
                if (response.status === 429) {
                  lastErr = new Error('RATE_LIMIT');
                  console.warn(`[GM] ${model} 429 - backoff`);
                  const hinted = String(data?.error?.message || raw || '').match(/try again in ([0-9.]+)s/i);
                  const wait = Math.min(12000, Math.max(1500, Math.ceil(Number(hinted?.[1] || 4) * 1000) + 400));
                  await new Promise(r => setTimeout(r, wait));
                  try {
                    const retry = await groqRequest(model, apiKey, {
                      messages: chatMessages,
                      temperature: 0.85,
                      max_tokens: GM_MAX_TOKENS,
                      jsonMode: useJsonMode
                    }, Math.min(GM_TIMEOUT_MS, Math.max(2000, (cascadeStarted + GM_BUDGET_MS) - Date.now())));
                    const retryFinish = retry?.data?.choices?.[0]?.finish_reason || '';
                    if (retry?.response?.ok && retry.text && retryFinish !== 'length') return { text: retry.text, model };
                    if (retry?.response?.status === 429) lastErr = new Error('RATE_LIMIT');
                    else if (retryFinish === 'length') lastErr = new Error('Groq cut the scene short.');
                  } catch (_) { /* keep RATE_LIMIT */ }
                  continue;
                }
                if (response.status === 400 || response.status === 401 || response.status === 403) {
                  lastErr = new Error(groqErrorMessage(response.status, data, raw));
                  // Invalid key: stop the cascade; other models will not help.
                  if (/rejected this key|refused this key|invalid api key|Incorrect API key|Gemini \/ xAI/i.test(lastErr.message)) {
                    return null;
                  }
                  // Some models reject json_object — try next / non-JSON pass.
                  continue;
                }
                if (!response.ok) {
                  lastErr = new Error(groqErrorMessage(response.status, data, raw) || `API ${response.status} (${model})`);
                  console.warn(`[GM] ${model} ${response.status}`, String(raw || '').slice(0, 100));
                  continue;
                }
                const finish = data?.choices?.[0]?.finish_reason || '';
                if (!text) {
                  lastErr = new Error(`Empty/blocked from ${model}${finish ? ' (' + finish + ')' : ''}`);
                  console.warn(`[GM] ${model} empty/blocked`, finish);
                  continue;
                }
                if (finish === 'length') {
                  lastErr = new Error('Groq cut the scene short.');
                  console.warn(`[GM] ${model} truncated`);
                  continue;
                }
                return { text, model };
              } catch (fetchErr) {
                lastErr = fetchErr;
                continue;
              }
            }
            return null;
          };

          // Bearer header only. The key never goes in the URL.
          // One JSON pass, then one short non-JSON pass — never a multi-minute retry loop.
          let got = await tryCascade(true, PLAY_MODELS);
          if (!got) got = await tryCascade(false, PLAY_MODELS.slice(0, 2));
          if (got?.text) {
            try {
              const probe = got.text.match(/\{[\s\S]*\}/);
              JSON.parse((probe ? probe[0] : got.text).replace(/```json|```/g, '').trim());
            } catch (_) {
              const retryMessages = chatMessages.concat([{
                role: 'user',
                content: 'The previous answer was cut off or was not valid JSON. Reply again with one complete JSON object only. Keep narrative under 700 characters.'
              }]);
              const again = await groqRequest(PLAY_MODELS[0], apiKey, {
                messages: retryMessages,
                temperature: 0.4,
                max_tokens: GM_MAX_TOKENS,
                jsonMode: false
              }, GM_TIMEOUT_MS);
              if (again?.response?.ok && again.text && (again.data?.choices?.[0]?.finish_reason || '') !== 'length') {
                got = { text: again.text, model: PLAY_MODELS[0] };
              }
            }
          }

          if (!got || !got.text) {
            const rawReason = (lastErr && lastErr.message) ? lastErr.message : 'Groq did not answer';
            const is429 = rawReason === 'RATE_LIMIT' || /429|rate limit/i.test(rawReason);
            if (is429) {
              linkOkRef.current = false;
              setApiError('Groq is rate-limited. This life is paused. Wait a few seconds, then retry.');
              notePausedCall('The line is still open. Groq is rate-limited, and this life is paused.');
              clearTurnLifeEvent();
              return;
            }
            // Auth / hard failures still pause, but never dump raw API payloads into the narrative.
            linkOkRef.current = false;
            const friendly = /invalid|rejected|401|403|api key/i.test(rawReason)
              ? 'Groq rejected this key. Paste a valid gsk_ key on the title screen.'
              : 'Groq did not answer. Check the network and try again.';
            setApiError(friendly.slice(0, 140));
            notePausedCall('The line is still open. Groq did not answer, and this life is paused.');
            clearTurnLifeEvent();
            return;
          }

          rawText = got.text;
          usedModel = got.model;
          if (usedModel && usedModel !== PLAY_MODELS[0]) {
            console.log(`[GM] Served by ${usedModel}`);
          }

          let gmResponse;
          try {
            let jsonStr = rawText;
            // Try to extract the largest JSON object
            const jsonMatch = rawText.match(/\{[\s\S]*\}/);
            if (jsonMatch) jsonStr = jsonMatch[0];
            // Clean common model artifacts
            jsonStr = jsonStr.replace(/```json|```/g, '').trim();
            gmResponse = JSON.parse(jsonStr);
            if (!gmResponse || typeof gmResponse !== 'object') throw new Error('Not an object');
          } catch (parseErr) {
            console.error('Parse error raw:', rawText);
            linkOkRef.current = false;
            setApiError('Groq answered in a form Lxfe could not use.');
            pushLog('system', 'Groq answered, but not as game data. This life is paused. Retry.');
            notePausedCall('The line is still open. Groq did not answer as game data, and this life is paused.');
            clearTurnLifeEvent();
            return;
          }
          if (!gmResponse.narrative || typeof gmResponse.narrative !== 'string') {
            linkOkRef.current = false;
            setApiError('Groq returned no scene.');
            pushLog('system', 'Groq returned no scene. This life is paused.');
            notePausedCall('The line is still open. Groq returned no scene, and this life is paused.');
            clearTurnLifeEvent();
            return;
          }
          const outgoingPlace = /^\[PHONE\] Player calls /.test(String(command || ''));
          if (outgoingPlace) {
            const first = String(liveRef.current.charData?.firstName || charData?.firstName || '').trim();
            const full = `${liveRef.current.charData?.firstName || charData?.firstName || ''} ${liveRef.current.charData?.lastName || charData?.lastName || ''}`.trim();
            const playerVoice = (text) => {
              const t = String(text || '').toLowerCase();
              const f = first.toLowerCase();
              if (!f || !t) return false;
              return t.includes(`it's ${f}`) || t.includes(`this is ${f}`) || t.includes(`i'm ${f}`) || t.includes(`i am ${f}`)
                || (full && t.includes(full.toLowerCase()) && /\b(hey|hi|it's|this is|i'm|i am)\b/.test(t));
            };
            const otherSpeech = [
              ...(gmResponse.conversation?.lines || []).map(l => l?.text),
              ...(gmResponse.phone_updates?.new_calls || []).map(c => c?.summary || c?.text)
            ].some(text => String(text || '').trim() && !playerVoice(text));
            if (!otherSpeech) {
              const again = await groqRequest(PLAY_MODELS[0], apiKey, {
                messages: chatMessages.concat([{
                  role: 'user',
                  content: `The call is connected. Reply as one JSON object. The other person speaks in their own voice. Do not write any line as ${first || 'the player'}. Put their reply in conversation.lines and phone_updates.new_calls.`
                }]),
                temperature: 0.6,
                max_tokens: GM_MAX_TOKENS,
                jsonMode: false
              }, GM_TIMEOUT_MS);
              let repaired = null;
              if (again?.response?.ok && again.text && (again.data?.choices?.[0]?.finish_reason || '') !== 'length') {
                try {
                  const jsonMatch = again.text.match(/\{[\s\S]*\}/);
                  repaired = JSON.parse((jsonMatch ? jsonMatch[0] : again.text).replace(/```json|```/g, '').trim());
                } catch (_) { repaired = null; }
              }
              const repairedSpeech = repaired && [
                ...(repaired.conversation?.lines || []).map(l => l?.text),
                ...(repaired.phone_updates?.new_calls || []).map(c => c?.summary || c?.text)
              ].some(text => String(text || '').trim() && !playerVoice(text));
              if (repaired?.narrative && repairedSpeech) gmResponse = repaired;
              else {
                linkOkRef.current = false;
                setApiError('Groq did not answer the call. This life is paused.');
                notePausedCall('The line is still open. Groq did not give their reply, and this life is paused.');
                clearTurnLifeEvent();
                return;
              }
            }
          }
          const liveTalkForRepair = conversationRef.current || conversation;
          if (shouldRunConversationRepair(gmResponse, command, !!liveTalkForRepair?.active)) {
            const playerLabels = getPlayerNameLabels(liveRef.current.charData || charData);
            const participants = sanitizeConversationParticipants(
              liveTalkForRepair.participants || [],
              liveRef.current.charData?.firstName || charData?.firstName
            );
            const prevTalkLines = liveTalkForRepair.lines || [];
            const needsReply = conversationNeedsNpcReply(prevTalkLines, playerLabels);
            const hasNpc = gmConversationHasNpcReply(gmResponse, playerLabels, participants, prevTalkLines);
            if (needsReply && !hasNpc) {
              const again = await groqRequest(PLAY_MODELS[0], apiKey, {
                messages: chatMessages.concat([{
                  role: 'user',
                  content: conversationRepairPrompt(liveRef.current.charData || charData, participants)
                }]),
                temperature: 0.55,
                max_tokens: GM_MAX_TOKENS,
                jsonMode: false
              }, GM_TIMEOUT_MS);
              let repaired = null;
              if (again?.response?.ok && again.text && (again.data?.choices?.[0]?.finish_reason || '') !== 'length') {
                try {
                  const jsonMatch = again.text.match(/\{[\s\S]*\}/);
                  repaired = JSON.parse((jsonMatch ? jsonMatch[0] : again.text).replace(/```json|```/g, '').trim());
                } catch (_) { repaired = null; }
              }
              const repairedNpc = repaired && gmConversationHasNpcReply(repaired, playerLabels, participants, prevTalkLines);
              if (repaired?.narrative && repairedNpc) gmResponse = mergeGmRepairResponse(gmResponse, repaired);
              else if (repaired?.narrative) {
                const synth = synthesizeNpcReplyFromNarrative(repaired.narrative, participants, playerLabels);
                if (synth) {
                  gmResponse = mergeGmRepairResponse(gmResponse, {
                    ...repaired,
                    conversation: {
                      ...(repaired.conversation || gmResponse.conversation || {}),
                      active: true,
                      participants: participants.length ? participants : (gmResponse.conversation?.participants || []),
                      lines: [...(repaired.conversation?.lines || gmResponse.conversation?.lines || []), synth]
                    }
                  });
                } else gmResponse = mergeGmRepairResponse(gmResponse, repaired);
              }
            }
          }
          linkOkRef.current = true;
          if (entityAtStart && liveRef.current.entityId && liveRef.current.entityId !== entityAtStart) {
            clearTurnLifeEvent();
            return;
          }

          let lifeEventHookToApply = null;
          let lifeEventChoiceIndex = -1;
          let presentChoiceHook = null;
          if (stagedLifeEventRef.current) {
            const choiceIdx = matchLifeEventPromptChoice(command, stagedLifeEventRef.current);
            if (choiceIdx >= 0) {
              lifeEventHookToApply = stagedLifeEventRef.current;
              lifeEventChoiceIndex = choiceIdx;
              stagedLifeEventRef.current = null;
            }
          }
          const turnHook = turnLifeEventRef.current;
          turnLifeEventRef.current = null;
          const enqueueLifeEvent = (hook) => {
            if (!hook) return;
            if (!queuedLifeEventRef.current) queuedLifeEventRef.current = hook;
          };
          if (turnHook) {
            if (hookRequiresPlayerChoice(turnHook)) {
              if (!stagedLifeEventRef.current) {
                stagedLifeEventRef.current = turnHook;
                presentChoiceHook = turnHook;
              } else {
                enqueueLifeEvent(turnHook);
              }
            } else if (!lifeEventHookToApply) {
              lifeEventHookToApply = turnHook;
            } else {
              enqueueLifeEvent(turnHook);
            }
          }

          currentState = {
            ...currentState,
            charData: liveRef.current.charData ?? currentState.charData,
            stats: liveRef.current.stats ?? currentState.stats,
            healthData: liveRef.current.healthData ?? currentState.healthData,
            inventory: liveRef.current.inventory ?? currentState.inventory,
            npcs: liveRef.current.npcs ?? currentState.npcs,
            phoneData: liveRef.current.phoneData ?? currentState.phoneData,
            skills: liveRef.current.skills ?? currentState.skills,
            diary: liveRef.current.diary ?? currentState.diary,
            chatHistory: liveRef.current.chatHistory ?? currentState.chatHistory
          };

          gmResponse = anchorStartResponse(command, gmResponse, currentState.charData, currentState.npcs);

          // Apply updates
          pushLog('narrative', gmResponse.narrative);
          if (/^\[(PHONE|PHONE INTERFACE|RIDESHARE|CAMERA|PAYNET|SOCIALNET|ECHO|BROWSER|APP STORE|MAPS|VEHICLE|NOTES|DARKSCAN|NEURAL)/.test(command)) {
            setPhoneBeat({
              command,
              narrative: gmResponse.narrative || '',
              location: gmResponse.location || null,
              at: Date.now()
            });
          }

          const newTime = new Date(clockSrc.getTime() + (gmResponse.time_elapsed_minutes || 3) * 60000);
          setGameTime(newTime);
          const newLoc = gmResponse.location || location;
          if (gmResponse.location) setLocation(gmResponse.location);

          const nameUpdate = { ...(gmResponse.name_update || {}) };
          // The city may update how the player looks or feels. It does not rename them mid-life.
          delete nameUpdate.firstName;
          delete nameUpdate.lastName;
          delete nameUpdate.lifeProfile;
          if (currentState.charData?.lifeProfile) delete nameUpdate.age;
          let newCharData = { ...currentState.charData, ...nameUpdate };
          // Also accept live_bio at top level
          if (gmResponse.live_bio || gmResponse.liveBio) {
            newCharData.liveBio = gmResponse.live_bio || gmResponse.liveBio;
          }
          let newStats = { ...currentState.stats, ...(gmResponse.stats_update || {}) };
          const newHealth = { ...currentState.healthData, ...(gmResponse.health_update || {}) };

          let newInv = [...(currentState.inventory || [])];
          if (gmResponse.inventory_remove) {
            newInv = newInv.filter(i => !gmResponse.inventory_remove.includes(i.name));
          }
          if (gmResponse.inventory_add) {
            gmResponse.inventory_add.forEach(item => {
              if (!item?.name) return;
              if (!newInv.some(i => i.name === item.name)) {
                const tagged = tagItem({ ...item, image: item.image || itemImageDataUri(item) });
                const looksDevice = (tagged.tags || []).includes('device') || tagged.type === 'device';
                if (looksDevice) {
                  const ownerFromDesc = (String(item.desc || tagged.desc || '').match(/^(.+?)'s\s+/i) || [])[1];
                  const owner = String(item.deviceOwner || item.owner || ownerFromDesc || '').trim();
                  if (owner) {
                    tagged.deviceOwner = owner;
                    const oKey = owner.toLowerCase();
                    const shellHit = Object.values(entitiesRef.current || {}).find(e => {
                      const n = `${e?.charData?.firstName || ''} ${e?.charData?.lastName || ''}`.trim().toLowerCase();
                      return n === oKey;
                    });
                    const npcHit = (mergedNpcs || []).find(x => String(x?.name || '').trim().toLowerCase() === oKey);
                    if (shellHit?.phoneData) tagged.devicePhoneData = deepClone(shellHit.phoneData);
                    else if (npcHit) {
                      tagged.devicePhoneData = phoneForPerson({
                        ...ensureNpcBackstory(npcHit),
                        deviceName: tagged.name,
                        current_location: npcHit.current_location
                      }, newTime.getFullYear());
                    } else {
                      tagged.devicePhoneData = phoneForPerson({
                        name: owner,
                        deviceName: tagged.name
                      }, newTime.getFullYear());
                    }
                  }
                }
                newInv.push(tagged);
              }
            });
          }
          // Ensure every inventory item has tags + image
          newInv = newInv.map(i => {
            const t = tagItem(i);
            return t.image ? t : { ...t, image: itemImageDataUri(t) };
          });

          // World / ground items at locations
          let newWorld = [...(liveRef.current.worldItems || worldItems || [])];
          (gmResponse.world_items_add || []).forEach(it => {
            if (!it?.name) return;
            const tagged = tagItem({
              ...it,
              location: it.location || gmResponse.location || location,
              image: it.image || itemImageDataUri(it)
            });
            if (!newWorld.some(w => w.name === tagged.name && w.location === tagged.location)) {
              newWorld.push(tagged);
            }
          });
          if (gmResponse.world_items_remove) {
            const rm = new Set((gmResponse.world_items_remove || []).map(n => String(n).toLowerCase()));
            newWorld = newWorld.filter(w => !rm.has(String(w.name).toLowerCase()));
          }

          // Quests
          const prevQuestsList = liveRef.current.quests || quests || [];
          let newQuests = mergeQuestUpdates(
            prevQuestsList,
            gmResponse.quest_updates || [],
            newTime.toISOString()
          );
          newQuests = applyQuestDeadlines(newQuests, newTime.toISOString());
          let questSettlementNpcs = currentState.npcs;
          {
            const settled = applyQuestSettlements(prevQuestsList, newQuests, {
              stats: newStats,
              inventory: newInv,
              npcs: currentState.npcs
            });
            newQuests = settled.quests;
            newStats = settled.stats;
            newInv = settled.inventory;
            questSettlementNpcs = settled.npcs;
            (settled.log || []).forEach(line => pushLog('system', line));
            currentState = { ...currentState, npcs: questSettlementNpcs };
          }
          // If GM marks tracked on a quest, sync trackedQuestId
          let newTracked = trackedQuestId;
          const forceTrack = newQuests.find(q => q.tracked && q.status === 'active');
          if (forceTrack) newTracked = forceTrack.id;

          // Conversation state
          let newConversation = conversationRef.current || conversation;
          if (isConversationEndCommand(command)) {
            newConversation = null;
            conversationRef.current = null;
            liveRef.current = { ...liveRef.current, conversation: null };
          } else if (gmResponse.conversation) {
            const c = gmResponse.conversation;
            if (c.end || c.active === false) {
              newConversation = null;
            } else {
              const latest = conversationRef.current || conversation;
              const prevLines = (latest && latest.lines) ? [...latest.lines] : [];
              const incoming = Array.isArray(c.lines) ? c.lines : [];
              const playerLabel = liveRef.current.charData?.firstName || charData?.firstName || 'You';
              const playerLabels = getPlayerNameLabels(liveRef.current.charData || charData);
              const fallbackParticipants = sanitizeConversationParticipants(
                c.participants || latest?.participants || conversation?.participants || [],
                playerLabel
              );
              let merged = mergeConversationLines(prevLines, incoming, {
                playerLabels,
                participants: fallbackParticipants
              });
              if (shouldRunConversationRepair(gmResponse, command, true)
                && conversationNeedsNpcReply(merged, playerLabels)) {
                const again = await groqRequest(PLAY_MODELS[0], apiKey, {
                  messages: chatMessages.concat([{
                    role: 'user',
                    content: conversationRepairPrompt(liveRef.current.charData || charData, fallbackParticipants)
                  }]),
                  temperature: 0.5,
                  max_tokens: GM_MAX_TOKENS,
                  jsonMode: false
                }, GM_TIMEOUT_MS);
                let repaired = null;
                if (again?.response?.ok && again.text && (again.data?.choices?.[0]?.finish_reason || '') !== 'length') {
                  try {
                    const jsonMatch = again.text.match(/\{[\s\S]*\}/);
                    repaired = JSON.parse((jsonMatch ? jsonMatch[0] : again.text).replace(/```json|```/g, '').trim());
                  } catch (_) { repaired = null; }
                }
                if (repaired?.conversation?.lines?.length
                  && gmConversationHasNpcReply(repaired, playerLabels, fallbackParticipants, merged)) {
                  gmResponse = mergeGmRepairResponse(gmResponse, repaired);
                  merged = mergeConversationLines(merged, repaired.conversation.lines, {
                    playerLabels,
                    participants: fallbackParticipants
                  });
                }
              }
              if (conversationNeedsNpcReply(merged, playerLabels)) {
                const synth = synthesizeNpcReplyFromNarrative(gmResponse.narrative, fallbackParticipants, playerLabels);
                if (synth) {
                  merged = mergeConversationLines(merged, [synth], { playerLabels, participants: fallbackParticipants });
                }
              }
              const focusNpc = (liveRef.current.npcs || npcs || []).find(
                n => String(n?.name || '').toLowerCase() === String(fallbackParticipants[0] || '').toLowerCase()
              ) || {};
              let suggestions = filterPlayerSuggestions(conversationSuggestionsFromGm(gmResponse), {
                playerFirst: playerLabel,
                participants: fallbackParticipants
              });
              if (!suggestions.length) {
                suggestions = defaultPlayerSuggestions(fallbackParticipants, focusNpc);
              }
              newConversation = {
                active: true,
                participants: fallbackParticipants,
                lines: merged,
                suggestions,
                location: gmResponse.location || location
              };
            }
          } else if (isConversationReplyTurn(command) && (conversationRef.current || conversation)?.active) {
            const latest = conversationRef.current || conversation;
            const playerLabels = getPlayerNameLabels(liveRef.current.charData || charData);
            const participants = sanitizeConversationParticipants(latest.participants || [], liveRef.current.charData?.firstName);
            let merged = [...(latest.lines || [])];
            if (conversationNeedsNpcReply(merged, playerLabels)) {
              const synth = synthesizeNpcReplyFromNarrative(gmResponse.narrative, participants, playerLabels);
              if (synth) merged = mergeConversationLines(merged, [synth], { playerLabels, participants });
            }
            newConversation = { ...latest, lines: merged };
          }

          // Anti-dupe NPCs - preserve & enrich live tracking fields
          const npcMap = new Map();
          (currentState.npcs || []).forEach(n => n && n.name && npcMap.set(n.name.trim().toLowerCase(), n));
          const upsertNpc = (newNpc) => {
            if (!newNpc?.name) return;
            if (!isRealPersonName(String(newNpc.name))) return;
            const existingNames = Array.from(npcMap.keys());
            let finalName = newNpc.name.trim();
            if (finalName.toLowerCase() === 'jax') {
              if (jaxStandIn && npcMap.has(String(jaxStandIn).toLowerCase())) finalName = jaxStandIn;
              else {
                finalName = generateUniqueName(existingNames);
                jaxStandIn = finalName;
              }
            }
            const key = finalName.toLowerCase();
            const prev = npcMap.get(key) || {};
            let merged = {
              ...prev,
              ...newNpc,
              name: finalName,
              skills: newNpc.skills || prev.skills || [],
              network: newNpc.network || prev.network || [],
              lastSeen: newTime.toISOString(),
              current_location: newNpc.current_location || prev.current_location || gmResponse.location || location || CITY_DISTRICTS[0],
              current_activity: newNpc.current_activity || prev.current_activity || 'Present in scene',
              demeanor: newNpc.demeanor || prev.demeanor || 'Neutral',
              mood: newNpc.mood || prev.mood || 'Steady',
              health_status: newNpc.health_status || prev.health_status || 'Alive',
              role: newNpc.role || prev.role || 'Contact',
              appearance: newNpc.appearance || prev.appearance || newNpc.style || prev.style || 'Seen in the city',
              clothing: newNpc.clothing || newNpc.wearing || prev.clothing || prev.wearing || '',
              style: newNpc.style || prev.style || prev.clothing || '',
              rapport: newNpc.rapport ?? prev.rapport ?? 0,
              personality: newNpc.personality || prev.personality,
              likes: (Array.isArray(newNpc.likes) && newNpc.likes.length) ? newNpc.likes : (prev.likes || []),
              dislikes: (Array.isArray(newNpc.dislikes) && newNpc.dislikes.length) ? newNpc.dislikes : (prev.dislikes || []),
              backstory: newNpc.backstory || prev.backstory,
              dossier: newNpc.dossier || prev.dossier,
              origin: newNpc.origin || prev.origin,
              drive: newNpc.drive || prev.drive,
              secret: newNpc.secret || prev.secret,
              voice: newNpc.voice || prev.voice
            };
            if (!merged.avatarSeed) merged.avatarSeed = key.split('').reduce((a, c) => a + c.charCodeAt(0), 0);
            merged = ensureNpcBackstory(merged);
            npcMap.set(key, merged);
          };
          (gmResponse.npc_updates || []).forEach(upsertNpc);
          // Recover NPCs the GM named in narrative / texts but forgot in npc_updates
          const playerName = `${currentState.charData?.firstName || ''} ${currentState.charData?.lastName || ''}`.trim();
          const narrativeNames = extractNamesFromText(gmResponse.narrative || '', [playerName]).filter(isRealPersonName);
          narrativeNames.forEach(name => {
            const key = name.toLowerCase();
            if (!npcMap.has(key)) {
              upsertNpc({
                name,
                rapport: 0,
                demeanor: 'Unknown',
                mood: 'Neutral',
                health_status: 'Alive',
                current_location: gmResponse.location || location || 'Nearby',
                current_activity: 'Encountered in scene',
                role: 'Person of interest',
                appearance: 'Seen briefly'
              });
            }
          });
          // Contacts from new texts
          (gmResponse.phone_updates?.new_texts || []).forEach(msg => {
            if (msg.contact) upsertNpc({
              name: msg.contact.trim(),
              rapport: (npcMap.get(msg.contact.trim().toLowerCase())?.rapport) || 5,
              current_activity: 'Messaging',
              health_status: 'Alive'
            });
          });
          (gmResponse.phone_updates?.new_calls || []).forEach(call => {
            const caller = String(call?.caller || '').trim();
            if (!caller) return;
            upsertNpc({
              name: caller,
              rapport: (npcMap.get(caller.toLowerCase())?.rapport) || 5,
              current_activity: 'Calling',
              health_status: 'Alive'
            });
          });
          const yearNow = newTime instanceof Date ? newTime.getFullYear() : 2026;
          const mergedNpcs = Array.from(npcMap.values())
            .filter(n => n && isRealPersonName(n.name))
            .map(n => {
              const scheduled = applyNpcSchedule(n, newTime, yearNow, 0, gmResponse.location || location || '');
              return {
                ...scheduled,
                ...n,
                home: n.home || scheduled.home,
                workplace: n.workplace || scheduled.workplace,
                clothing: n.clothing || n.wearing || scheduled.clothing,
                current_location: n.current_location || scheduled.current_location,
                current_activity: n.current_activity || scheduled.current_activity,
                streetAnchor: scheduled.streetAnchor || n.streetAnchor,
                rapport: n.rapport ?? 0
              };
            });
          cityCastRef.current = mergedNpcs;

          // Phone updates — local texts and calls already sit on the device; only add what the city actually returned.
          const mergedPhone = JSON.parse(JSON.stringify(currentState.phoneData || INITIAL_PHONE));
          if (!mergedPhone.messages) mergedPhone.messages = {};
          if (!mergedPhone.callLogs) mergedPhone.callLogs = [];
          const contactSet = new Set((mergedPhone.contacts || []).filter(c => typeof c === 'string' && c));
          const stamp = newTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
          const rememberText = (contact, sender, text) => {
            const name = String(contact || '').trim();
            const body = String(text || '').trim();
            if (!name || !body) return false;
            contactSet.add(name);
            if (!mergedPhone.messages[name]) mergedPhone.messages[name] = [];
            const who = sender === 'me' ? 'me' : 'them';
            const thread = mergedPhone.messages[name];
            if (thread.some(m => m.sender === who && m.text === body)) return false;
            thread.push({ sender: who, text: body, time: stamp });
            return true;
          };
          if (gmResponse.phone_updates) {
            (gmResponse.phone_updates.new_texts || []).forEach(msg => {
              const added = rememberText(msg.contact, msg.sender, msg.text);
              if (added && msg.sender !== 'me') {
                pushLog('system', `Text from ${String(msg.contact).trim()}: ${String(msg.text).trim()}`);
              }
            });
            mergedPhone.contacts = Array.from(contactSet);
            const activeCall = String(command).match(/^\[PHONE\] Player (?:calls|answers) ([^.]+)/);
            const activeName = activeCall ? activeCall[1].trim().toLowerCase() : '';
            (gmResponse.phone_updates.new_calls || []).forEach(call => {
              const caller = String(call?.caller || '').trim();
              const summary = String(call?.summary || call?.text || '').trim();
              if (!caller) return;
              contactSet.add(caller);
              const continuing = activeName && (caller.toLowerCase() === activeName || activeName.startsWith(caller.toLowerCase()));
              const dup = mergedPhone.callLogs.some(c => c.caller === caller && c.summary === summary);
              if (!dup) {
                mergedPhone.callLogs.unshift({
                  type: continuing && String(command).includes('Player calls') ? 'Outgoing' : 'Incoming',
                  caller,
                  target: caller,
                  summary,
                  topic: continuing ? 'Connected' : (summary || 'Incoming call'),
                  time: stamp
                });
                if (continuing) {
                  pushLog('system', `Call with ${caller}: ${summary || 'Connected.'}`);
                } else {
                  mergedPhone.incomingCall = { caller, summary, time: stamp };
                  pushLog('system', `Call from ${caller}: ${summary || 'They are on the line.'}`);
                }
              }
            });
            mergedPhone.contacts = Array.from(contactSet);
            (gmResponse.phone_updates.new_voicemails || []).forEach(vm => {
              mergedPhone.voicemails = mergedPhone.voicemails || [];
              mergedPhone.voicemails.push({ ...vm, time: newTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) });
            });
            if (gmResponse.phone_updates.new_echo_posts) {
              mergedPhone.echoFeed = [...gmResponse.phone_updates.new_echo_posts, ...(mergedPhone.echoFeed || [])].slice(0, 25);
            }
            if (gmResponse.phone_updates.new_social_posts) {
              const formatted = gmResponse.phone_updates.new_social_posts.map((p, idx) => ({
                id: Date.now() + idx,
                author: p.author,
                handle: p.handle || `@${(p.author || 'user').toLowerCase()}`,
                content: p.content,
                likes: Math.floor(Math.random() * 40),
                comments: Math.floor(Math.random() * 8),
                time: "Just now"
              }));
              mergedPhone.socialPosts = [...formatted, ...(mergedPhone.socialPosts || [])];
            }
            if (gmResponse.phone_updates.new_apps) {
              mergedPhone.apps = Array.from(new Set([...(mergedPhone.apps || []), ...gmResponse.phone_updates.new_apps]));
            }
          }
          const outgoingCall = String(command).match(/^\[PHONE\] Player calls ([^(]+)/);
          const onCallSay = String(command).match(/^\[PHONE\] Player says on the call with ([^:]+):/);
          const activeCallName = (mergedPhone.activeCall?.with
            || (outgoingCall && outgoingCall[1].trim())
            || (onCallSay && onCallSay[1].trim())
            || '').replace(/\s*\(.*$/, '').trim();
          if (outgoingCall || onCallSay || mergedPhone.activeCall) {
            if (!mergedPhone.activeCall && activeCallName) {
              mergedPhone.activeCall = { with: activeCallName, lines: [], startedAt: Date.now() };
            }
            if (mergedPhone.activeCall) {
              if (!mergedPhone.activeCall.lines) mergedPhone.activeCall.lines = [];
              const playerFirst = String(liveRef.current.charData?.firstName || 'You');
              const playerFull = `${liveRef.current.charData?.firstName || ''} ${liveRef.current.charData?.lastName || ''}`.trim();
              const saidOnCall = String(command).match(/^\[PHONE\] Player says on the call with [^:]+:\s*"([\s\S]*?)"/);
              const foldCall = (text) => String(text || '').replace(/^["'\s]+|["'\s]+$/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
              const isPlayerSpeaker = (speaker) => {
                const who = String(speaker || '').trim();
                return /^(you|me|player)$/i.test(who) || who === playerFirst || (playerFull && who === playerFull);
              };
              const playerVoice = (text) => {
                const t = String(text || '').toLowerCase();
                const f = playerFirst.toLowerCase();
                if (!f || !t) return false;
                return t.includes(`it's ${f}`) || t.includes(`this is ${f}`) || t.includes(`i'm ${f}`) || t.includes(`i am ${f}`)
                  || (playerFull && t.includes(playerFull.toLowerCase()) && /\b(hey|hi|it's|this is|i'm|i am)\b/.test(t));
              };
              const pushCallLine = (speaker, text) => {
                const body = String(text || '').replace(/^["'\s]+|["'\s]+$/g, '').trim();
                if (!body) return;
                if (outgoingCall && playerVoice(body)) return;
                const folded = foldCall(body);
                if (mergedPhone.activeCall.lines.some(l => foldCall(l.text) === folded)) return;
                mergedPhone.activeCall.lines.push({ speaker, text: body });
              };
              // Pull spoken turns from GM conversation payload into the in-phone call box
              (gmResponse.conversation?.lines || []).forEach(line => {
                if (!line?.text) return;
                if (isPlayerSpeaker(line.speaker) && !(saidOnCall && foldCall(line.text) === foldCall(saidOnCall[1]))) return;
                pushCallLine(line.speaker || mergedPhone.activeCall.with, line.text);
              });
              (gmResponse.phone_updates?.new_calls || []).forEach(call => {
                const summary = String(call?.summary || call?.text || '').trim();
                if (summary) pushCallLine(call.caller || mergedPhone.activeCall.with, summary);
              });
              // Fallback: one narrative beat as the other person speaking if nothing landed
              if (outgoingCall && mergedPhone.activeCall.lines.filter(l => l.speaker !== 'system' && l.speaker !== (liveRef.current.charData?.firstName || 'You')).length === 0) {
                const spoken = String(gmResponse.narrative || '').replace(/\s+/g, ' ').trim().slice(0, 220);
                if (spoken && !playerVoice(spoken)) pushCallLine(mergedPhone.activeCall.with, spoken);
              }
              const answered = mergedPhone.activeCall.lines.some(l => l && l.speaker !== 'system' && String(l.text || '').trim());
              if (answered) {
                mergedPhone.activeCall.lines = mergedPhone.activeCall.lines.filter(l => !(l.speaker === 'system' && /^Calling\b/i.test(String(l.text || ''))));
              }
              mergedPhone.activeCall.lines = mergedPhone.activeCall.lines.slice(-60);
            }
            if (outgoingCall) {
              const target = activeCallName || outgoingCall[1].trim();
              const idx = (mergedPhone.callLogs || []).findIndex(c => c.type === 'Outgoing' && (c.target === target || c.caller === target));
              const spoken = String(gmResponse.narrative || '').slice(0, 280);
              if (idx >= 0) {
                mergedPhone.callLogs[idx] = {
                  ...mergedPhone.callLogs[idx],
                  summary: spoken,
                  topic: 'Connected',
                  duration_minutes: Number(gmResponse.time_elapsed_minutes) || 1
                };
              }
              pushLog('system', `Call with ${target}: ${spoken.slice(0, 220)}`);
            }
          }

          // Phone calls stay on the device UI — do not steal the modal into ConversationView
          const phoneCmd = /^\[PHONE\]/.test(String(command || ''));
          const phoneCallLive = !!(mergedPhone.activeCall?.with);
          if (phoneCmd && phoneCallLive) {
            // Keep any in-person conversation state untouched; never switch modals mid-call
            newConversation = conversationRef.current?.active ? conversationRef.current : null;
          }

          const mergedSkills = [...(currentState.skills || [])].map(enrichSkill);
          (gmResponse.skills_update || []).forEach(skill => {
            if (!skill?.name) return;
            const enriched = enrichSkill(skill);
            const idx = mergedSkills.findIndex(s => s.name.toLowerCase() === enriched.name.toLowerCase());
            if (idx >= 0) mergedSkills[idx] = enrichSkill({ ...mergedSkills[idx], ...enriched });
            else mergedSkills.push(enriched);
          });

          const mergedDiary = [...(currentState.diary || [])];
          if (gmResponse.diary_add) {
            mergedDiary.unshift({ time: newTime.toLocaleString(), text: gmResponse.diary_add });
          }

          // Build full-text action suggestions (never show truncated "Call the...")
          let mergedPrompts = contextPrompts;
          {
            const isTruncated = (s) => {
              const t = String(s || '').trim();
              if (t.length < 12) return true;
              if (/\.{3}$|…$/.test(t)) return true;
              // incomplete fragments like "Call the" / "Find out who"
              if (/^(call|find|ask|go|check|talk|look|wait|open|use|search|text|meet)\b/i.test(t) && t.split(/\s+/).length <= 4 && !/[.!?]$/.test(t) && t.length < 28) return true;
              return false;
            };
            const fromGm = filterActionPrompts(
              (gmResponse.contextual_prompts || [])
                .map(p => String(p || '').trim().replace(/\s+/g, ' '))
                .filter(p => p && !isTruncated(p)),
              { inConversation: !!(conversationRef.current?.active || conversation?.active) }
            );
            const lifeDefaults = lifeSuggestions(newCharData, newLoc);
            const defaults = lifeDefaults || [
              `Look around carefully at ${newLoc || location || 'your surroundings'} and note people, exits, and cameras`,
              `Check your phone for new messages, calls, and notifications`,
              `Wait quietly and observe what happens next without drawing attention`,
              `Search the immediate area for useful items or information`
            ];
            // Pull concrete actions from known NPCs
            (lifeDefaults ? [] : (mergedNpcs || []).slice(0, 2)).forEach(n => {
              if (!n?.name || n.deceased) return;
              defaults.push(`Call ${n.name} and ask what they know about the current situation`);
              defaults.push(`Send a careful text to ${n.name}`);
            });
            const merged = [];
            const seen = new Set();
            [...fromGm, ...defaults].forEach(p => {
              const key = p.toLowerCase();
              if (seen.has(key)) return;
              seen.add(key);
              merged.push(p);
            });
            mergedPrompts = merged.slice(0, 4);
            setContextPrompts(mergedPrompts);
          }

          // Factions
          let newFactions = { ...(liveRef.current.factions || factions) };
          if (gmResponse.faction_update) {
            newFactions = {
              lcpd: Math.max(0, Math.min(100, gmResponse.faction_update.lcpd ?? factions.lcpd ?? 0)),
              gangs: Math.max(0, Math.min(100, gmResponse.faction_update.gangs ?? factions.gangs ?? 0)),
              corporate: Math.max(0, Math.min(100, gmResponse.faction_update.corporate ?? factions.corporate ?? 0))
            };
          }

          let newRelationshipMemories = migrateRelationshipMemories(
            liveRef.current.relationshipMemories || relationshipMemories
          );
          let newConsequences = [...(liveRef.current.consequences || consequences || [])];
          const applyOneLifeEvent = (hook, { presentationOnly = false, choiceIndex = null } = {}) => {
            if (!hook) return;
            if (presentationOnly) {
              const pres = presentLifeEventHook(hook);
              if (pres.livingText) {
                const clock = newTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
                setLivingEvents(ev => [{ time: clock, text: pres.livingText }, ...(ev || [])].slice(0, 16));
                pushLog('system', `Life event — ${pres.livingText}`);
              }
              if (pres.prompts?.length && !(newConversation?.active)) {
                mergedPrompts = [...pres.prompts, ...(mergedPrompts || [])].slice(0, 5);
              }
              return;
            }
            const lifeFx = applyLifeEventHook(
              hook,
              { consequences: newConsequences },
              newTime.toISOString(),
              newTime.getTime(),
              choiceIndex
            );
            newConsequences = lifeFx.consequences;
            if (lifeFx.statsDelta.money) {
              newStats = { ...newStats, money: Math.max(0, Number(newStats.money || 0) + lifeFx.statsDelta.money) };
            }
            if (lifeFx.statsDelta.heat) {
              newStats = { ...newStats, heat: Math.min(100, (newStats.heat || 0) + (lifeFx.statsDelta.heat || 0)) };
            }
            if (lifeFx.statsDelta.hunger) {
              newStats = { ...newStats, hunger: Math.min(100, (newStats.hunger || 0) + (lifeFx.statsDelta.hunger || 0)) };
            }
            if (lifeFx.livingText) {
              const clock = newTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
              setLivingEvents(ev => [{ time: clock, text: lifeFx.livingText }, ...(ev || [])].slice(0, 16));
              pushLog('system', `Life event — ${lifeFx.livingText}`);
            }
            const memWho = resolveLifeEventMemoryNpc(hook, {
              conversationParticipant: (newConversation?.participants || [])[0],
              npcUpdates: gmResponse.npc_updates,
              npcName: hook.effects?.memory?.npcName
            });
            if (lifeFx.memory && memWho) {
              newRelationshipMemories = recordRelationshipMemory(newRelationshipMemories, {
                npcName: memWho,
                kind: lifeFx.memory.kind || 'note',
                note: lifeFx.memory.note || hook.hook,
                at: newTime.toISOString()
              });
            }
            if (lifeFx.prompts?.length && !(newConversation?.active)) {
              mergedPrompts = [...lifeFx.prompts, ...(mergedPrompts || [])].slice(0, 5);
            }
          };
          if (lifeEventHookToApply) {
            applyOneLifeEvent(lifeEventHookToApply, {
              choiceIndex: lifeEventChoiceIndex >= 0 ? lifeEventChoiceIndex : null
            });
          } else if (presentChoiceHook) {
            applyOneLifeEvent(presentChoiceHook, { presentationOnly: true });
          }
          if (!stagedLifeEventRef.current && queuedLifeEventRef.current) {
            const queued = queuedLifeEventRef.current;
            queuedLifeEventRef.current = null;
            if (hookRequiresPlayerChoice(queued)) {
              stagedLifeEventRef.current = queued;
              applyOneLifeEvent(queued, { presentationOnly: true });
            } else {
              applyOneLifeEvent(queued);
            }
          }
          setContextPrompts(mergedPrompts);

          newRelationshipMemories = ingestNpcRapportMemories(
            newRelationshipMemories,
            questSettlementNpcs || currentState.npcs,
            mergedNpcs,
            newTime.toISOString()
          );
          const convSay = String(command).match(/^\[CONVERSATION\] Player says[^:]*: "([^"]+)"/);
          if (convSay) {
            const favorKind = detectFavorFromPlayerLine(convSay[1]);
            const who = (newConversation?.participants || conversationRef.current?.participants || [])[0];
            if (favorKind && who) {
              newRelationshipMemories = recordRelationshipMemory(newRelationshipMemories, {
                npcName: who,
                kind: favorKind === 'help' ? 'favor' : 'refusal',
                note: convSay[1].slice(0, 120),
                at: newTime.toISOString()
              });
            }
          }

          (gmResponse.consequences_add || []).forEach(c => {
            if (!c?.description) return;
            const delay = Math.max(5, Number(c.delay_minutes) || 60);
            newConsequences.push({
              id: Date.now() + Math.random(),
              description: c.description,
              type: c.type || 'other',
              amount: c.amount,
              faction: c.faction,
              delay_minutes: delay,
              triggerAt: new Date(newTime.getTime() + delay * 60000).toISOString(),
              resolved: false
            });
          });

          // Relationship memory from texts
          (gmResponse.phone_updates?.new_texts || []).forEach(msg => {
            if (!msg.contact) return;
            const key = msg.contact.trim().toLowerCase();
            const n = mergedNpcs.find(x => x.name.trim().toLowerCase() === key);
            if (n) n.last_talk = `${msg.sender === 'me' ? 'You' : msg.contact}: ${msg.text}`.slice(0, 120);
          });
          (gmResponse.npc_updates || []).forEach(nu => {
            if (!nu?.name) return;
            const key = nu.name.trim().toLowerCase();
            const n = mergedNpcs.find(x => x.name.trim().toLowerCase() === key);
            if (!n) return;
            if (nu.last_talk) n.last_talk = nu.last_talk;
            if (nu.owes_you !== undefined) n.owes_you = nu.owes_you;
            if (nu.you_owe !== undefined) n.you_owe = nu.you_owe;
          });

          newCharData = syncProfile(newCharData, { skills: mergedSkills, healthData: newHealth, stats: newStats, update: gmResponse.life_update, year: newTime.getFullYear() });
          if (gmResponse.life_update?.addictions && newCharData.lifeProfile) newHealth.addictions = addictionLabels(newCharData.lifeProfile);
          setCharData(newCharData);
          setStats(newStats);
          setHealthData(newHealth);
          setInventory(newInv);
          setNpcs(mergedNpcs);
          setPhoneData(mergedPhone);
          setSkills(mergedSkills);
          setDiary(mergedDiary);
          setFactions(newFactions);
          setConsequences(newConsequences);
          setWorldItems(newWorld);
          setQuests(newQuests);
          setTrackedQuestId(newTracked);
          syncRelationshipMemories(newRelationshipMemories);
          setConversation(newConversation);
          if (newConversation?.active && !mergedPhone.activeCall?.with) {
            setActiveModal({ type: 'conversation' });
          } else if (keepModalOpen && conversation?.active && !newConversation && !mergedPhone.activeCall?.with) {
            // conversation ended by GM
            setActiveModal(null);
          } else if (mergedPhone.activeCall?.with && keepModalOpen) {
            setActiveModal({ type: 'device', tab: 'phone' });
          }

          const newHistory = [
            ...(currentState.chatHistory || []),
            { role: 'user', text: String(command || '').slice(0, 400) },
            { role: 'model', text: compactGmHistoryText(gmResponse) }
          ].slice(-12);
          setChatHistory(newHistory);

          const payloadSave = {
            charData: newCharData, stats: newStats, healthData: newHealth, inventory: newInv,
            equippedDevice: liveRef.current.equippedDevice ?? equippedDevice,
            inVehicle: liveRef.current.inVehicle ?? inVehicle,
            npcs: mergedNpcs, phoneData: mergedPhone, skills: mergedSkills,
            diary: mergedDiary, chatHistory: newHistory, logs: liveRef.current.logs || logs,
            location: newLoc, gameTime: newTime.toISOString(),
            contextPrompts: mergedPrompts,
            factions: newFactions, consequences: newConsequences, ambientFeed, caseFiles,
            quests: newQuests, trackedQuestId: newTracked, worldItems: newWorld, conversation: newConversation,
            relationshipMemories: newRelationshipMemories,
            stagedLifeEvent: normalizeStagedLifeEvent(stagedLifeEventRef.current)
          };

          // Keep this character's isolated DB in the entities map (never invent a new id mid-game).
          // Write onto the identity that is live now, not a closure from before a switch.
          let eid = liveRef.current.entityId || activeEntityId;
          if (!eid) {
            const want = `${(newCharData?.firstName || '')} ${(newCharData?.lastName || '')}`.trim().toLowerCase();
            const found = Object.entries(entitiesRef.current || entities).find(([, e]) => {
              const n = `${e?.charData?.firstName || ''} ${e?.charData?.lastName || ''}`.trim().toLowerCase();
              return want && n === want;
            });
            eid = found ? found[0] : `ent_${Date.now()}`;
            liveRef.current = { ...liveRef.current, entityId: eid };
            setActiveEntityId(eid);
          }
          const nextEntities = {
            ...(entitiesRef.current || entities),
            [eid]: snapshotEntity(payloadSave)
          };
          // Auto-register only real people with enough data as playable shells
          mergedNpcs.forEach(n => {
            if (!n?.name || n.deceased) return;
            if (!isRealPersonName(n.name)) return;
            // Require some identity data so we don't shell empty junk
            if (!n.appearance && !n.style && !n.role && !n.backstory) return;
            const nKey = n.name.trim().toLowerCase();
            const existingId = Object.keys(nextEntities).find(id => {
              const cd = nextEntities[id]?.charData;
              const full = `${cd?.firstName || ''} ${cd?.lastName || ''}`.trim().toLowerCase();
              return full === nKey || (cd?.firstName || '').toLowerCase() === nKey;
            });
            if (existingId) {
              const shell = nextEntities[existingId];
              const person = ensureNpcBackstory(n);
              shell.charData = {
                ...(shell.charData || {}),
                appearance: person.appearance || shell.charData?.appearance,
                clothing: n.clothing || n.wearing || shell.charData?.clothing,
                backstory: person.backstory || shell.charData?.backstory,
                personality: person.personality || shell.charData?.personality,
                likes: person.likes || shell.charData?.likes,
                dislikes: person.dislikes || shell.charData?.dislikes,
                mood: n.mood || shell.charData?.mood,
                current_activity: n.current_activity || shell.charData?.current_activity,
                demeanor: n.demeanor || shell.charData?.demeanor,
                liveBio: n.liveBio || shell.charData?.liveBio
              };
              if (n.current_location) shell.location = n.current_location;
              if (phoneLooksGeneric(shell.phoneData)) {
                const handset = makeOwnedHandset(n.name, newTime.getFullYear(), seedFromName(n.name));
                shell.phoneData = phoneForPerson({ ...person, deviceName: handset.name }, newTime.getFullYear());
                handset.devicePhoneData = deepClone(shell.phoneData);
                shell.equippedDevice = shell.equippedDevice || handset;
                shell.inventory = shell.inventory || [];
                if (!shell.inventory.some(i => (i.tags || []).includes('device') || i.type === 'device')) shell.inventory.push(handset);
              }
              return;
            }
            const parts = n.name.trim().split(/\s+/);
            const npcEid = `npc_${nKey.replace(/[^a-z0-9]+/g, '_').slice(0, 24)}`;
            if (nextEntities[npcEid]) return;
            const person = ensureNpcBackstory(n);
            const handset = makeOwnedHandset(n.name, newTime.getFullYear(), seedFromName(n.name));
            const npcPhone = phoneForPerson({ ...person, deviceName: handset.name }, newTime.getFullYear());
            handset.devicePhoneData = deepClone(npcPhone);
            nextEntities[npcEid] = snapshotEntity({
              charData: {
                firstName: parts[0] || n.name,
                lastName: parts.slice(1).join(' ') || '',
                backgroundId: person.role || 'npc',
                backgroundDetails: person.backstory || '',
                appearance: person.appearance || n.style || '',
                clothing: n.clothing || n.wearing || '',
                backstory: person.backstory || '',
                personality: person.personality,
                likes: person.likes,
                dislikes: person.dislikes,
                mood: n.mood || 'Steady',
                current_activity: n.current_activity || 'Present in scene',
                liveBio: n.liveBio || person.dossier || '',
                isNpc: true,
                sourceNpc: n.name,
                age: person.age || n.age,
                personRecord: person.personRecord,
                demeanor: n.demeanor || person.demeanor,
                idLabel: person.personRecord?.idLabel,
                ssn: person.personRecord?.idNumber || ''
              },
              stats: { ...INITIAL_STATS, money: 40 + (seedFromName(n.name) % 80) },
              healthData: {
                physical: n.health_status && n.health_status !== 'Alive' ? [n.health_status] : [],
                mental: 100,
                mental_status: n.mood || n.demeanor || 'Unknown',
                addictions: [],
                conditions: []
              },
              inventory: [handset],
              equippedDevice: handset,
              inVehicle: null,
              npcs: (n.network || []).map(nm => ({ name: nm, rapport: 0, demeanor: 'Unknown' })),
              phoneData: npcPhone,
              skills: n.skills || [],
              diary: [],
              chatHistory: [],
              logs: [{ type: 'system', text: `${n.name}'s life is now part of this world.`, id: Date.now() + Math.random() }],
              location: n.current_location || 'Unknown',
              gameTime: newTime.toISOString(),
              contextPrompts: eraContextPrompts(newTime.getFullYear())
            });
          });
          entitiesRef.current = nextEntities;
          setEntities(nextEntities);
          liveRef.current = {
            ...liveRef.current,
            charData: newCharData,
            stats: newStats,
            healthData: newHealth,
            inventory: newInv,
            npcs: mergedNpcs,
            phoneData: mergedPhone,
            skills: mergedSkills,
            diary: mergedDiary,
            chatHistory: newHistory,
            factions: newFactions,
            consequences: newConsequences,
            worldItems: newWorld,
            quests: newQuests,
            conversation: newConversation,
            relationshipMemories: newRelationshipMemories,
            location: newLoc,
            gameTime: newTime
          };
          saveGame({ ...payloadSave, activeEntityId: eid, entities: nextEntities });

          processingRef.current = false;
          setIsProcessing(false);

          // Living world pulse after time advances
          const elapsed = gmResponse.time_elapsed_minutes || 3;
          try { worldPulse(elapsed, newTime, { silent: keepModalOpen }); }
          catch (pulseErr) { console.warn('pulse', pulseErr); }

          // Scene visual — Pollinations flux (or atmospheric fallback)
          const imgPrompt = gmResponse.image_prompt
            || `Cinematic street-level view of ${newLoc} in ${newTime.getFullYear()}, people going about their day, detailed environment`;
          // Always refresh scene visual (even during conversation) so the world never goes blank
          try { generateSceneImage(imgPrompt, newLoc); }
          catch (imgErr) { console.warn('scene', imgErr); }

        } catch (error) {
          console.error(error);
          const short = String(error.message || 'Link failed')
            .replace(/\{[\s\S]*/g, '')
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, 80);
          linkOkRef.current = false;
          setApiError(short || 'Groq did not answer');
          notePausedCall('The line is still open. Groq did not answer, and this life is paused.');
          clearTurnLifeEvent();
        } finally {
          processingRef.current = false;
          setIsProcessing(false);
          const pending = pendingCommandRef.current;
          pendingCommandRef.current = null;
          if (pending) setTimeout(() => processCommandRef.current?.(...pending), 0);
        }
      };
      processCommandRef.current = processCommand;

      const generateSceneImage = async (prompt, loc) => {
        const place = loc || location || 'City street';
        const baseDesc = String(prompt || place || 'city street').slice(0, 220);
        const fallback = sceneFallbackDataUri(place, prompt || place);
        setCurrentImage(prev => prev || fallback);
        const now = Date.now();
        if (now - lastSceneRequestAt < 40000) {
          setIsGeneratingImage(false);
          return;
        }
        lastSceneRequestAt = now;
        setIsGeneratingImage(true);
        const seed = Math.abs(String(place + '|' + baseDesc).split('').reduce((a, c) => a + c.charCodeAt(0), 0)) % 99999;
        const scenePrompt = `photorealistic cinematic photo, ${baseDesc}, ${place}, detailed environment, no text, no watermark`;
        const remote = `https://image.pollinations.ai/prompt/${encodeURIComponent(scenePrompt)}?width=960&height=540&nologo=true&seed=${seed}&model=flux`;
        try {
          const res = await fetch(remote);
          if (!res.ok) {
            setCurrentImage(fallback);
            setIsGeneratingImage(false);
            return;
          }
          const blob = await res.blob();
          if (!String(blob.type || '').startsWith('image/')) {
            setCurrentImage(fallback);
            setIsGeneratingImage(false);
            return;
          }
          const obj = URL.createObjectURL(blob);
          setCurrentImage(obj);
        } catch (_) {
          setCurrentImage(fallback);
        }
        setIsGeneratingImage(false);
        // Scene images come from Pollinations flux only.
      };

      // Lightweight Groq call for in-phone browser page content
      const browseWebsite = async (url, context = {}) => {
        const clean = (url || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/$/, '');
        if (KNOWN_SITES[clean]) {
          const s = KNOWN_SITES[clean];
          return { url: clean, title: s.title, body: s.body, links: s.links || [], source: 'local' };
        }
        try {
          const stored = (typeof localStorage !== 'undefined' && localStorage.getItem(GROQ_KEY_STORAGE)) || '';
          if (stored.trim()) setApiKey(stored.trim());
        } catch (_) {}
        if (!String(apiKey || '').trim()) {
          return {
            url: clean,
            title: clean || 'Offline',
            body: `No Groq key. Could not load ${clean}.`,
            links: [],
            source: 'error'
          };
        }
        const prompt = `You are rendering a realistic mobile webpage for Lxfe: A Real Life Simulator, set in a near-future city.
URL requested: ${clean || url}
Player location: ${context.location || location || 'unknown'}
Player name: ${(context.charData || charData)?.firstName || 'Unknown'}
Write ONLY in this format:
TITLE: <short title>
BODY:
<3-6 short paragraphs or bullet lines of realistic site content>
LINKS:
- Label | path.or.domain/page
- Label | another/path
(Give 2-5 internal links relevant to this site. Paths should look like real subpages of the domain.)`;
        for (const model of PLAY_MODELS) {
          try {
            const { response, text, timedOut } = await groqRequest(model, apiKey, {
              messages: [{ role: 'user', content: prompt }],
              temperature: 0.7,
              max_tokens: 800
            }, 10000);
            if (timedOut || !response.ok || !text) continue;
            let title = clean;
            let body = text;
            let links = [];
            const tm = text.match(/TITLE:\s*(.+)/i);
            const bm = text.match(/BODY:\s*([\s\S]*?)(?=LINKS:|$)/i);
            const lm = text.match(/LINKS:\s*([\s\S]*)/i);
            if (tm) title = tm[1].trim();
            if (bm) body = bm[1].trim();
            if (lm) {
              links = lm[1].split('\n').map(line => {
                const m = line.match(/[-*]?\s*(.+?)\s*\|\s*(\S+)/);
                if (m) return { label: m[1].trim(), url: m[2].trim().replace(/^https?:\/\//, '') };
                return null;
              }).filter(Boolean).slice(0, 6);
            }
            return { url: clean, title, body, links, source: 'ai' };
          } catch (_) { /* try next Groq model */ }
        }
        return {
          url: clean,
          title: clean || 'Offline',
          body: `Groq could not load ${clean}.\nTry a bookmark or rephrase the address.`,
          links: [],
          source: 'error'
        };
      };

      // ---- Capture live React state into a plain object for snapshotting ----
      const liveState = () => ({
        charData: liveRef.current.charData ?? charData,
        stats: liveRef.current.stats ?? stats,
        healthData: liveRef.current.healthData ?? healthData,
        inventory: liveRef.current.inventory ?? inventory,
        equippedDevice: liveRef.current.equippedDevice ?? equippedDevice,
        inVehicle: liveRef.current.inVehicle ?? inVehicle,
        npcs: liveRef.current.npcs ?? npcs,
        phoneData: liveRef.current.phoneData ?? phoneData,
        skills: liveRef.current.skills ?? skills,
        diary: liveRef.current.diary ?? diary,
        chatHistory: liveRef.current.chatHistory ?? chatHistory,
        logs: liveRef.current.logs ?? logs,
        location: liveRef.current.location ?? location,
        gameTime: liveRef.current.gameTime ?? gameTime,
        contextPrompts,
        factions: liveRef.current.factions ?? factions,
        consequences: liveRef.current.consequences ?? consequences,
        ambientFeed, caseFiles,
        quests: liveRef.current.quests ?? quests,
        trackedQuestId, worldItems: liveRef.current.worldItems ?? worldItems,
        conversation: liveRef.current.conversation ?? conversationRef.current ?? conversation,
        weather, streetEvents, nearbyBusinesses, footTraffic, radioLine
      });

      // ---- Living world: schedules, ambient, delayed consequences ----
      const pushAmbient = (text, when) => {
        setAmbientFeed(prev => [{ id: Date.now() + Math.random(), text, time: when || 'now' }, ...(prev || [])].slice(0, 40));
      };

      const advanceNpcSchedules = (list, minutes, nowDate) => {
        const hour = nowDate.getHours();
        return (list || []).map(n => {
          if (!n || !n.name) return n;
          if (n.deceased) {
            return {
              ...n,
              current_activity: n.current_activity || 'Deceased',
              health_status: n.health_status || 'Deceased',
              lastSeen: n.lastSeen || nowDate.toISOString()
            };
          }
          // Realistic natural death check (very low base rate, higher with age/injury/heat)
          const age = Number(n.age) || 30;
          const injured = (n.health_status && n.health_status !== 'Alive') || (n.conditions && n.conditions.length);
          const highHeat = (n.heat || 0) > 40;
          // Base annual mortality ~0.5% for healthy adult; scale to per-tick
          let annualRisk = 0.005;
          if (age > 60) annualRisk += (age - 60) * 0.002;
          if (age > 75) annualRisk += 0.02;
          if (injured) annualRisk += 0.01;
          if (highHeat) annualRisk += 0.005;
          // Per 8-minute tick is about 1/65700 of a year
          const tickRisk = annualRisk / 65700 * (minutes / 8);
          if (Math.random() < tickRisk) {
            const causes = [
              'heart failure', 'stroke', 'sudden medical event', 'untreated illness',
              'freak accident', 'hit by a vehicle', 'workplace accident', 'fall from height',
              'robbery gone wrong', 'caught in crossfire', 'suicide', 'overdose',
              'house fire', 'drowning', 'electrocution', 'random street violence'
            ];
            const cause = causes[Math.floor(Math.random() * causes.length)];
            setTimeout(() => addLog('system', `${n.name} has died: ${cause}.`), 100);
            return {
              ...n,
              deceased: true,
              health_status: 'Deceased',
              current_activity: `Died of ${cause}`,
              deathCause: cause,
              deathTime: nowDate.toISOString(),
              lastSeen: nowDate.toISOString()
            };
          }
          const year = nowDate instanceof Date ? nowDate.getFullYear() : 2026;
          const scheduled = applyNpcSchedule(n, nowDate, year, minutes, liveRef.current.location || '');
          return {
            ...scheduled,
            rapport: n.rapport ?? scheduled.rapport ?? 0,
            skills: (n.skills && n.skills.length) ? n.skills.map(enrichSkill) : (scheduled.skills || []),
            network: n.network || scheduled.network || []
          };
        });
      };

      const resolveConsequences = (list, nowDate, curStats, curFactions) => {
        const remaining = [];
        const fired = [];
        let nextStats = { ...curStats };
        let nextFactions = { ...curFactions };
        (list || []).forEach(c => {
          if (!c || c.resolved) return;
          const trigger = c.triggerAt ? new Date(c.triggerAt) : null;
          if (trigger && trigger > nowDate) {
            remaining.push(c);
            return;
          }
          fired.push(c);
          const t = (c.type || 'other').toLowerCase();
          if (t === 'heat') nextStats.heat = Math.min(100, (nextStats.heat || 0) + (c.amount || 5));
          if (t === 'money') nextStats.money = Math.max(0, (nextStats.money || 0) + (c.amount || -10));
          if (t === 'injury') {
            /* health applied via narrative/GM usually */
          }
          if (t === 'faction') {
            const key = c.faction || 'lcpd';
            if (nextFactions[key] !== undefined) nextFactions[key] = Math.max(0, Math.min(100, (nextFactions[key] || 0) + (c.amount || 5)));
          }
        });
        return { remaining, fired, nextStats, nextFactions };
      };

      const worldPulse = (minutesElapsed, nowDate, opts = {}) => {
        const rawMins = Math.max(1, minutesElapsed || 15);
        const mins = Math.min(12 * 60, rawMins);
        const hour = nowDate instanceof Date ? nowDate.getHours() : 12;
        const clock = nowDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

        // 1) NPC schedules / moods keep moving. Record the activity after the schedule lands.
        const year = nowDate instanceof Date ? nowDate.getFullYear() : 2026;
        const source = (cityCastRef.current && cityCastRef.current.length) ? cityCastRef.current : (liveRef.current.npcs || []);
        const next = advanceNpcSchedules(source, mins, nowDate);
        const self = `${liveRef.current.charData?.firstName || ''} ${liveRef.current.charData?.lastName || ''}`.trim().toLowerCase();
        const visible = next.filter(n => String(n?.name || '').trim().toLowerCase() !== self);
        cityCastRef.current = next;
        liveRef.current = { ...liveRef.current, npcs: visible };
        setNpcs(visible);
        const mover = visible.find(n => n && !n.deceased && n.current_activity);
        if (mover) {
          const text = `${mover.name} is ${mover.current_activity} at ${mover.current_location}.`;
          setLivingEvents(ev => {
            const prev = (ev || []).filter(item => item?.text && !String(item.text).startsWith(`${mover.name} is `));
            return [{ time: clock, text }, ...prev].slice(0, 16);
          });
        }

        // 2) Ambient city scanner
        const ambientPool = eraAmbientPool(nowDate instanceof Date ? nowDate.getFullYear() : 2026);
        pushAmbient(ambientPool[Math.floor(Math.random() * ambientPool.length)], clock);
        if (mins >= 60) pushAmbient(ambientPool[Math.floor(Math.random() * ambientPool.length)], clock);

        // 3) Weather shifts with time / chance
        if (mins >= 20 || Math.random() > 0.7) {
          setWeather(prev => {
            // Night favors fog/rain a bit
            let pool = WEATHER_STATES;
            if (hour >= 22 || hour < 5) pool = WEATHER_STATES.filter(w => w.id !== 'clear');
            if (hour >= 10 && hour <= 16) pool = WEATHER_STATES.filter(w => w.id !== 'fog');
            const next = pool[Math.floor(Math.random() * pool.length)] || WEATHER_STATES[1];
            if (prev?.id !== next.id) pushAmbient(`Weather desk: ${next.label} settling over the district.`, clock);
            return next;
          });
        }

        // 4) Foot traffic rises by day, drops at night
        setFootTraffic(() => {
          const base = (hour >= 7 && hour <= 21) ? 18 + Math.floor(Math.random() * 25) : 4 + Math.floor(Math.random() * 10);
          return base;
        });

        // 5) Street micro-events near the player
        if (Math.random() > 0.45) {
          const pool = eraStreetEvents(nowDate instanceof Date ? nowDate.getFullYear() : 2026);
          const ev = pool[Math.floor(Math.random() * pool.length)];
          setStreetEvents(prev => {
            const next = [{ ...ev, id: `${ev.id}_${Date.now()}`, at: clock }, ...prev.filter(x => x.text !== ev.text)].slice(0, 3);
            return next;
          });
        } else if (mins >= 15) {
          setStreetEvents(prev => prev.slice(0, 2));
        }

        // 6) Nearby businesses refresh occasionally
        if (mins >= 15 || Math.random() > 0.6) {
          const picks = [];
          for (let i = 0; i < 3; i++) {
            const tmpl = BUSINESS_TEMPLATES[Math.floor(Math.random() * BUSINESS_TEMPLATES.length)];
            const name = tmpl.names[Math.floor(Math.random() * tmpl.names.length)];
            picks.push({ kind: tmpl.kind, name, open: Math.random() > (hour >= 2 && hour < 6 ? 0.7 : 0.2) });
          }
          setNearbyBusinesses(picks);
        }

        // 7) Radio bleed into the street
        if (Math.random() > 0.55) {
          const rl = RADIO_POOL[Math.floor(Math.random() * RADIO_POOL.length)];
          setRadioLine(rl);
          if (Math.random() > 0.7) pushAmbient(`Radio: ${rl}`, clock);
        }

        // 8) Random ground loot appears where you stand
        if (Math.random() > 0.82) {
          const lootPool = eraLootPool(nowDate instanceof Date ? nowDate.getFullYear() : 2026);
          const loot = lootPool[Math.floor(Math.random() * lootPool.length)];
          const here = liveRef.current.location || location || 'here';
          const item = tagItem({
            ...loot,
            id: `loot_${Date.now()}`,
            location: here
          });
          setWorldItemsLive(prev => {
            if ((prev || []).some(w => w.name === item.name && String(w.location) === String(item.location))) return prev;
            return [...(prev || []), item].slice(-30);
          });
          pushAmbient(`Something on the ground near you: ${item.name}.`, clock);
        }

        // 9) Body needs tick + alerts (hunger/thirst/high/heat). The clock spends 1 hunger and 1 thirst every 8 minutes.
        setStatsLive(s => {
          const ticks = Math.max(1, Math.round(rawMins / 8));
          const needCap = opts.spendNeeds ? 99 : 100;
          const hunger = Math.min(needCap, (s.hunger || 0) + ticks);
          const thirst = Math.min(needCap, (s.thirst || 0) + ticks);
          let heat = s.heat || 0;
          // heat slowly decays unless high
          if (heat > 0 && Math.random() > 0.4) heat = Math.max(0, heat - 1);
          // high chem slowly fades
          let high = s.high || 0;
          if (high > 0) high = Math.max(0, high - Math.max(1, Math.floor(mins / 30)));
          if (hunger >= 75) setBodyAlert('Starving - find food soon');
          else if (thirst >= 75) setBodyAlert('Parched - you need water');
          else if (heat >= 40) setBodyAlert('Heat is high - keep a low profile');
          else if (high >= 40) setBodyAlert('Still under the influence');
          else setBodyAlert(null);
          return { ...s, hunger, thirst, heat, high };
        });

        // Texts and calls come from Groq phone_updates, not from a local script.

        // Soft faction drift
        if (mins >= 30 && Math.random() > 0.55) {
          setFactions(f => {
            const key = ['lcpd', 'gangs', 'corporate'][Math.floor(Math.random() * 3)];
            const delta = Math.random() > 0.5 ? 1 : -1;
            const next = { ...f, [key]: Math.max(0, Math.min(100, (f[key] || 0) + delta)) };
            liveRef.current = { ...liveRef.current, factions: next };
            return next;
          });
        }
        // Consequences — apply only the delta so a landing thread cannot rewind hunger, cash, or health
        {
          const list = liveRef.current.consequences || [];
          const { remaining, fired } = resolveConsequences(list, nowDate, liveRef.current.stats || {}, liveRef.current.factions || {});
          if (fired.length) {
            fired.forEach(c => {
              addLog('system', `⏳ Consequence lands: ${c.description}`);
              pushAmbient(`Fallout: ${c.description}`, clock);
            });
            setStatsLive(s => {
              let heat = s?.heat || 0;
              let money = Number(s?.money || 0);
              fired.forEach(c => {
                const t = (c.type || '').toLowerCase();
                if (t === 'heat') heat = Math.min(100, heat + (Number(c.amount) || 5));
                if (t === 'money') money = Math.max(0, money + (Number(c.amount) || -10));
              });
              return { ...(s || {}), heat, money };
            });
            setFactions(f => {
              const next = { ...(f || {}) };
              fired.forEach(c => {
                if ((c.type || '').toLowerCase() !== 'faction') return next;
                const key = c.faction || 'lcpd';
                if (next[key] !== undefined) next[key] = Math.max(0, Math.min(100, (next[key] || 0) + (Number(c.amount) || 5)));
              });
              liveRef.current = { ...liveRef.current, factions: next };
              return next;
            });
          }
          liveRef.current = { ...liveRef.current, consequences: remaining };
          setConsequences(remaining);
        }
        if (!opts.silent && mins >= 180) {
          setStatsLive(s => ({
            ...s,
            hunger: Math.min(100, (s.hunger || 0) + Math.floor(mins / 180) * 5),
            thirst: Math.min(100, (s.thirst || 0) + Math.floor(mins / 180) * 5)
          }));
        }
      };

      // Ambient ticker rotation
      useEffect(() => {
        if (appState !== 'playing') return;
        const id = setInterval(() => {
          setTickerIdx(i => i + 1);
        }, 5000);
        return () => clearInterval(id);
      }, [appState]);

      // Living world continues even when player is idle - NPCs move, ambient updates
      worldPulseRef.current = worldPulse;
      useEffect(() => {
        if (appState !== 'playing') return;
        // Initial scene visual
        setCurrentImage(sceneFallbackDataUri(location, location));
        const id = setInterval(() => {
          setGameTime(prev => {
            const next = new Date(prev.getTime() + 8 * 60000); // +8 in-world minutes
            worldPulseRef.current(8, next, { silent: true });
            // Living City: occasional background event
            if (Math.random() > 0.7) {
              const y = next.getFullYear();
              const snippets = y < 1900
                ? ['A cart creaks past.', 'Church bells in the distance.', 'Someone calls a name down the lane.', 'Dogs bark and then quiet.']
                : y < 2000
                  ? ['A payphone rings and stops.', 'A radio drifts from an open window.', 'Traffic lights change with almost no cars.', 'A newspaper truck idles at the corner.']
                  : y < 2030
                    ? ['A distant siren fades toward the docks.', 'Someone laughs too loud in the next alley.', 'A car door slams and tires squeal.', 'A phone buzzes somewhere nearby.']
                    : ['A drone passes overhead.', 'A holographic ad flickers and dies.', 'Someone’s implant chirps.', 'Autonomous traffic hums past.'];
              const text = snippets[Math.floor(Math.random() * snippets.length)];
              setLivingEvents(prev => [{ time: next.toLocaleTimeString(), text }, ...prev].slice(0, 12));
            }
            return next;
          });
        }, 45000); // every 45 real seconds
        return () => clearInterval(id);
      }, [appState]);

      // Classify inventory items correctly (keys ≠ vehicle)
      const classifyItem = (name, explicitType) => {
        const lower = (name || '').toLowerCase();
        if (explicitType && !['item', ''].includes(explicitType)) {
          if (explicitType === 'vehicle' && /key/.test(lower)) return 'item';
          if (['food', 'drink', 'medical', 'car_key', 'door_key', 'tool', 'document'].includes(explicitType)) return explicitType;
          return explicitType;
        }
        const tagged = tagItem({ name, type: explicitType });
        if (tagged.tags.includes('device')) return 'device';
        if (tagged.tags.includes('vehicle')) return 'vehicle';
        if (tagged.tags.includes('weapon')) return 'weapon';
        if (tagged.tags.includes('food')) return 'food';
        if (tagged.tags.includes('drink')) return 'drink';
        if (tagged.tags.includes('medical')) return 'medical';
        if (tagged.tags.includes('car_key')) return 'car_key';
        if (tagged.tags.includes('door_key')) return 'door_key';
        if (tagged.tags.includes('tool')) return 'tool';
        return 'item';
      };

      const groundHere = () => (worldItems || []).filter(w =>
        !w.location || String(w.location).toLowerCase() === String(location || '').toLowerCase()
        || String(location || '').toLowerCase().includes(String(w.location || '').toLowerCase())
        || String(w.location || '').toLowerCase().includes(String(location || '').toLowerCase())
      );

      const dropItemLocal = (item) => {
        if (!item) return;
        const tagged = tagItem({ ...item, location });
        setInventoryLive(prev => (prev || []).filter(i => (i.id || i.name) !== (item.id || item.name)));
        if (equippedDevice && (equippedDevice.id === item.id || equippedDevice.name === item.name)) setEquippedDevice(null);
        setWorldItemsLive(prev => [...(prev || []), { ...tagged, droppedAt: new Date().toISOString() }]);
        addLog('system', `Dropped ${item.name} at ${location}.`);
        processCommand(`[ENVIRONMENT] Player drops "${item.name}" on the ground at ${location}. It stays here until picked up.`, true, true);
      };

      const pickupItemLocal = (item) => {
        if (!item) return;
        const tagged = tagItem(item);
        setWorldItemsLive(prev => (prev || []).filter(w => (w.id || w.name) !== (item.id || item.name)));
        setInventoryLive(prev => {
          const list = prev || [];
          if (list.some(i => i.name === tagged.name)) return list;
          return [...list, { ...tagged, image: tagged.image || itemImageDataUri(tagged) }];
        });
        addLog('system', `Picked up ${item.name}.`);
        processCommand(`[ENVIRONMENT] Player picks up "${item.name}" from the ground at ${location}.`, true, true);
      };

      const useItemLocal = (item) => {
        if (!item) return;
        const tags = tagItem(item).tags || [];
        const removeItem = () => setInventoryLive(prev => (prev || []).filter(i => (i.id || i.name) !== (item.id || item.name)));
        if (tags.includes('food')) {
          setStatsLive(s => ({ ...(s || {}), hunger: Math.max(0, (s?.hunger || 0) - 25), hp: Math.min(s?.maxHp || 100, (s?.hp || 0) + 5) }));
          removeItem();
          addLog('system', `You eat the ${item.name}.`);
          processCommand(`[ITEM USE] Player eats "${item.name}" at ${location}. Hunger and health were already updated locally. Only include stats_update if something else changes.`, true, true);
          return;
        }
        if (tags.includes('drink')) {
          setStatsLive(s => ({ ...(s || {}), thirst: Math.max(0, (s?.thirst || 0) - 30) }));
          removeItem();
          addLog('system', `You drink the ${item.name}.`);
          processCommand(`[ITEM USE] Player drinks "${item.name}" at ${location}. Thirst was already updated locally. Only include stats_update if something else changes.`, true, true);
          return;
        }
        if (tags.includes('medical')) {
          setStatsLive(s => ({ ...(s || {}), hp: Math.min(s?.maxHp || 100, (s?.hp || 0) + 15) }));
          removeItem();
          addLog('system', `You use ${item.name}.`);
          processCommand(`[ITEM USE] Player uses medical item "${item.name}". Health was already updated locally. Only include stats_update if something else changes.`, true, true);
          return;
        }
        if (tags.includes('car_key')) {
          const target = item.linksTo || 'a vehicle';
          const hasCar = (liveRef.current.inventory || inventory || []).find(i => classifyItem(i.name, i.type) === 'vehicle' && (
            !item.linksTo || String(i.name).toLowerCase().includes(String(item.linksTo).toLowerCase()) || String(item.linksTo).toLowerCase().includes(String(i.name).toLowerCase())
          ));
          if (hasCar) {
            setInVehicle(hasCar);
            liveRef.current = { ...liveRef.current, inVehicle: hasCar };
            setActiveModal({ type: 'device', tab: 'vehicle' });
            processCommand(`[ITEM USE] Player uses car key "${item.name}" to start/enter "${hasCar.name}".`, true, true);
          } else {
            processCommand(`[ITEM USE] Player tries car key "${item.name}" (links to ${target}) but no matching vehicle is available here.`, true, true);
          }
          return;
        }
        if (tags.includes('door_key')) {
          processCommand(`[ITEM USE] Player uses door/house key "${item.name}"${item.linksTo ? ` for ${item.linksTo}` : ''} at ${location}.`, true, true);
          return;
        }
        processCommand(`[ITEM USE] Player uses "${item.name}" (${(tags || []).join(', ') || 'item'}) at ${location}.`, true, true);
      };

      const startConversation = (names) => {
        const list = sanitizeConversationParticipants(
          Array.isArray(names) ? names : [names],
          charData?.firstName || 'You'
        );
        if (!list.length) return;
        const focus = (npcs || []).find(n => String(n?.name || '').toLowerCase() === list[0].toLowerCase()) || {};
        const lifeBit = [
          focus.role, focus.current_activity, focus.mood, focus.demeanor,
          focus.current_location, focus.backstory && String(focus.backstory).slice(0, 120)
        ].filter(Boolean).join('; ');
        const next = {
          active: true,
          participants: list,
          lines: [],
          suggestions: [
            `Ask ${list[0]} about ${focus.current_activity || 'what they are doing right now'}.`,
            `Talk to ${list[0]} about ${focus.drive || focus.role || 'their situation'}.`,
            'Stay quiet and let them speak first.'
          ],
          location
        };
        conversationRef.current = next;
        liveRef.current = { ...liveRef.current, conversation: next };
        setConversation(next);
        setActiveModal({ type: 'conversation' });
        processCommand(
          `[CONVERSATION START] Player starts a conversation with: ${list.join(', ')} at ${location}. ` +
          `Their life right now: ${lifeBit || 'unknown — invent a feasible grounded life for them'}. ` +
          `Only these participants appear. Dialogue must match who they are and what is going on in their life. ` +
          `Respond with conversation object (active true, participants exactly these names, lines, suggestions).`,
          true,
          true
        );
      };

      const sendConversationLine = (text) => {
        if (!text?.trim() || !conversation) return;
        const speaker = charData?.firstName || 'You';
        const next = {
          ...conversation,
          lines: [...(conversation.lines || []), { speaker, text: text.trim() }]
        };
        setConversation(next);
        conversationRef.current = next; // immediate sync so processCommand sees it
        // isSystem=true, keepModalOpen=true so conversation UI stays open
        processCommand(`[CONVERSATION] Player says to ${((conversation.participants) || []).join(', ')}: "${text.trim()}"`, true, true);
      };

      const endConversation = () => {
        conversationRef.current = null;
        setConversation(null);
        liveRef.current = { ...liveRef.current, conversation: null };
        setActiveModal(null);
        processCommand(`[CONVERSATION END] Player ends the conversation.`, true, false);
      };

      const selfDisplayName = () =>
        `${charData?.firstName || ''} ${charData?.lastName || ''}`.trim() || 'You';

      const resolvePhoneForDevice = (device, fallbackPhone = phoneData) => {
        if (!device) return fallbackPhone;
        const owner = String(device.deviceOwner || device.owner || '').trim();
        const self = selfDisplayName().toLowerCase();
        const ownedByOther = owner && owner.toLowerCase() !== self && owner.toLowerCase() !== 'you'
          && (npcs || []).some(n => String(n?.name || '').trim().toLowerCase() === owner.toLowerCase());
        if (ownedByOther) {
          if (device.devicePhoneData) return device.devicePhoneData;
          const oKey = owner.toLowerCase();
          const shellHit = Object.values(entitiesRef.current || entities || {}).find(e => {
            const n = `${e?.charData?.firstName || ''} ${e?.charData?.lastName || ''}`.trim().toLowerCase();
            return n === oKey;
          });
          if (shellHit?.phoneData) return shellHit.phoneData;
          const npcHit = (npcs || []).find(x => String(x?.name || '').trim().toLowerCase() === oKey);
          if (npcHit) {
            return phoneForPerson({
              ...ensureNpcBackstory(npcHit),
              deviceName: device.name,
              current_location: npcHit.current_location
            }, gameTime instanceof Date ? gameTime.getFullYear() : 2026);
          }
        }
        return fallbackPhone;
      };

      const setPhoneDataForActiveDevice = (updater) => {
        const device = liveRef.current.equippedDevice || equippedDevice;
        const owner = String(device?.deviceOwner || device?.owner || '').trim();
        const self = selfDisplayName().toLowerCase();
        const foreign = !!(device && owner && owner.toLowerCase() !== self && owner.toLowerCase() !== 'you'
          && (liveRef.current.npcs || npcs || []).some(n => String(n?.name || '').trim().toLowerCase() === owner.toLowerCase()));
        if (!foreign) {
          setPhoneDataLive(updater);
          return;
        }
        const apply = (prevDevice) => {
          const base = deepClone(prevDevice?.devicePhoneData || resolvePhoneForDevice(prevDevice) || INITIAL_PHONE);
          const nextData = typeof updater === 'function' ? updater(base) : updater;
          return { ...prevDevice, devicePhoneData: nextData };
        };
        setEquippedDevice(prev => {
          const nextDev = apply(prev || device);
          liveRef.current = { ...liveRef.current, equippedDevice: nextDev };
          return nextDev;
        });
        setInventoryLive(prev => (prev || []).map(i => {
          if ((device.id && i.id === device.id) || i.name === device.name) return apply(i);
          return i;
        }));
        // Keep entity shell phone in sync when we know the owner
        const oKey = owner.toLowerCase();
        const ents = { ...(entitiesRef.current || entities || {}) };
        const eid = Object.keys(ents).find(id => {
          const n = `${ents[id]?.charData?.firstName || ''} ${ents[id]?.charData?.lastName || ''}`.trim().toLowerCase();
          return n === oKey;
        });
        if (eid) {
          const nextDev = apply(device);
          ents[eid] = {
            ...ents[eid],
            phoneData: deepClone(nextDev.devicePhoneData),
            inventory: (ents[eid].inventory || []).map(i => (
              (device.id && i.id === device.id) || i.name === device.name ? nextDev : i
            ))
          };
          entitiesRef.current = ents;
          setEntities(ents);
        }
      };

      const giveItemLocal = (item, targetName) => {
        if (!item || !targetName) return;
        const target = String(targetName).trim();
        if (!target) return;
        const key = (item.id || item.name);
        setInventoryLive(prev => (prev || []).filter(i => (i.id || i.name) !== key));
        if (equippedDevice && (equippedDevice.id === item.id || equippedDevice.name === item.name)) {
          setEquippedDevice(null);
          liveRef.current = { ...liveRef.current, equippedDevice: null };
        }
        // Attach own phone dump when giving away the player's personal device
        let gift = tagItem({ ...item });
        const self = selfDisplayName();
        if (((gift.tags || []).includes('device') || gift.type === 'device') && !gift.deviceOwner) {
          gift.deviceOwner = self;
          gift.devicePhoneData = deepClone(liveRef.current.phoneData || phoneData || INITIAL_PHONE);
        }
        const oKey = target.toLowerCase();
        const ents = { ...(entitiesRef.current || entities || {}) };
        const eid = Object.keys(ents).find(id => {
          const n = `${ents[id]?.charData?.firstName || ''} ${ents[id]?.charData?.lastName || ''}`.trim().toLowerCase();
          return n === oKey;
        });
        if (eid) {
          const inv = [...(ents[eid].inventory || [])];
          if (!inv.some(i => i.name === gift.name)) inv.push(gift);
          ents[eid] = { ...ents[eid], inventory: inv };
          entitiesRef.current = ents;
          setEntities(ents);
        } else {
          // Stash on NPC record until a shell exists
          setNpcs(prev => (prev || []).map(n => {
            if (String(n?.name || '').trim().toLowerCase() !== oKey) return n;
            const held = [...(n.heldItems || [])];
            if (!held.some(i => i.name === gift.name)) held.push(gift);
            return { ...n, heldItems: held };
          }));
        }
        addLog('system', `Gave ${gift.name} to ${target}.`);
        processCommand(
          `[ITEM GIVE] Player gives "${gift.name}" to ${target}. Item left the player's inventory and is now held by ${target}.`,
          true,
          true
        );
      };

      const findPhone = (inv = inventory, equipped = equippedDevice) => {
        if (equipped && classifyItem(equipped.name, equipped.type) === 'device') return equipped;
        return (inv || []).find(i => classifyItem(i.name, i.type) === 'device') || null;
      };
      const findVehicle = (inv = inventory) =>
        (inv || []).find(i => classifyItem(i.name, i.type) === 'vehicle') || null;

      const entityDisplayName = (ent) => {
        const f = (ent?.charData?.firstName || '').trim();
        const l = (ent?.charData?.lastName || '').trim();
        return `${f} ${l}`.trim() || 'Unnamed';
      };
      const normalizeName = (ent) => entityDisplayName(ent).toLowerCase().replace(/\s+/g, ' ');

      // Merge two entity snapshots - prefer richer data
      const mergeEntityData = (a, b) => {
        const pick = (x, y) => (x != null && x !== '' ? x : y);
        const mergeArrByName = (arrA = [], arrB = []) => {
          const map = new Map();
          [...arrA, ...arrB].forEach(item => {
            if (!item) return;
            const key = (item.name || item.id || JSON.stringify(item)).toString().toLowerCase();
            if (!map.has(key)) map.set(key, item);
            else map.set(key, { ...map.get(key), ...item });
          });
          return Array.from(map.values());
        };
        const phoneA = a.phoneData || {};
        const phoneB = b.phoneData || {};
        const mergedMsgs = { ...(phoneB.messages || {}), ...(phoneA.messages || {}) };
        Object.keys(phoneB.messages || {}).forEach(k => {
          const listA = phoneA.messages?.[k] || [];
          const listB = phoneB.messages?.[k] || [];
          const seen = new Set();
          mergedMsgs[k] = [...listA, ...listB].filter(m => {
            const sig = `${m.sender}|${m.text}|${m.time || ''}`;
            if (seen.has(sig)) return false;
            seen.add(sig);
            return true;
          });
        });
        return deepClone({
          charData: { ...(b.charData || {}), ...(a.charData || {}) },
          stats: { ...(b.stats || {}), ...(a.stats || {}) },
          healthData: { ...(b.healthData || {}), ...(a.healthData || {}) },
          inventory: mergeArrByName(a.inventory, b.inventory),
          equippedDevice: a.equippedDevice || b.equippedDevice || null,
          npcs: mergeArrByName(a.npcs, b.npcs),
          phoneData: {
            ...INITIAL_PHONE,
            ...phoneB,
            ...phoneA,
            contacts: Array.from(new Set([...(phoneA.contacts || []), ...(phoneB.contacts || [])].map(c => typeof c === 'string' ? c : (c?.name || '')).filter(Boolean))),
            messages: mergedMsgs,
            callLogs: [...(phoneA.callLogs || []), ...(phoneB.callLogs || [])],
            voicemails: [...(phoneA.voicemails || []), ...(phoneB.voicemails || [])],
            apps: Array.from(new Set([...(phoneA.apps || []), ...(phoneB.apps || [])])),
            socialPosts: [...(phoneA.socialPosts || []), ...(phoneB.socialPosts || [])].slice(0, 50),
            socialProfiles: { ...(phoneB.socialProfiles || {}), ...(phoneA.socialProfiles || {}) },
            echoFeed: [...(phoneA.echoFeed || []), ...(phoneB.echoFeed || [])].slice(0, 30)
          },
          skills: mergeArrByName(a.skills, b.skills),
          diary: [...(a.diary || []), ...(b.diary || [])].slice(0, 40),
          chatHistory: (a.chatHistory?.length || 0) >= (b.chatHistory?.length || 0)
            ? (a.chatHistory || []) : (b.chatHistory || []),
          logs: (a.logs?.length || 0) >= (b.logs?.length || 0)
            ? (a.logs || []) : (b.logs || []),
          location: pick(a.location, b.location),
          gameTime: a.gameTime || b.gameTime,
          contextPrompts: a.contextPrompts || b.contextPrompts || ["Look around", "Check pockets", "Wait"]
        });
      };

      const commitEntities = (nextEntities, nextActiveId) => {
        const aid = nextActiveId || activeEntityId;
        entitiesRef.current = nextEntities;
        setEntities(nextEntities);
        if (aid && nextEntities[aid]) {
          setActiveEntityId(aid);
          applyEntityState(nextEntities[aid], aid);
          saveGame({ ...nextEntities[aid], activeEntityId: aid, entities: nextEntities });
        } else {
          const first = Object.keys(nextEntities)[0];
          if (first) {
            setActiveEntityId(first);
            applyEntityState(nextEntities[first], first);
            saveGame({ ...nextEntities[first], activeEntityId: first, entities: nextEntities });
          } else {
            setActiveEntityId(null);
            saveGame({ activeEntityId: null, entities: {} });
          }
        }
      };

      const lifeNpcFields = (cd) => {
        const p = cd?.lifeProfile;
        if (!p) return {};
        return { age: p.identity?.age, gender: p.identity?.gender, routine: p.routine, home: p.housing?.place, workplace: p.job?.workplace || p.routine?.leisure, likes: p.likes, dislikes: p.dislikes, personality: p.personality, backstory: p.summary, skills: p.skills };
      };
      const ensureSwitchProfile = (incoming, npc, fromChar) => {
        const world = fromChar?.lifeProfile?.world;
        if (!world || !npc || incoming.charData?.lifeProfile) return;
        const lifeProfile = profileForNpc(npc, cityCastRef.current, world);
        incoming.charData = enrichChar({ ...incoming.charData, age: lifeProfile.identity.age, occupation: npc.role, home: npc.home, lifeProfile, personRecord: npc.personRecord || lifeProfile.personRecord }, world);
        incoming.healthData = { ...(incoming.healthData || INITIAL_HEALTH), addictions: addictionLabels(lifeProfile), conditions: lifeProfile.health.conditions };
        incoming.skills = (lifeProfile.skills || []).map(enrichSkill);
        incoming.stats = { ...(incoming.stats || INITIAL_STATS), money: lifeProfile.finances.cashOnHand };
      };

      // ---- Switch to another character: save current DB, load theirs ----
      const switchEntity = useCallback((targetId) => {
        if (!targetId || targetId === activeEntityId) return;
        if (!entities[targetId]) {
          addLog('system', 'That life was not found in this save.');
          return;
        }
        const frozen = snapshotEntity(liveState());
        const nextEntities = { ...entities };
        if (activeEntityId) nextEntities[activeEntityId] = frozen;
        const outgoingName = entityDisplayName(frozen);
        const liveOutgoing = applyNpcSchedule(ensureNpcBackstory({
          name: outgoingName,
          role: frozen.charData?.backgroundId,
          appearance: frozen.charData?.appearance,
          clothing: frozen.charData?.clothing,
          current_location: frozen.location,
          current_activity: frozen.charData?.current_activity,
          mood: frozen.charData?.mood,
            home: frozen.charData?.home || eraHome(outgoingName, seedFromName(outgoingName))
        }), frozen.gameTime ? new Date(frozen.gameTime) : gameTime, (gameTime instanceof Date ? gameTime.getFullYear() : 2026), 0);
        const castMap = new Map((cityCastRef.current || []).map(n => [String(n.name || '').toLowerCase(), n]));
        if (outgoingName) castMap.set(outgoingName.toLowerCase(), { ...(castMap.get(outgoingName.toLowerCase()) || {}), ...liveOutgoing, ...lifeNpcFields(frozen.charData), name: outgoingName, current_location: frozen.location, current_activity: frozen.charData?.current_activity || liveOutgoing.current_activity });
        cityCastRef.current = Array.from(castMap.values());
        const incoming = deepClone(nextEntities[targetId]);
        const incomingName = entityDisplayName(incoming);
        const liveIn = (cityCastRef.current || []).find(n => String(n.name || '').toLowerCase() === incomingName.toLowerCase());
        if (liveIn) {
          incoming.location = liveIn.current_location || incoming.location;
          incoming.charData = {
            ...(incoming.charData || {}),
            current_activity: liveIn.current_activity || incoming.charData?.current_activity,
            mood: liveIn.mood || incoming.charData?.mood,
            clothing: incoming.charData?.clothing || liveIn.clothing,
            appearance: incoming.charData?.appearance || liveIn.appearance,
            personality: incoming.charData?.personality || liveIn.personality,
            likes: incoming.charData?.likes || liveIn.likes,
            dislikes: incoming.charData?.dislikes || liveIn.dislikes,
            liveBio: incoming.charData?.isNpc
              ? liveNpcBrief(liveIn, gameTime, gameTime instanceof Date ? gameTime.getFullYear() : 2026)
              : (incoming.charData?.liveBio || `${incomingName} is ${liveIn.current_activity || 'here'} at ${liveIn.current_location || incoming.location}.`)
          };
        }
        ensureSwitchProfile(incoming, liveIn, frozen.charData);
        incoming.npcs = visibleCast(incomingName);
        incoming.conversation = null;
        incoming.inVehicle = incoming.inVehicle || null;
        queuedLifeEventRef.current = null;
        turnLifeEventRef.current = null;
        nextEntities[targetId] = incoming;
        entitiesRef.current = nextEntities;
        setEntities(nextEntities);
        applyEntityState(incoming, targetId);
        setActiveEntityId(targetId);
        try { generateSceneImage(`cinematic street photograph of ${incoming.location} in ${gameTime.getFullYear()}`, incoming.location); } catch (_) {}
        const switched = {
          type: 'system',
          text: `You are ${incomingName} now, at ${incoming.location}, ${incoming.charData?.current_activity || 'in their own life'}.`,
          id: Date.now() + Math.random()
        };
        liveRef.current = { ...liveRef.current, logs: [...(incoming.logs || []), switched], conversation: null };
        setLogs(liveRef.current.logs);
        saveGame({
          ...incoming,
          activeEntityId: targetId,
          entities: nextEntities
        });
      }, [activeEntityId, entities, charData, stats, healthData, inventory, equippedDevice, npcs, phoneData, skills, diary, chatHistory, logs, location, gameTime, contextPrompts, applyEntityState, saveGame]);

      // Switch into an NPC as a playable identity (creates shell if needed)
      const switchToNpc = (npc) => {
        if (!npc?.name) return;
        const nKey = npc.name.trim().toLowerCase();
        const liveNpc = (cityCastRef.current || liveRef.current.npcs || npcs || []).find(n => String(n?.name || '').trim().toLowerCase() === nKey) || npc;
        let next = { ...(entitiesRef.current || entities) };
        if (activeEntityId) next[activeEntityId] = snapshotEntity(liveState());

        const outgoingName = selfDisplayName();
        const outgoing = next[activeEntityId];
        if (outgoingName && outgoing) {
          const castMap = new Map((cityCastRef.current || []).map(n => [String(n.name || '').toLowerCase(), n]));
          castMap.set(outgoingName.toLowerCase(), ensureNpcBackstory({
            ...(castMap.get(outgoingName.toLowerCase()) || {}),
            name: outgoingName,
            role: outgoing.charData?.backgroundId,
            appearance: outgoing.charData?.appearance,
            clothing: outgoing.charData?.clothing,
            current_location: outgoing.location,
            current_activity: outgoing.charData?.current_activity || 'Going about their day',
            mood: outgoing.charData?.mood,
            home: outgoing.charData?.home || eraHome(outgoingName, seedFromName(outgoingName)),
            ...lifeNpcFields(outgoing.charData)
          }));
          cityCastRef.current = Array.from(castMap.values());
        }

        let targetId = Object.keys(next).find(id => {
          const cd = next[id]?.charData;
          const full = `${cd?.firstName || ''} ${cd?.lastName || ''}`.trim().toLowerCase();
          return full === nKey || id === npcIdFor(nKey);
        });

        const switchYear = gameTime instanceof Date ? gameTime.getFullYear() : 2026;
        if (!targetId) {
          targetId = npcIdFor(liveNpc.name);
          next[targetId] = shellFromNpc(liveNpc, switchYear, gameTime);
        } else {
          const shell = deepClone(next[targetId]);
          if (phoneLooksGeneric(shell.phoneData) || !(shell.inventory || []).length) {
            const rebuilt = shellFromNpc(liveNpc, switchYear, gameTime);
            next[targetId] = {
              ...rebuilt,
              ...shell,
              inventory: (shell.inventory && shell.inventory.length) ? shell.inventory : rebuilt.inventory,
              equippedDevice: shell.equippedDevice || rebuilt.equippedDevice,
              phoneData: phoneLooksGeneric(shell.phoneData) ? rebuilt.phoneData : shell.phoneData,
              stats: shell.stats || rebuilt.stats,
              logs: (shell.logs && shell.logs.length) ? shell.logs : rebuilt.logs
            };
          }
        }

        const incoming = deepClone(next[targetId]);
        incoming.location = liveNpc.current_location || incoming.location;
        incoming.gameTime = gameTime.toISOString();
        incoming.charData = {
          ...(incoming.charData || {}),
          appearance: liveNpc.appearance || incoming.charData?.appearance,
          clothing: liveNpc.clothing || incoming.charData?.clothing,
          mood: liveNpc.mood || incoming.charData?.mood,
          current_activity: liveNpc.current_activity || incoming.charData?.current_activity,
          liveBio: liveNpcBrief(liveNpc, gameTime, switchYear),
          personality: liveNpc.personality || incoming.charData?.personality,
          likes: liveNpc.likes || incoming.charData?.likes,
          dislikes: liveNpc.dislikes || incoming.charData?.dislikes,
          backstory: liveNpc.backstory || incoming.charData?.backstory
        };
        ensureSwitchProfile(incoming, liveNpc, outgoing?.charData);
        incoming.npcs = visibleCast(liveNpc.name);
        incoming.conversation = null;
        incoming.inVehicle = null;
        incoming.worldItems = liveRef.current.worldItems || worldItems || incoming.worldItems || [];
        next[targetId] = incoming;

        setEntities(next);
        entitiesRef.current = next;
        setActiveEntityId(targetId);
        applyEntityState(incoming, targetId);
        try { generateSceneImage(`cinematic street photograph of ${incoming.location} in ${switchYear}`, incoming.location); } catch (_) {}
        const switched = {
          type: 'system',
          text: `You are ${liveNpc.name} now, at ${incoming.location}, ${liveNpc.current_activity || 'in their own life'}. Nothing from the last person came with you.`,
          id: Date.now() + Math.random()
        };
        liveRef.current = { ...liveRef.current, logs: [...(incoming.logs || []), switched], conversation: null, location: incoming.location };
        setLogs(liveRef.current.logs);
        saveGame({ ...incoming, activeEntityId: targetId, entities: next });
        setActiveModal(null);
        const run = processCommandRef.current;
        if (run) {
          run(
            `SYSTEM: Player has switched to the life of "${liveNpc.name}". Continue ONLY as this person. Location: ${incoming.location}. Activity: ${liveNpc.current_activity || 'unknown'}. Role: ${liveNpc.role || 'unknown'}. Personality: ${incoming.charData?.personality || liveNpc.demeanor || 'unknown'}. Home: ${liveNpc.home || 'unknown'}. Workplace: ${liveNpc.workplace || 'unknown'}. Their phone, cash, body, inventory, and contacts are already theirs. Do not copy the previous identity's messages, injuries, money, or location.`,
            true
          );
        }
      };

      const deleteEntity = (eid) => {
        if (!eid || !entities[eid]) return;
        if (Object.keys(entities).length <= 1 && eid === activeEntityId) {
          addLog('system', 'Cannot delete the only remaining life.');
          return;
        }
        const name = entityDisplayName(entities[eid]);
        if (!window.confirm(`Delete the playable life of "${name}"? This only removes the playable slot, not the person from the world.`)) return;
        let next = { ...entities };
        if (activeEntityId && activeEntityId !== eid) {
          next[activeEntityId] = snapshotEntity(liveState());
        }
        delete next[eid];
        const nextActive = eid === activeEntityId ? Object.keys(next)[0] : activeEntityId;
        commitEntities(next, nextActive);
        setActiveModal(null);
        setTimeout(() => addLog('system', `Life removed: ${name}`), 60);
      };

      const smiteEntity = (eid) => {
        if (!eid || !entities[eid]) return;
        const name = entityDisplayName(entities[eid]);
        const cause = window.prompt(`Cause of death for ${name}?\n(Explain why they are dead - this keeps the story consistent.)`);
        if (!cause || !cause.trim()) {
          addLog('system', 'Smite cancelled - no cause given.');
          return;
        }
        if (!window.confirm(`Smite ${name}?\nCause: ${cause.trim()}\nThis removes them from the world and notifies the GM.`)) return;
        // Mark deceased in current NPCs
        setNpcs(prev => (prev || []).map(n =>
          n.name && n.name.toLowerCase() === name.toLowerCase()
            ? { ...n, deceased: true, health_status: 'Deceased', current_activity: `Died: ${cause.trim()}`, deathCause: cause.trim(), deathTime: new Date().toISOString() }
            : n
        ));
        // Remove entity shell
        let next = { ...entities };
        if (activeEntityId && activeEntityId !== eid) {
          next[activeEntityId] = snapshotEntity(liveState());
        }
        delete next[eid];
        const nextActive = eid === activeEntityId ? Object.keys(next)[0] : activeEntityId;
        commitEntities(next, nextActive);
        setActiveModal(null);
        // Tell the GM so the world reacts
        processCommand(`[SMITE] ${name} is dead. Cause: ${cause.trim()}. They no longer exist in the world. Update all relationships, jobs, family, and scenes. Fill any vacancies (new CEO, grieving spouse, abandoned quest, etc.).`, true);
        addLog('system', `${name} smitten. Cause: ${cause.trim()}`);
      };

      const editEntity = (eid, updates) => {
        if (!eid) return;
        // Freeze live into map first
        let next = { ...entities };
        if (activeEntityId) next[activeEntityId] = snapshotEntity(liveState());
        const target = next[eid] || (eid === activeEntityId ? snapshotEntity(liveState()) : null);
        if (!target) return;
        const patched = deepClone(target);
        if (updates.firstName != null || updates.lastName != null || updates.dob != null || updates.ssn != null || updates.backgroundId != null) {
          patched.charData = {
            ...(patched.charData || {}),
            ...(updates.firstName != null ? { firstName: updates.firstName } : {}),
            ...(updates.lastName != null ? { lastName: updates.lastName } : {}),
            ...(updates.dob != null ? { dob: updates.dob } : {}),
            ...(updates.ssn != null ? { ssn: updates.ssn } : {}),
            ...(updates.backgroundId != null ? { backgroundId: updates.backgroundId } : {})
          };
        }
        if (updates.location != null) patched.location = updates.location;
        if (updates.money != null) {
          patched.stats = { ...(patched.stats || {}), money: Number(updates.money) || 0 };
        }
        next[eid] = patched;
        commitEntities(next, activeEntityId === eid ? eid : activeEntityId);
        setActiveModal({ type: 'entities' });
        setTimeout(() => addLog('system', `Life updated: ${entityDisplayName(patched)}`), 40);
      };

      const mergeDuplicateEntities = () => {
        // Include live active in map
        let next = { ...entities };
        if (activeEntityId) next[activeEntityId] = snapshotEntity(liveState());

        const groups = {};
        Object.entries(next).forEach(([id, ent]) => {
          const key = normalizeName(ent);
          if (!key || key === 'unnamed') {
            // keep unique unmapped
            groups[`__id_${id}`] = groups[`__id_${id}`] || [];
            groups[`__id_${id}`].push([id, ent]);
            return;
          }
          if (!groups[key]) groups[key] = [];
          groups[key].push([id, ent]);
        });

        const merged = {};
        let removed = 0;
        let keptActive = activeEntityId;
        Object.values(groups).forEach(list => {
          if (list.length === 1) {
            merged[list[0][0]] = list[0][1];
            return;
          }
          // Sort: prefer active, then more inventory/history
          list.sort((a, b) => {
            if (a[0] === activeEntityId) return -1;
            if (b[0] === activeEntityId) return 1;
            const score = (e) => (e.inventory?.length || 0) + (e.chatHistory?.length || 0) * 2 + (e.npcs?.length || 0);
            return score(b[1]) - score(a[1]);
          });
          const [keepId, keepEnt] = list[0];
          let acc = keepEnt;
          for (let i = 1; i < list.length; i++) {
            acc = mergeEntityData(acc, list[i][1]);
            removed++;
            if (list[i][0] === activeEntityId) keptActive = keepId;
          }
          merged[keepId] = acc;
          if (list.some(([id]) => id === activeEntityId)) keptActive = keepId;
        });

        commitEntities(merged, keptActive);
        setActiveModal({ type: 'entities' });
        setTimeout(() => {
          addLog('system', removed > 0
            ? `Merged ${removed} duplicate li${removed === 1 ? 'fe' : 'ves'}.`
            : 'No duplicates found.');
        }, 40);
      };

      const kitForNpc = (npc, year) => {
        const seed = seedFromName(npc?.name || 'npc');
        const handset = makeOwnedHandset(npc.name, year, seed);
        const phone = phoneForPerson({ ...ensureNpcBackstory(npc), deviceName: handset.name, current_location: npc.current_location }, year);
        handset.devicePhoneData = deepClone(phone);
        handset.deviceOwner = npc.name;
        const extras = [tagItem({ name: `${npc.name.split(' ')[0]}'s Wallet`, type: 'item', desc: `Cash and papers belonging to ${npc.name}.` })];
        const role = String(npc.role || '').toLowerCase();
        if (/nurse|clinic|medic|aide/.test(role)) extras.push(tagItem({ name: year < 2000 ? 'Clinic Badge' : 'Hospital Badge', type: 'document', desc: `${npc.name}'s work badge.` }));
        if (/cab|driver|courier|rideshare/.test(role) && year >= 1900) extras.push(tagItem({ name: year < 2007 ? 'Cab Keys' : 'Car Keys', type: 'car_key', desc: `${npc.name}'s keys.` }));
        if (/cook|bartender|vendor|innkeep/.test(role)) extras.push(tagItem({ name: 'Work Apron', type: 'item', desc: `Stained apron from ${npc.workplace || 'work'}.` }));
        extras.forEach(it => { it.image = itemImageDataUri(it); });
        handset.image = itemImageDataUri(handset);
        return { inventory: [handset, ...extras], equippedDevice: handset, phoneData: phone };
      };

      const shellFromNpc = (npc, year, when) => {
        const person = ensureNpcBackstory(npc);
        const kit = kitForNpc(person, year);
        const parts = String(person.name || 'Unknown').trim().split(/\s+/);
        return snapshotEntity({
          charData: {
            firstName: parts[0] || person.name,
            lastName: parts.slice(1).join(' ') || '',
            backgroundId: person.role || 'npc',
            backgroundDetails: person.backstory || '',
            appearance: person.appearance || '',
            clothing: person.clothing || '',
            backstory: person.backstory,
            personality: person.personality,
            likes: person.likes,
            dislikes: person.dislikes,
            mood: person.mood || 'Steady',
            current_activity: person.current_activity || 'Living their day',
            liveBio: liveNpcBrief(person, when, year),
            isNpc: true,
            sourceNpc: person.name,
            age: person.age,
            demeanor: person.demeanor,
            personRecord: person.personRecord,
            idLabel: person.personRecord?.idLabel,
            ssn: person.personRecord?.idNumber || ''
          },
          stats: { ...INITIAL_STATS, money: 18 + (seedFromName(person.name) % 140) },
          healthData: {
            physical: person.health_status && person.health_status !== 'Alive' ? [person.health_status] : [],
            mental: 100,
            mental_status: person.mood || person.demeanor || 'Steady',
            addictions: [],
            conditions: []
          },
          inventory: kit.inventory,
          equippedDevice: kit.equippedDevice,
          inVehicle: null,
          npcs: (cityCastRef.current || []).filter(n => n.name !== person.name),
          phoneData: kit.phoneData,
          skills: person.skills || [enrichSkill({ name: person.trade || person.role || 'Street Smarts', level: 'Competent' })],
          diary: [],
          chatHistory: [],
          logs: [{ type: 'system', text: `${person.name} is living their own day.`, id: Date.now() + Math.random() }],
          location: person.current_location || person.home || 'Unknown',
          gameTime: (when instanceof Date ? when : new Date()).toISOString(),
          contextPrompts: eraContextPrompts(year)
        });
      };

      const npcIdFor = (name) => `npc_${String(name || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 24)}`;

      const visibleCast = (selfName) => {
        const self = String(selfName || '').trim().toLowerCase();
        return (cityCastRef.current || []).filter(n => n?.name && String(n.name).trim().toLowerCase() !== self);
      };

      // ---- Add a brand-new character alongside existing ones (same save slot) ----
      const addNewEntity = (characterInfo, options = {}) => {
        // Freeze current if playing (unless caller asks for a clean matrix)
        const sourceEntities = options.baseEntities != null
          ? options.baseEntities
          : (entitiesRef.current || entities);
        let nextEntities = { ...(sourceEntities || {}) };
        if (!options.skipSnapshotCurrent && activeEntityId && charData) {
          nextEntities[activeEntityId] = snapshotEntity(liveState());
        }

        const life = options.lifeStart;
        const startYear = life ? life.profile.world.year : (Number(characterInfo.year || characterInfo.worldSettings?.year) || 2026);
        const whoName = `${characterInfo.firstName || ''} ${characterInfo.lastName || ''}`.trim();
        const adaptedItems = life ? characterInfo.items : adaptInventoryForYear(characterInfo.items || [], startYear, whoName);
        const initialInv = adaptedItems.map(i => {
          const name = typeof i === 'string' ? i : (i.name || "Item");
          const type = classifyItem(name, typeof i === 'object' ? i.type : null);
          const item = tagItem({
            name,
            type,
            desc: (life && i.desc) || "Starting gear",
            linksTo: typeof i === 'object' ? i.linksTo : undefined,
            deviceOwner: (type === 'device' || isPhoneItemName(name) || isComputerItemName(name)) ? whoName : undefined
          });
          item.image = itemImageDataUri(item);
          return item;
        });
        const phone = initialInv.find(i => i.type === 'device') || null;
        const eid = `ent_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        const saveId = options.saveId || activeSaveId || `save_${Date.now()}`;

        rememberWorld({ year: startYear, location: (life ? life.worldSettings?.startingLocation : null) || characterInfo.location || characterInfo.worldSettings?.startingLocation });
        const who = ensureNpcBackstory({
          name: whoName,
          role: characterInfo.backgroundDetails || characterInfo.backgroundId,
          appearance: characterInfo.appearance,
          backstory: characterInfo.backstory || characterInfo.backgroundDetails
        });
        let startPhone = phoneForPerson({
          ...who,
          name: who.name,
          deviceName: phone?.name || eraHandsetName(startYear, seedFromName(whoName)) || 'Feature Phone',
          current_location: characterInfo.location
        }, startYear);
        if (life) startPhone = personalizePhone(startPhone, life.profile, (n, i) => eraPhoneNumber(seedFromName(n + whoName), startYear, i + 2));
        if (phone) phone.devicePhoneData = deepClone(startPhone);
        const startWhen = life ? life.when : new Date(startYear, 9, 17, 8, 0, 0);
        const startLoc = characterInfo.location || 'City Limits';
        if (life && options.addToWorld) {
          const knownNames = new Set((cityCastRef.current || []).map(n => String(n?.name || '').toLowerCase()));
          cityCastRef.current = [...(cityCastRef.current || []), ...deepClone(life.people).filter(n => !knownNames.has(String(n.name).toLowerCase()))];
        } else if (life) {
          cityCastRef.current = deepClone(life.people);
        } else if (!cityCastRef.current.length || options.skipSnapshotCurrent) {
          cityCastRef.current = seedCityCast(startYear, whoName, startLoc, startWhen);
        }
        const cast = cityCastRef.current;
        cast.forEach(n => {
          const nid = npcIdFor(n.name);
          if (!nextEntities[nid]) nextEntities[nid] = shellFromNpc(n, startYear, startWhen);
        });
        const known = life ? [] : cast.slice(0, 3);
        known.forEach((n, i) => {
          if (!(startPhone.contacts || []).includes(n.name)) startPhone.contacts = [...(startPhone.contacts || []), n.name];
          startPhone.contactBook = startPhone.contactBook || [];
          if (!startPhone.contactBook.some(c => (c.name || c) === n.name)) {
            startPhone.contactBook.push({ name: n.name, number: eraPhoneNumber(seedFromName(n.name + whoName), startYear, i + 2) });
          }
        });
        if (phone) phone.devicePhoneData = deepClone(startPhone);
        let fresh = {
          charData: {
            ...characterInfo,
            backstory: characterInfo.backstory || who.backstory,
            personality: characterInfo.personality || who.personality,
            likes: characterInfo.likes || who.likes,
            dislikes: characterInfo.dislikes || who.dislikes,
            appearance: characterInfo.appearance || who.appearance,
            mood: characterInfo.mood || 'Steady',
            current_activity: 'Just arrived',
            clothing: characterInfo.clothing || eraClothing(characterInfo.occupation || characterInfo.backgroundId, startYear, seedFromName(whoName))
          },
          stats: { ...INITIAL_STATS, money: Number(characterInfo.money) || 0 },
          healthData: deepClone(INITIAL_HEALTH),
          inventory: initialInv,
          equippedDevice: phone,
          inVehicle: null,
          npcs: cast,
          phoneData: startPhone,
          skills: [
            enrichSkill({ name: 'Street Smarts', level: 'Novice' }),
            enrichSkill({ name: 'Observation', level: 'Novice' }),
            enrichSkill({ name: 'Survival', level: 'Novice' })
          ],
          diary: [],
          chatHistory: [],
          logs: [{ type: 'system', text: eraBootMessage(startYear, characterInfo.firstName), id: Date.now() }],
          location: characterInfo.location || "City Limits",
          gameTime: new Date(startYear, 9, 17, 8, 0, 0).toISOString(),
          contextPrompts: eraContextPrompts(startYear)
        };

        if (life) {
          fresh = {
            ...fresh,
            charData: { ...life.charData },
            stats: { ...INITIAL_STATS, ...life.stats },
            healthData: life.healthData,
            skills: life.skills.map(enrichSkill),
            diary: life.diary,
            gameTime: life.when.toISOString(),
            contextPrompts: life.contextPrompts
          };
        }
        nextEntities[eid] = deepClone(fresh);
        entitiesRef.current = nextEntities;
        setEntities(nextEntities);
        setActiveEntityId(eid);
        setActiveSaveId(saveId);
        setTimeout(() => {
          try { setCurrentImage(sceneFallbackDataUri(fresh.location, fresh.location)); } catch (_) {}
        }, 50);
        setTimeout(() => {
          const run = processCommandRef.current;
          if (run && life) {
            run(life.command, true);
          } else if (run) {
            run(
              `Initialize Game. Year: ${characterInfo.year || characterInfo.worldSettings?.year || 'present'}. Location: ${characterInfo.location}. World lore: ${characterInfo.worldSettings?.worldLore || 'none'}. Local lore: ${characterInfo.worldSettings?.localLore || 'none'}. Character: ${characterInfo.firstName} ${characterInfo.lastName}. Background: ${characterInfo.backgroundDetails || characterInfo.backgroundId}. People already living nearby: ${(cityCastRef.current || []).slice(0, 6).map(n => `${n.name} (${n.role}, ${n.current_activity} at ${n.current_location})`).join('; ')}. Describe the opening scene in visceral detail consistent with the year and lore. Do not use technology from a later year. Keep those people in their own lives.`,
              true
            );
          }
        }, 450);
        const nextWorld = life ? life.worldSettings : (characterInfo.worldSettings || window.__worldSettings || null);
        worldSettingsRef.current = nextWorld;
        applyEntityState(fresh, eid);
        setWorldYear(startYear);
        rememberWorld({ year: startYear, location: nextWorld?.startingLocation || characterInfo.location });
        setWorldSettings(nextWorld);
        setAppState('playing');
        saveGame({ ...fresh, activeEntityId: eid, entities: nextEntities, ...(life ? { worldSettings: life.worldSettings } : {}) }, saveId);
      };

      const startNewGame = (characterInfo) => {
        // Brand-new save slot with a single entity
        const saveId = `save_${Date.now()}`;
        setActiveSaveId(saveId);
        setEntities({});
        entitiesRef.current = {};
        setActiveEntityId(null);
        cityCastRef.current = [];
        addNewEntity(characterInfo, {
          saveId,
          baseEntities: {},
          skipSnapshotCurrent: true
        });
      };

      const loadGame = (save) => {
        worldSettingsRef.current = save.worldSettings || null;
        setActiveSaveId(save.id);
        // Prefer multi-entity map if present
        if (save.entities && typeof save.entities === 'object' && Object.keys(save.entities).length > 0) {
          const ents = deepClone(save.entities);
          setEntities(ents);
          const eid = save.activeEntityId && ents[save.activeEntityId]
            ? save.activeEntityId
            : Object.keys(ents)[0];
          setActiveEntityId(eid);
          const castMap = new Map();
          Object.values(ents).forEach(ent => {
            (ent?.npcs || []).forEach(n => {
              if (n?.name) castMap.set(String(n.name).toLowerCase(), n);
            });
            const who = `${ent?.charData?.firstName || ''} ${ent?.charData?.lastName || ''}`.trim();
            if (who) {
              castMap.set(who.toLowerCase(), {
                ...(castMap.get(who.toLowerCase()) || {}),
                name: who,
                role: ent.charData?.backgroundId || castMap.get(who.toLowerCase())?.role,
                appearance: ent.charData?.appearance,
                clothing: ent.charData?.clothing,
                current_location: ent.location,
                current_activity: ent.charData?.current_activity,
                mood: ent.charData?.mood,
                home: castMap.get(who.toLowerCase())?.home
              });
            }
          });
          const loadWorld = worldFromState({ gameTime: ents[eid]?.gameTime, worldSettings: save.worldSettings, charData: ents[eid]?.charData, location: ents[eid]?.location });
          cityCastRef.current = enrichCast(Array.from(castMap.values()), loadWorld);
          applyEntityState(ents[eid], eid);
          const loadedTime = ents[eid]?.gameTime ? new Date(ents[eid].gameTime) : null;
          if (loadedTime) setWorldYear(loadedTime.getFullYear());
        } else {
          // Legacy single-character save → wrap as one entity
          const eid = `ent_${save.id || Date.now()}`;
          const snap = snapshotEntity(save);
          setEntities({ [eid]: snap });
          setActiveEntityId(eid);
          const loadWorld = worldFromState({ gameTime: snap.gameTime, worldSettings: save.worldSettings, charData: snap.charData, location: snap.location });
          cityCastRef.current = enrichCast(Array.isArray(snap.npcs) ? snap.npcs : [], loadWorld);
          applyEntityState(snap, eid);
          if (snap.gameTime) setWorldYear(new Date(snap.gameTime).getFullYear());
        }
        worldSettingsRef.current = save.worldSettings || null;
        if (save.worldSettings) setWorldSettings(save.worldSettings);
        setAppState('playing');
        setTimeout(() => {
          setLogs(prev => [...(Array.isArray(prev) ? prev : []), {
            type: 'system',
            text: 'Welcome back to Lxfe. Your life continues where you left it.',
            id: Date.now() + Math.random()
          }]);
          try {
            const loc = (save.location) || (save.entities && save.activeEntityId && save.entities[save.activeEntityId]?.location) || location || 'City';
            generateSceneImage(`cinematic street photograph of ${loc}`, loc);
          } catch (_) {}
        }, 30);
      };

      const handleExport = () => {
        // Export full multi-entity package + next-version systems
        const frozen = { ...entities };
        if (activeEntityId) frozen[activeEntityId] = snapshotEntity(liveState());
        const payload = {
          id: activeSaveId,
          activeEntityId,
          entities: frozen,
          ...snapshotEntity(liveState()),
          livingEvents,
          reputationGraph,
          radioFrequencies,
          presencePlayers,
          evolvingSheet,
          campaignNotes,
          lastUpdated: Date.now(),
          version: 'next'
        };
        const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `Lxfe_${charData?.firstName || 'Save'}_${Date.now()}.json`;
        a.click();
        URL.revokeObjectURL(url);
      };

      const handleImport = (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = (ev) => {
          try {
            const parsed = JSON.parse(ev.target.result);
            // Basic validation: must look like an Lxfe save
            const looksValid = parsed && (
              parsed.entities ||
              parsed.charData ||
              parsed.stats ||
              parsed.location ||
              (Array.isArray(parsed) && parsed.some(s => s.entities || s.stats))
            );
            if (!looksValid) {
              alert('This file does not appear to be an Lxfe save.');
              return;
            }
            const toLoad = Array.isArray(parsed) ? parsed[0] : parsed;
            loadGame(toLoad);
            saveGame(toLoad, toLoad.id || `save_${Date.now()}`);
          } catch (err) {
            alert('Invalid Lxfe save file.');
          }
        };
        reader.readAsText(file);
      };

      const handleRandomLife = ({ year, location: place }) => {
        const lifeStart = buildRandomLifeStart({ year, location: place });
        const who = `${lifeStart.charData.firstName} ${lifeStart.charData.lastName}`;
        const handset = year >= 1870 ? eraHandsetName(year, seedFromName(who)) : null;
        const items = [...(handset ? [{ name: handset, type: 'device', desc: `${lifeStart.charData.firstName}'s ${handset}.` }] : []), ...lifeStart.items];
        const saveId = `save_${Date.now()}`;
        setActiveSaveId(saveId);
        setEntities({});
        entitiesRef.current = {};
        setActiveEntityId(null);
        cityCastRef.current = [];
        addNewEntity({ ...lifeStart.charData, items }, { saveId, baseEntities: {}, skipSnapshotCurrent: true, lifeStart });
      };

      // ========== UI BRANCHES ==========
      if (appState === 'menu') {
        return (
          <MainMenu
            saves={saves}
            onLoad={(save) => { if (apiReady) loadGame(save); }}
            onNew={() => {
              if (!apiReady) return;
              // Fresh save slot — do not fold into the previous life's entity matrix
              setEntities({});
              entitiesRef.current = {};
              setActiveEntityId(null);
              setActiveSaveId(null);
              setCharData(null);
              cityCastRef.current = [];
              setCreateTarget('new');
              setAppState('create');
            }}
            onRandom={() => { if (apiReady) setAppState('random'); }}
            onImport={handleImport}
            apiKeyPresent={!!apiKey || keyRev < 0}
            apiReady={apiReady}
            onApiReady={setApiReady}
            onSaveKey={(k) => { setApiKey(k); setKeyRev(n => n + 1); }}
            storagePersistent={safeStorage.isPersistent()}
          />
        );
      }
      if (appState === 'random') {
        return <RandomLifeSetup onStart={handleRandomLife} onCancel={() => setAppState('menu')} />;
      }
      if (appState === 'create') {
        const adding = createTarget === 'add' && Object.keys(entities).length > 0;
        const reserved = adding ? (cityCastRef.current || []).map(n => n?.name).filter(Boolean) : [];
        return (
          <LifeCreator
            reservedNames={reserved}
            lockedWorld={adding ? (worldSettings?.year ? { year: worldSettings.year, location: worldSettings.startingLocation || location } : null) : null}
            submitLabel={adding ? 'ADD TO THIS WORLD' : 'BEGIN LIFE'}
            onStart={(built) => {
              const lifeStart = startFromAuthored(built);
              const year = lifeStart.profile.world.year;
              const who = `${lifeStart.charData.firstName} ${lifeStart.charData.lastName}`;
              const handset = year >= 1870 ? eraHandsetName(year, seedFromName(who)) : null;
              const items = [...(handset ? [{ name: handset, type: 'device', desc: `${lifeStart.charData.firstName}'s ${handset}.` }] : []), ...lifeStart.items];
              if (adding) {
                addNewEntity({ ...lifeStart.charData, items }, { lifeStart, addToWorld: true });
              } else {
                const saveId = `save_${Date.now()}`;
                setActiveSaveId(saveId);
                setEntities({});
                entitiesRef.current = {};
                setActiveEntityId(null);
                cityCastRef.current = [];
                addNewEntity({ ...lifeStart.charData, items }, { saveId, baseEntities: {}, skipSnapshotCurrent: true, lifeStart });
              }
            }}
            onCancel={() => setAppState(adding && charData ? 'playing' : 'menu')}
          />
        );
      }

      // PLAYING
      const hudYear = gameTime instanceof Date ? gameTime.getFullYear() : 2026;
      const meter = (label, value, max, tone) => {
        const n = Number(value) || 0;
        const m = Math.max(1, Number(max) || 100);
        const pct = Math.max(0, Math.min(100, (n / m) * 100));
        const tap = label === 'HP' || label === 'Hunger' || label === 'Thirst'
          ? () => setActiveModal({ type: 'status' })
          : () => setActiveModal({ type: 'reputation' });
        return (
          <button type="button" className={`ss-meter ss-meter-${tone}`} title={`${label} ${n}`} onClick={tap}>
            <span>{label}</span>
            <i><b style={{ width: `${pct}%` }} /></i>
            <em>{Math.round(n)}</em>
          </button>
        );
      };
      return (
        <div className="ss-shell h-screen w-full text-[#d1d5db] flex flex-col overflow-hidden">
          <header className="ss-hud z-10 shrink-0 select-none">
            <div className="ss-hud-row">
              <button type="button" className="ss-mark" onClick={() => {
                try { saveGame({ ...snapshotEntity(liveState()), activeEntityId, entities: { ...(entitiesRef.current || entities), ...(activeEntityId ? { [activeEntityId]: snapshotEntity(liveState()) } : {}) } }, activeSaveId || undefined); } catch (_) {}
                setAppState('menu');
              }} title="Lxfe title screen">
                <img src="/favicon.svg" alt="Lxfe" />
              </button>
              <button type="button" className="ss-clock" onClick={() => setActiveModal({ type: 'timeskip' })} title="Skip time">
                <b>{gameTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} · {hudYear < 0 ? `${Math.abs(hudYear)} BCE` : hudYear}</b>
                <span>{gameTime.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })}</span>
              </button>
              <button type="button" className="ss-where" onClick={() => setActiveModal({ type: 'scene' })} title="View scene">
                <span>Location</span>
                <b>{location}</b>
              </button>
              <div className="ss-vitals">
                {meter('HP', stats.hp, stats.maxHp || 100, 'hp')}
                {meter('Hunger', stats.hunger, 100, 'hunger')}
                {meter('Thirst', stats.thirst, 100, 'thirst')}
                {meter('Heat', stats.heat || 0, 100, 'heat')}
              </div>
              <button type="button" className="ss-cash" onClick={() => setActiveModal({ type: 'inventory' })} title="Open inventory">
                {hudYear < 1800 ? `${Math.round(stats.money || 0)} coin` : `$${Number(stats.money || 0).toFixed(2)}`}
              </button>
              <button
                type="button"
                className="ss-who"
                onClick={() => setActiveModal({ type: 'entities' })}
                title="Switch character"
              >
                <span>Playing</span>
                <b>{[charData?.firstName, charData?.lastName].filter(Boolean).join(' ') || 'You'}</b>
              </button>
            </div>
            <div className="ss-strip">
              <div className="ss-strip-scroll">
              <button type="button" className="ss-chip" onClick={() => setActiveModal({ type: 'scan' })}>{weather?.icon || '☁'} {weather?.label || 'Overcast'}</button>
              <button type="button" className="ss-chip ss-chip-quiet" title="Who is here" onClick={() => setActiveModal({ type: 'presence' })}>Nearby {footTraffic || 0}</button>
              <button type="button" className="ss-chip" onClick={() => setActiveModal({ type: 'reputation' })}>Police {factions.lcpd || 0}</button>
              <button type="button" className="ss-chip" onClick={() => setActiveModal({ type: 'reputation' })}>Gangs {factions.gangs || 0}</button>
              <button type="button" className="ss-chip" onClick={() => setActiveModal({ type: 'reputation' })}>Corp {factions.corporate || 0}</button>
              {(consequences || []).length > 0 && (
                <button type="button" className="ss-chip" onClick={() => setActiveModal({ type: 'consequences' })}>Open threads {consequences.length}</button>
              )}
              <button type="button" className="ss-feed" onClick={() => setActiveModal({ type: 'scan' })}>
                <span>{hudYear < 1900 ? 'Word' : hudYear < 2000 ? 'Wire' : hudYear < 2030 ? 'Scan' : 'Feed'}</span>
                <em>{(ambientFeed && ambientFeed.length) ? ambientFeed[tickerIdx % ambientFeed.length]?.text : 'The world is moving around you.'}</em>
              </button>
              {radioLine && (
                <button type="button" className="ss-feed ss-feed-radio" onClick={() => setActiveModal({ type: 'scan', focus: 'radio' })}>
                  <span>Radio</span>
                  <em>{radioLine}</em>
                </button>
              )}
              </div>
              <div className="ss-tools">
                <button type="button" className="ss-tools-btn" aria-expanded={toolsOpen} onClick={() => setToolsOpen(v => !v)}>Tools</button>
                {toolsOpen && (
                  <div className="ss-tools-menu" role="menu">
                    <button type="button" onClick={() => { setToolsOpen(false); setActiveModal({ type: 'scene' }); }}>Scene</button>
                    <button type="button" onClick={() => { setToolsOpen(false); setActiveModal({ type: 'sleep' }); }}>Rest</button>
                    <button type="button" onClick={() => { setToolsOpen(false); setActiveModal({ type: 'evidence' }); }}>Case files</button>
                    <button type="button" onClick={() => { setToolsOpen(false); setActiveModal({ type: 'living' }); }}>Living world</button>
                    <button type="button" onClick={() => { setToolsOpen(false); setActiveModal({ type: 'reputation' }); }}>Reputation</button>
                    <button type="button" onClick={() => { setToolsOpen(false); setActiveModal({ type: 'consequences' }); }}>Timeline</button>
                    <button type="button" onClick={() => { setToolsOpen(false); setActiveModal({ type: 'radio' }); }}>Radio</button>
                    <button type="button" onClick={() => { setToolsOpen(false); setActiveModal({ type: 'presence' }); }}>Who is here</button>
                    <button type="button" onClick={() => { setToolsOpen(false); setActiveModal({ type: 'sheet' }); }}>Character sheet</button>
                    <button type="button" onClick={() => { setToolsOpen(false); setActiveModal({ type: 'scan' }); }}>Surroundings</button>
                    <button type="button" onClick={() => { setToolsOpen(false); setWorldBuilderMode(!worldBuilderMode); }}>{worldBuilderMode ? 'Builder on' : 'World builder'}</button>
                    {conversation?.active && (
                      <button type="button" onClick={() => { setToolsOpen(false); setActiveModal({ type: 'conversation' }); }}>Conversation</button>
                    )}
                    <button type="button" onClick={() => {
                      setToolsOpen(false);
                      const eid = activeEntityId || `ent_${Date.now()}`;
                      if (!activeEntityId) setActiveEntityId(eid);
                      const snap = snapshotEntity(liveState());
                      const nextEntities = { ...entities, [eid]: snap };
                      setEntities(nextEntities);
                      saveGame({ ...snap, activeEntityId: eid, entities: nextEntities });
                    }}>{saveStatus === 'saving' ? 'Saving…' : saveStatus === 'saved' ? 'Saved' : 'Save life'}</button>
                    <button type="button" onClick={() => { setToolsOpen(false); handleExport(); }}>Export Lxfe save</button>
                    <button type="button" onClick={() => {
                      setToolsOpen(false);
                      try { saveGame(liveState(), activeSaveId || undefined); } catch (_) {}
                      setAppState('menu');
                    }}>Exit to title</button>
                  </div>
                )}
              </div>
              {!safeStorage.isPersistent() && (
                <span className="ss-chip" title="Storage is memory-only this session">Memory only</span>
              )}
            </div>
            {trackedQuestId && (quests || []).find(q => q.id === trackedQuestId && q.status === 'active') && (
              <button
                onClick={() => setActiveModal({ type: 'quests' })}
                className="ss-tracked"
              >
                Tracked · {(quests.find(q => q.id === trackedQuestId) || {}).title}
              </button>
            )}
            {groundHere().length > 0 && (
              <div className="ss-ground">
                <span>On the ground</span>
                {groundHere().slice(0, 4).map((g, i) => (
                  <button key={g.id || i} type="button" onClick={() => pickupItemLocal(g)}>Take {g.name}</button>
                ))}
                {groundHere().length > 4 && <span>+{groundHere().length - 4}</span>}
              </div>
            )}
            {apiError && (
              <div className="text-red-400 text-[10px] bg-red-950/40 border border-red-900 rounded px-2 py-1 flex items-center justify-between gap-2">
                <span className="truncate">{apiError.slice(0, 90)}</span>
                <div className="flex gap-2 shrink-0">
                  {lastCommandRef.current && (
                    <button type="button" className="underline text-yellow-300" onClick={() => processCommand(lastCommandRef.current, lastCommandSystemRef.current)}>retry</button>
                  )}
                  <button type="button" className="underline text-red-300" onClick={() => setApiError(null)}>dismiss</button>
                </div>
              </div>
            )}
          </header>

          {/* Main: taller scene on mobile + readable terminal */}
          <main className="flex-1 min-h-0 flex flex-col relative overflow-hidden">
            <div className="ss-scene w-full bg-black relative overflow-hidden" onClick={() => setActiveModal({ type: 'scene' })} role="button" tabIndex={0}>
              <img
                src={currentImage || sceneFallbackDataUri(location, location)}
                className="w-full h-full object-cover"
                alt=""
                onError={(e) => {
                  e.target.onerror = null;
                  e.target.src = sceneFallbackDataUri(location || 'Street', location || 'street');
                }}
              />
              {/* Day/night + weather tint overlay */}
              <div
                className="absolute inset-0 pointer-events-none"
                style={{
                  background: (() => {
                    const h = gameTime instanceof Date ? gameTime.getHours() : 12;
                    const night = (h >= 20 || h < 6) ? 'rgba(5,10,30,0.45)' : (h >= 6 && h < 8) || (h >= 17 && h < 20) ? 'rgba(40,25,10,0.25)' : 'transparent';
                    const w = weather?.tint || 'transparent';
                    return `linear-gradient(180deg, ${night}, ${w})`;
                  })()
                }}
              />
              <div className="ss-scene-caption">
                {String(location || 'Unknown')} · {weather?.label || 'Overcast'}
              </div>
              <div className="ss-here" onClick={e => e.stopPropagation()}>
                {peopleAt(npcs, location).slice(0, 3).map(n => (
                  <button key={n.name} type="button" onClick={() => { setActiveModal({ type: 'status', npc: n.name }); }}>
                    <b>{n.name}</b>
                    <span>{n.current_activity}</span>
                  </button>
                ))}
                {peopleAt(npcs, location).length === 0 && (
                  <button type="button" onClick={() => setActiveModal({ type: 'presence' })}>Look for people nearby</button>
                )}
              </div>
              {isGeneratingImage && (
                <div className="absolute bottom-1 right-2 text-[9px] text-blue-400 font-bold tracking-widest bg-black/60 px-2 py-1 rounded animate-pulse z-20">
                  RENDERING...
                </div>
              )}
              {isProcessing && !isGeneratingImage && (
                <div className="absolute inset-0 bg-black/35 flex items-center justify-center z-20 pointer-events-none">
                  <div className="w-7 h-7 border-2 border-blue-500 border-t-transparent rounded-full animate-spin"></div>
                </div>
              )}
            </div>

            <div className="ss-log flex-1 overflow-y-auto custom-scrollbar">
              {logs.filter(log => !/Nothing was invented locally|Groq rejected this key|This life is paused until Groq responds/i.test(String(log?.text || ''))).map((log) => {
                const hit = (npcs || []).find(n => n?.name && String(log.text || '').includes(n.name));
                return (
                  <button
                    key={log.id}
                    type="button"
                    className={`ss-line ss-line-${log.type || 'narrative'} text-left`}
                    onClick={() => {
                      if (hit) setActiveModal({ type: 'status', npc: hit.name });
                      else setActiveModal({ type: 'scene' });
                    }}
                  >
                    {log.type === 'player' ? log.text : <div className="ss-prose">{log.text}</div>}
                  </button>
                );
              })}
              {isProcessing && <div className="ss-line ss-line-system">Life is unfolding…</div>}
              <div ref={logEndRef} />
            </div>

            {/* Modals */}
            {activeModal && (
              <div className="ss-modal absolute inset-0 bg-black/90 z-40 flex items-center justify-center p-2 backdrop-blur-sm" onClick={() => setActiveModal(null)}>
                <div className={`bg-[#111827] border border-[#374151] w-full max-w-lg max-h-[90vh] rounded-lg overflow-hidden shadow-2xl flex flex-col ${activeModal.type === 'device' ? 'ss-panel-device' : activeModal.type === 'status' ? 'ss-panel-profile' : ''}`} onClick={e => e.stopPropagation()}>
                  {activeModal.type !== 'device' && <div className="border-b border-[#374151] p-3 flex justify-between items-center bg-[#111827] shrink-0">
                    <h2 className="font-bold text-white uppercase tracking-wider text-sm">
                      {activeModal.type === 'status' && 'Life Profile'}
                      {activeModal.type === 'inventory' && 'Inventory'}
                      {activeModal.type === 'device' && 'Device OS'}
                      {activeModal.type === 'timeskip' && 'Pass Time'}
                      {activeModal.type === 'sleep' && 'Sleep / Rest'}
                      {activeModal.type === 'evidence' && 'Case Files'}
                      {activeModal.type === 'entities' && 'Lives in This World'}
                      {activeModal.type === 'quests' && 'Quest Log'}
                      {activeModal.type === 'conversation' && 'Conversation'}
                      {activeModal.type === 'scan' && 'Surroundings'}
                      {activeModal.type === 'scene' && 'Current Scene'}
                      {activeModal.type === 'living' && 'Living World'}
                      {activeModal.type === 'reputation' && 'Reputation'}
                      {activeModal.type === 'radio' && 'Radio'}
                      {activeModal.type === 'presence' && 'Who Is Here'}
                      {activeModal.type === 'sheet' && 'Character Sheet'}
                      {activeModal.type === 'consequences' && 'Timeline'}
                    </h2>
                    <button onClick={() => setActiveModal(null)} className="text-gray-400 hover:text-white bg-gray-800 rounded-full w-7 h-7 flex items-center justify-center">✕</button>
                  </div>}
                  {activeModal.type === 'device' && (
                    <button type="button" className="ss-phone-close" onClick={() => setActiveModal(null)}>Close</button>
                  )}
                  <div className="flex-1 overflow-y-auto custom-scrollbar bg-[#050505]">
                    {activeModal.type === 'status' && (
                      <ProfileView
                        charData={charData}
                        stats={stats}
                        healthData={healthData}
                        npcs={npcs}
                        skills={skills}
                        diary={diary}
                        location={location}
                        gameTime={gameTime}
                        institutions={civicFor(worldFromState({ gameTime, worldSettings, charData, location }), worldSettings?.institutions)}
                        onCallNpc={(name) => {
                          setActiveModal(null);
                          processCommand(`[PHONE] Player calls ${name}`, false);
                        }}
                        onTextNpc={(name) => {
                          setActiveModal({ type: 'device', tab: 'phone' });
                          processCommand(`[PHONE INTERFACE] Player opens messages to contact ${name}`, true, true);
                        }}
                        onSwitchNpc={(npc) => switchToNpc(npc)}
                        onTalkNpc={(name) => startConversation([name])}
                        onGoNpc={(n) => { setActiveModal(null); processCommand(`Go to ${n.current_location} to find ${n.name}, who is ${n.current_activity}`); }}
                        onLookPlace={() => setActiveModal({ type: 'scene' })}
                        onLookSelf={() => setActiveModal({ type: 'sheet' })}
                        initialNpc={activeModal.npc || null}
                        onBorrowDevice={(npc) => {
                          if (!npc?.name) return;
                          const year = gameTime instanceof Date ? gameTime.getFullYear() : 2026;
                          const oKey = npc.name.trim().toLowerCase();
                          const ents = entitiesRef.current || entities || {};
                          const eid = Object.keys(ents).find(id => {
                            const n = `${ents[id]?.charData?.firstName || ''} ${ents[id]?.charData?.lastName || ''}`.trim().toLowerCase();
                            return n === oKey;
                          });
                          let handset = null;
                          let phoneDump = null;
                          if (eid && ents[eid]) {
                            const shell = ents[eid];
                            handset = (shell.inventory || []).find(i => (i.tags || []).includes('device') || i.type === 'device')
                              || shell.equippedDevice
                              || makeOwnedHandset(npc.name, year, seedFromName(npc.name));
                            phoneDump = deepClone(shell.phoneData || handset.devicePhoneData || phoneForPerson({
                              ...ensureNpcBackstory(npc),
                              deviceName: handset.name
                            }, year));
                            // Remove from their inventory while borrowed
                            const nextShell = {
                              ...shell,
                              inventory: (shell.inventory || []).filter(i => (i.id || i.name) !== (handset.id || handset.name)),
                              equippedDevice: shell.equippedDevice && (shell.equippedDevice.id === handset.id || shell.equippedDevice.name === handset.name)
                                ? null
                                : shell.equippedDevice
                            };
                            const nextEnts = { ...ents, [eid]: nextShell };
                            entitiesRef.current = nextEnts;
                            setEntities(nextEnts);
                          } else {
                            handset = makeOwnedHandset(npc.name, year, seedFromName(npc.name));
                            phoneDump = phoneForPerson({
                              ...ensureNpcBackstory(npc),
                              deviceName: handset.name,
                              current_location: npc.current_location
                            }, year);
                          }
                          handset = tagItem({
                            ...handset,
                            deviceOwner: npc.name,
                            devicePhoneData: phoneDump,
                            desc: `${npc.name}'s ${handset.name} (borrowed)`
                          });
                          handset.image = itemImageDataUri(handset);
                          setInventoryLive(prev => {
                            const list = prev || [];
                            if (list.some(i => i.deviceOwner === npc.name && i.name === handset.name)) return list;
                            return [...list, handset];
                          });
                          setEquippedDevice(handset);
                          liveRef.current = { ...liveRef.current, equippedDevice: handset };
                          addLog('system', `Took ${handset.name} from ${npc.name}. Their data is on this device.`);
                          setActiveModal({ type: 'device', tab: 'phone' });
                          processCommand(
                            `[ITEM STEAL] Player takes ${npc.name}'s ${handset.name} and equips it. Device data belongs to ${npc.name}, not the player.`,
                            true,
                            true
                          );
                        }}
                      />
                    )}
                    {activeModal.type === 'inventory' && (
                      <InventoryView
                        inventory={inventory}
                        equippedDevice={equippedDevice}
                        inVehicle={inVehicle}
                        groundItems={groundHere()}
                        nearbyPeople={(npcs || []).filter(n => n?.name && !n.deceased).map(n => n.name)}
                        onPickup={pickupItemLocal}
                        onUse={useItemLocal}
                        onDrop={dropItemLocal}
                        onGive={giveItemLocal}
                        onEquip={(item) => {
                          const t = classifyItem(item.name, item.type);
                          if (t === 'device') {
                            // Prefer embedded owner dump when opening a borrowed/stolen device
                            let ready = item;
                            if (!item.devicePhoneData && item.deviceOwner) {
                              const resolved = resolvePhoneForDevice(item);
                              ready = { ...item, devicePhoneData: deepClone(resolved) };
                              setInventoryLive(prev => (prev || []).map(i => (
                                (item.id && i.id === item.id) || i.name === item.name ? ready : i
                              )));
                            }
                            setEquippedDevice(ready);
                            liveRef.current = { ...liveRef.current, equippedDevice: ready };
                            setActiveModal({ type: 'device', tab: isComputerItemName(ready.name) ? 'phone' : 'phone' });
                          }
                        }}
                        onEnterVehicle={(item) => {
                          // Require matching car key if any car_key exists that links elsewhere
                          const keys = (inventory || []).filter(i => (tagItem(i).tags || []).includes('car_key'));
                          if (keys.length) {
                            const match = keys.find(k => !k.linksTo || String(item.name).toLowerCase().includes(String(k.linksTo).toLowerCase()) || String(k.linksTo).toLowerCase().includes(String(item.name).toLowerCase()));
                            if (!match && keys.some(k => k.linksTo)) {
                              addLog('system', `You need the right car key for ${item.name}.`);
                              processCommand(`[VEHICLE] Player tries to enter ${item.name} without the matching key.`, true);
                              return;
                            }
                          }
                          setInVehicle(item);
                          liveRef.current = { ...liveRef.current, inVehicle: item };
                          setActiveModal({ type: 'device', tab: 'vehicle' });
                        }}
                        onExitVehicle={() => {
                          setInVehicle(null);
                          liveRef.current = { ...liveRef.current, inVehicle: null };
                          if (findPhone()) setActiveModal({ type: 'device', tab: 'phone' });
                          else setActiveModal(null);
                        }}
                      />
                    )}
                    {activeModal.type === 'quests' && (
                      <QuestLogView
                        quests={quests}
                        trackedQuestId={trackedQuestId}
                        onTrack={(id) => {
                          setTrackedQuestId(id);
                          setQuests(prev => (prev || []).map(q => ({ ...q, tracked: q.id === id })));
                        }}
                        onClose={() => {
                          setActiveModal(null);
                          processCommand('Look for paid work, a favor, or a job on this street');
                        }}
                      />
                    )}
                    {activeModal.type === 'conversation' && (
                      <ConversationView
                        conversation={conversation}
                        charData={charData}
                        npcs={npcs}
                        stats={stats}
                        healthData={healthData}
                        isProcessing={isProcessing}
                        onSend={sendConversationLine}
                        onEnd={endConversation}
                      />
                    )}
                    {activeModal.type === 'device' && (
                      <DeviceOSShell
                        phone={findPhone()}
                        vehicle={inVehicle}
                        initialTab={activeModal.tab || (inVehicle ? 'vehicle' : 'phone')}
                        phoneData={resolvePhoneForDevice(findPhone(), phoneData)}
                        setPhoneData={setPhoneDataForActiveDevice}
                        charData={charData}
                        location={location}
                        gameTime={gameTime}
                        worldYear={gameTime.getFullYear()}
                        npcs={npcs}
                        stats={stats}
                        setStats={setStatsLive}
                        onExitVehicle={() => {
                          setInVehicle(null);
                          liveRef.current = { ...liveRef.current, inVehicle: null };
                        }}
                        onAction={(cmd, keep) => processCommand(cmd, false, keep)}
                        onBrowsePage={browseWebsite}
                        phoneBeat={phoneBeat}
                        apiError={apiError}
                      />
                    )}
                    {activeModal.type === 'timeskip' && (
                      <TimeSkipPanel
                        gameTime={gameTime}
                        onSkip={(targetDate, note) => {
                          setActiveModal(null);
                          const from = gameTime.toISOString();
                          const to = targetDate.toISOString();
                          const deltaMs = targetDate.getTime() - gameTime.getTime();
                          const dir = deltaMs >= 0 ? 'forward' : 'backward';
                          const days = Math.abs(Math.round(deltaMs / 86400000));
                          const oldYear = gameTime instanceof Date ? gameTime.getFullYear() : 2026;
                          const newYear = targetDate.getFullYear();
                          if (Math.abs(newYear - oldYear) >= 5) {
                            const who = selfDisplayName();
                            const remapDevice = (dev) => {
                              if (!dev?.name) return dev;
                              const nextName = adaptItemNameForYear(dev.name, newYear, seedFromName(who + String(dev.name)));
                              if (!nextName || nextName === dev.name) return { ...dev };
                              return tagItem({ ...dev, name: nextName, desc: `${dev.desc || ''}`.replace(dev.name, nextName) || `Era kit (${newYear})` });
                            };
                            setInventoryLive(prev => (prev || []).map(i => {
                              if (!((i.tags || []).includes('device') || i.type === 'device')) return i;
                              return remapDevice(i);
                            }));
                            setEquippedDevice(prev => (prev ? remapDevice(prev) : prev));
                            if (liveRef.current.equippedDevice) {
                              liveRef.current = { ...liveRef.current, equippedDevice: remapDevice(liveRef.current.equippedDevice) };
                            }
                            addLog('system', `Year jump ${oldYear} → ${newYear}: devices remapped to era-correct kit.`);
                          }
                          liveRef.current = { ...liveRef.current, gameTime: targetDate };
                          setGameTime(targetDate);
                          setWorldYear(newYear);
                          const boot = eraBootMessage(newYear, charData?.firstName);
                          const nextLogs = (liveRef.current.logs || logs || []).map(line => (
                            /Identity confirmed\. Welcome|Lxfe begins\. Welcome/.test(String(line?.text || ''))
                              ? { ...line, text: boot }
                              : line
                          ));
                          liveRef.current = { ...liveRef.current, logs: nextLogs, gameTime: targetDate };
                          setLogs(nextLogs);
                          try { worldPulse(Math.max(8, Math.abs(deltaMs) / 60000), targetDate, { silent: true, spendNeeds: true }); } catch (_) {}
                          processCommand(
                            `[TIME SKIP ${dir.toUpperCase()}] Player jumps from ${from} to ${to} (${days} days ${dir}). ${note || ''}
CRITICAL: Use everything you know about the world, all established entities, their networks, jobs, relationships, health, and open storylines.
Generate what plausibly happened during the gap (or what is undone / still true if jumping backward).
Update npc_updates for EVERY known person with their new location, activity, demeanor, health, and notes reflecting the elapsed (or reversed) time.
Update quests, factions, inventory if time would change them, and the player's situation.
SYNC: Tech, devices, money, slang, and daily life must match ${newYear}. No anachronisms.
Then narrate where the player is now and what the world looks like in ${newYear}.`,
                            true
                          );
                        }}
                      />
                    )}
                    {activeModal.type === 'sleep' && (
                      <div className="p-4 space-y-2">
                        <p className="text-[11px] text-gray-500 mb-2">Where do you rest? Risk, recovery, and morning events differ.</p>
                        {SLEEP_OPTIONS.map(opt => (
                          <button
                            key={opt.id}
                            onClick={() => {
                              setActiveModal(null);
                              if (opt.id === 'motel' && (stats.money || 0) < 40) {
                                addLog('system', 'Not enough cash for a motel ($40).');
                                return;
                              }
                              if (opt.id === 'vehicle' && !inVehicle && !findVehicle()) {
                                addLog('system', 'No vehicle available to sleep in.');
                                return;
                              }
                              setStatsLive(s => ({
                                ...(s || {}),
                                money: opt.id === 'motel' ? Math.max(0, Number(s?.money || 0) - 40) : Number(s?.money || 0),
                                hp: Math.min(s?.maxHp || 100, (s?.hp || 0) + opt.heal),
                                hunger: Math.min(100, (s?.hunger || 0) + 8),
                                thirst: Math.min(100, (s?.thirst || 0) + 10)
                              }));
                              processCommand(
                                `SYSTEM: Player sleeps - option "${opt.label}" (${opt.hours}h). Risk: ${opt.risk}. Note: ${opt.note}. Location: ${location}. Apply realistic morning outcome, any theft/patrol/contact events, and advance time ~${opt.hours * 60} minutes.`,
                                true
                              );
                            }}
                            className="w-full text-left bg-gray-900 border border-gray-800 hover:border-blue-700 rounded-lg p-3"
                          >
                            <div className="flex justify-between items-center">
                              <span className="font-bold text-sm text-white">{opt.label}</span>
                              <span className={`text-[10px] font-bold ${opt.risk === 'High' ? 'text-red-400' : opt.risk === 'Med' ? 'text-amber-400' : 'text-green-400'}`}>{opt.risk} risk</span>
                            </div>
                            <div className="text-[10px] text-gray-500 mt-1">+{opt.heal} HP · ~{opt.hours}h · {opt.note}</div>
                          </button>
                        ))}
                      </div>
                    )}
                    {activeModal.type === 'scene' && (
                      <div className="flex flex-col h-full bg-black">
                        <img
                          src={currentImage || sceneFallbackDataUri(location, location)}
                          className="w-full h-64 object-cover"
                          alt="Scene"
                          onError={(e) => { e.target.onerror = null; e.target.src = sceneFallbackDataUri(location || 'Street', 'fallback'); }}
                        />
                        <div className="p-3 text-xs text-gray-400">
                          <div className="text-cyan-400 font-bold text-[10px] uppercase mb-1">Around you</div>
                          {location} · {weather?.label}
                        </div>
                        <div className="p-3 space-y-2">
                          {peopleAt(npcs, location).map(n => (
                            <div key={n.name} className="flex gap-2">
                              <button type="button" className="flex-1 text-left bg-gray-900 border border-gray-800 rounded px-2 py-2 text-xs text-white" onClick={() => startConversation([n.name])}>Talk to {n.name}</button>
                              <button type="button" className="bg-blue-900/40 border border-blue-800 text-blue-200 text-xs px-2 rounded" onClick={() => setActiveModal({ type: 'status', npc: n.name })}>Profile</button>
                            </div>
                          ))}
                          {groundHere().slice(0, 4).map(g => (
                            <button key={g.id || g.name} type="button" className="w-full text-left bg-amber-950/30 border border-amber-900/40 rounded px-2 py-2 text-xs text-amber-100" onClick={() => pickupItemLocal(g)}>Take {g.name}</button>
                          ))}
                        </div>
                        <div className="p-3 flex gap-2">
                          <button
                            onClick={() => {
                              setActiveModal(null);
                              processCommand('Look around carefully and describe the current scene in detail');
                            }}
                            className="flex-1 bg-blue-900/40 border border-blue-800 text-blue-200 text-xs py-2 rounded"
                          >Describe scene</button>
                          <button onClick={() => setActiveModal(null)} className="flex-1 bg-gray-800 text-gray-300 text-xs py-2 rounded">Close</button>
                        </div>
                      </div>
                    )}
                    {activeModal.type === 'scan' && (
                      <div className="p-4 space-y-4 text-sm">
                        <div className="grid grid-cols-2 gap-2 text-[11px]">
                          <div className="bg-gray-900 border border-gray-800 rounded p-2">
                            <div className="text-gray-500 text-[9px] uppercase">Weather</div>
                            <div className="text-sky-300 font-bold">{weather?.icon} {weather?.label}</div>
                          </div>
                          <div className="bg-gray-900 border border-gray-800 rounded p-2">
                            <div className="text-gray-500 text-[9px] uppercase">Foot traffic</div>
                            <div className="text-gray-200 font-bold">{footTraffic} nearby</div>
                          </div>
                          <div className="bg-gray-900 border border-gray-800 rounded p-2 col-span-2">
                            <div className="text-gray-500 text-[9px] uppercase">Location</div>
                            <div className="text-blue-300 font-bold">{location}</div>
                          </div>
                        </div>
                        {bodyAlert && (
                          <div className="bg-amber-950/40 border border-amber-900/50 rounded p-2 text-amber-200 text-xs">
                            <div className="font-bold text-[10px] uppercase mb-1">Body status</div>
                            {bodyAlert}
                            <div className="flex flex-wrap gap-1 mt-2">
                              <button disabled={isProcessing} onClick={() => { setActiveModal(null); processCommand('Find food nearby and eat something'); }} className="text-[10px] bg-amber-900/50 px-2 py-1 rounded border border-amber-800">Find food</button>
                              <button disabled={isProcessing} onClick={() => { setActiveModal(null); processCommand('Find clean water or a drink and hydrate'); }} className="text-[10px] bg-amber-900/50 px-2 py-1 rounded border border-amber-800">Find water</button>
                              <button disabled={isProcessing} onClick={() => { setActiveModal(null); processCommand('Lay low and reduce heat without drawing attention'); }} className="text-[10px] bg-amber-900/50 px-2 py-1 rounded border border-amber-800">Lay low</button>
                            </div>
                          </div>
                        )}
                        {radioLine && (
                          <div className="bg-green-950/30 border border-green-900/40 rounded p-2 text-green-300 text-xs italic">
                            <div className="font-bold text-[10px] uppercase not-italic text-green-500 mb-1">Radio bleed</div>
                            {radioLine}
                            <div className="mt-2">
                              <button disabled={isProcessing} onClick={() => { setActiveModal(null); processCommand('Listen carefully to the radio chatter and note anything useful'); }} className="text-[10px] bg-green-900/40 px-2 py-1 rounded border border-green-800 not-italic">Focus on the radio</button>
                            </div>
                          </div>
                        )}
                        {(streetEvents || []).length > 0 && (
                          <div>
                            <div className="text-[10px] text-pink-400 font-bold uppercase mb-1">Happening nearby</div>
                            <div className="space-y-1.5">
                              {streetEvents.map(ev => (
                                <div key={ev.id} className="bg-pink-950/30 border border-pink-900/40 rounded p-2">
                                  <div className="text-xs text-pink-100">{ev.text}</div>
                                  <div className="flex gap-1 mt-1.5 flex-wrap">
                                    <button disabled={isProcessing} onClick={() => { setActiveModal(null); processCommand(ev.action || ev.text); setStreetEvents(p => p.filter(x => x.id !== ev.id)); }} className="text-[10px] bg-pink-900/50 px-2 py-1 rounded border border-pink-800">Engage</button>
                                    <button disabled={isProcessing} onClick={() => { setActiveModal(null); processCommand(`Watch from a distance: ${ev.text}`); }} className="text-[10px] bg-gray-800 px-2 py-1 rounded border border-gray-700">Watch only</button>
                                    <button onClick={() => setStreetEvents(p => p.filter(x => x.id !== ev.id))} className="text-[10px] text-gray-500 px-2 py-1">Ignore</button>
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                        {(nearbyBusinesses || []).length > 0 && (
                          <div>
                            <div className="text-[10px] text-indigo-400 font-bold uppercase mb-1">Nearby</div>
                            <div className="space-y-1">
                              {nearbyBusinesses.map((b, i) => (
                                <button
                                  key={i}
                                  disabled={isProcessing}
                                  onClick={() => { setActiveModal(null); processCommand(`Go to ${b.name} (${b.kind})${b.open ? '' : ' even if it looks closed'}`); }}
                                  className="w-full text-left text-xs bg-indigo-950/30 border border-indigo-900/40 rounded px-2 py-1.5 text-indigo-100"
                                >
                                  {b.kind}: {b.name} {b.open ? '' : '· closed'}
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                        <div>
                          <div className="text-[10px] text-cyan-400 font-bold uppercase mb-1">Scanner feed</div>
                          <div className="space-y-1.5 max-h-48 overflow-y-auto custom-scrollbar">
                            {(ambientFeed || []).length === 0 && <div className="text-gray-600 text-xs">No traffic yet.</div>}
                            {(ambientFeed || []).map((a, i) => (
                              <button
                                key={a.id || i}
                                disabled={isProcessing}
                                onClick={() => {
                                  setActiveModal(null);
                                  processCommand(`Investigate this scanner hit: "${a.text}" - look into it from where I am`);
                                }}
                                className="w-full text-left bg-gray-900 border border-gray-800 hover:border-cyan-800 rounded px-2 py-1.5"
                              >
                                <div className="text-[9px] text-gray-500">{a.time || '-'}</div>
                                <div className="text-xs text-cyan-100 leading-snug">{a.text}</div>
                                <div className="text-[9px] text-cyan-600 mt-0.5">Tap to investigate →</div>
                              </button>
                            ))}
                          </div>
                        </div>
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          <button disabled={isProcessing} onClick={() => { setActiveModal(null); processCommand('Look around carefully and note people, exits, cameras, and anything odd'); }} className="text-[10px] bg-blue-900/40 border border-blue-800 text-blue-200 px-2 py-1.5 rounded">Survey area</button>
                          <button disabled={isProcessing} onClick={() => { setActiveModal(null); processCommand('Check my phone for new messages, calls, and notifications'); }} className="text-[10px] bg-blue-900/40 border border-blue-800 text-blue-200 px-2 py-1.5 rounded">Check phone</button>
                          <button disabled={isProcessing} onClick={() => { setActiveModal(null); processCommand('Find cover and wait five minutes while watching the street'); }} className="text-[10px] bg-gray-800 border border-gray-700 text-gray-300 px-2 py-1.5 rounded">Wait & watch</button>
                        </div>
                      </div>
                    )}
                    {activeModal.type === 'living' && (
                      <div className="p-4 space-y-3 text-sm">
                        <h3 className="text-emerald-400 font-bold">Living World</h3>
                        <p className="text-xs text-gray-400">Events that happened while you were away or in the background.</p>
                        <div className="space-y-2 max-h-40 overflow-y-auto">
                          {livingEvents.filter(e => e?.text && !(npcs || []).some(n => n?.name && String(e.text).startsWith(`${n.name} is `))).length === 0 && <div className="text-gray-600">People are already out living their day.</div>}
                          {livingEvents.filter((e, i, arr) => e?.text && arr.findIndex(x => x?.text === e.text) === i).filter(e => {
                            const who = (npcs || []).find(n => n?.name && String(e.text).startsWith(`${n.name} is `));
                            return !who;
                          }).map((e, i) => (
                            <button key={e.text || i} type="button" className="w-full text-left bg-gray-900 border border-gray-800 rounded p-2 text-xs" onClick={() => { setActiveModal(null); processCommand(`Look into this city beat: ${e.text}`); }}>
                              <div className="text-gray-500">{e.time}</div>
                              <div>{e.text}</div>
                            </button>
                          ))}
                        </div>
                        <div className="space-y-1 pb-2">
                          {(npcs || []).slice(0, 10).map(n => (
                            <button key={n.name} type="button" className="w-full text-left text-xs bg-gray-900 border border-gray-800 rounded px-2 py-2 leading-snug" onClick={() => setActiveModal({ type: 'status', npc: n.name })}>
                              {n.name} · {n.role} · {n.current_location} · {n.current_activity}
                            </button>
                          ))}
                        </div>
                        <button onClick={() => processCommand('What has been happening in the city while I was busy?')} className="mt-2 border border-emerald-800 text-emerald-300 px-3 py-2 text-xs">Ask the world</button>
                      </div>
                    )}
                    {activeModal.type === 'reputation' && (
                      <div className="p-4 space-y-3 text-sm">
                        <h3 className="text-purple-400 font-bold">Reputation Web</h3>
                        <div className="space-y-1">
                          {reputationGraph.length === 0 && <div className="text-gray-600">No strong ties yet.</div>}
                          {reputationGraph.map((r, i) => (
                            <div key={i} className="text-xs bg-gray-900 border border-gray-800 rounded p-2">
                              {r.from} → {r.to}: {r.relation} ({r.strength})
                            </div>
                          ))}
                        </div>
                        <button onClick={() => processCommand('Summarize my current reputation and relationships.')} className="border border-purple-800 text-purple-300 px-3 py-1 text-xs">Refresh web</button>
                      </div>
                    )}
                    {activeModal.type === 'consequences' && (
                      <div className="p-4 space-y-3 text-sm">
                        <h3 className="text-orange-400 font-bold">Consequence Timeline</h3>
                        <div className="space-y-2">
                          {consequences.length === 0 && <div className="text-gray-600">No pending consequences.</div>}
                          {consequences.map((c, i) => {
                            const when = c.triggerAt ? new Date(c.triggerAt) : null;
                            const mins = when && gameTime instanceof Date ? Math.round((when.getTime() - gameTime.getTime()) / 60000) : null;
                            const whenLabel = mins == null ? 'unscheduled' : mins > 0 ? `in ~${mins} min` : 'due now';
                            return (
                            <div key={c.id || i} className="bg-gray-900 border border-orange-900/40 rounded p-2 text-xs">
                              <div className="text-orange-300">{c.description}</div>
                              <div className="text-gray-500">{whenLabel} · {c.type}</div>
                            </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                    {activeModal.type === 'radio' && (
                      <div className="p-4 space-y-3 text-sm">
                        <h3 className="text-cyan-400 font-bold">Radio Layer</h3>
                        {radioFrequencies.map(f => (
                          <label key={f.id} className="flex items-center gap-2 text-xs">
                            <input type="checkbox" checked={f.active} onChange={() => setRadioFrequencies(prev => prev.map(x => x.id === f.id ? { ...x, active: !x.active } : x))} />
                            {f.name}
                          </label>
                        ))}
                        <button onClick={() => processCommand('Tune into the active radio frequencies and report what you hear.')} className="border border-cyan-800 text-cyan-300 px-3 py-1 text-xs">Listen</button>
                      </div>
                    )}
                    {activeModal.type === 'presence' && (
                      <div className="p-4 space-y-3 text-sm">
                        <h3 className="text-blue-400 font-bold">Who is here</h3>
                        <p className="text-[11px] text-gray-500">{location} · {gameTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</p>
                        <div className="space-y-2">
                          {peopleAt(npcs, location).length === 0 && <div className="text-gray-600">Nobody you know is standing here right now. The rest of the world is still moving.</div>}
                          {peopleAt(npcs, location).map(n => (
                            <div key={n.name} className="bg-gray-900 border border-gray-800 rounded p-2 space-y-2">
                              <div className="text-white text-sm font-bold">{n.name}</div>
                              <div className="text-[11px] text-cyan-300">{n.role} · {n.current_activity}</div>
                              <div className="flex flex-wrap gap-1">
                                <button type="button" className="text-[10px] px-2 py-1 rounded border border-purple-800 text-purple-200" onClick={() => startConversation([n.name])}>Talk</button>
                                <button type="button" className="text-[10px] px-2 py-1 rounded border border-blue-800 text-blue-200" onClick={() => setActiveModal({ type: 'status', npc: n.name })}>Profile</button>
                                <button type="button" className="text-[10px] px-2 py-1 rounded border border-green-800 text-green-200" onClick={() => { setActiveModal(null); processCommand(`[PHONE] Player calls ${n.name}`, false); }}>Call</button>
                              </div>
                            </div>
                          ))}
                        </div>
                        <div className="text-[10px] text-gray-500 uppercase font-bold pt-2">Elsewhere in the world</div>
                        {(npcs || []).filter(n => n?.name && !n.deceased && !samePlace(n.current_location, location)).slice(0, 8).map(n => (
                          <button key={n.name} type="button" className="w-full text-left text-xs bg-gray-900 border border-gray-800 rounded px-2 py-2" onClick={() => { setActiveModal(null); processCommand(`Go to ${n.current_location} to find ${n.name}, who is ${n.current_activity}`); }}>
                            {n.name} · {n.current_location} · {n.current_activity}
                          </button>
                        ))}
                      </div>
                    )}
                    {activeModal.type === 'sheet' && (
                      <div className="p-4 space-y-3 text-sm">
                        <h3 className="text-yellow-400 font-bold">Evolving Sheet</h3>
                        <div className="text-xs space-y-1">
                          <div>Scars: {(evolvingSheet.scars || []).join(', ') || 'none'}</div>
                          <div>Public rep: {evolvingSheet.publicRep || 'unknown'}</div>
                          <div>Clothing: {evolvingSheet.clothingWear}</div>
                        </div>
                        <button onClick={() => processCommand('Update my evolving character sheet based on recent events (scars, reputation, appearance).')} className="border border-yellow-800 text-yellow-300 px-3 py-1 text-xs">Update sheet</button>
                      </div>
                    )}
                    {activeModal.type === 'evidence' && (
                      <div className="p-4 space-y-2">
                        <p className="text-[11px] text-gray-500">Photo evidence & case files kept with this life.</p>
                        {(caseFiles || []).length === 0 && (phoneData?.cameraRoll || []).length === 0 && (
                          <div className="text-gray-600 text-sm text-center py-8">No evidence yet - use Camera</div>
                        )}
                        {(caseFiles || []).map(cf => (
                          <div key={cf.id} className="bg-gray-900 border border-amber-900/40 rounded p-3">
                            <div className="text-xs font-bold text-amber-400">CASE · {cf.label}</div>
                            <div className="text-[10px] text-gray-500">{cf.time} · {cf.location}</div>
                            <div className="text-xs text-gray-300 mt-1">{cf.note || 'Photo logged'}</div>
                          </div>
                        ))}
                        {(phoneData?.cameraRoll || []).map(shot => (
                          <div key={shot.id} className="bg-gray-900 border border-gray-800 rounded p-3 flex justify-between items-center">
                            <div>
                              <div className="text-xs text-white">{shot.label}</div>
                              <div className="text-[10px] text-gray-500">{shot.time}</div>
                            </div>
                            <button
                              onClick={() => {
                                setCaseFiles(prev => {
                                  if (prev.some(c => c.sourceId === shot.id)) return prev;
                                  return [{
                                    id: Date.now(),
                                    sourceId: shot.id,
                                    label: shot.label,
                                    location: location,
                                    time: shot.time,
                                    note: 'Pinned as case evidence'
                                  }, ...prev];
                                });
                                addLog('system', `Evidence pinned: ${shot.label}`);
                              }}
                              className="text-[10px] text-amber-400 font-bold"
                            >Pin</button>
                          </div>
                        ))}
                      </div>
                    )}
                    {activeModal.type === 'entities' && (
                      <div className="p-4 space-y-3">
                        <p className="text-[11px] text-gray-500 leading-relaxed">
                          Each life is kept separately. Switch · edit · delete · merge duplicates by name.
                        </p>
                        <div className="flex gap-2 flex-wrap">
                          <button
                            onClick={mergeDuplicateEntities}
                            className="text-[11px] px-3 py-1.5 rounded border border-amber-800 text-amber-400 hover:bg-amber-950/40 font-bold"
                          >
                            ⚡ Merge Duplicates
                          </button>
                          <button
                            onClick={() => {
                              if (activeEntityId && charData) {
                                const next = { ...entities, [activeEntityId]: snapshotEntity(liveState()) };
                                setEntities(next);
                                saveGame({ ...next[activeEntityId], activeEntityId, entities: next });
                              }
                              setActiveModal(null);
                              setCreateTarget('add');
                              setAppState('create');
                            }}
                            className="text-[11px] px-3 py-1.5 rounded border border-green-800 text-green-500 hover:bg-green-950/30 font-bold"
                          >
                            + New Character
                          </button>
                        </div>
                        {Object.keys(entities).length === 0 && !(activeEntityId && charData) && (
                          <div className="text-gray-600 text-sm text-center py-4">No lives in this world yet.</div>
                        )}
                        {Object.entries(entities).map(([eid, ent]) => {
                          const active = eid === activeEntityId;
                          const name = entityDisplayName(ent);
                          const money = Number(ent?.stats?.money || 0).toFixed(2);
                          const loc = ent?.location || '-';
                          const invCount = (ent?.inventory || []).length;
                          const npcCount = (ent?.npcs || []).length;
                          const editing = activeModal.editId === eid;
                          return (
                            <div
                              key={eid}
                              className={`w-full text-left p-3 rounded border ${active
                                ? 'bg-blue-950/50 border-blue-700'
                                : 'bg-gray-900 border-gray-800'}`}
                            >
                              {!editing ? (
                                <>
                                  <div className="flex justify-between items-start gap-2">
                                    <button
                                      className="text-left flex-1 min-w-0"
                                      onClick={() => {
                                        if (!active) {
                                          setActiveModal(null);
                                          switchEntity(eid);
                                        }
                                      }}
                                    >
                                      <div className="flex items-center gap-2">
                                        <span className="font-bold text-sm text-white truncate">{name}</span>
                                        {active && <span className="text-[10px] text-blue-400 tracking-widest shrink-0">ACTIVE</span>}
                                      </div>
                                      <div className="text-[10px] text-gray-500 mt-1 flex flex-wrap gap-x-3 gap-y-0.5">
                                        <span>${money}</span>
                                        <span className="truncate max-w-[140px]">{loc}</span>
                                        <span>{invCount} items</span>
                                        <span>{npcCount} NPCs</span>
                                      </div>
                                      <div className="text-[9px] text-gray-600 mt-0.5 font-mono truncate">{eid}</div>
                                    </button>
                                    <div className="flex gap-1 shrink-0">
                                      <button
                                        title="Edit"
                                        onClick={(e) => { e.stopPropagation(); setActiveModal({ type: 'entities', editId: eid }); }}
                                        className="text-[11px] px-2 py-1 rounded bg-gray-800 hover:bg-gray-700 text-gray-300"
                                      >✎</button>
                                      <button
                                        title="Smite (kill with cause)"
                                        onClick={(e) => { e.stopPropagation(); smiteEntity(eid); }}
                                        className="text-[11px] px-2 py-1 rounded bg-red-950 hover:bg-red-800 text-red-300"
                                      >☠</button>
                                      <button
                                        title="Delete this life only"
                                        onClick={(e) => { e.stopPropagation(); deleteEntity(eid); }}
                                        className="text-[11px] px-2 py-1 rounded bg-red-950/60 hover:bg-red-900 text-red-400"
                                      >✕</button>
                                    </div>
                                  </div>
                                </>
                              ) : (
                                <EntityEditForm
                                  ent={ent}
                                  onCancel={() => setActiveModal({ type: 'entities' })}
                                  onSave={(updates) => editEntity(eid, updates)}
                                />
                              )}
                            </div>
                          );
                        })}
                        {activeEntityId && !entities[activeEntityId] && charData && (
                          <div className="w-full text-left p-3 rounded border bg-blue-950/50 border-blue-700">
                            <div className="flex justify-between items-center">
                              <span className="font-bold text-sm text-white">{charData.firstName} {charData.lastName}</span>
                              <span className="text-[10px] text-blue-400 tracking-widest">ACTIVE (unsaved slot)</span>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}
          </main>

          {/* Footer */}
          <footer className="ss-dock shrink-0 z-20">
            <div className="ss-prompts">
              {(contextPrompts || []).map((p, i) => (
                <button key={i} type="button" className="ss-prompt" disabled={isProcessing} onClick={() => processCommand(p)}>{p}</button>
              ))}
            </div>
            <div className="ss-nav">
              <button onClick={() => setActiveModal({ type: 'status' })} className="flex-1 flex items-center justify-center gap-2 bg-[#1f2937] hover:bg-[#374151] p-2 rounded text-sm">Profile</button>
              <button onClick={() => setActiveModal({ type: 'inventory' })} className="flex-1 flex items-center justify-center gap-2 bg-[#1f2937] hover:bg-[#374151] p-2 rounded text-sm">Inventory</button>
              <button onClick={() => setActiveModal({ type: 'quests' })} className="flex-1 flex items-center justify-center gap-2 bg-amber-950/40 hover:bg-amber-900/40 text-amber-300 p-2 rounded text-sm border border-amber-900/40">Quests</button>
              <button
                onClick={() => setActiveModal({
                  type: 'device',
                  tab: inVehicle ? 'vehicle' : 'phone'
                })}
                className={`flex-1 flex items-center justify-center gap-2 p-2 rounded text-sm border ${
                  inVehicle
                    ? 'bg-orange-900/30 text-orange-400 border-orange-900/50'
                    : 'bg-blue-900/30 text-blue-400 border-blue-900/50'
                }`}
              >
                {inVehicle
                  ? (hudYear < 1900 ? 'Mount / Wagon' : 'Device / Vehicle')
                  : (hudYear < 1870 ? 'Messenger' : hudYear < 1980 ? 'Wire / Phone' : hudYear < 2007 ? 'Cell' : hudYear < 2030 ? 'Phone' : 'Link')}
              </button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const cmd = e.target.elements.cmd.value;
                processCommand(cmd);
                e.target.reset();
              }}
              className="ss-command"
            >
              <input
                name="cmd"
                type="text"
                autoComplete="off"
                disabled={isProcessing}
                placeholder={isProcessing ? "Life is unfolding..." : (hudYear < 1900 ? "What do you do?" : hudYear < 2000 ? "Your move..." : "What do you do?")}
                className="flex-1 bg-[#111827] border border-[#374151] rounded py-3 px-4 text-white outline-none focus:border-blue-500 disabled:opacity-60"
              />
              <button type="submit" disabled={isProcessing} className="bg-white text-black px-6 rounded font-bold hover:bg-gray-200 disabled:opacity-50">
                →
              </button>
            </form>
          </footer>
        </div>
      );
    }

    // ========== SUBCOMPONENTS ==========
    function EntityEditForm({ ent, onCancel, onSave }) {
      const [firstName, setFirstName] = useState(ent?.charData?.firstName || '');
      const [lastName, setLastName] = useState(ent?.charData?.lastName || '');
      const [location, setLocation] = useState(ent?.location || '');
      const [money, setMoney] = useState(String(ent?.stats?.money ?? 0));
      const [dob, setDob] = useState(ent?.charData?.dob || '');
      return (
        <div className="space-y-2 text-xs" onClick={e => e.stopPropagation()}>
          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className="text-gray-500">First</span>
              <input value={firstName} onChange={e => setFirstName(e.target.value)}
                className="w-full mt-0.5 bg-black border border-gray-700 rounded px-2 py-1.5 text-white" />
            </label>
            <label className="block">
              <span className="text-gray-500">Last</span>
              <input value={lastName} onChange={e => setLastName(e.target.value)}
                className="w-full mt-0.5 bg-black border border-gray-700 rounded px-2 py-1.5 text-white" />
            </label>
          </div>
          <label className="block">
            <span className="text-gray-500">Location</span>
            <input value={location} onChange={e => setLocation(e.target.value)}
              className="w-full mt-0.5 bg-black border border-gray-700 rounded px-2 py-1.5 text-white" />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className="text-gray-500">Cash ($)</span>
              <input type="number" step="0.01" value={money} onChange={e => setMoney(e.target.value)}
                className="w-full mt-0.5 bg-black border border-gray-700 rounded px-2 py-1.5 text-white" />
            </label>
            <label className="block">
              <span className="text-gray-500">DOB</span>
              <input value={dob} onChange={e => setDob(e.target.value)}
                className="w-full mt-0.5 bg-black border border-gray-700 rounded px-2 py-1.5 text-white" />
            </label>
          </div>
          <div className="flex gap-2 pt-1">
            <button
              onClick={() => onSave({ firstName: firstName.trim(), lastName: lastName.trim(), location: location.trim(), money, dob: dob.trim() })}
              className="flex-1 bg-blue-700 hover:bg-blue-600 text-white font-bold py-2 rounded"
            >Save</button>
            <button onClick={onCancel} className="px-3 bg-gray-800 hover:bg-gray-700 text-gray-300 rounded">Cancel</button>
          </div>
        </div>
      );
    }

    function MainMenu({ saves, onLoad, onNew, onRandom, onImport, apiKeyPresent, apiReady, onApiReady, storagePersistent, onSaveKey }) {
      const [keyDraft, setKeyDraft] = useState(() => {
        try { return localStorage.getItem(GROQ_KEY_STORAGE) || ''; } catch (e) { return ''; }
      });
      const [keyMsg, setKeyMsg] = useState('');
      // Save stores the key and unlocks play. Groq is called when the life starts, not on Save.
      const saveKey = (raw) => {
        const k = normalizeGroqKey(raw);
        if (!k) {
          if (onSaveKey) onSaveKey('');
          if (onApiReady) onApiReady(false);
          setKeyMsg('Lxfe does not run without a Groq key from console.groq.com/keys.');
          return;
        }
        const hint = groqKeyHint(k);
        if (hint && (/Gemini|xAI|usually start/i.test(hint))) {
          if (onSaveKey) onSaveKey('');
          if (onApiReady) onApiReady(false);
          setKeyMsg(hint);
          return;
        }
        if (onSaveKey) onSaveKey(k);
        if (onApiReady) onApiReady(true);
        setKeyMsg(hint
          ? `Key saved (${hint}) Start a life when you are ready.`
          : 'Key saved. Start a life when you are ready.');
      };
      useEffect(() => {
        let stored = '';
        try { stored = localStorage.getItem(GROQ_KEY_STORAGE) || ''; } catch (e) {}
        if (stored) {
          setKeyDraft(stored);
          saveKey(stored);
          return;
        }
        if (apiKeyPresent) {
          if (onApiReady) onApiReady(true);
          setKeyMsg('Key saved. Start a life when you are ready.');
          return;
        }
        // Phone browsers often block or mishandle window.prompt — use the field instead.
        const touch = typeof window !== 'undefined' && (
          window.matchMedia?.('(pointer: coarse)')?.matches
          || /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent || '')
        );
        if (!touch) {
          const entered = window.prompt('Enter your Groq API key (stored locally only):') || '';
          if (entered.trim()) {
            setKeyDraft(entered.trim());
            saveKey(entered.trim());
            return;
          }
        }
        setKeyMsg('Paste your Groq key below and tap Save. Lxfe calls Groq when you play, not when you save.');
        if (onApiReady) onApiReady(false);
      }, []);
      const blocked = !apiReady;
      return (
        <div className="ss-title" data-api={apiReady ? 'ready' : 'blocked'}>
          <div className="ss-title-bg" />
          <img src="/logo.svg" alt="Lxfe: A Real Life Simulator" className="ss-logo" />
          <div>
            <p className="ss-kicker">Welcome to Lxfe</p>
            <p className="ss-tag">Live a whole life. Every person, job, relationship, and consequence unfolds in a world that keeps moving around you.</p>
            <div className="ss-actions">
              <button className="ss-btn" disabled={blocked} onClick={onNew}>New life <small>{blocked ? 'Save a Groq key first' : 'Choose the world, then author a whole life'}</small></button>
              <button className="ss-btn" disabled={blocked} onClick={onRandom}>Random life <small>{blocked ? 'Save a Groq key first' : 'Step into someone\'s life, right where it is'}</small></button>
              <button className="ss-btn ss-btn-ghost" disabled={blocked} onClick={() => document.getElementById('ss-import')?.click()}>Load a backup <small>JSON save from Lxfe</small></button>
              <input id="ss-import" type="file" onChange={onImport} accept=".json" className="hidden" />
            </div>
            <div className="ss-key">
              <label>Groq key (gsk_…)</label>
              <div className="ss-key-row">
                <input type="password" value={keyDraft} autoComplete="off" placeholder="Paste from console.groq.com/keys"
                  onChange={e => setKeyDraft(e.target.value)} />
                <button type="button" onClick={() => saveKey(keyDraft)}>Save</button>
              </div>
              <p className={`ss-note ${apiReady ? 'ok' : keyMsg ? 'bad' : ''}`}>{keyMsg || 'Free key at console.groq.com/keys. It stays in this browser and is sent only to Groq as a Bearer header — never in the URL. Google Gemini keys will not work.'}</p>
              {storagePersistent === false && <p className="ss-note">This browser is keeping saves in memory only. Export JSON before you leave.</p>}
            </div>
            <div className="ss-saves">
              <h3>Continue a life</h3>
              {(!saves || saves.length === 0) && <p className="ss-note">No Lxfe lives saved on this device yet.</p>}
              {(saves || []).map(save => (
                <button key={save.id} className="ss-save" disabled={blocked} onClick={() => onLoad(save)}>
                  {[save.charData?.firstName, save.charData?.lastName].filter(Boolean).join(' ') || 'Saved Lxfe life'}
                  <span>${Number(save.stats?.money || 0).toFixed(2)} · {save.lastUpdated ? new Date(save.lastUpdated).toLocaleString() : ''}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      );
    }

    async function generateLoreWithAI(year, location) {
      // Always re-read the Groq key so lore/HUD helpers never keep a stale empty value.
      try {
        const stored = (typeof localStorage !== 'undefined' && localStorage.getItem(GROQ_KEY_STORAGE)) || '';
        if (stored.trim()) setApiKey(stored.trim());
      } catch (_) {}
      const key = String(apiKey || '').trim();
      if (!key) return { ok: false, error: 'Save a Groq key on the title screen first.' };

      const y = Number(year);
      const loc = location || 'the region';
      const label = y < 0 ? `${Math.abs(y).toLocaleString()} BCE` : `${y} CE`;
      const isFuture = y > 2026;
      const messages = [
        {
          role: 'system',
          content: 'You are a world-builder for LXFE: A REAL LIFE SIMULATOR. Respond with one JSON object only. Keys: world_lore (string), local_lore (string). No markdown.'
        },
        {
          role: 'user',
          content: `Year: ${label} (numeric: ${y})
Starting location: ${loc}

world_lore: ${isFuture
  ? 'FUTURE year — invent a concrete, internally consistent history of how the world reached this year (tech, biology, politics, economy, daily life, power).'
  : 'PAST or CURRENT year — use accurate historical facts (rulers, economy, events, tech, culture). Do not invent false rulers for known history.'}

local_lore: Specific state of "${loc}" in ${label} — look, power, economy, daily life, dangers, culture. Tie it to world_lore.

Return JSON: {"world_lore":"2-4 short paragraphs","local_lore":"2-3 short paragraphs"}`
        }
      ];

      let lastErr = 'Groq did not write the lore.';
      for (const model of PLAY_MODELS) {
        try {
          const { response, data, raw, text, timedOut } = await groqRequest(model, key, {
            messages,
            temperature: isFuture ? 0.85 : 0.4,
            max_tokens: 1400,
            jsonMode: true
          }, 12000);
          if (timedOut) { lastErr = `Groq timed out on ${model}.`; continue; }
          if (response.status === 401 || response.status === 403) {
            lastErr = groqErrorMessage(response.status, data, raw);
            break;
          }
          if (!response.ok || !text) {
            lastErr = groqErrorMessage(response.status, data, raw) || `Groq ${response.status || 'error'} on ${model}.`;
            continue;
          }
          let parsed = null;
          try {
            const m = text.match(/\{[\s\S]*\}/);
            parsed = JSON.parse((m ? m[0] : text).replace(/```json|```/g, '').trim());
          } catch (_) {
            lastErr = 'Groq lore was not valid JSON.';
            continue;
          }
          const world = String(parsed?.world_lore || parsed?.worldLore || '').trim();
          const local = String(parsed?.local_lore || parsed?.localLore || '').trim();
          if (!world) { lastErr = 'Groq returned empty world lore.'; continue; }
          return {
            ok: true,
            world,
            local: local || `Conditions in ${loc} follow the wider world of ${label}.`
          };
        } catch (e) {
          lastErr = String(e?.message || 'Groq lore request failed.');
        }
      }
      return { ok: false, error: lastErr || 'Groq did not write the lore.' };
    }

    function eraLabel(year) {
      const y = Number(year) || 0;
      if (y < -3000) return 'prehistoric';
      if (y < -500) return 'ancient';
      if (y < 500) return 'classical';
      if (y < 1400) return 'medieval';
      if (y < 1800) return 'early-modern';
      if (y < 1900) return 'industrial';
      if (y < 1950) return 'early-20th';
      if (y < 1990) return 'late-20th';
      if (y < 2010) return 'early-digital';
      if (y < 2030) return 'present';
      if (y < 2100) return 'near-future';
      return 'far-future';
    }

    function deviceEraForYear(year) {
      const y = Number(year) || 0;
      if (y < 1870) return { kind: 'none', label: 'No personal device', apps: [] };
      if (y < 1920) return { kind: 'telegraph', label: 'Telegraph / wire', apps: ['Messages', 'Contacts'] };
      if (y < 1980) return { kind: 'landline', label: 'Rotary / landline', apps: ['Phone', 'Contacts'] };
      if (y < 2000) return { kind: 'flip', label: 'Cell / pager', apps: ['Phone', 'Messages', 'Contacts'] };
      if (y < 2007) return { kind: 'flip', label: 'Feature phone', apps: ['Phone', 'Messages', 'Contacts', 'Camera'] };
      if (y < 2030) return { kind: 'smart', label: 'Smartphone', apps: ['Messages', 'Phone', 'Browser', 'Contacts', 'Maps', 'Settings', 'Camera', 'SocialNet', 'PayNet', 'Echo', 'RideCity', 'Notes'] };
      if (y < 2100) return { kind: 'holo', label: 'AR / neural link', apps: ['Messages', 'Phone', 'Browser', 'Contacts', 'Maps', 'Settings', 'Camera', 'SocialNet', 'PayNet', 'Echo', 'Neural'] };
      return { kind: 'holo', label: 'Post-biological interface', apps: ['Messages', 'Neural', 'Browser', 'Contacts', 'Maps'] };
    }

    function generateWorldLore(year, location) {
      const y = Number(year) || 0;
      const loc = location || 'the region';
      const bc = y < 0;
      const abs = Math.abs(y);
      const label = bc ? `${abs.toLocaleString()} BCE` : `${y} CE`;

      // US presidents (accurate)
      const presidents = {
        1789: 'George Washington', 1797: 'John Adams', 1801: 'Thomas Jefferson', 1809: 'James Madison',
        1817: 'James Monroe', 1825: 'John Quincy Adams', 1829: 'Andrew Jackson', 1837: 'Martin Van Buren',
        1841: 'William Henry Harrison / John Tyler', 1845: 'James K. Polk', 1849: 'Zachary Taylor / Millard Fillmore',
        1853: 'Franklin Pierce', 1857: 'James Buchanan', 1861: 'Abraham Lincoln', 1865: 'Andrew Johnson',
        1869: 'Ulysses S. Grant', 1877: 'Rutherford B. Hayes', 1881: 'James Garfield / Chester Arthur',
        1885: 'Grover Cleveland', 1889: 'Benjamin Harrison', 1893: 'Grover Cleveland', 1897: 'William McKinley',
        1901: 'Theodore Roosevelt', 1909: 'William Howard Taft', 1913: 'Woodrow Wilson', 1921: 'Warren G. Harding',
        1923: 'Calvin Coolidge', 1929: 'Herbert Hoover', 1933: 'Franklin D. Roosevelt', 1945: 'Harry S. Truman',
        1953: 'Dwight D. Eisenhower', 1961: 'John F. Kennedy', 1963: 'Lyndon B. Johnson', 1969: 'Richard Nixon',
        1974: 'Gerald Ford', 1977: 'Jimmy Carter', 1981: 'Ronald Reagan', 1989: 'George H. W. Bush',
        1993: 'Bill Clinton', 2001: 'George W. Bush', 2009: 'Barack Obama', 2017: 'Donald Trump',
        2021: 'Joe Biden', 2025: 'Donald Trump'
      };
      const getPresident = (yr) => {
        if (yr < 1789 || yr > 2028) return null;
        let p = null;
        Object.keys(presidents).map(Number).sort((a, b) => a - b).forEach(start => {
          if (yr >= start) p = presidents[start];
        });
        return p;
      };

      let world = '';
      let local = '';

      if (y < -10000) {
        world = `Deep prehistory (~${label}). Homo sapiens or earlier hominins. Hunter-gatherer bands, stone tools, fire, oral myth. Megafauna still roam. No writing, no cities, no states. Lifespan short; lifestyle nomadic, seasonal camps.`;
        local = `${loc} is pure wilderness: rivers, forests or plains, animal trails. Small bands pass through seasonally. No permanent settlement, no named rulers.`;
      } else if (y < -3000) {
        world = `Late Stone Age / early Neolithic (~${label}). Agriculture spreading in the Fertile Crescent, China, Americas. First villages, pottery, early trade. Population rising slowly. Lifestyle: farming, herding, ritual. No large empires yet.`;
        local = `${loc} has small farming clusters or nomadic pastoral groups. Oral tradition only. Local elders or shamans hold authority. Tools are stone, wood, bone.`;
      } else if (y < -500) {
        world = `Ancient world (~${label}). City-states and early empires (Egypt, Mesopotamia, Indus, Shang/Zhou, Olmec later). Bronze then iron. Writing systems exist. Trade routes form. Lifestyle: urban elites, farmers, slaves or laborers, temples.`;
        local = `${loc} may be a river-valley town, trade post, or tribal territory under a local king or council. Markets, temples, walls possible. Most people farm.`;
      } else if (y < 500) {
        world = `Classical / late ancient era (${label}). Rome, Han China, Maurya/Gupta, or successor states depending on region. Roads, coin, organized religion, standing armies. Lifestyle: cities with forums/markets, rural peasantry, slavery common in some empires.`;
        local = `${loc} is a provincial town, port, or frontier fort. Local governor, customs, taxes. Mix of locals and outsiders. Temples or churches.`;
      } else if (y < 1400) {
        world = `Medieval / early post-classical (${label}). Feudal Europe, Islamic Golden Age, Song/Yuan China, Mali, etc. Guilds, manors, limited long-distance trade (Silk Road). Lifestyle: serfs or free peasants, knights/nobles, clergy, merchants in towns.`;
        local = `${loc} has a market, church/temple/mosque, and a local lord or council. Walls or a castle possible. Most work the land.`;
      } else if (y < 1800) {
        world = `Early modern (${label}). Gunpowder empires, Age of Exploration, rising nation-states, early science (Newton era by late period). Colonial trade. Lifestyle: expanding cities, print culture, mercantilism, rural majority still.`;
        local = `${loc} is a colonial outpost, trade town, or growing city. Mixed authority (crown, company, local). Print shops, docks, or markets.`;
      } else if (y < 1900) {
        const pres = getPresident(y);
        world = `Industrial age (${label}). Factories, rail, steam, telegraph. Mass migration. Empires at peak. Lifestyle: urban working class, middle class emerging, rural decline. ${pres ? `US President: ${pres}.` : ''}`;
        local = `${loc} has factories, newspapers, police, rail or stage. Class divides sharp. Gaslight or early electric in cities.`;
      } else if (y < 1950) {
        const pres = getPresident(y);
        const era = y < 1918 ? 'pre-WWI / WWI' : y < 1930 ? 'Roaring Twenties' : y < 1940 ? 'Great Depression' : 'WWII';
        world = `${era} (${label}). ${pres ? `US President: ${pres}.` : ''} Economy: ${y >= 1929 && y <= 1939 ? 'Depression, mass unemployment, New Deal programs.' : y >= 1941 && y <= 1945 ? 'wartime production, rationing.' : 'industrial growth, urbanization.'} Lifestyle: radio, cars spreading, cinema.`;
        local = `${loc} has newspapers, police, factories or farms. Streetcars or early cars. Radio in homes by 1930s.`;
      } else if (y < 2000) {
        const pres = getPresident(y);
        const econ = y < 1973 ? 'postwar boom, rising wages' : y < 1982 ? 'stagflation, oil shocks' : y < 1991 ? 'Reagan boom, Cold War ending' : '1990s expansion, tech boom starting';
        world = `Late 20th century (${label}). ${pres ? `US President: ${pres}.` : ''} Economy: ${econ}. Trends: TV, suburbs, civil rights, computers emerging, globalization. Lifestyle: nuclear family ideal, car culture, later cable and early internet.`;
        local = `${loc} has cars, TV, phones, modern law. Street culture, malls or downtowns. Crime and policing vary by decade.`;
      } else if (y <= 2024) {
        const pres = getPresident(y);
        const notes = {
          2001: '9/11, War on Terror begins.',
          2008: 'Financial crisis, housing collapse.',
          2009: 'Great Recession recovery starts.',
          2016: 'Trump elected; populist surge.',
          2020: 'COVID-19 pandemic, lockdowns, remote work.',
          2021: 'Vaccine rollout, inflation begins rising.',
          2022: 'Inflation peaks, Ukraine war, energy shock.',
          2023: 'AI boom (ChatGPT), soft landing hopes.',
          2024: 'Election year; AI and housing costs dominate.'
        };
        world = `Early 21st century (${label}). US President: ${pres || 'incumbent'}. Economy: smartphones, gig work, rising inequality, housing costs high. Trends: social media, surveillance, climate stress, remote work after 2020. ${notes[y] || 'Digital life dominant; polarization high.'} Lifestyle: always-online, app economy, gig labor.`;
        local = `${loc} is a contemporary city: apps, police, gangs or street crews, corporations, public transit, surveillance cameras. Smartphones everywhere.`;
      } else if (y === 2025) {
        world = `2025 CE. US President: Donald Trump (second term, inaugurated January). Economy: post-election transition; tariffs, energy policy, and AI investment are central. Inflation still elevated from prior years. Trends: AI tools mainstream, housing still expensive, culture-war politics intense. Lifestyle: smartphone-first, gig and hybrid work common.`;
        local = `${loc} in 2025: modern city infrastructure, apps for everything, local police and politics shaped by national divides. Street-level economy of cash, cards, and apps.`;
      } else if (y === 2026) {
        world = `2026 CE (current). US President: Donald Trump (second term). Economy: GDP growth around 2–3.4% depending on measure; AI and data-center investment strong; unemployment ~4.2%; inflation still above target (consumer prices up notably since 2025); gas and mortgage rates elevated. Trends: AI boom, manufacturing investment, Middle East tensions affecting energy, culture still polarized. Lifestyle: smartphones, remote/hybrid work, high cost of living in cities, social media dominant.`;
        local = `${loc} in 2026: contemporary streets — rideshare, delivery apps, local cops, possible gang or corporate presence depending on neighborhood. Housing tight. Phones and cameras everywhere.`;
      } else if (y <= 2030) {
        world = `Near-term future (${label}). Hypothetical but feasible: AI deeply embedded in work and surveillance. Climate adaptation ongoing. Economy mixed — tech wealth vs. cost-of-living pressure. Politics still polarized. Lifestyle: AR glasses emerging, more automation, gig and AI-assisted labor.`;
        local = `${loc} mixes old streets with new tech — delivery drones in some areas, private security, app-based everything. Inequality visible block to block.`;
      } else if (y < 2100) {
        world = `Near future (${label}). Hypothetical: advanced biotech, widespread AI, climate adaptation (sea walls, migration), corporate city-states or stronger states. Economy: automation displaces some jobs; new ones in energy, care, and tech. Lifestyle: implants or wearables common, longevity treatments for the rich, street life still exists in older districts.`;
        local = `${loc} has layered infrastructure — old buildings, new towers, drone corridors, private security zones. Cash may be rare.`;
      } else if (y < 2500) {
        world = `Far future (${label}). Hypothetical: space presence possible, post-scarcity pockets or collapse depending on path. AI governance, genetic design, or fragmented states. Lifestyle unrecognizable to 2020s in core cities; margins may look older.`;
        local = `${loc} could be a dome, orbital port, arcology, or scavenged ruin. Name may be historical.`;
      } else {
        world = `Deep future (${label}). Hypothetical: humanity transformed or gone. Records of earlier eras are myth or archive.`;
        local = `${loc} is whatever remains of that name — a place, a memory, or a new settlement on old ground.`;
      }
      return { world, local };
    }

    function WorldCreation({ onComplete, onCancel }) {
      const [step, setStep] = useState(1);
      const [world, setWorld] = useState({
        year: new Date().getFullYear(),
        startingLocation: 'City Limits',
        techLevel: techLevelForYear(new Date().getFullYear()),
        tone: 'gritty',
        lawStrictness: 'normal',
        economy: 'struggling',
        weatherDefault: 'overcast',
        worldLore: '',
        localLore: '',
        loreCustom: false
      });
      const [yearInput, setYearInput] = useState(String(new Date().getFullYear()));
      const [loreLoading, setLoreLoading] = useState(false);
      const [loreNote, setLoreNote] = useState('');
      const [nameError, setNameError] = useState('');
      const loreTimer = useRef(null);
      const requestLore = (year, loc, force) => {
        if (loreTimer.current) clearTimeout(loreTimer.current);
        loreTimer.current = setTimeout(async () => {
          setLoreLoading(true);
          setLoreNote('');
          try {
            const lore = await generateLoreWithAI(year, loc);
            if (!lore?.ok) {
              setLoreNote(`${lore?.error || 'Groq did not write the lore.'} You can type it. The life still needs Groq for the opening scene.`);
              setLoreLoading(false);
              return;
            }
            setLoreNote(lore.fallback
              ? `${lore.error || 'Groq did not write the lore.'} Year-matched lore is filled in; you can edit it. The opening scene still needs Groq.`
              : '');
            setWorld(p => {
              if (p.loreCustom && !force) return p;
              return { ...p, worldLore: lore.world, localLore: lore.local };
            });
          } catch (e) {
            setLoreNote(`${String(e?.message || 'Groq lore failed.')} You can type it.`);
          } finally {
            setLoreLoading(false);
          }
        }, 600);
      };
      const applyYear = (raw) => {
        const n = parseInt(String(raw).replace(/,/g, ''), 10);
        if (Number.isNaN(n)) return;
        setWorld(p => ({ ...p, year: n, techLevel: techLevelForYear(n) }));
        setYearInput(String(n));
        requestLore(n, world.startingLocation);
      };
      React.useEffect(() => {
        requestLore(world.year, world.startingLocation, true);
      }, []);
      const onLocationChange = (loc) => {
        setWorld(p => ({ ...p, startingLocation: loc }));
        requestLore(world.year, loc);
      };
      const [char, setChar] = useState({
        firstName: '', lastName: '', dob: '', ssn: '',
        backgroundId: BACKGROUNDS[0].id, customBackground: '',
        appearance: '', clothing: '', age: '',
        gender: '', pronouns: '', height: '', build: '',
        hair: '', eyes: '', scars: '', tattoos: '',
        occupation: '', education: '', startingMoney: '',
        skills: '', relationships: '', secrets: '', goals: ''
      });
      const genSSN = () => setChar(p => ({
        ...p,
        ssn: `${Math.floor(Math.random()*900)+100}-${Math.floor(Math.random()*90)+10}-${Math.floor(Math.random()*9000)+1000}`
      }));
      const submit = () => {
        if (!String(char.firstName || '').trim()) {
          setNameError('Give them a first name.');
          return;
        }
        setNameError('');
        const bg = BACKGROUNDS.find(b => b.id === char.backgroundId) || BACKGROUNDS[0];
        onComplete(world, {
          ...char,
          money: char.startingMoney ? Number(char.startingMoney) : bg.money,
          items: [...bg.items],
          backgroundDetails: char.backgroundId === 'custom' ? char.customBackground : bg.desc,
          location: world.startingLocation,
          appearance: [char.appearance, char.height && `${char.height} tall`, char.build, char.hair && `${char.hair} hair`, char.eyes && `${char.eyes} eyes`, char.scars, char.tattoos].filter(Boolean).join(', ')
        });
      };
      return (
        <div className="ss-flow min-h-screen w-full text-gray-300 p-4 flex items-center justify-center">
          <div className="max-w-2xl w-full bg-[#0a0a0c] border border-[#2a2d3d] p-6 shadow-2xl">
            <div className="ss-flow-brand">
              <img src="/favicon.svg" alt="" />
              <div>
                <b>Lxfe</b>
                <span>Step {step} of 2 · {step === 1 ? 'The world' : 'The person'}</span>
              </div>
            </div>
            {step === 1 && (
              <>
                <h2 className="text-xl font-bold text-white mb-4">WORLD CREATION</h2>
                <div className="space-y-3">
                  <div className="border border-blue-900/50 rounded p-3 bg-black/40">
                    <label className="text-xs text-blue-400 font-bold">STARTING TIMELINE</label>
                    <div className="flex gap-2 mt-2 items-center">
                      <button type="button" onClick={() => applyYear(world.year - 1)} className="px-2 py-1 bg-gray-800 rounded text-xs font-bold">−</button>
                      <input
                        type="text"
                        inputMode="numeric"
                        className="flex-1 bg-[#111827] border border-[#374151] p-2 text-white rounded text-center font-bold"
                        value={yearInput}
                        onChange={e => {
                          const v = e.target.value;
                          setYearInput(v);
                          const n = parseInt(String(v).replace(/,/g, ''), 10);
                          if (!Number.isNaN(n)) {
                            setWorld(p => ({ ...p, year: n, techLevel: techLevelForYear(n) }));
                            requestLore(n, world.startingLocation);
                          }
                        }}
                        onBlur={() => applyYear(yearInput)}
                        onKeyDown={e => { if (e.key === 'Enter') applyYear(yearInput); }}
                        placeholder="-10000 for 10000 BCE"
                      />
                      <button type="button" onClick={() => applyYear(world.year + 1)} className="px-2 py-1 bg-gray-800 rounded text-xs font-bold">+</button>
                    </div>
                    <input
                      type="range"
                      min="-10000"
                      max="3000"
                      step="1"
                      className="w-full mt-2 accent-blue-500"
                      value={Math.max(-10000, Math.min(3000, world.year))}
                      onChange={e => applyYear(e.target.value)}
                    />
                    <div className="flex justify-between text-[9px] text-gray-500 mt-0.5">
                      <span>10000 BCE</span>
                      <span className="text-blue-300">{world.year < 0 ? Math.abs(world.year).toLocaleString() + ' BCE' : world.year + ' CE'}</span>
                      <span>3000 CE</span>
                    </div>
                    <p className="text-[9px] text-gray-500 mt-1">Type any year (negative = BCE). Slider covers −10,000 to 3000; typed values outside that range still work.</p>
                  </div>
                  <div>
                    <label className="text-xs text-blue-400 font-bold">STARTING LOCATION</label>
                    <input className="w-full bg-[#111827] border border-[#374151] p-2 text-white rounded mt-1"
                      value={world.startingLocation} onChange={e => onLocationChange(e.target.value)} />
                  </div>
                  <div>
                    <div className="flex justify-between items-center">
                      <label className="text-xs text-cyan-400 font-bold">WORLD LORE</label>
                      <button type="button" onClick={() => {
                        setWorld(p => ({ ...p, loreCustom: false }));
                        requestLore(world.year, world.startingLocation, true);
                      }} className="text-[9px] text-gray-500 hover:text-white">{loreLoading ? 'asking Groq…' : 'regenerate with Groq'}</button>
                    </div>
                    <textarea rows="3" className="w-full bg-[#111827] border border-[#374151] p-2 text-white rounded mt-1 text-xs"
                      value={world.worldLore}
                      onChange={e => setWorld(p => ({ ...p, worldLore: e.target.value, loreCustom: true }))} />
                    {loreNote && <p className="text-[11px] text-red-300 mt-1">{loreNote}</p>}
                  </div>
                  <div>
                    <label className="text-xs text-cyan-400 font-bold">LOCAL LORE ({world.startingLocation})</label>
                    <textarea rows="3" className="w-full bg-[#111827] border border-[#374151] p-2 text-white rounded mt-1 text-xs"
                      value={world.localLore}
                      onChange={e => setWorld(p => ({ ...p, localLore: e.target.value, loreCustom: true }))} />
                  </div>
                  <div>
                    <label className="text-xs text-blue-400 font-bold">TECH LEVEL</label>
                    <select className="w-full bg-[#111827] border border-[#374151] p-2 text-white rounded mt-1"
                      value={world.techLevel} onChange={e => setWorld({ ...world, techLevel: e.target.value })}>
                      <option value="ancient">Ancient</option>
                      <option value="medieval">Medieval</option>
                      <option value="early-modern">Early modern</option>
                      <option value="industrial">Industrial</option>
                      <option value="early-20th">Early 20th</option>
                      <option value="late-20th">Late 20th</option>
                      <option value="early-digital">Early digital</option>
                      <option value="present">Present day</option>
                      <option value="near-future">Near future</option>
                      <option value="far-future">Far future</option>
                      <option value="cyberpunk">Cyberpunk</option>
                      <option value="post-apoc">Post-apocalyptic</option>
                    </select>
                    <p className="text-[9px] text-gray-500 mt-1">Follows the year automatically; override if you want a mismatch.</p>
                  </div>
                  <div>
                    <label className="text-xs text-blue-400 font-bold">TONE</label>
                    <select className="w-full bg-[#111827] border border-[#374151] p-2 text-white rounded mt-1"
                      value={world.tone} onChange={e => setWorld({ ...world, tone: e.target.value })}>
                      <option value="gritty">Gritty</option>
                      <option value="noir">Noir</option>
                      <option value="pulp">Pulp</option>
                      <option value="realistic">Realistic</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-xs text-blue-400 font-bold">LAW</label>
                    <select className="w-full bg-[#111827] border border-[#374151] p-2 text-white rounded mt-1"
                      value={world.lawStrictness} onChange={e => setWorld({ ...world, lawStrictness: e.target.value })}>
                      <option value="lax">Lax</option>
                      <option value="normal">Normal</option>
                      <option value="strict">Strict</option>
                      <option value="martial">Martial law</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-xs text-blue-400 font-bold">ECONOMY</label>
                    <select className="w-full bg-[#111827] border border-[#374151] p-2 text-white rounded mt-1"
                      value={world.economy} onChange={e => setWorld({ ...world, economy: e.target.value })}>
                      <option value="booming">Booming</option>
                      <option value="stable">Stable</option>
                      <option value="struggling">Struggling</option>
                      <option value="collapsed">Collapsed</option>
                    </select>
                  </div>
                </div>
                <div className="flex gap-3 mt-6">
                  <button type="button" onClick={onCancel} className="px-4 py-2 border border-gray-700 rounded">CANCEL</button>
                  <button type="button" onClick={() => setStep(2)} className="flex-1 bg-blue-600 text-white font-bold py-2 rounded">NEXT - CHARACTER</button>
                </div>
              </>
            )}
            {step === 2 && (
              <>
                <h2 className="text-xl font-bold text-white mb-4">STARTING CHARACTER</h2>
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-xs text-blue-400 font-bold">FIRST NAME</label>
                      <input required className="w-full bg-[#111827] border border-[#374151] p-2 text-white rounded mt-1"
                        value={char.firstName} onChange={e => setChar({ ...char, firstName: e.target.value })} />
                    </div>
                    <div>
                      <label className="text-xs text-blue-400 font-bold">LAST NAME</label>
                      <input required className="w-full bg-[#111827] border border-[#374151] p-2 text-white rounded mt-1"
                        value={char.lastName} onChange={e => setChar({ ...char, lastName: e.target.value })} />
                    </div>
                  </div>
                  <div>
                    <label className="text-xs text-blue-400 font-bold">DOB</label>
                    <input placeholder="MM/DD/YYYY" className="w-full bg-[#111827] border border-[#374151] p-2 text-white rounded mt-1"
                      value={char.dob} onChange={e => setChar({ ...char, dob: e.target.value })} />
                  </div>
                  <div>
                    <label className="text-xs text-blue-400 font-bold">SSN</label>
                    <div className="flex gap-2 mt-1">
                      <input readOnly className="flex-1 bg-[#111827] border border-[#374151] p-2 text-gray-400 rounded" value={char.ssn} />
                      <button type="button" onClick={genSSN} className="bg-gray-800 px-3 text-xs rounded">GEN</button>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-xs text-blue-400 font-bold">AGE</label>
                      <input type="number" placeholder="25" className="w-full bg-[#111827] border border-[#374151] p-2 text-white rounded mt-1"
                        value={char.age} onChange={e => setChar({ ...char, age: e.target.value })} />
                    </div>
                    <div>
                      <label className="text-xs text-blue-400 font-bold">GENDER</label>
                      <input placeholder="optional" className="w-full bg-[#111827] border border-[#374151] p-2 text-white rounded mt-1"
                        value={char.gender} onChange={e => setChar({ ...char, gender: e.target.value })} />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-xs text-blue-400 font-bold">HEIGHT</label>
                      <input placeholder="5ft 10in" className="w-full bg-[#111827] border border-[#374151] p-2 text-white rounded mt-1"
                        value={char.height} onChange={e => setChar({ ...char, height: e.target.value })} />
                    </div>
                    <div>
                      <label className="text-xs text-blue-400 font-bold">BUILD</label>
                      <input placeholder="lean, muscular, heavy..." className="w-full bg-[#111827] border border-[#374151] p-2 text-white rounded mt-1"
                        value={char.build} onChange={e => setChar({ ...char, build: e.target.value })} />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-xs text-blue-400 font-bold">HAIR</label>
                      <input placeholder="short black, dyed blue..." className="w-full bg-[#111827] border border-[#374151] p-2 text-white rounded mt-1"
                        value={char.hair} onChange={e => setChar({ ...char, hair: e.target.value })} />
                    </div>
                    <div>
                      <label className="text-xs text-blue-400 font-bold">EYES</label>
                      <input placeholder="brown, green, cyber..." className="w-full bg-[#111827] border border-[#374151] p-2 text-white rounded mt-1"
                        value={char.eyes} onChange={e => setChar({ ...char, eyes: e.target.value })} />
                    </div>
                  </div>
                  <div>
                    <label className="text-xs text-blue-400 font-bold">SCARS / MARKS</label>
                    <input placeholder="scar over left eye, burn on arm..." className="w-full bg-[#111827] border border-[#374151] p-2 text-white rounded mt-1"
                      value={char.scars} onChange={e => setChar({ ...char, scars: e.target.value })} />
                  </div>
                  <div>
                    <label className="text-xs text-blue-400 font-bold">TATTOOS</label>
                    <input placeholder="sleeve, neck piece, none..." className="w-full bg-[#111827] border border-[#374151] p-2 text-white rounded mt-1"
                      value={char.tattoos} onChange={e => setChar({ ...char, tattoos: e.target.value })} />
                  </div>
                  <div>
                    <label className="text-xs text-blue-400 font-bold">WEARING</label>
                    <input placeholder="black jacket, work boots..." className="w-full bg-[#111827] border border-[#374151] p-2 text-white rounded mt-1"
                      value={char.clothing} onChange={e => setChar({ ...char, clothing: e.target.value })} />
                  </div>
                  <div>
                    <label className="text-xs text-blue-400 font-bold">OCCUPATION</label>
                    <input placeholder="teacher, mechanic, unemployed..." className="w-full bg-[#111827] border border-[#374151] p-2 text-white rounded mt-1"
                      value={char.occupation} onChange={e => setChar({ ...char, occupation: e.target.value })} />
                  </div>
                  <div>
                    <label className="text-xs text-blue-400 font-bold">STARTING MONEY (override)</label>
                    <input type="number" placeholder="leave blank to use background" className="w-full bg-[#111827] border border-[#374151] p-2 text-white rounded mt-1"
                      value={char.startingMoney} onChange={e => setChar({ ...char, startingMoney: e.target.value })} />
                  </div>
                  <div>
                    <label className="text-xs text-blue-400 font-bold">STARTING SKILLS</label>
                    <input placeholder="driving, cooking, first aid..." className="w-full bg-[#111827] border border-[#374151] p-2 text-white rounded mt-1"
                      value={char.skills} onChange={e => setChar({ ...char, skills: e.target.value })} />
                  </div>
                  <div>
                    <label className="text-xs text-blue-400 font-bold">KNOWN RELATIONSHIPS</label>
                    <input placeholder="ex, sibling, old boss..." className="w-full bg-[#111827] border border-[#374151] p-2 text-white rounded mt-1"
                      value={char.relationships} onChange={e => setChar({ ...char, relationships: e.target.value })} />
                  </div>
                  <div>
                    <label className="text-xs text-blue-400 font-bold">SECRET</label>
                    <input placeholder="something only you know" className="w-full bg-[#111827] border border-[#374151] p-2 text-white rounded mt-1"
                      value={char.secrets} onChange={e => setChar({ ...char, secrets: e.target.value })} />
                  </div>
                  <div>
                    <label className="text-xs text-blue-400 font-bold">GOAL</label>
                    <input placeholder="what you want right now" className="w-full bg-[#111827] border border-[#374151] p-2 text-white rounded mt-1"
                      value={char.goals} onChange={e => setChar({ ...char, goals: e.target.value })} />
                  </div>
                  <div>
                    <label className="text-xs text-blue-400 font-bold">BACKGROUND</label>
                    <select className="w-full bg-[#111827] border border-[#374151] p-2 text-white rounded mt-1"
                      value={char.backgroundId} onChange={e => setChar({ ...char, backgroundId: e.target.value })}>
                      {BACKGROUNDS.map(bg => <option key={bg.id} value={bg.id}>{bg.name}</option>)}
                      <option value="custom">Custom...</option>
                    </select>
                    {char.backgroundId === 'custom' && (
                      <textarea rows="2" className="w-full bg-[#111827] border border-[#374151] p-2 text-white rounded mt-1"
                        value={char.customBackground} onChange={e => setChar({ ...char, customBackground: e.target.value })} />
                    )}
                  </div>
                </div>
                {nameError && <p className="text-red-400 text-xs mt-4">{nameError}</p>}
                <div className="flex gap-3 mt-6">
                  <button type="button" onClick={() => setStep(1)} className="px-4 py-2 border border-gray-700 rounded">BACK</button>
                  <button type="button" onClick={submit} className="flex-1 bg-blue-600 text-white font-bold py-2 rounded">BEGIN LIFE</button>
                </div>
              </>
            )}
          </div>
        </div>
      );
    }

    function CharacterCreation({ onStart, onCancel }) {
      const [form, setForm] = useState({
        firstName: '', lastName: '', dob: '', ssn: '',
        backgroundId: BACKGROUNDS[0].id, customBackground: ''
      });
      const genSSN = () => setForm(p => ({
        ...p,
        ssn: `${Math.floor(Math.random()*900)+100}-${Math.floor(Math.random()*90)+10}-${Math.floor(Math.random()*9000)+1000}`
      }));
      const submit = (e) => {
        e.preventDefault();
        const bg = BACKGROUNDS.find(b => b.id === form.backgroundId) || BACKGROUNDS[0];
        onStart({
          ...form,
          money: bg.money,
          items: [...bg.items],
          backgroundDetails: form.backgroundId === 'custom' ? form.customBackground : bg.desc,
          location: "City Limits"
        });
      };
      return (
        <div className="ss-flow min-h-screen w-full text-gray-300 p-4 flex items-center justify-center">
          <div className="max-w-2xl w-full bg-[#0a0a0c] border border-[#2a2d3d] p-6 shadow-2xl relative">
            <div className="absolute top-0 left-0 w-full h-1 bg-blue-600"></div>
            <h2 className="text-xl font-bold text-white mb-6 border-b border-[#2a2d3d] pb-3">CREATE A LIFE</h2>
            <form onSubmit={submit} className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="text-xs text-blue-400 mb-1 font-bold block">FIRST NAME</label>
                  <input required className="w-full bg-[#111827] border border-[#374151] p-3 text-white outline-none focus:border-blue-500 rounded"
                    value={form.firstName} onChange={e => setForm({ ...form, firstName: e.target.value })} />
                </div>
                <div>
                  <label className="text-xs text-blue-400 mb-1 font-bold block">LAST NAME</label>
                  <input required className="w-full bg-[#111827] border border-[#374151] p-3 text-white outline-none focus:border-blue-500 rounded"
                    value={form.lastName} onChange={e => setForm({ ...form, lastName: e.target.value })} />
                </div>
                <div>
                  <label className="text-xs text-blue-400 mb-1 font-bold block">DOB</label>
                  <input required placeholder="MM/DD/YYYY" className="w-full bg-[#111827] border border-[#374151] p-3 text-white outline-none focus:border-blue-500 rounded"
                    value={form.dob} onChange={e => setForm({ ...form, dob: e.target.value })} />
                </div>
                <div>
                  <label className="text-xs text-blue-400 mb-1 font-bold block">SSN</label>
                  <div className="flex gap-2">
                    <input required readOnly className="flex-1 bg-[#111827] border border-[#374151] p-3 text-gray-400 rounded" value={form.ssn} />
                    <button type="button" onClick={genSSN} className="bg-[#1f2937] px-4 text-xs hover:text-white rounded font-bold border border-[#374151]">GEN</button>
                  </div>
                </div>
              </div>
              <div>
                <label className="text-xs text-blue-400 mb-1 font-bold block">BACKGROUND</label>
                <select className="w-full bg-[#111827] border border-[#374151] p-3 text-white outline-none mb-2 rounded focus:border-blue-500"
                  value={form.backgroundId} onChange={e => setForm({ ...form, backgroundId: e.target.value })}>
                  {BACKGROUNDS.map(bg => <option key={bg.id} value={bg.id}>{bg.name}</option>)}
                  <option value="custom">Custom...</option>
                </select>
                {form.backgroundId === 'custom' && (
                  <textarea required rows="3" placeholder="Describe background, starting money, items..."
                    className="w-full bg-[#111827] border border-[#374151] p-3 text-white outline-none rounded focus:border-blue-500"
                    value={form.customBackground} onChange={e => setForm({ ...form, customBackground: e.target.value })} />
                )}
              </div>
              <div className="flex gap-4 pt-4">
                <button type="button" onClick={onCancel} className="px-6 py-3 border border-[#374151] text-gray-400 hover:text-white rounded font-bold">CANCEL</button>
                <button type="submit" className="flex-1 bg-blue-600 hover:bg-blue-500 text-white font-bold py-3 rounded shadow-lg">INITIALIZE</button>
              </div>
            </form>
          </div>
        </div>
      );
    }

    function ProfileView({ charData, stats, healthData, npcs, skills, diary, location, gameTime, institutions, onCallNpc, onTextNpc, onSwitchNpc, onTalkNpc, onBorrowDevice, onGoNpc, onLookPlace, onLookSelf, initialNpc }) {
      const [tab, setTab] = useState(initialNpc ? 'network' : (charData?.lifeProfile ? 'life' : 'status'));
      const lifeProfile = profileFor(charData, { skills, healthData, stats });
      const [selectedNpcName, setSelectedNpcName] = useState(initialNpc || null);
      const [selectedSkill, setSelectedSkill] = useState(null);

      // Always resolve from live npcs array so location/activity refresh while open
      const selectedNpc = selectedNpcName
        ? (npcs || []).find(n => n.name === selectedNpcName) || { name: selectedNpcName }
        : null;

      const playerName = `${charData?.firstName || ''} ${charData?.lastName || ''}`.trim() || 'Unknown';
      const liveStatus = [
        healthData?.physical?.length ? healthData.physical.join(', ') : '',
        charData?.clothing ? `wearing ${charData.clothing}` : '',
        charData?.mood || '',
        charData?.current_activity || '',
        stats?.high > 30 ? 'looking under the influence' : '',
        stats?.hp < 50 ? 'injured' : ''
      ].filter(Boolean).join(', ');
      const playerAvatar = npcAvatarDataUri(
        playerName,
        charData?.appearance || charData?.backgroundDetails || '',
        charData?.backgroundDetails || '',
        charData?.clothing || '',
        liveStatus
      );

      if (selectedSkill) {
        const s = enrichSkill(selectedSkill);
        return (
          <div className="flex flex-col h-full">
            <div className="bg-gray-900 p-3 border-b border-gray-700">
              <button onClick={() => setSelectedSkill(null)} className="text-blue-400 text-xs font-bold">← Skills</button>
              <div className="text-xl font-bold text-white mt-2">{s.name}</div>
              <span className="text-[10px] bg-blue-900/40 text-blue-300 px-2 py-0.5 rounded uppercase font-bold">{s.level || 'Novice'}</span>
            </div>
            <div className="flex-1 overflow-y-auto p-4 space-y-3 custom-scrollbar text-sm">
              <div className="bg-gray-900 border border-gray-800 rounded-lg p-3">
                <div className="text-[10px] text-gray-500 uppercase font-bold mb-1">What it is</div>
                <p className="text-gray-300 leading-relaxed">{s.desc || s.how}</p>
              </div>
              <div className="bg-gray-900 border border-gray-800 rounded-lg p-3">
                <div className="text-[10px] text-cyan-500 uppercase font-bold mb-1">How it works</div>
                <p className="text-gray-300 leading-relaxed">{s.how}</p>
              </div>
              <div className="bg-gray-900 border border-gray-800 rounded-lg p-3">
                <div className="text-[10px] text-green-500 uppercase font-bold mb-1">What it's used for</div>
                <p className="text-gray-300 leading-relaxed">{s.uses}</p>
              </div>
              <div className="bg-gray-900 border border-gray-800 rounded-lg p-3">
                <div className="text-[10px] text-amber-500 uppercase font-bold mb-1">Level progression</div>
                <p className="text-gray-300 leading-relaxed">{s.levels}</p>
              </div>
              <div className="text-[10px] text-gray-600">Your current rank: <span className="text-blue-300 font-bold">{s.level}</span></div>
            </div>
          </div>
        );
      }

      if (selectedNpc) {
        const n = selectedNpc;
        const avatar = npcAvatarDataUri(
          n.name,
          n.appearance || n.style,
          `${n.role || ''} ${n.age ? n.age + ' years old' : ''}`.trim(),
          n.clothing || n.wearing || ''
        );
        return (
          <div className="flex flex-col h-full">
            <div className="bg-gray-900 p-3 border-b border-gray-700 flex items-start gap-3">
              <button onClick={() => setSelectedNpcName(null)} className="text-blue-400 text-xs font-bold mt-1 shrink-0">← Network</button>
              <LivePortrait
                name={n.name}
                appearance={n.appearance || n.style || ''}
                clothing={n.clothing || n.wearing || ''}
                status={[n.appearance, n.clothing || n.wearing, n.health_status, n.mood, n.current_activity, n.demeanor].filter(Boolean).join(', ')}
                facts={n.role || ''}
                className="w-28 h-36 rounded-2xl border border-white/10 object-cover shrink-0 bg-black"
              />
              <div className="min-w-0 flex-1">
                <div className={`text-lg font-bold ${n.deceased ? 'text-red-400 line-through' : 'text-white'}`}>{n.name}</div>
                <div className="text-[10px] text-gray-500">{n.role || 'Contact'} {n.age ? `· age ${n.age}` : ''}</div>
                {relationOf(lifeProfile, n.name) && <div className="text-[10px] text-amber-300 capitalize">Your {relationOf(lifeProfile, n.name).relation}</div>}
                <div className="text-[10px] text-gray-400 mt-0.5">{n.appearance || n.style || 'Appearance unknown'}</div>
                <div className="text-[10px] text-amber-200/80 mt-0.5">Wearing {n.clothing || n.wearing || 'unknown'}</div>
                <div className="text-[9px] text-cyan-500 mt-1">LIVE · {n.current_location || 'somewhere'} · {n.current_activity || 'idle'}</div>
              </div>
            </div>
            <div className="flex-1 overflow-y-auto p-3 space-y-3 custom-scrollbar text-sm">
              <div className="bg-cyan-950/30 border border-cyan-900/40 rounded p-3 text-xs text-cyan-100 leading-relaxed">
                <div className="text-[10px] text-cyan-400 uppercase font-bold mb-1">Right now</div>
                {liveNpcBrief(n, gameTime, gameTime instanceof Date ? gameTime.getFullYear() : 2026)}
              </div>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <button type="button" className="bg-gray-900 p-2 rounded border border-gray-800 text-left" onClick={() => onGoNpc && onGoNpc(n)}>
                  <div className="text-gray-500 text-[9px] uppercase">Location · tap to go</div>
                  <div className="text-blue-300 font-bold">{n.current_location || 'Unknown'}</div>
                </button>
                <button type="button" className="bg-gray-900 p-2 rounded border border-gray-800 text-left" onClick={() => onTalkNpc && onTalkNpc(n.name)}>
                  <div className="text-gray-500 text-[9px] uppercase">Activity · tap to talk</div>
                  <div className="text-cyan-300 font-bold">{n.current_activity || 'Unknown'}</div>
                </button>
                <button type="button" className="bg-gray-900 p-2 rounded border border-gray-800 text-left" onClick={() => onTalkNpc && onTalkNpc(n.name)}>
                  <div className="text-gray-500 text-[9px] uppercase">Demeanor / Mood · tap to talk</div>
                  <div className="text-purple-300 font-bold">{n.demeanor || '-'} / {n.mood || '-'}</div>
                </button>
                <button type="button" className="bg-gray-900 p-2 rounded border border-gray-800 text-left" onClick={() => onTalkNpc && onTalkNpc(n.name)}>
                  <div className="text-gray-500 text-[9px] uppercase">Health · tap to ask</div>
                  <div className={`font-bold ${n.deceased ? 'text-red-400' : 'text-green-400'}`}>{n.deceased ? 'Deceased' : (n.health_status || 'Alive')}</div>
                </button>
              </div>
              <div className="bg-gray-900 p-3 rounded border border-gray-800">
                <div className="text-[10px] text-gray-500 uppercase font-bold mb-1">Rapport</div>
                <div className="flex items-center gap-2">
                  <div className="flex-1 h-2 bg-gray-800 rounded-full overflow-hidden">
                    <div className="h-full bg-blue-500" style={{ width: `${Math.min(100, Math.max(0, Number(n.rapport) || 0))}%` }} />
                  </div>
                  <span className="text-xs text-blue-300 font-bold">{n.rapport ?? 0}</span>
                </div>
              </div>
              <div className="bg-gray-900 p-3 rounded border border-gray-800 text-xs space-y-1">
                <div className="text-[10px] text-gray-500 uppercase font-bold">Person</div>
                <div className="text-gray-300">Personality: {n.personality || 'Not recorded'}</div>
                <div className="text-gray-300">Likes: {(n.likes || []).join(', ') || 'Not recorded'}</div>
                <div className="text-gray-300">Dislikes: {(n.dislikes || []).join(', ') || 'Not recorded'}</div>
                <div className="text-gray-300">Home: {n.home || 'Not recorded'}</div>
                <div className="text-gray-300">Belongs at: {n.workplace || 'Not recorded'}</div>
              </div>
              <PersonRecord record={n.personRecord} />
              {(n.backstory || n.dossier || n.origin) && (
                <div className="bg-gray-900 p-3 rounded border border-cyan-900/40 text-xs space-y-2">
                  <div className="text-[10px] text-cyan-500 uppercase font-bold">Life story</div>
                  {n.backstory && <p className="text-gray-300 leading-relaxed">{n.backstory}</p>}
                  {n.dossier && <p className="text-gray-500 italic leading-relaxed">{n.dossier}</p>}
                  <div className="grid grid-cols-1 gap-1 text-[10px] text-gray-400 pt-1">
                    {n.origin && <div><span className="text-gray-600">Origin:</span> {n.origin}</div>}
                    {n.drive && <div><span className="text-gray-600">Drive:</span> {n.drive}</div>}
                    {n.voice && <div><span className="text-gray-600">Voice:</span> {n.voice}</div>}
                    {n.secret && <div><span className="text-amber-600/80">Rumor:</span> {n.secret}</div>}
                  </div>
                </div>
              )}
              {n.notes && !n.dossier && (
                <div className="bg-gray-900 p-3 rounded border border-gray-800 text-xs text-gray-300">{n.notes}</div>
              )}
              {(n.last_talk || n.owes_you || n.you_owe) && (
                <div className="bg-gray-900 p-3 rounded border border-gray-800 text-xs space-y-1">
                  <div className="text-[10px] text-gray-500 uppercase font-bold">Relationship memory</div>
                  {n.last_talk && <div className="text-gray-300 italic">“{n.last_talk}”</div>}
                  {n.owes_you && <div className="text-green-400">They owe you: {n.owes_you}</div>}
                  {n.you_owe && <div className="text-amber-400">You owe them: {n.you_owe}</div>}
                </div>
              )}
              <div>
                <div className="text-[10px] text-gray-500 uppercase font-bold mb-2">Skills</div>
                {(n.skills || []).length === 0
                  ? <div className="text-gray-600 text-xs">No known skills</div>
                  : (n.skills || []).map(s => (
                    <div key={s.name || s} className="flex justify-between bg-gray-900 p-2 rounded border border-gray-800 mb-1 text-xs">
                      <span className="text-gray-200">{s.name || s}</span>
                      <span className="text-blue-400 uppercase">{s.level || ''}</span>
                    </div>
                  ))}
              </div>
              <div>
                <div className="text-[10px] text-gray-500 uppercase font-bold mb-2">Their Network</div>
                {(n.network || []).length === 0
                  ? <div className="text-gray-600 text-xs">No known associates</div>
                  : (n.network || []).map(nm => (
                    <button key={nm} type="button" onClick={() => setSelectedNpcName(nm)} className="w-full text-left text-xs text-gray-300 py-1 border-b border-gray-900">· {nm}</button>
                  ))}
              </div>
              {n.lastSeen && (
                <div className="text-[9px] text-gray-600">Last seen: {new Date(n.lastSeen).toLocaleString()}</div>
              )}
            </div>
            {!n.deceased && (
              <div className="p-3 border-t border-gray-800 grid grid-cols-2 gap-2 shrink-0">
                <button onClick={() => onTalkNpc && onTalkNpc(n.name)}
                  className="bg-purple-900/50 border border-purple-700 text-purple-200 text-xs font-bold py-2 rounded col-span-2">Talk</button>
                <button onClick={() => onCallNpc && onCallNpc(n.name)}
                  className="bg-green-900/40 border border-green-800 text-green-300 text-xs font-bold py-2 rounded">Call</button>
                <button onClick={() => onTextNpc && onTextNpc(n.name)}
                  className="bg-blue-900/40 border border-blue-800 text-blue-300 text-xs font-bold py-2 rounded">Text</button>
                <button onClick={() => onBorrowDevice && onBorrowDevice(n)}
                  className="bg-amber-900/40 border border-amber-800 text-amber-200 text-xs font-bold py-2 rounded col-span-2">Borrow / take their device</button>
                <button onClick={() => onGoNpc && onGoNpc(n)}
                  className="bg-gray-800 border border-gray-700 text-gray-300 text-xs font-bold py-2 rounded">Go to them</button>
                <button onClick={() => onSwitchNpc && onSwitchNpc(n)}
                  className="bg-gray-800 border border-gray-700 text-gray-300 text-xs font-bold py-2 rounded col-span-2">Live as them</button>
              </div>
            )}
          </div>
        );
      }

      return (
        <div className="flex flex-col h-full">
          <div className="bg-gray-900 p-4 border-b border-gray-700 flex gap-3 items-start">
            <LivePortrait
              name={playerName}
              appearance={charData?.appearance || charData?.backgroundDetails || ''}
              clothing={charData?.clothing || ''}
              status={liveStatus}
              facts={charData?.backgroundDetails || ''}
              className="w-28 h-36 rounded-2xl border border-white/10 object-cover shrink-0 bg-black"
            />
            <div className="min-w-0 flex-1">
              <div className="text-xl font-bold text-white uppercase">{playerName}</div>
              <div className="text-gray-500 text-xs">DOB: {charData?.dob || '-'} · {charData?.idLabel || charData?.personRecord?.idLabel || 'ID'}: {charData?.personRecord?.idNumber || charData?.ssn || 'none issued'}</div>
              <button type="button" className="block text-[10px] text-cyan-400 mt-0.5 text-left" onClick={() => onLookPlace && onLookPlace()}>📍 {location || 'Unknown'}</button>
              <button type="button" className="block mt-0.5 text-[10px] text-gray-400 text-left" onClick={() => onLookSelf && onLookSelf()}>Activity: {charData?.current_activity || 'Active in scene'} · Mood: {charData?.mood || healthData?.mental_status || 'Steady'}</button>
              <div className="text-green-400 font-bold mt-1">FUNDS: ${Number(stats?.money || 0).toFixed(2)}</div>
              <div className="flex gap-3 mt-1 text-xs">
                <span className="text-orange-500">HEAT {stats?.heat || 0}</span>
                <span className="text-purple-400">REP {stats?.rep || 0}</span>
                <span className="text-red-400">HP {stats?.hp ?? 100}/{stats?.maxHp ?? 100}</span>
              </div>
            </div>
          </div>
          <div className="flex border-b border-gray-800 bg-[#0f1115]">
            {['life', 'status', 'civic', 'skills', 'network', 'diary'].map(t => (
              <button key={t} onClick={() => setTab(t)}
                className={`flex-1 py-2.5 text-xs font-bold tracking-widest uppercase ${tab === t ? 'text-blue-400 border-b-2 border-blue-500' : 'text-gray-500'}`}>
                {t}
              </button>
            ))}
          </div>
          <div className="flex-1 overflow-y-auto p-4 custom-scrollbar">
            {tab === 'life' && <LifeProfilePanel profile={lifeProfile} npcs={npcs} onOpenPerson={setSelectedNpcName} record={charData?.personRecord} />}
            {tab === 'civic' && <CivicPanel institutions={institutions} />}
            {tab === 'status' && (
              <div className="space-y-3">
                <div className="bg-gray-900 p-3 rounded border border-gray-800 text-xs space-y-2">
                  <div className="text-[10px] text-gray-500 uppercase font-bold">Identity</div>
                  <div className="text-gray-300">Background: {charData?.backgroundId || '-'} - {charData?.backgroundDetails || 'No details'}</div>
                  <div className="text-gray-400"><span className="text-gray-500">Appearance:</span> {charData?.appearance || 'Not recorded'}</div>
                  <div className="text-gray-400"><span className="text-gray-500">Wearing:</span> {charData?.clothing || 'Not recorded'}</div>
                  <div className="text-gray-400"><span className="text-gray-500">Personality:</span> {charData?.personality || 'Not recorded'}</div>
                  <div className="text-gray-400"><span className="text-gray-500">Likes:</span> {(charData?.likes || []).join(', ') || 'Not recorded'}</div>
                  <div className="text-gray-400"><span className="text-gray-500">Dislikes:</span> {(charData?.dislikes || []).join(', ') || 'Not recorded'}</div>
                  <div className="text-gray-400"><span className="text-gray-500">Mood:</span> {charData?.mood || healthData?.mental_status || 'Steady'}</div>
                  <div className="text-gray-400"><span className="text-gray-500">Activity:</span> {charData?.current_activity || 'Here, in the scene'}</div>
                </div>
                {(charData?.backstory || charData?.liveBio) && (
                  <div className="bg-gray-900 p-3 rounded border border-cyan-900/40 text-xs space-y-2">
                    <div className="text-[10px] text-cyan-500 uppercase font-bold">Life story</div>
                    {charData?.backstory && <p className="text-gray-300 leading-relaxed">{charData.backstory}</p>}
                    {charData?.liveBio && (
                      <>
                        <div className="text-[10px] text-amber-500 uppercase font-bold mt-2">Current chapter</div>
                        <p className="text-gray-300 leading-relaxed italic">{charData.liveBio}</p>
                      </>
                    )}
                  </div>
                )}
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <button type="button" className="bg-gray-900 p-2 rounded border border-gray-800 text-left" onClick={() => onLookPlace && onLookPlace()}>
                    <div className="text-gray-500 text-[9px] uppercase">Location · tap to look</div>
                    <div className="text-blue-300 font-bold">{location || 'Unknown'}</div>
                  </button>
                  <div className="bg-gray-900 p-2 rounded border border-gray-800">
                    <div className="text-gray-500 text-[9px] uppercase">Mental</div>
                    <div className="text-purple-300 font-bold">{healthData?.mental ?? 100} · {healthData?.mental_status || 'Stable'}</div>
                  </div>
                </div>
                <div className="bg-gray-900 p-3 rounded border border-gray-800">
                  <h3 className="font-bold text-red-400 text-sm mb-2">Physical</h3>
                  {(healthData?.physical || []).length === 0
                    ? <span className="text-gray-600 text-sm">No injuries</span>
                    : healthData.physical.map((p, i) => <div key={i} className="text-red-300 text-sm">- {p}</div>)}
                </div>
                <div className="bg-gray-900 p-3 rounded border border-gray-800">
                  <h3 className="font-bold text-purple-400 text-sm mb-2">Dependencies</h3>
                  {(healthData?.addictions || []).length === 0
                    ? <span className="text-gray-600 text-sm">None detected</span>
                    : healthData.addictions.map((a, i) => <div key={i} className="text-purple-300 text-sm">- {a}</div>)}
                </div>
                <div className="bg-gray-900 p-3 rounded border border-gray-800 text-sm">
                  Hunger {stats?.hunger ?? 0}% · Thirst {stats?.thirst ?? 0}% · High {stats?.high ?? 0}%
                </div>
              </div>
            )}
            {tab === 'skills' && (
              <div className="space-y-2">
                {(skills || []).length === 0
                  ? <div className="text-gray-600 text-sm text-center py-6">No skills yet - actions in the world unlock and raise them</div>
                  : skills.map(s => {
                    const en = enrichSkill(s);
                    return (
                      <button
                        key={en.name}
                        onClick={() => setSelectedSkill(en)}
                        className="w-full text-left bg-gray-900 p-3 rounded border border-gray-800 hover:border-blue-600 flex justify-between items-start gap-2"
                      >
                        <div className="min-w-0">
                          <div className="font-bold text-gray-100">{en.name}</div>
                          <div className="text-[10px] text-gray-500 mt-0.5 line-clamp-2">{en.desc || en.how}</div>
                        </div>
                        <span className="text-[10px] bg-blue-900/30 text-blue-300 px-2 py-0.5 rounded uppercase shrink-0">{en.level || 'Novice'}</span>
                      </button>
                    );
                  })}
              </div>
            )}
            {tab === 'network' && (
              <div className="space-y-2">
                {(() => {
                  const people = orderByCloseness((npcs || []).filter(n => n && isRealPersonName(n.name)), lifeProfile);
                  return (
                    <>
                      <div className="text-[10px] text-gray-500 mb-1">People in your world · {people.length}</div>
                      {people.length === 0
                        ? <div className="text-gray-600 text-center py-6 text-sm">No contacts yet - meet people in the world</div>
                        : people.map(n => (
                    <button
                      key={n.name}
                      onClick={() => setSelectedNpcName(n.name)}
                      className="w-full text-left bg-gray-900 p-2.5 rounded border border-gray-800 hover:border-blue-700 flex gap-3 items-start"
                    >
                      <LivePortrait
                        name={n.name}
                        appearance={n.appearance || n.style || ''}
                        clothing={n.clothing || n.wearing || ''}
                        status={[n.health_status, n.mood].filter(Boolean).join(', ')}
                        facts={n.role || ''}
                        className="w-12 h-12 rounded-xl object-cover shrink-0 bg-black"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex justify-between items-start gap-2">
                          <div className={`font-bold text-sm truncate ${n.deceased ? 'text-red-400 line-through' : 'text-white'}`}>{n.name}</div>
                          <span className="text-[9px] text-blue-400 shrink-0">R {n.rapport ?? 0}</span>
                        </div>
                        <div className="text-[10px] text-gray-400 mt-0.5 truncate">
                          {n.demeanor || n.mood || 'Neutral'} · {n.deceased ? 'Deceased' : (n.health_status || 'Alive')}
                        </div>
                        <div className="text-[10px] text-cyan-400 mt-0.5 truncate">
                          📍 {n.current_location || 'Unknown'} · {n.current_activity || 'Unknown'}
                        </div>
                        {n.last_talk && <div className="text-[9px] text-gray-600 mt-0.5 truncate italic">“{n.last_talk}”</div>}
                        {(n.owes_you || n.you_owe) && (
                          <div className="text-[9px] mt-0.5">
                            {n.owes_you && <span className="text-green-500 mr-2">owes you</span>}
                            {n.you_owe && <span className="text-amber-500">you owe</span>}
                          </div>
                        )}
                      </div>
                    </button>
                  ))}
                    </>
                  );
                })()}
              </div>
            )}
            {tab === 'diary' && (
              <div className="space-y-3">
                {(diary || []).length === 0
                  ? <div className="text-gray-600 text-center py-6 text-sm">Memory empty</div>
                  : diary.map((e, i) => (
                    <div key={i} className="bg-gray-900 p-3 rounded border border-gray-800">
                      <div className="text-xs text-blue-500 mb-1">{e.time}</div>
                      <div className="text-gray-300 text-sm italic">"{e.text}"</div>
                    </div>
                  ))}
              </div>
            )}
          </div>
        </div>
      );
    }

    function InventoryView({ inventory, equippedDevice, inVehicle, onEquip, onEnterVehicle, onExitVehicle, onUse, onDrop, onGive, groundItems, onPickup, nearbyPeople }) {
      const [inspect, setInspect] = useState(null);
      const [filter, setFilter] = useState('all');
      const [giveTo, setGiveTo] = useState('');
      const kindOf = (item) => {
        const t = tagItem(item);
        if (t.tags.includes('device')) return 'device';
        if (t.tags.includes('vehicle')) return 'vehicle';
        if (t.tags.includes('weapon')) return 'weapon';
        if (t.tags.includes('food')) return 'food';
        if (t.tags.includes('drink')) return 'drink';
        if (t.tags.includes('medical')) return 'medical';
        if (t.tags.includes('car_key')) return 'car_key';
        if (t.tags.includes('door_key')) return 'door_key';
        if (t.tags.includes('tool')) return 'tool';
        return t.type || 'item';
      };
      const filtered = (inventory || []).filter(item => {
        if (filter === 'all') return true;
        return kindOf(item) === filter || (tagItem(item).tags || []).includes(filter);
      });
      if (inspect) {
        const kind = kindOf(inspect);
        const tags = tagItem(inspect).tags || [];
        const isInsideThis = inVehicle && inVehicle.name === inspect.name;
        const people = nearbyPeople || [];
        return (
          <div className="p-4 flex flex-col h-full overflow-y-auto">
            <button onClick={() => setInspect(null)} className="text-gray-400 mb-3 text-sm text-left">← Back</button>
            <img src={inspect.image || itemImageDataUri(inspect)} alt="" className="w-24 h-24 rounded-xl border border-gray-700 mb-3 object-cover" />
            <h3 className="text-lg font-bold text-white mb-1">{inspect.name}</h3>
            <div className="flex flex-wrap gap-1 mb-2">
              {tags.map(tg => (
                <span key={tg} className="text-[9px] uppercase tracking-wider bg-gray-800 text-gray-300 px-1.5 py-0.5 rounded border border-gray-700">{tg}</span>
              ))}
            </div>
            <p className="text-sm text-gray-400 mb-2">{inspect.desc || 'A non-descript item.'}</p>
            {inspect.deviceOwner && <p className="text-[11px] text-cyan-400 mb-2">Owner data: {inspect.deviceOwner}</p>}
            {inspect.linksTo && <p className="text-[11px] text-blue-400 mb-3">Links to: {inspect.linksTo}</p>}
            <div className="grid grid-cols-2 gap-2 mt-auto">
              {kind === 'device' && (
                <button onClick={() => { onEquip && onEquip(inspect); setInspect(null); }}
                  className="bg-blue-600 hover:bg-blue-500 text-white p-3 rounded font-bold text-sm">
                  {equippedDevice?.name === inspect.name ? 'Open Device' : 'Equip & Open'}
                </button>
              )}
              {kind === 'vehicle' && !isInsideThis && (
                <button onClick={() => { onEnterVehicle && onEnterVehicle(inspect); setInspect(null); }}
                  className="bg-orange-600 hover:bg-orange-500 text-white p-3 rounded font-bold text-sm">Enter Vehicle</button>
              )}
              {kind === 'vehicle' && isInsideThis && (
                <button onClick={() => { onExitVehicle && onExitVehicle(); setInspect(null); }}
                  className="bg-orange-900 hover:bg-orange-800 text-orange-200 p-3 rounded font-bold text-sm">Exit Vehicle</button>
              )}
              <button onClick={() => { onUse && onUse(inspect); setInspect(null); }}
                className="bg-gray-700 hover:bg-gray-600 text-white p-3 rounded font-bold text-sm">Use</button>
              <button onClick={() => { onDrop && onDrop(inspect); setInspect(null); }}
                className="bg-red-900/30 text-red-400 p-3 rounded border border-red-900 font-bold text-sm col-span-2">Drop here</button>
              {onGive && people.length > 0 && (
                <div className="col-span-2 space-y-2 mt-1">
                  <select
                    value={giveTo}
                    onChange={e => setGiveTo(e.target.value)}
                    className="w-full bg-[#111827] border border-gray-700 rounded p-2 text-xs text-white"
                  >
                    <option value="">Give to…</option>
                    {people.map(p => <option key={p} value={p}>{p}</option>)}
                  </select>
                  <button
                    disabled={!giveTo}
                    onClick={() => { if (!giveTo) return; onGive(inspect, giveTo); setInspect(null); setGiveTo(''); }}
                    className="w-full bg-emerald-900/40 text-emerald-200 p-3 rounded border border-emerald-800 font-bold text-sm disabled:opacity-40"
                  >Give item</button>
                </div>
              )}
            </div>
          </div>
        );
      }
      return (
        <div className="p-3 flex flex-col h-full min-h-0">
          {(groundItems || []).length > 0 && (
            <div className="mb-3 shrink-0">
              <div className="text-[10px] text-amber-500 font-bold uppercase tracking-wider mb-1">On the ground here</div>
              <div className="space-y-1 max-h-28 overflow-y-auto">
                {groundItems.map((g, i) => (
                  <div key={g.id || i} className="flex items-center gap-2 bg-amber-950/30 border border-amber-900/40 rounded p-2">
                    <img src={g.image || itemImageDataUri(g)} alt="" className="w-8 h-8 rounded border border-gray-700" />
                    <div className="flex-1 min-w-0 text-xs text-white truncate">{g.name}</div>
                    <button onClick={() => onPickup && onPickup(g)} className="text-[10px] font-bold text-amber-300 px-2 py-1 rounded border border-amber-800">Pick up</button>
                  </div>
                ))}
              </div>
            </div>
          )}
          <div className="flex gap-1 flex-wrap mb-2 shrink-0">
            {['all', 'food', 'drink', 'medical', 'car_key', 'door_key', 'device', 'weapon', 'tool', 'vehicle'].map(f => (
              <button key={f} onClick={() => setFilter(f)}
                className={`text-[9px] uppercase px-2 py-0.5 rounded border ${filter === f ? 'bg-blue-900/50 border-blue-600 text-blue-200' : 'border-gray-800 text-gray-500'}`}>{f}</button>
            ))}
          </div>
          <div className="flex-1 overflow-y-auto space-y-2 custom-scrollbar">
            {filtered.length === 0 && <div className="text-center text-gray-600 py-8 text-sm">Empty</div>}
            {filtered.map((item, i) => (
              <div key={item.id || i} onClick={() => setInspect(item)}
                className="bg-gray-900 p-2.5 rounded border border-gray-800 flex justify-between items-center cursor-pointer hover:border-gray-600 gap-3">
                <img src={item.image || itemImageDataUri(item)} alt="" className="w-12 h-12 rounded-lg border border-gray-700 object-cover shrink-0" />
                <div className="flex-1 min-w-0">
                  <div className="font-bold text-gray-200 text-sm truncate">{item.name}</div>
                  <div className="text-[10px] text-gray-500 uppercase tracking-widest">{[kindOf(item), ...(tagItem(item).tags || [])].map(t => String(t || '').trim()).filter((t, i, arr) => t && arr.findIndex(x => x.toLowerCase() === t.toLowerCase()) === i).slice(0, 3).join(' · ')}</div>
                </div>
                <div className="flex gap-1 shrink-0">
                  {equippedDevice?.name === item.name && (
                    <span className="text-[10px] bg-blue-900/40 text-blue-300 px-2 py-0.5 rounded-full border border-blue-900">PHONE</span>
                  )}
                  {inVehicle?.name === item.name && (
                    <span className="text-[10px] bg-orange-900/40 text-orange-300 px-2 py-0.5 rounded-full border border-orange-900">IN VEHICLE</span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      );
    }

    function QuestLogView({ quests, trackedQuestId, onTrack, onClose }) {
      const [showFinished, setShowFinished] = useState(true);
      const [selected, setSelected] = useState(null);
      const buckets = questsByStatus(quests || []);
      const renderQuestRow = (q, meta) => (
        <button
          key={q.id}
          onClick={() => setSelected(q)}
          className={`w-full text-left bg-gray-900 p-3 rounded border ${meta.border} hover:border-blue-600`}
        >
          <div className="flex justify-between gap-2">
            <span className={`text-sm font-bold ${q.status === 'completed' ? 'text-gray-400' : q.status === 'failed' ? 'text-red-300/90' : 'text-white'}`}>{q.title}</span>
            {trackedQuestId === q.id && <span className="text-[9px] text-amber-400 font-bold shrink-0">TRACKED</span>}
          </div>
          <div className="text-[10px] text-gray-500 mt-0.5">Giver: {q.giver || 'Unknown'} · {q.status}</div>
          {(q.stakes || q.rewards) && (
            <div className="text-[10px] text-gray-600 mt-0.5 truncate">
              {q.stakes ? `Stakes: ${q.stakes}` : ''}{q.stakes && q.rewards ? ' · ' : ''}{q.rewards ? `Reward: ${q.rewards}` : ''}
            </div>
          )}
          <div className="text-[10px] text-gray-500 mt-0.5">
            {(q.objectives || []).filter(o => !o.done).length} open / {(q.objectives || []).length} objectives
            {q.deadlineAt && q.status === 'active' ? ' · deadline' : ''}
          </div>
        </button>
      );
      if (selected) {
        const q = selected;
        const cat = QUEST_CATEGORIES[q.category] || QUEST_CATEGORIES.other;
        return (
          <div className="p-4 flex flex-col h-full overflow-y-auto custom-scrollbar">
            <button onClick={() => setSelected(null)} className="text-blue-400 text-xs font-bold mb-3 text-left">← Quest Log</button>
            <div className={`text-[10px] font-bold uppercase tracking-wider ${cat.color}`}>{cat.label} · {q.status}</div>
            <h2 className="text-xl font-bold text-white mt-1 mb-2">{q.title}</h2>
            <div className="text-[11px] text-gray-500 mb-1">Giver: <span className="text-gray-300">{q.giver || 'Unknown'}</span></div>
            {q.origin && <div className="text-[11px] text-gray-500 mb-3">Obtained: <span className="text-gray-400">{q.origin}</span></div>}
            <div className="bg-gray-900 border border-gray-800 rounded-lg p-3 text-sm text-gray-300 italic leading-relaxed mb-4">
              {q.summary || 'No journal entry yet.'}
            </div>
            {q.stakes && (
              <div className="text-[11px] text-amber-300/90 mb-2">At stake: {q.stakes}</div>
            )}
            {q.costs && (
              <div className="text-[11px] text-red-300/80 mb-2">If you fail: {q.costs}</div>
            )}
            {q.deadlineAt && q.status === 'active' && (
              <div className="text-[11px] text-orange-300/90 mb-3">Deadline: {new Date(q.deadlineAt).toLocaleString()}</div>
            )}
            {q.status === 'failed' && q.failedReason && (
              <div className="text-[11px] text-red-400 mb-3">Failed: {q.failedReason}</div>
            )}
            {q.progressNote && (
              <div className="text-[11px] text-gray-400 mb-3">Latest: {q.progressNote}</div>
            )}
            <div className="text-[10px] text-gray-500 font-bold uppercase mb-2">Objectives</div>
            <div className="space-y-1.5 mb-4">
              {(q.objectives || []).length === 0 && <div className="text-gray-600 text-xs">No objectives listed</div>}
              {(q.objectives || []).map((o, i) => (
                <div key={i} className={`text-xs flex gap-2 ${o.done ? 'text-gray-500 line-through' : 'text-gray-200'}`}>
                  <span>{o.done ? '☑' : '☐'}</span>
                  <span>{o.text || o}</span>
                </div>
              ))}
            </div>
            {q.rewards && <div className="text-[11px] text-amber-400/80 mb-2">Reward: {q.rewards}</div>}
            {q.rewardsApplied && <div className="text-[10px] text-green-400/80 mb-2">Rewards applied to your life.</div>}
            {q.costsApplied && <div className="text-[10px] text-red-400/80 mb-2">Failure costs applied.</div>}
            <button
              onClick={() => onTrack && onTrack(trackedQuestId === q.id ? null : q.id)}
              disabled={q.status !== 'active'}
              className={`w-full py-2.5 rounded font-bold text-sm border ${trackedQuestId === q.id ? 'bg-amber-900/40 border-amber-600 text-amber-300' : 'bg-gray-800 border-gray-700 text-gray-200'} disabled:opacity-40`}
            >
              {trackedQuestId === q.id ? '✓ Tracking - Untrack' : 'Track this quest'}
            </button>
          </div>
        );
      }
      return (
        <div className="p-4 flex flex-col h-full min-h-0">
          <div className="flex items-center justify-between mb-3 shrink-0">
            <div className="text-xs text-gray-500">
              {buckets.active.length} active · {buckets.completed.length} done · {buckets.failed.length} failed
            </div>
            <label className="text-[11px] text-gray-400 flex items-center gap-1.5 cursor-pointer">
              <input type="checkbox" checked={showFinished} onChange={e => setShowFinished(e.target.checked)} className="accent-blue-500" />
              Show finished
            </label>
          </div>
          <div className="flex-1 overflow-y-auto space-y-4 custom-scrollbar">
            {buckets.active.length === 0 && (!showFinished || (buckets.completed.length === 0 && buckets.failed.length === 0)) && (
              <div className="text-center text-gray-600 py-10 text-sm space-y-3">
                <div>No quests yet — talk to people, work, and live your life to pick up objectives.</div>
                <button type="button" onClick={() => { onClose && onClose(); }} className="border border-amber-800 text-amber-200 px-3 py-2 text-xs">Close and look for work</button>
              </div>
            )}
            {[{ key: 'active', label: 'Active', qs: buckets.active }, ...(showFinished ? [
              { key: 'completed', label: 'Completed', qs: buckets.completed },
              { key: 'failed', label: 'Failed', qs: buckets.failed }
            ] : [])].map(section => {
              if (!section.qs.length) return null;
              return (
                <div key={section.key}>
                  <div className="text-[10px] font-bold uppercase tracking-widest mb-1.5 text-gray-400">{section.label}</div>
                  <div className="space-y-1.5">
                    {section.qs.map(q => renderQuestRow(q, QUEST_CATEGORIES[q.category] || QUEST_CATEGORIES.other))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      );
    }

    function ConversationView({ conversation, charData, npcs, stats, healthData, onSend, onEnd, isProcessing }) {
      const [draft, setDraft] = useState('');
      const endRef = useRef(null);
      useEffect(() => {
        endRef.current?.scrollIntoView({ behavior: 'smooth' });
      }, [conversation?.lines?.length, isProcessing]);
      if (!conversation) {
        return <div className="p-6 text-center text-gray-500 text-sm">No active conversation.</div>;
      }
      const playerName = `${charData?.firstName || ''} ${charData?.lastName || ''}`.trim() || charData?.firstName || 'You';
      const playerFirst = charData?.firstName || 'You';
      const parts = sanitizeConversationParticipants(conversation.participants || [], playerName);
      const isMine = (speaker) => {
        const s = String(speaker || '').trim().toLowerCase();
        return s === playerName.toLowerCase() || s === playerFirst.toLowerCase() || s === 'you' || s === 'player' || s === 'me';
      };
      return (
        <div className="flex flex-col h-full min-h-0 bg-[#0a0c10]">
          <div className="p-3 border-b border-gray-800 flex items-center gap-2 overflow-x-auto shrink-0">
            {parts.map((name, idx) => (
              <div key={`${name}-${idx}`} className="flex flex-col items-center shrink-0">
                <LivePortrait {...personLook(name, npcs, charData, healthData, stats)} className="w-10 h-10 rounded-full border border-gray-600 object-cover" />
                <span className="text-[9px] text-gray-400 mt-0.5 max-w-[72px] truncate">{name}</span>
              </div>
            ))}
            <button onClick={onEnd} className="ml-auto text-[10px] text-red-400 font-bold border border-red-900 rounded px-2 py-1 shrink-0">End</button>
          </div>
          <div className="flex-1 overflow-y-auto p-3 space-y-3 custom-scrollbar">
            {(conversation.lines || []).length === 0 && (
              <div className="text-center text-gray-600 text-xs py-6">Conversation started — say something.</div>
            )}
            {(conversation.lines || []).map((line, i) => {
              const mine = isMine(line.speaker);
              const who = mine ? playerName : (line.speaker || parts[0] || 'Them');
              return (
                <div key={i} className={`flex items-end gap-2 ${mine ? 'justify-end' : 'justify-start'}`}>
                  {!mine && <LivePortrait {...personLook(who, npcs, charData, healthData, stats)} className="w-8 h-8 rounded-full object-cover shrink-0 border border-gray-700" />}
                  <div className={`max-w-[75%] rounded-2xl px-3 py-2 text-xs leading-relaxed ${mine ? 'bg-blue-900/60 text-blue-50 rounded-br-sm' : 'bg-gray-800 text-gray-200 rounded-bl-sm'}`}>
                    {!mine && <div className="text-[9px] text-gray-500 font-bold mb-0.5">{who}</div>}
                    {line.text}
                  </div>
                  {mine && <LivePortrait {...personLook(playerName, npcs, charData, healthData, stats)} className="w-8 h-8 rounded-full object-cover shrink-0 border border-blue-700" />}
                </div>
              );
            })}
            {isProcessing && <div className="text-gray-600 text-xs animate-pulse px-2">...</div>}
            <div ref={endRef} />
          </div>
          {(conversation.suggestions || []).length > 0 && (
            <div className="px-2 pt-1 flex gap-1 overflow-x-auto shrink-0 pb-1">
              {conversation.suggestions.map((s, i) => (
                <button
                  key={i}
                  disabled={isProcessing}
                  onClick={() => onSend(s)}
                  className="shrink-0 max-w-[220px] text-left text-[10px] leading-snug bg-purple-950/50 border border-purple-800/60 text-purple-200 px-2 py-1.5 rounded-lg hover:bg-purple-900/40"
                >{s}</button>
              ))}
            </div>
          )}
          <form
            className="p-2 border-t border-gray-800 flex gap-2 shrink-0"
            onSubmit={e => {
              e.preventDefault();
              if (!draft.trim() || isProcessing) return;
              onSend(draft.trim());
              setDraft('');
            }}
          >
            <input
              value={draft}
              onChange={e => setDraft(e.target.value)}
              placeholder="Say something..."
              disabled={isProcessing}
              className="flex-1 bg-gray-900 border border-gray-700 rounded-full px-3 py-2 text-xs text-white outline-none focus:border-blue-600"
            />
            <button type="submit" disabled={isProcessing || !draft.trim()} className="bg-blue-600 text-white text-xs font-bold px-4 rounded-full disabled:opacity-40">Send</button>
          </form>
        </div>
      );
    }

    // Shell with Phone / Vehicle tabs - vehicle only when player is inside one
    function VehicleHome({ device, location, onExitVehicle, onAction, setView }) {
      const [radioIdx, setRadioIdx] = useState(0);
      const [radioOn, setRadioOn] = useState(true);
      useEffect(() => {
        if (!radioOn) return;
        const id = setInterval(() => setRadioIdx(i => i + 1), 8000);
        return () => clearInterval(id);
      }, [radioOn]);
      const line = RADIO_POOL[radioIdx % RADIO_POOL.length];
      return (
        <div className="p-4 flex flex-col gap-3 h-full">
          <div className="flex justify-between items-center">
            <div className="text-orange-400 font-bold text-xs tracking-widest uppercase">{device?.name || 'Vehicle'}</div>
            {onExitVehicle && (
              <button onClick={() => { onAction(`[VEHICLE OS] Player exits the ${device?.name || 'vehicle'}`, true); onExitVehicle(); }}
                className="text-[10px] px-2 py-1 rounded border border-orange-800 text-orange-300 hover:bg-orange-950">Exit Vehicle</button>
            )}
          </div>
          <div className="bg-gray-900 rounded-xl p-3 border border-green-900/40">
            <div className="flex justify-between items-center mb-1">
              <div className="text-green-400 font-bold text-[10px] tracking-widest">RADIO · 98.7 NIGHTWIRE</div>
              <button onClick={() => setRadioOn(o => !o)} className="text-[9px] text-gray-400 font-bold">{radioOn ? 'ON' : 'OFF'}</button>
            </div>
            <div className="text-[11px] text-gray-300 italic min-h-[32px]">{radioOn ? line : 'Radio muted.'}</div>
            <button
              onClick={() => { setRadioIdx(i => i + 1); onAction('[VEHICLE OS] Player retunes the car radio', true); }}
              className="mt-2 text-[10px] bg-green-900/40 border border-green-800 text-green-300 px-2 py-1 rounded font-bold"
            >Next station</button>
          </div>
          <div className="grid grid-cols-3 gap-3 flex-1">
            <div className="bg-gray-900 rounded-xl p-3 flex flex-col border border-gray-800">
              <div className="text-blue-400 font-bold text-xs mb-2">NAV</div>
              <div className="flex-1 flex items-center justify-center text-gray-400 text-xs text-center">{location}</div>
              <button onClick={() => setView('maps')} className="bg-blue-600 text-xs p-2 rounded font-bold mt-2">Maps</button>
            </div>
            <div className="bg-gray-900 rounded-xl p-3 flex flex-col border border-gray-800">
              <div className="text-green-400 font-bold text-xs mb-2">AUDIO</div>
              <button onClick={() => onAction("[VEHICLE OS] Player changes the music playlist", true)} className="bg-green-700 text-xs p-2 rounded font-bold mt-auto">Track</button>
            </div>
            <div className="bg-gray-900 rounded-xl p-3 grid grid-cols-1 gap-2 content-start border border-gray-800">
              <button onClick={() => setView('phone')} className="bg-blue-500 text-xs p-2 rounded font-bold">Dialer</button>
              <button onClick={() => setView('browser')} className="bg-orange-500 text-xs p-2 rounded font-bold">Browser</button>
            </div>
          </div>
        </div>
      );
    }

    function MapsApp({ headerBack, location, inputVal, setInputVal, phoneData, patchPhone, onAction, npcs }) {
      const [nearby, setNearby] = useState(phoneData?.nearbyPlaces || []);
      const searchNearby = () => {
        const places = [];
        for (let i = 0; i < 4; i++) {
          const tmpl = BUSINESS_TEMPLATES[Math.floor(Math.random() * BUSINESS_TEMPLATES.length)];
          const name = tmpl.names[Math.floor(Math.random() * tmpl.names.length)];
          const district = CITY_DISTRICTS[Math.floor(Math.random() * CITY_DISTRICTS.length)];
          const owner = ['Ray', 'Mina', 'Cole', 'Sasha', 'Vic', 'Nora'][Math.floor(Math.random() * 6)]
            + ' ' + ['Okada', 'Cruz', 'Voss', 'Park', 'Hale'][Math.floor(Math.random() * 5)];
          places.push({
            id: Date.now() + i,
            name,
            kind: tmpl.kind,
            district,
            owner,
            open: Math.random() > 0.25
          });
        }
        setNearby(places);
        patchPhone(p => {
          p.nearbyPlaces = places;
          if (!p.bookmarks) p.bookmarks = [];
          places.forEach(pl => {
            const url = `local.${pl.name.toLowerCase().replace(/[^a-z0-9]+/g, '')}.biz`;
            if (!p.bookmarks.some(b => b.url === url)) {
              p.bookmarks.push({ title: pl.name, url });
            }
          });
        });
        // Register owners as NPCs via GM-facing action + local patch through onAction narrative
        const summary = places.map(p => `${p.name} (${p.kind}, ${p.district}, owner ${p.owner}, ${p.open ? 'open' : 'closed'})`).join('; ');
        onAction(`[MAPS] Player searches nearby around ${location}. Found: ${summary}. Register each owner as an NPC contact with current_location at their business.`, true);
      };
      return (
        <div className="bg-gray-950 h-full flex flex-col">
          {headerBack('Maps')}
          <div className="p-4 space-y-3 flex-1 overflow-y-auto">
            <div className="bg-gray-900 border border-gray-800 rounded-xl p-4">
              <div className="text-[10px] text-blue-400 font-bold tracking-widest mb-1">YOU ARE HERE</div>
              <div className="text-sm font-bold text-white">{location || 'Unknown'}</div>
            </div>
            <div className="text-[10px] text-gray-500 uppercase font-bold">Navigate</div>
            <input value={inputVal} onChange={e => setInputVal(e.target.value)} placeholder="Destination..."
              className="w-full bg-gray-900 border border-gray-700 rounded px-3 py-2 text-xs text-white" />
            <button
              onClick={() => {
                if (!inputVal.trim()) return;
                onAction(`[MAPS] Player sets navigation destination to: ${inputVal.trim()}. Current location: ${location}.`, true);
                setInputVal('');
              }}
              className="w-full bg-blue-600 py-2.5 rounded font-bold text-xs"
            >Start Navigation (GM)</button>
            <button
              onClick={searchNearby}
              className="w-full bg-gray-800 py-2.5 rounded font-bold text-xs border border-gray-700"
            >Search Nearby</button>
            {nearby.length > 0 && (
              <div className="space-y-2 pt-2">
                <div className="text-[10px] text-gray-500 uppercase font-bold">Nearby places</div>
                {nearby.map(pl => (
                  <div key={pl.id} className="bg-gray-900 border border-gray-800 rounded-lg p-3">
                    <div className="flex justify-between">
                      <div className="text-xs font-bold text-white">{pl.name}</div>
                      <span className={`text-[9px] font-bold ${pl.open ? 'text-green-400' : 'text-red-400'}`}>{pl.open ? 'OPEN' : 'CLOSED'}</span>
                    </div>
                    <div className="text-[10px] text-gray-500">{pl.kind} · {pl.district}</div>
                    <div className="text-[10px] text-blue-400 mt-1">Owner: {pl.owner}</div>
                    <button
                      onClick={() => onAction(`[MAPS] Player heads toward ${pl.name} (${pl.kind}) in ${pl.district}. Owner: ${pl.owner}.`, true)}
                      className="mt-2 text-[10px] font-bold text-blue-300"
                    >Go there →</button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      );
    }

    function TimeSkipPanel({ gameTime, onSkip }) {
      const [mode, setMode] = useState('calendar');
      const [custom, setCustom] = useState('');
      const [pick, setPick] = useState(() => {
        const d = gameTime instanceof Date ? new Date(gameTime) : new Date();
        return d.toISOString().slice(0, 16);
      });
      const go = (date, note) => {
        if (!(date instanceof Date) || Number.isNaN(date.getTime())) return;
        onSkip(date, note);
      };
      const parseCustom = () => {
        const raw = custom.trim();
        const rel = raw.match(/^([+-]?\d+)\s*(min|minute|minutes|hr|hour|hours|day|days|week|weeks|month|months|year|years|y)?$/i);
        if (rel) {
          const n = parseInt(rel[1], 10);
          const unit = (rel[2] || 'day').toLowerCase();
          const d = new Date(gameTime);
          if (/min/.test(unit)) d.setMinutes(d.getMinutes() + n);
          else if (/hr|hour/.test(unit)) d.setHours(d.getHours() + n);
          else if (/week/.test(unit)) d.setDate(d.getDate() + n * 7);
          else if (/month/.test(unit)) d.setMonth(d.getMonth() + n);
          else if (/year|^y$/.test(unit)) d.setFullYear(d.getFullYear() + n);
          else d.setDate(d.getDate() + n);
          return d;
        }
        const abs = new Date(raw);
        if (!Number.isNaN(abs.getTime())) return abs;
        const yearOnly = parseInt(raw, 10);
        if (!Number.isNaN(yearOnly) && Math.abs(yearOnly) > 100) {
          const d = new Date(gameTime);
          d.setFullYear(yearOnly);
          return d;
        }
        return null;
      };
      return (
        <div className="p-4 space-y-3 text-sm">
          <p className="text-[11px] text-gray-500">Jump forward or backward. The world, every known person, and their networks will be rewritten for the new date.</p>
          <div className="flex gap-2">
            <button onClick={() => setMode('calendar')} className={`flex-1 py-1.5 text-xs font-bold rounded ${mode === 'calendar' ? 'bg-blue-700' : 'bg-gray-800'}`}>Calendar</button>
            <button onClick={() => setMode('custom')} className={`flex-1 py-1.5 text-xs font-bold rounded ${mode === 'custom' ? 'bg-blue-700' : 'bg-gray-800'}`}>Custom</button>
          </div>
          {mode === 'calendar' && (
            <>
              <input type="datetime-local" value={pick} onChange={e => setPick(e.target.value)}
                className="w-full bg-[#111827] border border-[#374151] p-2 text-white rounded" />
              <div className="grid grid-cols-3 gap-2">
                {[
                  ['+1 day', 1], ['+1 week', 7], ['+1 month', 30],
                  ['+1 year', 365], ['-1 day', -1], ['-1 year', -365]
                ].map(([label, days]) => (
                  <button key={label} onClick={() => {
                    const d = new Date(gameTime);
                    if (label === '+1 month') d.setMonth(d.getMonth() + 1);
                    else d.setDate(d.getDate() + days);
                    go(d, label);
                  }} className="bg-gray-800 hover:bg-gray-700 rounded py-2 text-xs font-bold">{label}</button>
                ))}
              </div>
              <button onClick={() => go(new Date(pick), 'calendar pick')} className="w-full bg-blue-700 hover:bg-blue-600 py-2 rounded font-bold text-xs">Jump to selected</button>
            </>
          )}
          {mode === 'custom' && (
            <>
              <input value={custom} onChange={e => setCustom(e.target.value)}
                placeholder="+3 years, -2 months, 1994, 3542, 2026-12-01"
                className="w-full bg-[#111827] border border-[#374151] p-2 text-white rounded text-xs" />
              <button onClick={() => {
                const d = parseCustom();
                if (!d) return;
                go(d, `custom: ${custom}`);
              }} className="w-full bg-blue-700 hover:bg-blue-600 py-2 rounded font-bold text-xs">Apply jump</button>
            </>
          )}
        </div>
      );
    }

    function DeviceOSShell({ phone, vehicle, initialTab, phoneData, setPhoneData, charData, location, gameTime, worldYear, npcs, stats, setStats, onExitVehicle, onAction, onBrowsePage, phoneBeat, apiError }) {
      const hasPhone = !!phone;
      const hasVehicle = !!vehicle;
      const [tab, setTab] = useState(
        initialTab === 'vehicle' && hasVehicle ? 'vehicle'
          : hasPhone ? 'phone'
          : hasVehicle ? 'vehicle' : 'none'
      );
      React.useEffect(() => {
        if (tab === 'vehicle' && !hasVehicle) setTab(hasPhone ? 'phone' : 'none');
      }, [hasVehicle, hasPhone, tab]);

      if (!hasPhone && !hasVehicle) {
        const y = worldYear || (gameTime && gameTime.getFullYear && gameTime.getFullYear()) || 2026;
        const era = deviceEraForYear(y);
        if (era.kind === 'none' || era.kind === 'telegraph' || era.kind === 'landline') {
          return (
            <div className="m-4 p-4 border border-amber-900 text-amber-100" style={{ background: '#1c1410', fontFamily: 'serif' }}>
              <div className="text-xs tracking-widest mb-2">{era.label.toUpperCase()} · {y}</div>
              <p className="text-sm">No handheld. Use messengers, the wire office, or a shared phone. The world still tracks contacts and messages under the device button.</p>
              <button onClick={() => onAction(`[DEVICE] Player uses period communication (${era.label}) in ${y}.`, false)}
                className="mt-3 border border-amber-700 px-3 py-1 text-xs">Open {era.label}</button>
            </div>
          );
        }
        return (
          <div className="text-center text-red-500 py-12 font-bold m-4">
            NO DEVICE AVAILABLE.<br />
            <span className="text-gray-400 text-sm font-normal">Equip a phone from Inventory, or Enter a vehicle to access Vehicle OS.</span>
            <div className="mt-4">
              <button type="button" onClick={() => onAction('[DEVICE] Player checks pockets and inventory for a phone or radio.', false)} className="border border-gray-600 text-gray-200 px-3 py-2 text-xs font-normal">Search pockets</button>
            </div>
          </div>
        );
      }

      const shared = {
        phoneData, setPhoneData, charData, location, gameTime, npcs, stats, setStats, onAction, onBrowsePage, apiError
      };

      return (
        <div className="flex flex-col h-full min-h-[480px]">
          {(hasPhone && hasVehicle) && (
            <div className="flex border-b border-gray-800 shrink-0">
              <button onClick={() => setTab('phone')}
                className={`flex-1 py-2.5 text-xs font-bold tracking-wider ${tab === 'phone' ? 'text-blue-400 border-b-2 border-blue-500 bg-blue-950/20' : 'text-gray-500 hover:text-gray-300'}`}>PHONE</button>
              <button onClick={() => setTab('vehicle')}
                className={`flex-1 py-2.5 text-xs font-bold tracking-wider ${tab === 'vehicle' ? 'text-orange-400 border-b-2 border-orange-500 bg-orange-950/20' : 'text-gray-500 hover:text-gray-300'}`}>VEHICLE</button>
            </div>
          )}
          <div className="flex-1 overflow-hidden">
            {tab === 'phone' && hasPhone && <DeviceView mode="phone" device={phone} worldYear={worldYear || (gameTime && gameTime.getFullYear())} phoneBeat={phoneBeat} {...shared} />}
            {tab === 'vehicle' && hasVehicle && <DeviceView mode="vehicle" device={vehicle} {...shared} onExitVehicle={onExitVehicle} />}
          </div>
        </div>
      );
    }

    function DeviceView({ mode, device, phoneData, setPhoneData, charData, location, gameTime, worldYear, npcs, stats, setStats, onAction, onBrowsePage, onExitVehicle, phoneBeat, apiError }) {
      const [view, setView] = useState(() => (phoneData?.activeCall?.with ? 'incall' : 'home'));
      const [activeThread, setActiveThread] = useState(null);
      const [inputVal, setInputVal] = useState('');
      const [urlBar, setUrlBar] = useState('');
      const [page, setPage] = useState(null);
      const [pageLoading, setPageLoading] = useState(false);
      const [phoneTab, setPhoneTab] = useState('keypad'); // keypad | recents | voicemail
      const [composePost, setComposePost] = useState('');
      const [socialProfile, setSocialProfile] = useState(null); // author name
      const [openComments, setOpenComments] = useState(null); // post id
      const [commentDraft, setCommentDraft] = useState('');
      const [payTab, setPayTab] = useState('home'); // home | send | request | activity | notes
      const [payAmount, setPayAmount] = useState('');
      const [payTarget, setPayTarget] = useState('');
      const [payNote, setPayNote] = useState('');
      const [callWith, setCallWith] = useState(() => phoneData?.activeCall?.with || null);
      const [callSecs, setCallSecs] = useState(0);
      const [callDraft, setCallDraft] = useState('');
      const [callNotice, setCallNotice] = useState('');
      const [rideDest, setRideDest] = useState('');
      const [noteDraft, setNoteDraft] = useState('');
      const isCar = mode === 'vehicle';
      const callScrollRef = useRef(null);
      // Survive remounts: restore live call from phoneData
      useEffect(() => {
        const ac = phoneData?.activeCall;
        if (ac?.with) {
          setCallWith(ac.with);
          setView('incall');
        }
      }, [phoneData?.activeCall?.with]);
      useEffect(() => {
        if (view !== 'incall') return undefined;
        const tick = () => {
          const started = phoneData?.activeCall?.startedAt;
          if (started) setCallSecs(Math.max(0, Math.floor((Date.now() - started) / 1000)));
          else setCallSecs(s => s + 1);
        };
        tick();
        const id = setInterval(tick, 1000);
        return () => clearInterval(id);
      }, [view, callWith, phoneData?.activeCall?.startedAt]);
      useEffect(() => {
        callScrollRef.current?.scrollIntoView({ behavior: 'smooth' });
      }, [phoneData?.activeCall?.lines?.length, phoneBeat?.narrative]);
      const timeStr = gameTime instanceof Date
        ? gameTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        : String(gameTime || '');

      const patchPhone = (fn) => setPhoneData(prev => {
        const next = deepClone(prev || INITIAL_PHONE);
        fn(next);
        return next;
      });

      const sendText = () => {
        if (!inputVal.trim() || !activeThread) return;
        const text = inputVal.trim();
        patchPhone(p => {
          if (!p.messages) p.messages = {};
          if (!p.messages[activeThread]) p.messages[activeThread] = [];
          p.messages[activeThread].push({ sender: 'me', text, time: timeStr });
          if (!p.contactBook) p.contactBook = normalizeContactBook(p);
          if (!p.contactBook.some(c => contactNameOf(c).toLowerCase() === activeThread.toLowerCase())) {
            p.contactBook.push({ name: activeThread, number: null });
          }
          p.contacts = p.contactBook.map(c => contactNameOf(c)).filter(Boolean);
        });
        onAction(`[PHONE INTERFACE] Player texts ${activeThread}: "${text}". They may reply later or not at all.`, true);
        setInputVal('');
      };

      const placeCall = (target) => {
        const raw = String(target || '').trim();
        if (!raw) {
          setCallNotice('Nothing to call.');
          return;
        }
        const looked = lookupContactNumber(phoneData, raw);
        if (!looked.ok) {
          setCallNotice(looked.reason || 'Cannot place this call.');
          return;
        }
        setCallNotice('');
        const who = looked.name;
        const number = looked.number;
        const npc = (npcs || []).find(n => String(n?.name || '').toLowerCase() === who.toLowerCase());
        const lifeHint = npc
          ? [npc.role, npc.mood, npc.current_activity, npc.current_location].filter(Boolean).join('; ')
          : (phoneData?.life ? `${phoneData.life.role || ''}; ${phoneData.life.drive || ''}` : '');
        setCallSecs(0);
        setCallWith(who);
        setView('incall');
        patchPhone(p => {
          if (!p.callLogs) p.callLogs = [];
          p.callLogs.unshift({
            type: 'Outgoing',
            target: who,
            caller: who,
            number,
            duration_minutes: 0,
            time: timeStr,
            topic: 'Call placed'
          });
          if (!p.contactBook) p.contactBook = normalizeContactBook(p);
          const idx = p.contactBook.findIndex(c => contactNameOf(c).toLowerCase() === who.toLowerCase());
          if (idx >= 0) p.contactBook[idx] = { ...p.contactBook[idx], name: who, number: number || p.contactBook[idx].number };
          else if (!/^[\d\s\-()+.]+$/.test(who)) p.contactBook.push({ name: who, number });
          p.contacts = p.contactBook.map(c => contactNameOf(c)).filter(Boolean);
          p.activeCall = {
            with: who,
            number,
            startedAt: Date.now(),
            lines: [
              { speaker: 'system', text: `Calling ${who}${number ? ` at ${number}` : ''}…` }
            ]
          };
        });
        onAction(
          `[PHONE] Player calls ${who}${number ? ` (${number})` : ''}. ` +
          `Keep this call live in the phone conversation box. Their life: ${lifeHint || 'unknown — invent a feasible life'}. ` +
          `They answer. Do not invent words the player did not say. Put their spoken reply in conversation.lines and phone_updates.new_calls summary.`,
          true
        );
      };

      const sendCallLine = () => {
        const text = callDraft.trim();
        if (!text || !callWith) return;
        const speaker = charData?.firstName || 'You';
        patchPhone(p => {
          if (!p.activeCall) p.activeCall = { with: callWith, lines: [] };
          if (!p.activeCall.lines) p.activeCall.lines = [];
          p.activeCall.lines.push({ speaker, text });
        });
        setCallDraft('');
        onAction(
          `[PHONE] Player says on the call with ${callWith}: "${text}". Continue the live call. Put their reply in conversation.lines and phone_updates.new_calls.`,
          true
        );
      };

      const loadUrl = async (raw) => {
        let u = (raw || urlBar || '').trim();
        if (!u) return;
        u = u.replace(/^https?:\/\//i, '');
        setUrlBar(u);
        setPageLoading(true);
        setView('browser');
        const result = await onBrowsePage(u, { location, charData });
        setPage(result);
        setPageLoading(false);
        patchPhone(p => {
          if (!p.browserHistory) p.browserHistory = [];
          p.browserHistory.unshift({ url: result.url, title: result.title, time: timeStr });
          p.browserHistory = p.browserHistory.slice(0, 40);
        });
        onAction(`[BROWSER] Player visits ${result.url} (${result.title}). Page loaded in-device.`, true);
      };

      const addBookmark = () => {
        if (!page?.url) return;
        patchPhone(p => {
          if (!p.bookmarks) p.bookmarks = [];
          if (!p.bookmarks.some(b => b.url === page.url)) {
            p.bookmarks.push({ title: page.title || page.url, url: page.url });
          }
        });
      };

      const installApp = (name) => {
        patchPhone(p => {
          if (!p.apps) p.apps = [];
          if (!p.apps.includes(name)) p.apps.push(name);
        });
        onAction(`[APP STORE] Player installs ${name}`, true);
      };

      const takePhoto = () => {
        const shot = { id: Date.now(), label: `Photo @ ${location || 'unknown'}`, time: timeStr, location: location || 'unknown' };
        patchPhone(p => {
          if (!p.cameraRoll) p.cameraRoll = [];
          p.cameraRoll.unshift(shot);
        });
        onAction(`[CAMERA] Player takes a photo at ${location}. Log as potential evidence.`, true);
      };

      const postSocial = () => {
        if (!composePost.trim()) return;
        const author = charData?.firstName || 'You';
        const handle = `@${(charData?.firstName || 'user').toLowerCase()}`;
        patchPhone(p => {
          if (!p.socialPosts) p.socialPosts = [];
          p.socialPosts.unshift({
            id: Date.now(), author, handle, content: composePost.trim(), likes: 0, liked: false, time: 'now', commentList: []
          });
          if (!p.socialProfiles) p.socialProfiles = {};
          if (!p.socialProfiles[author]) {
            p.socialProfiles[author] = { handle, bio: 'Living life.', friends: [], location: location || 'City', posts: [] };
          }
          p.socialProfiles[author].posts = [composePost.trim(), ...(p.socialProfiles[author].posts || [])].slice(0, 20);
        });
        onAction(`[SOCIALNET] Player posts: "${composePost.trim()}"`, true);
        setComposePost('');
      };

      const toggleLike = (postId) => {
        patchPhone(p => {
          const post = (p.socialPosts || []).find(x => x.id === postId);
          if (!post) return;
          if (post.liked) { post.liked = false; post.likes = Math.max(0, (post.likes || 1) - 1); }
          else { post.liked = true; post.likes = (post.likes || 0) + 1; }
        });
      };

      const addComment = (postId) => {
        if (!commentDraft.trim()) return;
        const user = charData?.firstName || 'You';
        const text = commentDraft.trim();
        patchPhone(p => {
          const post = (p.socialPosts || []).find(x => x.id === postId);
          if (!post) return;
          if (!post.commentList) post.commentList = [];
          post.commentList.push({ user, text, time: 'now' });
        });
        onAction(`[SOCIALNET] Player comments on a post: "${text}"`, true);
        setCommentDraft('');
      };

      const openSocialProfile = (author) => {
        patchPhone(p => {
          if (!p.socialProfiles) p.socialProfiles = {};
          if (!p.socialProfiles[author]) {
            const handle = `@${String(author).toLowerCase().replace(/\s+/g, '_')}`;
            p.socialProfiles[author] = {
              handle,
              bio: 'No bio yet.',
              friends: [],
              location: 'Unknown',
              posts: (p.socialPosts || []).filter(x => x.author === author).map(x => x.content)
            };
          }
        });
        setSocialProfile(author);
      };

      const payHandle = phoneData?.payHandle || `$${(charData?.firstName || 'user').toLowerCase()}${String(charData?.lastName || '').toLowerCase().slice(0, 4)}`;
      const persistPayHandle = () => {
        if (!phoneData?.payHandle) patchPhone(p => { p.payHandle = payHandle; });
      };

      const paySend = () => {
        const amt = parseFloat(payAmount);
        const target = payTarget.trim();
        if (!target || !(amt > 0)) return;
        const bal = Number(stats?.money ?? 0);
        if (amt > bal) {
          patchPhone(p => {
            if (!p.payNotifications) p.payNotifications = [];
            p.payNotifications.unshift({ id: Date.now(), type: 'error', text: `Insufficient funds for $${amt.toFixed(2)}`, time: timeStr, read: false });
          });
          return;
        }
        if (setStats) setStats(s => ({ ...s, money: Math.max(0, Number(s.money || 0) - amt) }));
        patchPhone(p => {
          if (!p.payHistory) p.payHistory = [];
          p.payHistory.unshift({ id: Date.now(), dir: 'out', amount: amt, party: target, note: payNote || '', time: timeStr, status: 'sent' });
          if (!p.payNotifications) p.payNotifications = [];
          p.payNotifications.unshift({ id: Date.now() + 1, type: 'sent', text: `You paid ${target} $${amt.toFixed(2)}`, time: timeStr, read: false });
        });
        onAction(`[PAYNET] Player sends $${amt.toFixed(2)} to ${target}${payNote ? ` note: "${payNote}"` : ''}. Balance was $${bal.toFixed(2)}.`, true);
        setPayAmount(''); setPayTarget(''); setPayNote(''); setPayTab('activity');
      };

      const payRequest = () => {
        const amt = parseFloat(payAmount);
        const target = payTarget.trim();
        if (!target || !(amt > 0)) return;
        patchPhone(p => {
          if (!p.payHistory) p.payHistory = [];
          p.payHistory.unshift({ id: Date.now(), dir: 'request', amount: amt, party: target, note: payNote || '', time: timeStr, status: 'pending' });
          if (!p.payNotifications) p.payNotifications = [];
          p.payNotifications.unshift({ id: Date.now() + 1, type: 'request', text: `You requested $${amt.toFixed(2)} from ${target}`, time: timeStr, read: false });
        });
        onAction(`[PAYNET] Player requests $${amt.toFixed(2)} from ${target}${payNote ? ` note: "${payNote}"` : ''}.`, true);
        setPayAmount(''); setPayTarget(''); setPayNote(''); setPayTab('activity');
      };

      const payReceiveDemo = () => {
        // Simulate an incoming payment (e.g. contact pays you) - GM can also do this
        const amt = parseFloat(payAmount) || (Math.floor(Math.random() * 40) + 5);
        const from = payTarget.trim() || 'Unknown';
        if (setStats) setStats(s => ({ ...s, money: Number(s.money || 0) + amt }));
        patchPhone(p => {
          if (!p.payHistory) p.payHistory = [];
          p.payHistory.unshift({ id: Date.now(), dir: 'in', amount: amt, party: from, note: payNote || 'Received', time: timeStr, status: 'received' });
          if (!p.payNotifications) p.payNotifications = [];
          p.payNotifications.unshift({ id: Date.now() + 1, type: 'received', text: `${from} paid you $${amt.toFixed(2)}`, time: timeStr, read: false });
        });
        onAction(`[PAYNET] Player receives $${amt.toFixed(2)} from ${from}.`, true);
        setPayAmount(''); setPayTarget(''); setPayNote(''); setPayTab('activity');
      };

      const APP_ICONS = {
        Messages: '💬', Phone: '📞', Browser: '🌐', Contacts: '👤', Maps: '🗺️',
        Settings: '⚙️', Camera: '📷', 'App Store': '📦', SocialNet: '📡', PayNet: '💳', Echo: '📢', Neural: '🧠',
        RideCity: '🚗', DarkScan: '📡', Notes: '📝'
      };

      const contactList = Array.from(new Set([
        ...normalizeContactBook(phoneData).map(c => c.name),
        ...(npcs || []).map(n => n.name).filter(Boolean)
      ]));
      const contactBook = normalizeContactBook(phoneData);

      const headerBack = (label, to = 'home') => (
        <div className="bg-gray-900 p-2 border-b border-gray-800 flex items-center justify-between shrink-0">
          <button onClick={() => setView(to)} className="text-xs text-blue-400 font-bold">← {to === 'home' ? 'Menu' : 'Back'}</button>
          <span className="text-xs uppercase font-bold text-gray-300">{label}</span>
          <div className="w-8" />
        </div>
      );

      const deviceName = (device?.name || '').toLowerCase();
      const year = worldYear || (gameTime instanceof Date ? gameTime.getFullYear() : 2026);
      const era = deviceChrome(device, year);
      const isComputer = era.family === 'computer' || era.kind === 'macos' || era.kind === 'windows' || era.kind === 'laptop';
      const isPhoneOS = era.kind === 'ios' || era.kind === 'android' || era.kind === 'smart';
      // Trust deviceChrome kind first so "Neural Deck" (computer) is not also treated as a holo phone
      const isFlip = era.kind === 'flip' || (!isComputer && /flip|nokia|burner|dumb|pager/.test(deviceName));
      const isHolo = era.kind === 'holo';
      const isLandline = era.kind === 'landline' || era.kind === 'telegraph';
      const isCracked = /cracked|broken|shattered/.test(deviceName);
      const homeApps = (isComputer || era.kind === 'flip' || era.kind === 'landline' || era.kind === 'telegraph' || era.kind === 'none')
        ? [...(era.apps || [])]
        : Array.from(new Set([...(era.apps || []), ...(phoneData?.apps || [])]));
      if (!homeApps.length) homeApps.push('Messages', 'Phone', 'Browser', 'Contacts', 'Maps', 'Settings', 'Camera', 'SocialNet', 'PayNet', 'Echo');
      const dockApps = isComputer
        ? homeApps.slice(0, 4)
        : (homeApps.includes('RideCity')
          ? ['Messages', 'Phone', 'RideCity', 'Maps']
          : ['Messages', 'Phone', 'Maps', 'PayNet']).filter(a => homeApps.includes(a));
      const gridApps = homeApps.filter(a => !dockApps.includes(a));
      const openApp = (app) => setView(String(app).toLowerCase().replace(/\s/g, ''));
      const frameClass = isCar
        ? 'w-full max-w-xl h-[420px] rounded-xl border-gray-700'
        : era.kind === 'macos'
          ? 'ss-laptop ss-macos w-full max-w-xl h-[520px] rounded-xl border-gray-500 mt-2 mb-2'
          : era.kind === 'windows' || era.kind === 'laptop' || isComputer
          ? 'ss-laptop ss-windows w-full max-w-xl h-[520px] rounded-md border-sky-900 mt-2 mb-2'
          : era.kind === 'ios'
          ? 'ss-phone ss-ios w-full max-w-[340px] h-[620px] rounded-[2.6rem] border-[#1a1a1a] mt-2 mb-2'
          : era.kind === 'android' || era.kind === 'smart'
          ? 'ss-phone ss-android w-full max-w-[340px] h-[620px] rounded-[1.6rem] border-[#111] mt-2 mb-2'
          : isFlip
          ? 'w-full max-w-[220px] h-[360px] rounded-lg border-gray-600 mt-2 mb-2'
          : isHolo
            ? 'w-full max-w-[340px] h-[520px] rounded-3xl border-cyan-500/50 mt-2 mb-2 shadow-cyan-500/20'
            : isLandline
              ? 'w-full max-w-[260px] h-[300px] rounded-md border-amber-900 mt-2 mb-2'
              : 'ss-phone w-full max-w-[340px] h-[620px] rounded-[2.4rem] border-[#141414] mt-2 mb-2';
      return (
        <div data-device={era.kind} data-os={era.os || era.kind} className={`mx-auto bg-black border-8 relative flex flex-col text-white overflow-hidden ${frameClass} ${isCracked ? 'opacity-90' : ''}`}>
          {isCracked && <div className="absolute inset-0 pointer-events-none opacity-30" style={{ background: 'repeating-linear-gradient(45deg, transparent, transparent 10px, rgba(255,255,255,0.1) 10px, rgba(255,255,255,0.1) 11px)' }} />}
          {!isCar && era.kind === 'ios' && (
            <div className="ss-status ss-ios-status flex justify-between items-center px-6 pt-3 pb-1 text-[11px] bg-black shrink-0 font-semibold relative">
              <span>{timeStr}</span>
              <div className="ss-notch" aria-hidden="true" />
              <div className="flex gap-1 items-center text-[10px]"><span>{phoneData?.settings?.airplane ? '✈' : '●●●'}</span><span>🔋</span></div>
            </div>
          )}
          {!isCar && (era.kind === 'android' || era.kind === 'smart') && (
            <div className="ss-status ss-android-status flex justify-between items-center px-4 py-1.5 text-[11px] bg-black shrink-0 font-medium">
              <span className="text-gray-300">{era.label}</span>
              <span>{timeStr}</span>
              <div className="flex gap-1 items-center text-gray-400"><span>{phoneData?.settings?.airplane ? '✈' : 'LTE'}</span><span>🔋</span></div>
            </div>
          )}
          {!isCar && era.kind === 'macos' && (
            <div className="ss-menubar ss-macos-bar flex items-center gap-3 px-3 py-1 text-[11px] shrink-0">
              <span className="font-bold"></span>
              <span className="font-semibold">{era.label}</span>
              <span className="text-white/70">File</span>
              <span className="text-white/70">Edit</span>
              <span className="text-white/70">View</span>
              <span className="ml-auto">{timeStr}</span>
            </div>
          )}
          {!isCar && (era.kind === 'windows' || era.kind === 'laptop' || (isComputer && era.kind !== 'macos')) && (
            <div className="ss-menubar ss-windows-title flex items-center gap-2 px-3 py-1.5 text-[11px] shrink-0">
              <span className="font-semibold">{era.label}</span>
              <span className="text-white/50">{era.os}</span>
              <span className="ml-auto">{timeStr}</span>
            </div>
          )}
          {!isCar && isFlip && (
            <div className="px-2 py-1 text-[10px] bg-[#041208] text-green-500 font-bold flex justify-between gap-1">
              <span className="truncate">{era.label}{device?.deviceOwner ? ` · ${device.deviceOwner}` : ''}</span>
              <span className="shrink-0">{year}</span>
            </div>
          )}
          {!isCar && isHolo && (
            <div className="px-3 py-1 text-[10px] text-cyan-300 tracking-widest flex justify-between gap-1" style={{ background: '#042f2e' }}>
              <span className="truncate">LINK{device?.deviceOwner ? ` · ${device.deviceOwner}` : ''}</span>
              <span className="shrink-0">{year}</span>
            </div>
          )}
          {!isCar && (era.kind === 'windows' || era.kind === 'laptop' || era.kind === 'macos') && device?.deviceOwner && (
            <div className="px-3 py-0.5 text-[9px] text-white/60 shrink-0">Signed in as {device.deviceOwner}</div>
          )}
          {!isCar && (era.kind === 'landline' || era.kind === 'telegraph' || era.kind === 'none') && (
            <div className="px-2 py-1 text-[10px] text-amber-200 flex justify-between" style={{ background: '#1c1410' }}>
              <span>{era.label}</span><span>{year}</span>
            </div>
          )}
          <div className={`flex-1 overflow-y-auto bg-gray-950 relative custom-scrollbar flex flex-col ${['incall', 'ridecity', 'notes', 'darkscan', 'neural'].includes(view) ? 'hidden' : ''}`}>
            {view === 'home' && !isCar && era.kind === 'none' && (
              <div className="flex-1 p-4 text-amber-100" style={{ background: '#3b2a1a', fontFamily: 'serif' }}>
                <div className="text-center text-xs tracking-widest mb-3">NO PERSONAL DEVICE</div>
                <p className="text-sm leading-relaxed">In {year} you carry no handheld. Messages travel by runner, word of mouth, or marks left in the world.</p>
                <button onClick={() => setView('messages')} className="mt-4 w-full border border-amber-700 py-2 text-xs">Ask for a messenger</button>
              </div>
            )}
            {view === 'home' && !isCar && era.kind === 'telegraph' && (
              <div className="flex-1 p-3 text-amber-200" style={{ background: '#1a140c', fontFamily: 'monospace' }}>
                <div className="text-[10px] tracking-widest border-b border-amber-800 pb-1 mb-2">WESTERN UNION · {year}</div>
                <div className="text-xs mb-3">PAPER TAPE / WIRE</div>
                {['Send wire', 'Incoming', 'Station list'].map(a => (
                  <button key={a} onClick={() => setView(a === 'Send wire' || a === 'Incoming' ? 'messages' : 'contacts')}
                    className="block w-full text-left border border-amber-900 px-2 py-2 mb-1 text-xs hover:bg-amber-950">{a}</button>
                ))}
              </div>
            )}
            {view === 'home' && !isCar && (era.kind === 'landline') && (
              <div className="flex-1 flex flex-col items-center justify-center text-amber-100" style={{ background: '#2a2118' }}>
                <div className="w-28 h-28 rounded-full border-4 border-amber-900 bg-black flex items-center justify-center text-3xl">☎</div>
                <div className="mt-3 text-xs tracking-widest">ROTARY · {year}</div>
                <button onClick={() => setView('phone')} className="mt-4 px-4 py-2 border border-amber-700 text-xs">Dial</button>
                <button onClick={() => setView('contacts')} className="mt-2 px-4 py-1 text-[10px] text-amber-400">Directory</button>
              </div>
            )}
            {view === 'home' && !isCar && isFlip && (
              <div className="flex-1 text-green-400 p-2" style={{ background: '#041208', fontFamily: 'monospace' }}>
                <div className="text-[10px] border-b border-green-900 pb-1 mb-2">{era.label} · {year}</div>
                {homeApps.map((app, i) => (
                  <button key={app} onClick={() => openApp(app)}
                    className="block w-full text-left px-2 py-1.5 text-xs hover:bg-green-950 border-b border-green-950">
                    {i + 1}. {app}
                  </button>
                ))}
              </div>
            )}
            {view === 'home' && !isCar && isHolo && !isComputer && (
              <div className="flex-1 p-3 text-cyan-200" style={{ background: 'radial-gradient(circle at 50% 20%, #083344, #020617)' }}>
                <div className="text-[10px] tracking-[0.3em] text-cyan-400 mb-3">NEURAL · {year}</div>
                <div className="grid grid-cols-2 gap-2">
                  {homeApps.map(app => (
                    <button key={app} onClick={() => openApp(app)}
                      className="border border-cyan-700/50 bg-cyan-950/30 py-3 text-xs rounded-lg hover:bg-cyan-900/40">
                      {APP_ICONS[app] || '◆'} {app}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {view === 'home' && !isCar && era.kind === 'ios' && (
              <div className="ss-home ss-ios-home flex flex-col flex-1" style={{ background: phoneData?.settings?.wallpaper || 'linear-gradient(165deg, #1b1030 0%, #0a1428 45%, #05070d 100%)' }}>
                <div className="px-4 pt-2 text-[10px] text-white/50">{era.os} · {device?.name || era.label}</div>
                {phoneBeat && (
                  <button type="button" className="ss-banner" onClick={() => setView('messages')}>
                    <b>Live from the world</b>
                    <span>{String(phoneBeat.narrative || 'The world moved on.').slice(0, 140)}</span>
                  </button>
                )}
                <div className="grid grid-cols-4 gap-y-5 gap-x-1 p-4 content-start flex-1">
                  {gridApps.map(app => (
                    <button key={app} type="button" className="ss-appbtn" onClick={() => openApp(app)}>
                      <div className="ss-appico ss-ios-ico">{APP_ICONS[app] || app[0]}</div>
                      <span className="truncate w-full text-center">{app}</span>
                    </button>
                  ))}
                </div>
                <div className="ss-dockbar ss-ios-dock">
                  {dockApps.map(app => (
                    <button key={app} type="button" className="ss-appbtn" onClick={() => openApp(app)}>
                      <div className="ss-appico ss-ios-ico">{APP_ICONS[app] || app[0]}</div>
                    </button>
                  ))}
                </div>
              </div>
            )}
            {view === 'home' && !isCar && (era.kind === 'android' || era.kind === 'smart') && (
              <div className="ss-home ss-android-home flex flex-col flex-1" style={{ background: phoneData?.settings?.wallpaper || 'radial-gradient(circle at 50% 0%, #1c2433, #07080c 70%)' }}>
                <button type="button" className="ss-android-search mx-4 mt-3" onClick={() => setView('browser')}>Search or type URL</button>
                {phoneBeat && (
                  <button type="button" className="ss-banner" onClick={() => setView('messages')}>
                    <b>Live from the world</b>
                    <span>{String(phoneBeat.narrative || 'The world moved on.').slice(0, 140)}</span>
                  </button>
                )}
                <div className="grid grid-cols-4 gap-y-4 gap-x-1 p-4 content-start flex-1">
                  {gridApps.map(app => (
                    <button key={app} type="button" className="ss-appbtn" onClick={() => openApp(app)}>
                      <div className="ss-appico ss-android-ico">{APP_ICONS[app] || app[0]}</div>
                      <span className="truncate w-full text-center">{app}</span>
                    </button>
                  ))}
                </div>
                <div className="ss-dockbar ss-android-dock">
                  {dockApps.map(app => (
                    <button key={app} type="button" className="ss-appbtn" onClick={() => openApp(app)}>
                      <div className="ss-appico ss-android-ico">{APP_ICONS[app] || app[0]}</div>
                      <span>{app}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
            {view === 'home' && !isCar && era.kind === 'macos' && (
              <div className="ss-home ss-macos-desk flex flex-col flex-1" style={{ background: 'linear-gradient(160deg, #3a4a63, #1a2230 55%, #10151f)' }}>
                <div className="px-4 pt-3 text-[11px] text-white/70">{device?.name || era.label} · Desktop</div>
                <div className="grid grid-cols-4 gap-3 p-4 content-start flex-1">
                  {homeApps.map(app => (
                    <button key={app} type="button" className="ss-desk-icon" onClick={() => openApp(app)}>
                      <div className="ss-appico ss-macos-ico">{APP_ICONS[app] || app[0]}</div>
                      <span>{app}</span>
                    </button>
                  ))}
                </div>
                <div className="ss-macos-dock">
                  {dockApps.concat(gridApps.slice(0, 2)).filter((a, i, arr) => arr.indexOf(a) === i).slice(0, 6).map(app => (
                    <button key={app} type="button" className="ss-appbtn" onClick={() => openApp(app)}>
                      <div className="ss-appico ss-macos-ico">{APP_ICONS[app] || app[0]}</div>
                    </button>
                  ))}
                </div>
              </div>
            )}
            {view === 'home' && !isCar && (era.kind === 'windows' || era.kind === 'laptop' || (isComputer && era.kind !== 'macos')) && (
              <div className="ss-home ss-windows-desk flex flex-col flex-1" style={{ background: 'linear-gradient(180deg, #0b5cab 0%, #0878d4 40%, #0a4f8a 100%)' }}>
                <div className="grid grid-cols-3 gap-2 p-3 content-start flex-1">
                  {homeApps.map(app => (
                    <button key={app} type="button" className="ss-desk-icon ss-win-icon" onClick={() => openApp(app)}>
                      <div className="ss-appico ss-windows-ico">{APP_ICONS[app] || app[0]}</div>
                      <span>{app}</span>
                    </button>
                  ))}
                </div>
                <div className="ss-windows-taskbar">
                  <button type="button" className="ss-win-start" onClick={() => openApp(homeApps.includes('Settings') ? 'Settings' : (homeApps[0] || 'Notes'))}>Start</button>
                  {dockApps.map(app => (
                    <button key={app} type="button" className="ss-win-task" onClick={() => openApp(app)}>{APP_ICONS[app] || app[0]}</button>
                  ))}
                  <span className="ml-auto text-[10px] px-2">{timeStr}</span>
                </div>
              </div>
            )}
            {view === 'home' && isCar && (
              <VehicleHome
                device={device}
                location={location}
                onExitVehicle={onExitVehicle}
                onAction={onAction}
                setView={setView}
              />
            )}

            {/* MESSAGES */}
            {view === 'messages' && (isFlip || isLandline || era.kind === 'telegraph') && (
              <div className="h-full flex flex-col text-green-400" style={{ background: '#041208', fontFamily: 'monospace' }}>
                <div className="px-2 py-1 text-[10px] border-b border-green-900 flex justify-between shrink-0">
                  <button type="button" onClick={() => setView('home')} className="text-green-500">← Menu</button>
                  <span>{era.kind === 'telegraph' ? 'WIRE' : 'INBOX'}{device?.deviceOwner ? ` · ${device.deviceOwner}` : ''}</span>
                </div>
                <div className="p-2 border-b border-green-950 flex gap-1 shrink-0">
                  <input value={inputVal} onChange={e => setInputVal(e.target.value)} placeholder="To…"
                    className="flex-1 min-w-0 px-1 py-1 bg-black border border-green-900 text-green-400 text-[10px]" />
                  <button type="button" onClick={() => { if (inputVal.trim()) { setActiveThread(inputVal.trim()); setView('thread'); setInputVal(''); } }}
                    className="shrink-0 px-2 text-[10px] border border-green-800 text-green-300">Go</button>
                </div>
                <div className="flex-1 overflow-y-auto">
                  {Object.keys(phoneData?.messages || {}).length === 0 && (
                    <div className="text-center text-green-800 text-[10px] py-6">No messages</div>
                  )}
                  {Object.keys(phoneData?.messages || {}).map(c => {
                    const last = (phoneData.messages[c] || []).slice(-1)[0] || { text: '...', time: '' };
                    return (
                      <button type="button" key={c} onClick={() => { setActiveThread(c); setView('thread'); }}
                        className="w-full text-left px-2 py-1.5 border-b border-green-950 hover:bg-green-950">
                        <div className="text-[10px] font-bold truncate">{c} <span className="text-green-700 font-normal">{last.time}</span></div>
                        <div className="text-[10px] text-green-600 truncate">{last.text}</div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
            {view === 'messages' && !(isFlip || isLandline || era.kind === 'telegraph') && (
              <div className="bg-white text-black h-full flex flex-col">
                {headerBack('Messages')}
                <div className="p-2 border-b flex gap-2 bg-white">
                  <input value={inputVal} onChange={e => setInputVal(e.target.value)} placeholder="New chat to..."
                    className="flex-1 px-2 py-1 rounded border text-sm text-black" />
                  <button onClick={() => { if (inputVal.trim()) { setActiveThread(inputVal.trim()); setView('thread'); setInputVal(''); } }}
                    className="text-blue-500 font-bold text-sm">Go</button>
                </div>
                <div className="flex-1 overflow-y-auto">
                  {Object.keys(phoneData?.messages || {}).length === 0 && (
                    <div className="text-center text-gray-400 text-xs py-8">No conversations yet</div>
                  )}
                  {Object.keys(phoneData?.messages || {}).map(c => {
                    const last = (phoneData.messages[c] || []).slice(-1)[0] || { text: '...', time: '' };
                    return (
                      <div key={c} onClick={() => { setActiveThread(c); setView('thread'); }}
                        className="p-3 border-b flex gap-2 cursor-pointer hover:bg-gray-50">
                        <LivePortrait {...personLook(c, npcs, charData, null, stats)} className="w-10 h-10 rounded-full object-cover bg-gray-200" />
                        <div className="flex-1 overflow-hidden">
                          <div className="font-bold text-sm flex justify-between"><span>{c}</span><span className="text-xs text-gray-400">{last.time}</span></div>
                          <div className="text-sm text-gray-500 truncate">{last.text}</div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
            {view === 'thread' && activeThread && (isFlip || isLandline || era.kind === 'telegraph') && (
              <div className="h-full flex flex-col text-green-400" style={{ background: '#041208', fontFamily: 'monospace' }}>
                <div className="px-2 py-1 text-[10px] border-b border-green-900 flex items-center justify-between shrink-0 gap-1">
                  <button type="button" onClick={() => setView('messages')} className="text-green-500 shrink-0">←</button>
                  <span className="font-bold truncate">{activeThread}</span>
                  <button type="button" onClick={() => placeCall(activeThread)} className="text-green-300 shrink-0">Call</button>
                </div>
                <div className="flex-1 overflow-y-auto p-2 space-y-1 flex flex-col">
                  {(phoneData?.messages?.[activeThread] || []).map((m, i) => (
                    <div key={i} className={`text-[10px] leading-snug ${m.sender === 'me' ? 'text-green-300 text-right' : 'text-green-600'}`}>
                      <span className="opacity-60">{m.sender === 'me' ? '>' : '<'} </span>{m.text}
                    </div>
                  ))}
                </div>
                <div className="p-2 border-t border-green-900 flex gap-1 shrink-0">
                  <input value={inputVal} onChange={e => setInputVal(e.target.value)} onKeyDown={e => e.key === 'Enter' && sendText()}
                    placeholder="SMS…" className="flex-1 min-w-0 bg-black border border-green-900 px-1 py-1 text-[10px] text-green-400 outline-none" />
                  <button type="button" onClick={sendText} className="shrink-0 px-2 border border-green-800 text-[10px]">Send</button>
                </div>
              </div>
            )}
            {view === 'thread' && activeThread && !(isFlip || isLandline || era.kind === 'telegraph') && (
              <div className="bg-white text-black h-full flex flex-col">
                <div className="bg-gray-100 p-2 border-b flex items-center justify-between">
                  <button onClick={() => setView('messages')} className="text-xs text-blue-500 font-bold">←</button>
                  <span className="font-bold text-sm truncate max-w-[160px]">{activeThread}</span>
                  <button onClick={() => placeCall(activeThread)} className="text-xs text-green-600 font-bold">Call</button>
                </div>
                <div className="flex-1 overflow-y-auto p-2 space-y-2 bg-gray-100 flex flex-col">
                  {(phoneData?.messages?.[activeThread] || []).map((m, i) => (
                    <div key={i} className={`max-w-[80%] rounded-2xl px-3 py-1.5 text-sm ${m.sender === 'me' ? 'bg-blue-500 text-white self-end ml-auto' : 'bg-white border self-start'}`}>
                      {m.text}
                    </div>
                  ))}
                </div>
                <div className="p-2 border-t flex gap-2 bg-white">
                  <input value={inputVal} onChange={e => setInputVal(e.target.value)} onKeyDown={e => e.key === 'Enter' && sendText()}
                    placeholder="Message" className="flex-1 bg-gray-100 rounded-full px-3 py-1.5 text-sm outline-none text-black" />
                  <button onClick={sendText} className="text-blue-500 font-bold text-sm">Send</button>
                </div>
              </div>
            )}

            {/* PHONE / DIALER */}
            {view === 'phone' && (
              <div className="bg-black h-full flex flex-col">
                {headerBack('Phone')}
                <div className="flex border-b border-gray-800 text-[10px] font-bold">
                  {['keypad', 'recents', 'voicemail'].map(t => (
                    <button key={t} onClick={() => setPhoneTab(t)}
                      className={`flex-1 py-2 uppercase ${phoneTab === t ? 'text-green-400 border-b border-green-500' : 'text-gray-500'}`}>{t}</button>
                  ))}
                </div>
                {phoneTab === 'keypad' && (
                  <div className="flex flex-col items-center pt-4 flex-1">
                    <div className="text-2xl font-mono mb-4 h-8 tracking-wider">{inputVal || ' '}</div>
                    <div className="grid grid-cols-3 gap-3 px-6">
                      {[1,2,3,4,5,6,7,8,9,'*',0,'#'].map(k => (
                        <button key={k} onClick={() => setInputVal(p => p + k)}
                          className="w-14 h-14 rounded-full bg-gray-800 text-xl flex items-center justify-center hover:bg-gray-700">{k}</button>
                      ))}
                    </div>
                    <div className="flex gap-4 mt-4 items-center">
                      <button onClick={() => setInputVal(p => p.slice(0, -1))} className="text-gray-400 text-xs">⌫</button>
                      <button onClick={() => placeCall(inputVal)} className="w-14 h-14 rounded-full bg-green-500 flex items-center justify-center text-2xl">📞</button>
                    </div>
                  </div>
                )}
                {phoneTab === 'recents' && (
                  <div className="flex-1 overflow-y-auto">
                    {(phoneData?.callLogs || []).length === 0 && <div className="text-gray-600 text-xs text-center py-8">No recent calls</div>}
                    {(phoneData?.callLogs || []).map((c, i) => (
                      <div key={i} className="px-3 py-2 border-b border-gray-900 flex justify-between items-center">
                        <div>
                          <div className="text-sm text-white">{c.target || c.caller || 'Unknown'}</div>
                          <div className="text-[10px] text-gray-500">{c.type} · {c.time} {c.topic ? `· ${c.topic}` : ''}</div>
                        </div>
                        <button onClick={() => placeCall(c.target || c.caller)} className="text-green-400 text-xs">Call</button>
                      </div>
                    ))}
                  </div>
                )}
                {phoneTab === 'voicemail' && (
                  <div className="flex-1 overflow-y-auto">
                    {(phoneData?.voicemails || []).length === 0 && <div className="text-gray-600 text-xs text-center py-8">No voicemails</div>}
                    {(phoneData?.voicemails || []).map((v, i) => (
                      <div key={i} className="px-3 py-3 border-b border-gray-900">
                        <div className="text-sm text-white font-bold">{v.caller}</div>
                        <div className="text-xs text-gray-400 mt-1">{v.audio_desc || v.text}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* BROWSER - AI powered */}
            {view === 'browser' && (
              <div className="bg-gray-100 text-black h-full flex flex-col">
                {headerBack('Browser')}
                <div className="p-2 bg-gray-200 border-b flex gap-1 items-center">
                  <input value={urlBar} onChange={e => setUrlBar(e.target.value)}
                    onKeyDown={e => e.key === 'Enter' && loadUrl(urlBar)}
                    placeholder="Search or enter site..."
                    className="flex-1 text-xs px-2 py-1.5 rounded-full bg-white border border-gray-300 outline-none text-black" />
                  <button onClick={() => loadUrl(urlBar)} className="text-[10px] font-bold text-blue-600 px-2">Go</button>
                  {page && <button onClick={addBookmark} className="text-[10px] text-amber-600 font-bold" title="Bookmark">★</button>}
                </div>
                {!page && !pageLoading && (
                  <div className="flex-1 overflow-y-auto p-3 space-y-3">
                    <div className="text-[10px] font-bold text-gray-500 uppercase tracking-wider">Bookmarks</div>
                    <div className="grid grid-cols-2 gap-2">
                      {(phoneData?.bookmarks || []).map((b, i) => (
                        <button key={i} onClick={() => loadUrl(b.url)}
                          className="text-left p-2 rounded-lg bg-white border border-gray-200 hover:border-blue-400">
                          <div className="text-xs font-bold text-gray-800 truncate">{b.title}</div>
                          <div className="text-[9px] text-gray-400 truncate">{b.url}</div>
                        </button>
                      ))}
                    </div>
                    <div className="text-[10px] font-bold text-gray-500 uppercase tracking-wider pt-2">History</div>
                    {(phoneData?.browserHistory || []).slice(0, 12).map((h, i) => (
                      <button key={i} onClick={() => loadUrl(h.url)}
                        className="block w-full text-left text-xs py-1.5 border-b border-gray-200 text-gray-700">
                        <span className="font-bold">{h.title || h.url}</span>
                        <span className="text-gray-400 text-[9px] ml-2">{h.time}</span>
                      </button>
                    ))}
                    {(phoneData?.browserHistory || []).length === 0 && (
                      <div className="text-gray-400 text-xs">No history yet - type any URL above</div>
                    )}
                  </div>
                )}
                {pageLoading && (
                  <div className="flex-1 flex items-center justify-center text-gray-500 text-xs">Loading neural web...</div>
                )}
                {page && !pageLoading && (
                  <div className="flex-1 overflow-y-auto p-3">
                    <div className="flex justify-between items-start mb-2 gap-2">
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-gray-900">{page.title}</div>
                        <div className="text-[9px] text-gray-400 truncate">{page.url} · {page.source}</div>
                      </div>
                      <button onClick={() => setPage(null)} className="text-[10px] text-blue-600 font-bold shrink-0">Home</button>
                    </div>
                    <div className="text-xs text-gray-800 whitespace-pre-wrap leading-relaxed mb-3">{page.body}</div>
                    {(page.links || []).length > 0 && (
                      <div className="mb-3 space-y-1.5">
                        <div className="text-[9px] font-bold text-gray-500 uppercase tracking-wider">On this page</div>
                        {page.links.map((lk, i) => (
                          <button
                            key={i}
                            onClick={() => loadUrl(lk.url)}
                            className="block w-full text-left text-xs text-blue-700 underline py-1 hover:bg-blue-50 rounded px-1"
                          >
                            🔗 {lk.label}
                            <span className="text-gray-400 no-underline text-[9px] ml-1">{lk.url}</span>
                          </button>
                        ))}
                      </div>
                    )}
                    <div className="grid grid-cols-2 gap-2 mt-2">
                      <button
                        onClick={() => onAction(`[BROWSER] Player digs deeper on ${page.url}: reads carefully, notes details, follows a lead.`, true)}
                        className="bg-blue-600 text-white text-[10px] font-bold py-2 rounded"
                      >Dig deeper (GM)</button>
                      <button
                        onClick={() => onAction(`[BROWSER] Player tries a transaction / form / reply on ${page.url}.`, true)}
                        className="bg-gray-800 text-white text-[10px] font-bold py-2 rounded"
                      >Act on page (GM)</button>
                      <button
                        onClick={() => onAction(`[BROWSER] Player searches related pages from ${page.url}.`, true)}
                        className="bg-gray-200 text-gray-800 text-[10px] font-bold py-2 rounded col-span-2"
                      >Search related (GM)</button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* CONTACTS */}
            {view === 'contacts' && (
              <div className="bg-gray-950 h-full flex flex-col">
                {headerBack('Contacts')}
                <div className="p-2 border-b border-gray-800 flex gap-2">
                  <input value={inputVal} onChange={e => setInputVal(e.target.value)} placeholder="Add name..."
                    className="flex-1 bg-gray-900 border border-gray-700 rounded px-2 py-1 text-xs text-white" />
                  <button onClick={() => {
                    if (!inputVal.trim()) return;
                    const name = inputVal.trim();
                    patchPhone(p => {
                      if (!p.contactBook) p.contactBook = normalizeContactBook(p);
                      if (!p.contactBook.some(c => contactNameOf(c).toLowerCase() === name.toLowerCase())) {
                        p.contactBook.push({
                          name,
                          number: eraPhoneNumber(seedFromName(name + (p.owner || '')), year, p.contactBook.length + 1)
                        });
                      }
                      p.contacts = p.contactBook.map(c => contactNameOf(c)).filter(Boolean);
                    });
                    setInputVal('');
                  }} className="text-xs text-blue-400 font-bold">Add</button>
                </div>
                <div className="flex-1 overflow-y-auto">
                  {contactBook.length === 0 && <div className="text-gray-600 text-xs text-center py-8">No contacts</div>}
                  {contactBook.map(c => (
                    <div key={c.name} className="px-3 py-2.5 border-b border-gray-900 flex justify-between items-center gap-2">
                      <LivePortrait {...personLook(c.name, npcs, charData, null, stats)} className="w-10 h-10 rounded-full object-cover shrink-0" />
                      <div className="flex-1 min-w-0">
                        <div className="text-sm text-white truncate">{c.name}</div>
                        <div className="text-[9px] text-gray-500 truncate">{c.number || 'No number'}</div>
                      </div>
                      <div className="flex gap-2">
                        <button onClick={() => { setActiveThread(c.name); setView('thread'); }} className="text-[10px] text-blue-400 font-bold">Text</button>
                        <button onClick={() => placeCall(c.name)} className="text-[10px] text-green-400 font-bold">Call</button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* MAPS */}
            {view === 'maps' && (
              <MapsApp
                headerBack={headerBack}
                location={location}
                inputVal={inputVal}
                setInputVal={setInputVal}
                phoneData={phoneData}
                patchPhone={patchPhone}
                onAction={onAction}
                npcs={npcs}
              />
            )}

            {/* SETTINGS */}
            {view === 'settings' && (
              <div className="bg-gray-950 h-full flex flex-col">
                {headerBack('Settings')}
                <div className="p-4 space-y-4 text-xs">
                  <div>
                    <div className="text-gray-500 mb-1">Wallpaper</div>
                    <div className="flex gap-2 flex-wrap">
                      {['#0f172a', '#1a0a2e', '#0a1f0a', '#1c1917', '#1e3a5f', '#3b0764'].map(c => (
                        <button key={c} onClick={() => patchPhone(p => { p.settings = { ...(p.settings || {}), wallpaper: c }; })}
                          className="w-8 h-8 rounded-full border-2 border-gray-600" style={{ background: c }} />
                      ))}
                    </div>
                  </div>
                  <div>
                    <div className="text-gray-500 mb-1">Volume: {phoneData?.settings?.volume ?? 80}%</div>
                    <input type="range" min="0" max="100" value={phoneData?.settings?.volume ?? 80}
                      onChange={e => patchPhone(p => { p.settings = { ...(p.settings || {}), volume: Number(e.target.value) }; })}
                      className="w-full" />
                  </div>
                  <div>
                    <div className="text-gray-500 mb-1">Ringtone</div>
                    <select
                      value={phoneData?.settings?.ringtone || 'Default'}
                      onChange={e => patchPhone(p => { p.settings = { ...(p.settings || {}), ringtone: e.target.value }; })}
                      className="w-full bg-gray-900 border border-gray-700 rounded px-2 py-2 text-white"
                    >
                      {['Default', 'Silent', 'Pulse', 'Industrial', 'Marimba'].map(r => <option key={r}>{r}</option>)}
                    </select>
                  </div>
                  <label className="flex items-center justify-between">
                    <span className="text-gray-300">Airplane Mode</span>
                    <input type="checkbox" checked={!!phoneData?.settings?.airplane}
                      onChange={e => patchPhone(p => { p.settings = { ...(p.settings || {}), airplane: e.target.checked }; })} />
                  </label>
                  <div className="text-gray-600 text-[10px] pt-2 border-t border-gray-900">
                    Device: {device?.name || 'Unknown'} · Owner: {charData?.firstName || '-'}
                  </div>
                </div>
              </div>
            )}

            {/* CAMERA */}
            {view === 'camera' && (
              <div className="bg-black h-full flex flex-col">
                {headerBack('Camera')}
                <div className="flex-1 flex flex-col items-center justify-center bg-gradient-to-b from-gray-900 to-black relative">
                  <div className="text-gray-600 text-xs mb-4">Viewfinder · {location}</div>
                  <button onClick={takePhoto} className="w-16 h-16 rounded-full border-4 border-white flex items-center justify-center">
                    <div className="w-12 h-12 rounded-full bg-white/90" />
                  </button>
                </div>
                <div className="max-h-28 overflow-y-auto border-t border-gray-800 p-2 flex gap-2">
                  {(phoneData?.cameraRoll || []).length === 0 && <span className="text-gray-600 text-[10px]">No photos</span>}
                  {(phoneData?.cameraRoll || []).map(ph => (
                    <div key={ph.id} className="shrink-0 w-16 h-16 bg-gray-800 rounded text-[8px] p-1 text-gray-400 flex items-end">
                      {ph.label}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* APP STORE */}
            {view === 'appstore' && (
              <div className="bg-gray-950 h-full flex flex-col">
                {headerBack('App Store')}
                <div className="p-3 space-y-2 overflow-y-auto">
                  {[
                    { name: 'PayNet', desc: 'Mobile banking & transfers' },
                    { name: 'Echo', desc: 'City hyperlocal feed' },
                    { name: 'SocialNet', desc: 'Public social network' },
                    { name: 'RideCity', desc: 'Rideshare requests' },
                    { name: 'DarkScan', desc: 'Signal / threat scanner' },
                    { name: 'Notes', desc: 'Private encrypted notes' }
                  ].map(app => {
                    const installed = (phoneData?.apps || []).includes(app.name);
                    return (
                      <div key={app.name} className="flex items-center gap-3 p-3 bg-gray-900 rounded-xl border border-gray-800">
                        <div className="w-10 h-10 rounded-xl bg-gray-800 flex items-center justify-center text-lg">{APP_ICONS[app.name] || '📦'}</div>
                        <div className="flex-1 min-w-0">
                          <div className="text-sm font-bold text-white">{app.name}</div>
                          <div className="text-[10px] text-gray-500">{app.desc}</div>
                        </div>
                        <button onClick={() => installed ? setView(app.name.toLowerCase().replace(/\s/g, '')) : installApp(app.name)}
                          className={`text-[10px] font-bold px-3 py-1.5 rounded-full ${installed ? 'bg-gray-800 text-white' : 'bg-blue-600 text-white'}`}>
                          {installed ? 'OPEN' : 'GET'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* SOCIALNET */}
            {view === 'socialnet' && (
              <div className="bg-gray-950 h-full flex flex-col">
                {headerBack(socialProfile ? 'Profile' : 'SocialNet')}
                {socialProfile ? (
                  <div className="flex-1 overflow-y-auto">
                    <div className="p-4 border-b border-gray-900">
                      <button onClick={() => setSocialProfile(null)} className="text-[10px] text-blue-400 font-bold mb-3">← Feed</button>
                      <div className="flex gap-3 items-center">
                        <LivePortrait {...personLook(socialProfile, npcs, charData, null, stats)} className="w-14 h-14 rounded-full object-cover border border-gray-700" />
                        <div>
                          <div className="text-sm font-bold text-white">{socialProfile}</div>
                          <div className="text-[10px] text-gray-500">{(phoneData?.socialProfiles || {})[socialProfile]?.handle}</div>
                          <div className="text-[10px] text-gray-400 mt-1">{(phoneData?.socialProfiles || {})[socialProfile]?.location}</div>
                        </div>
                      </div>
                      <p className="text-xs text-gray-300 mt-3">{(phoneData?.socialProfiles || {})[socialProfile]?.bio || 'No bio.'}</p>
                      <div className="text-[10px] text-gray-500 mt-2">
                        Friends: {((phoneData?.socialProfiles || {})[socialProfile]?.friends || []).join(', ') || '-'}
                      </div>
                      <div className="flex gap-2 mt-3">
                        <button onClick={() => { setActiveThread(socialProfile); setView('thread'); }}
                          className="flex-1 text-[10px] font-bold py-1.5 rounded bg-blue-900/40 text-blue-300 border border-blue-800">Message</button>
                        <button onClick={() => onAction(`[SOCIALNET] Player follows / watches profile of ${socialProfile}`, true)}
                          className="flex-1 text-[10px] font-bold py-1.5 rounded bg-gray-800 text-gray-300 border border-gray-700">Follow</button>
                      </div>
                    </div>
                    <div className="p-3 text-[10px] text-gray-500 font-bold uppercase">Posts</div>
                    {(phoneData?.socialPosts || []).filter(p => p.author === socialProfile).map(p => (
                      <div key={p.id} className="px-3 py-2 border-b border-gray-900 text-xs text-gray-200">{p.content}</div>
                    ))}
                    {!(phoneData?.socialPosts || []).some(p => p.author === socialProfile) && (
                      <div className="text-gray-600 text-xs px-3 py-4">No posts on feed</div>
                    )}
                  </div>
                ) : (
                  <>
                    <div className="p-2 border-b border-gray-800 flex gap-2">
                      <input value={composePost} onChange={e => setComposePost(e.target.value)} placeholder="What's happening..."
                        className="flex-1 bg-gray-900 border border-gray-700 rounded-full px-3 py-1.5 text-xs text-white" />
                      <button onClick={postSocial} className="text-xs text-blue-400 font-bold px-2">Post</button>
                    </div>
                    <div className="flex-1 overflow-y-auto">
                      {(phoneData?.socialPosts || []).map(p => (
                        <div key={p.id} className="p-3 border-b border-gray-900">
                          <div className="flex gap-2 items-center mb-1">
                            <button onClick={() => openSocialProfile(p.author)} className="shrink-0">
                              <LivePortrait {...personLook(p.author, npcs, charData, null, stats)} className="w-8 h-8 rounded-full object-cover border border-gray-700" />
                            </button>
                            <div className="min-w-0">
                              <button onClick={() => openSocialProfile(p.author)} className="text-xs font-bold text-white hover:underline text-left">
                                {p.author} <span className="text-gray-500 font-normal">{p.handle}</span>
                              </button>
                              <div className="text-[9px] text-gray-600">{p.time}</div>
                            </div>
                          </div>
                          <div className="text-xs text-gray-200 leading-relaxed">{p.content}</div>
                          <div className="flex gap-4 mt-2 text-[10px]">
                            <button onClick={() => toggleLike(p.id)} className={p.liked ? 'text-red-400 font-bold' : 'text-gray-500'}>
                              {p.liked ? '♥' : '♡'} {p.likes || 0}
                            </button>
                            <button
                              onClick={() => setOpenComments(openComments === p.id ? null : p.id)}
                              className="text-gray-500 hover:text-blue-400"
                            >
                              💬 {(p.commentList || []).length}
                            </button>
                            <button
                              onClick={() => onAction(`[SOCIALNET] Player shares/reposts content by ${p.author}: "${p.content}"`, true)}
                              className="text-gray-500 hover:text-green-400"
                            >↗ Share</button>
                          </div>
                          {openComments === p.id && (
                            <div className="mt-2 pl-2 border-l border-gray-800 space-y-1.5">
                              {(p.commentList || []).map((c, i) => (
                                <div key={i} className="text-[10px]">
                                  <button onClick={() => openSocialProfile(c.user)} className="text-blue-400 font-bold hover:underline">{c.user}</button>
                                  <span className="text-gray-400"> · {c.time}</span>
                                  <div className="text-gray-300">{c.text}</div>
                                </div>
                              ))}
                              <div className="flex gap-1 pt-1">
                                <input value={commentDraft} onChange={e => setCommentDraft(e.target.value)}
                                  onKeyDown={e => e.key === 'Enter' && addComment(p.id)}
                                  placeholder="Add a comment..."
                                  className="flex-1 bg-gray-900 border border-gray-700 rounded px-2 py-1 text-[10px] text-white" />
                                <button onClick={() => addComment(p.id)} className="text-[10px] text-blue-400 font-bold px-1">Send</button>
                              </div>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </div>
            )}

            {/* PAYNET - Cash App style */}
            {view === 'paynet' && (
              <div className="bg-[#0a0f0a] h-full flex flex-col">
                {headerBack('PayNet')}
                <div className="flex border-b border-gray-800 text-[9px] font-bold">
                  {[['home', 'Home'], ['send', 'Pay'], ['request', 'Request'], ['activity', 'Activity'], ['notes', 'Alerts']].map(([k, label]) => (
                    <button key={k} onClick={() => { persistPayHandle(); setPayTab(k); }}
                      className={`flex-1 py-2 ${payTab === k ? 'text-green-400 border-b border-green-500' : 'text-gray-500'}`}>{label}</button>
                  ))}
                </div>
                {payTab === 'home' && (
                  <div className="p-4 space-y-4 flex-1 overflow-y-auto">
                    <div className="bg-gradient-to-br from-green-900 to-gray-950 rounded-2xl p-5 border border-green-800 text-center">
                      <div className="text-[10px] text-green-300/80 font-bold tracking-widest">BALANCE</div>
                      <div className="text-3xl font-bold text-white mt-1">${Number(stats?.money ?? 0).toFixed(2)}</div>
                      <div className="text-[10px] text-green-400/70 mt-2">{payHandle}</div>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <button onClick={() => setPayTab('send')} className="bg-green-600 text-black font-bold py-3 rounded-xl text-xs">Pay</button>
                      <button onClick={() => setPayTab('request')} className="bg-gray-800 text-white font-bold py-3 rounded-xl text-xs border border-gray-700">Request</button>
                    </div>
                    <div className="text-[10px] text-gray-500 font-bold uppercase">Recent</div>
                    {(phoneData?.payHistory || []).slice(0, 5).map(h => (
                      <div key={h.id} className="flex justify-between text-xs border-b border-gray-900 py-2">
                        <div>
                          <div className="text-white">{h.dir === 'in' ? 'From' : h.dir === 'request' ? 'Request' : 'To'} {h.party}</div>
                          <div className="text-[9px] text-gray-500">{h.time} {h.note ? `· ${h.note}` : ''}</div>
                        </div>
                        <div className={`font-bold ${h.dir === 'in' ? 'text-green-400' : h.dir === 'request' ? 'text-amber-400' : 'text-gray-300'}`}>
                          {h.dir === 'in' ? '+' : h.dir === 'request' ? '' : '−'}${Number(h.amount).toFixed(2)}
                        </div>
                      </div>
                    ))}
                    {(phoneData?.payHistory || []).length === 0 && <div className="text-gray-600 text-xs">No transactions yet</div>}
                  </div>
                )}
                {(payTab === 'send' || payTab === 'request') && (
                  <div className="p-4 space-y-3 flex-1">
                    <div className="text-xs text-gray-400">{payTab === 'send' ? 'Pay someone' : 'Request money'}</div>
                    <input value={payTarget} onChange={e => setPayTarget(e.target.value)} placeholder="$cashtag or name"
                      className="w-full bg-gray-900 border border-gray-700 rounded-xl px-3 py-2.5 text-sm text-white" />
                    <div className="relative">
                      <span className="absolute left-3 top-2.5 text-gray-500 text-lg">$</span>
                      <input value={payAmount} onChange={e => setPayAmount(e.target.value)} type="number" step="0.01" min="0" placeholder="0.00"
                        className="w-full bg-gray-900 border border-gray-700 rounded-xl pl-8 pr-3 py-2.5 text-lg text-white font-bold" />
                    </div>
                    <input value={payNote} onChange={e => setPayNote(e.target.value)} placeholder="For what? (optional)"
                      className="w-full bg-gray-900 border border-gray-700 rounded-xl px-3 py-2 text-xs text-white" />
                    <button
                      onClick={payTab === 'send' ? paySend : payRequest}
                      className={`w-full py-3 rounded-xl font-bold text-sm ${payTab === 'send' ? 'bg-green-500 text-black' : 'bg-blue-600 text-white'}`}
                    >
                      {payTab === 'send' ? 'Pay' : 'Request'}
                    </button>
                    {payTab === 'send' && (
                      <button onClick={payReceiveDemo} className="w-full py-2 text-[10px] text-gray-500 underline">
                        Simulate incoming payment (test)
                      </button>
                    )}
                  </div>
                )}
                {payTab === 'activity' && (
                  <div className="flex-1 overflow-y-auto">
                    {(phoneData?.payHistory || []).length === 0 && <div className="text-gray-600 text-xs text-center py-8">No activity</div>}
                    {(phoneData?.payHistory || []).map(h => (
                      <div key={h.id} className="px-3 py-3 border-b border-gray-900 flex justify-between items-start">
                        <div>
                          <div className="text-xs text-white font-bold">
                            {h.dir === 'in' ? 'Received' : h.dir === 'request' ? 'Requested' : 'Sent'} · {h.party}
                          </div>
                          <div className="text-[9px] text-gray-500 mt-0.5">{h.time} · {h.status}{h.note ? ` · ${h.note}` : ''}</div>
                        </div>
                        <div className={`text-sm font-bold ${h.dir === 'in' ? 'text-green-400' : h.dir === 'request' ? 'text-amber-400' : 'text-gray-300'}`}>
                          {h.dir === 'in' ? '+' : h.dir === 'out' ? '−' : ''}{Number(h.amount).toFixed(2)}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                {payTab === 'notes' && (
                  <div className="flex-1 overflow-y-auto">
                    {(phoneData?.payNotifications || []).length === 0 && <div className="text-gray-600 text-xs text-center py-8">No alerts</div>}
                    {(phoneData?.payNotifications || []).map(n => (
                      <div key={n.id} className="px-3 py-3 border-b border-gray-900">
                        <div className={`text-xs ${n.type === 'error' ? 'text-red-400' : n.type === 'received' ? 'text-green-400' : 'text-gray-200'}`}>{n.text}</div>
                        <div className="text-[9px] text-gray-600 mt-1">{n.time}</div>
                      </div>
                    ))}
                    <button
                      onClick={() => patchPhone(p => { p.payNotifications = (p.payNotifications || []).map(x => ({ ...x, read: true })); })}
                      className="m-3 text-[10px] text-gray-500 underline"
                    >Mark all read</button>
                  </div>
                )}
              </div>
            )}

            {/* ECHO */}
            {view === 'echo' && (
              <div className="bg-gray-950 h-full flex flex-col">
                {headerBack('Echo')}
                <div className="px-3 py-2 text-[10px] text-gray-500 border-b border-gray-900">Hyperlocal city scanner · live</div>
                <div className="flex-1 overflow-y-auto">
                  {(phoneData?.echoFeed || []).map((e, i) => (
                    <div key={i} className="p-3 border-b border-gray-900">
                      <div className="text-[10px] text-cyan-400 font-bold">{e.user}</div>
                      <div className="text-xs text-gray-200 mt-1">{e.text}</div>
                      {e.time && <div className="text-[9px] text-gray-600 mt-1">{e.time}</div>}
                    </div>
                  ))}
                  <button
                    onClick={() => onAction(`[ECHO] Player refreshes the Echo hyperlocal feed near ${location}`, true)}
                    className="m-3 w-[calc(100%-1.5rem)] bg-cyan-900/40 border border-cyan-800 text-cyan-300 text-xs font-bold py-2 rounded"
                  >Refresh Feed (GM)</button>
                </div>
              </div>
            )}
          </div>
          {callNotice && view !== 'incall' && (
            <div className="absolute left-2 right-2 top-12 z-30 bg-amber-950/95 border border-amber-700 text-amber-100 text-[11px] rounded-lg px-3 py-2 shadow-lg">
              <div className="flex gap-2 items-start">
                <span className="flex-1">{callNotice}</span>
                <button type="button" className="text-amber-300 font-bold" onClick={() => setCallNotice('')}>OK</button>
              </div>
            </div>
          )}
          {phoneData?.incomingCall && view !== 'incall' && (
            <div className="ss-call absolute inset-0 z-20">
              <LivePortrait {...personLook(phoneData.incomingCall.caller, npcs, charData, null, stats)} className="w-28 h-28 rounded-full object-cover border border-white/20" />
              <h3>{phoneData.incomingCall.caller}</h3>
              <div className="ss-timer">Incoming call</div>
              <div className="ss-transcript">{phoneData.incomingCall.summary || 'They are on the line.'}</div>
              <div className="ss-call-actions">
                <button type="button" className="ss-end" onClick={() => {
                  const caller = phoneData.incomingCall.caller;
                  patchPhone(p => { p.incomingCall = null; });
                  onAction(`[PHONE] Player declines a call from ${caller}.`, true);
                }}>Decline</button>
                <button type="button" className="ss-answer" onClick={() => {
                  const call = phoneData.incomingCall;
                  const who = call.caller;
                  setCallSecs(0);
                  setCallWith(who);
                  setView('incall');
                  patchPhone(p => {
                    p.incomingCall = null;
                    p.activeCall = {
                      with: who,
                      number: call.number || lookupContactNumber(p, who).number,
                      startedAt: Date.now(),
                      lines: [
                        { speaker: 'system', text: `Connected with ${who}.` },
                        call.summary ? { speaker: who, text: call.summary } : null
                      ].filter(Boolean)
                    };
                  });
                  onAction(`[PHONE] Player answers ${who}. They already said: "${call.summary || ''}". Continue the live call in the phone conversation box.`, true);
                }}>Answer</button>
              </div>
            </div>
          )}
          {view === 'incall' && callWith && (
              <div className="ss-call flex-1 min-h-0 flex flex-col">
                <div className="shrink-0 flex flex-col items-center pt-3 pb-2">
                  <LivePortrait {...personLook(callWith, npcs, charData, null, stats)} className="w-16 h-16 rounded-full object-cover border border-white/20" />
                  <h3 className="text-sm mt-2">{callWith}</h3>
                  <div className="ss-timer text-[10px]">{phoneData?.activeCall ? 'Live' : 'Ringing'} · {Math.floor(callSecs / 60)}:{String(callSecs % 60).padStart(2, '0')}</div>
                  {phoneData?.activeCall?.number && <div className="text-[10px] text-white/50">{phoneData.activeCall.number}</div>}
                  {apiError && <div className="mt-1 px-3 text-center text-[10px] text-red-300">{apiError}</div>}
                </div>
                <div className="flex-1 min-h-0 overflow-y-auto px-3 space-y-2 text-left w-full">
                  <div className="text-[9px] uppercase tracking-widest text-white/40 mb-1">Conversation</div>
                  {(phoneData?.activeCall?.lines || []).filter(line => {
                    const answered = (phoneData?.activeCall?.lines || []).some(l => l && l.speaker !== 'system' && String(l.text || '').trim());
                    return !(answered && line?.speaker === 'system' && /^Calling\b/i.test(String(line.text || '')));
                  }).map((line, i) => {
                    const speaker = line.speaker || 'Them';
                    const mine = /^(you|me|player)$/i.test(speaker) || speaker === (charData?.firstName || '');
                    const who = mine ? (charData?.firstName || 'You') : speaker;
                    if (speaker === 'system') {
                      return <div key={i} className="text-center text-[10px] text-white/40 py-1">{line.text}</div>;
                    }
                    return (
                      <div key={i} className={`flex items-end gap-2 ${mine ? 'justify-end' : 'justify-start'}`}>
                        {!mine && <LivePortrait {...personLook(who, npcs, charData, null, stats)} className="w-7 h-7 rounded-full object-cover shrink-0 border border-white/20" />}
                        <div className={`max-w-[78%] rounded-2xl px-2.5 py-1.5 text-[11px] leading-snug ${mine ? 'bg-blue-600 text-white rounded-br-sm' : 'bg-white/10 text-white rounded-bl-sm'}`}>
                          {line.text}
                        </div>
                        {mine && <LivePortrait {...personLook(`${charData?.firstName || ''} ${charData?.lastName || ''}`.trim() || 'You', npcs, charData, null, stats)} className="w-7 h-7 rounded-full object-cover shrink-0 border border-blue-400/40" />}
                      </div>
                    );
                  })}
                  {phoneBeat && String(phoneBeat.command || '').includes(callWith) && !(phoneData?.activeCall?.lines || []).length && (
                    <div className="text-[11px] text-white/70 whitespace-pre-wrap">{phoneBeat.narrative}</div>
                  )}
                  <div ref={callScrollRef} />
                </div>
                <div className="shrink-0 p-2 border-t border-white/10 flex gap-2">
                  <input
                    value={callDraft}
                    onChange={e => setCallDraft(e.target.value)}
                    onKeyDown={e => e.key === 'Enter' && sendCallLine()}
                    placeholder="Say on the call…"
                    className="flex-1 bg-black/40 border border-white/15 rounded-full px-3 py-1.5 text-[11px] text-white outline-none"
                  />
                  <button type="button" onClick={sendCallLine} className="text-[11px] font-bold text-green-300 px-2">Send</button>
                </div>
                <button type="button" className="ss-end shrink-0 mb-3" onClick={() => {
                  const who = callWith;
                  patchPhone(p => {
                    if (p.incomingCall?.caller === who) p.incomingCall = null;
                    p.activeCall = null;
                  });
                  onAction(`[PHONE] Player hangs up on ${who}`, true);
                  setCallWith(null);
                  setCallDraft('');
                  setView('phone');
                }}>End</button>
              </div>
            )}
            {view === 'ridecity' && (
              <div className="bg-[#071018] h-full flex flex-col text-white">
                {headerBack('RideCity')}
                <div className="p-4 space-y-3 flex-1 overflow-y-auto">
                  <div className="text-[10px] tracking-[0.2em] text-cyan-300">YOU ARE HERE</div>
                  <div className="text-lg font-semibold">{location || 'Unknown'}</div>
                  <input value={rideDest} onChange={e => setRideDest(e.target.value)} placeholder="Where to?"
                    className="w-full bg-black/40 border border-white/10 rounded-2xl px-4 py-3 text-sm outline-none" />
                  <button type="button" onClick={() => {
                    const dest = rideDest.trim();
                    if (!dest) return;
                    onAction(`[RIDESHARE] Player requests a RideCity car from ${location || 'here'} to ${dest}. Name the driver, quote the fare from the player's cash, and if they take the ride, move the player and text them from the driver.`, true);
                  }} className="w-full bg-white text-black font-bold rounded-2xl py-3">Request ride</button>
                  <div className="ss-transcript">{phoneBeat && /RIDESHARE/.test(phoneBeat.command || '') ? phoneBeat.narrative : 'Drivers answer in the world. A request changes where you are.'}</div>
                  <div className="text-[11px] text-gray-400">Fare comes out of cash when the ride happens. Your scene updates to the drop-off.</div>
                </div>
              </div>
            )}
            {view === 'notes' && (
              <div className="bg-[#12110e] h-full flex flex-col text-white">
                {headerBack('Notes')}
                <div className="p-3 flex gap-2 border-b border-white/10">
                  <input value={noteDraft} onChange={e => setNoteDraft(e.target.value)} placeholder="Write it down"
                    className="flex-1 bg-black/30 border border-white/10 rounded-xl px-3 py-2 text-sm" />
                  <button type="button" className="text-amber-300 font-bold text-sm" onClick={() => {
                    if (!noteDraft.trim()) return;
                    const text = noteDraft.trim();
                    patchPhone(p => { if (!p.notes) p.notes = []; p.notes.unshift({ id: Date.now(), text, time: timeStr }); });
                    onAction(`[NOTES] Player writes a private note: "${text}"`, true);
                    setNoteDraft('');
                  }}>Save</button>
                </div>
                <div className="flex-1 overflow-y-auto">
                  {(phoneData?.notes || []).map(n => (
                    <div key={n.id} className="px-3 py-3 border-b border-white/5 text-sm">{n.text}<div className="text-[10px] text-gray-500 mt-1">{n.time}</div></div>
                  ))}
                </div>
              </div>
            )}
            {view === 'neural' && (
              <div className="bg-[#041018] h-full flex flex-col text-cyan-100">
                {headerBack('Neural')}
                <div className="p-4 space-y-3 flex-1 overflow-y-auto">
                  <div className="text-[10px] tracking-[0.25em] text-cyan-300">CORTICAL LINK · {year}</div>
                  <p className="text-sm text-cyan-50/80">The link is live. Think something and the world answers.</p>
                  <input value={inputVal} onChange={e => setInputVal(e.target.value)} placeholder="Think it..."
                    className="w-full bg-black/40 border border-cyan-800 rounded-xl px-3 py-2 text-sm outline-none" />
                  <button type="button" className="w-full border border-cyan-600 py-2 text-xs font-bold" onClick={() => {
                    const thought = inputVal.trim();
                    if (!thought) return;
                    onAction(`[NEURAL] Player sends a neural thought: "${thought}"`, true);
                    setInputVal('');
                  }}>Send</button>
                  <div className="text-xs whitespace-pre-wrap text-cyan-100/80">{phoneBeat?.narrative || 'No return signal yet.'}</div>
                </div>
              </div>
            )}
            {view !== 'home' && view !== 'messages' && view !== 'thread' && view !== 'phone' && view !== 'browser' && view !== 'contacts' && view !== 'maps' && view !== 'settings' && view !== 'camera' && view !== 'appstore' && view !== 'socialnet' && view !== 'paynet' && view !== 'echo' && view !== 'incall' && view !== 'ridecity' && view !== 'notes' && view !== 'neural' && view !== 'darkscan' && (
              <div className="h-full flex flex-col bg-[#0b0d12] text-gray-200">
                <div className="px-3 py-2 border-b border-gray-800 flex justify-between">
                  <button type="button" onClick={() => setView('home')} className="text-cyan-400 text-xs">← Home</button>
                  <span className="text-xs uppercase tracking-widest">{view}</span>
                </div>
                <div className="p-4 text-sm space-y-3">
                  <p>This {era.label} can open {view}.</p>
                  <button type="button" className="border border-cyan-800 text-cyan-200 px-3 py-2 text-xs" onClick={() => onAction(`[PHONE] Player uses ${view} on ${device?.name || 'their device'} at ${location}`, true)}>Use {view}</button>
                </div>
              </div>
            )}
            {view === 'darkscan' && (
              <div className="bg-black h-full flex flex-col text-green-300">
                {headerBack('DarkScan')}
                <div className="flex-1 overflow-y-auto p-3 space-y-2 font-mono text-xs">
                  {(phoneData?.echoFeed || []).map((e, i) => (
                    <div key={i} className="border border-green-900/50 rounded p-2"><b>{e.user}</b><div>{e.text}</div></div>
                  ))}
                  <div className="text-gray-400 whitespace-pre-wrap">{phoneBeat?.narrative || ''}</div>
                </div>
                <button type="button" className="m-3 border border-green-700 py-2 text-xs font-bold" onClick={() => onAction(`[DARKSCAN] Player runs a signal scan near ${location}`, true)}>Scan</button>
              </div>
            )}
          {!isCar && isComputer && (
            <button type="button" className="ss-computer-home" onClick={() => { setView('home'); setPage(null); setCallWith(null); }}>
              {era.kind === 'macos' ? 'Show Desktop' : 'Desktop'}
            </button>
          )}
          {!isCar && !isComputer && (
            <div
              className={`ss-homebar ${era.kind === 'ios' ? 'ss-ios-homebar' : (era.kind === 'android' || era.kind === 'smart') ? 'ss-android-homebar' : ''}`}
              onClick={() => { setView('home'); setPage(null); setCallWith(null); }}
            />
          )}
        </div>
      );
    }

  
export default App;
