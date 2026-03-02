// --- CONFIGURATION ---
// GROQ API keys/URL loaded from env.js / environment. Add values to .env
// during development or inject via your build pipeline. env.js exposes
// `__ENV__` globals for runtime as well as `module.exports` for builds.
const GROQ_API_KEY = (typeof __ENV__ !== 'undefined' && __ENV__.GROQ_API_KEY) ||
    (typeof window !== 'undefined' && window.__ENV__ && window.__ENV__.GROQ_API_KEY) ||
    (typeof self !== 'undefined' && self.__ENV__ && self.__ENV__.GROQ_API_KEY) || '';
const GROQ_API_URL = (typeof __ENV__ !== 'undefined' && __ENV__.GROQ_API_URL) ||
    (typeof window !== 'undefined' && window.__ENV__ && window.__ENV__.GROQ_API_URL) ||
    (typeof self !== 'undefined' && self.__ENV__ && self.__ENV__.GROQ_API_URL) || '';

// --- STORAGE MANAGER (Robust Fallback) ---
const RAM_STORE = { agentState: null }; // Fallback if chrome.storage fails

const Storage = {
    async get(keys) {
        if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
            return await chrome.storage.local.get(keys);
        }
        console.warn("Storage API missing. Using RAM fallback.");
        return { agentState: RAM_STORE.agentState };
    },
    async set(items) {
        try {
            if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
                await chrome.storage.local.set(items);
            }
        } catch (e) {
            console.warn("Storage write failed (non-fatal):", e);
        }
        // Always keep RAM fallback up‑to‑date
        if (items.agentState !== undefined) RAM_STORE.agentState = items.agentState;
    }
};
// --- ORCHESTRATOR & STATE MACHINE ---

// Initialize State
chrome.runtime.onInstalled.addListener(() => {
    Storage.set({ agentState: null });
});

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    (async () => {
        try {
            // Ensure any storage operation never throws
            // (Storage.set already catches its own errors)

            if (request.type === "ANALYZE_REQUEST") {
                const result = await handleGoal(request.payload);
                sendResponse(result);
            } else if (request.type === "GET_STATE") {
                const result = await Storage.get(['agentState']);
                sendResponse(result.agentState);
            } else if (request.type === "UPDATE_STEP") {
                await updateStep(request.payload);
                sendResponse({ success: true });
            } else if (request.type === "RESET_TASK") {
                await Storage.set({ agentState: null });
                sendResponse({ success: true });
            } else {
                // Unknown request – still reply to avoid channel closure
                sendResponse({ error: true, message: "Unsupported request type." });
            }
        } catch (error) {
            console.error("Background Message Handler Error:", error);
            // Always reply, even on unexpected failures
            sendResponse({ error: true, message: error.message || "Unknown background error" });
        }
    })();
    // Must return true to keep the channel open for async reply
    return true;
});

async function handleGoal(payload) {
    const { userQuery, domSnapshot, context, isRecovery } = payload;

    // --- 1. Predictive Engine (Heuristic Layer) ---
    // Context is now provided explicitly
    const currentUrl = context?.url || "current_page";
    const pageTitle = context?.title || "Unknown Page";

    // --- 2. Smart Guidance Prompt ---
    // --- 2. Smart Guidance Prompt (Premium V2) ---
    const isChatMode = payload.mode === 'chat';

    let instructions = "";
    if (isChatMode) {
        instructions = `
### CHAT MODE INSTRUCTIONS:
1. **Goal**: Answer the user's question directly using the Page Context and DOM Snapshot.
2. **No Steps**: Do NOT generate a 'roadmap'. Use the \`guidance_text\` field for your answer.
3. **Data**: If asked to summarize or find info, read the text from the snapshot nodes.
4. **Calculations**: Perform any requested math (e.g., "cheapest item") and provide the result.
5. **Code Generation**:
   - If the user asks for code, generate it in the requested language.
   - Use Markdown code blocks: \`\`\`language ... \`\`\`.
   - Ensure the code is properly indented, structured, and syntactically correct.
   - Include comments where necessary to explain the code.
        `;
    } else {
        instructions = `
### PLANNING RULES (CRITICAL):
1. **Granularity**: Break tasks into SMALL, ATOMIC steps. 
   - BAD: "Create an account" (Too vague).
   - GOOD: 
     1. Click "Sign up" button.
     2. Type email in "Email" field.
     3. Type password.
     4. Click "Submit".
2. **Exhaustiveness**: Use the DOM Snapshot to find *every* interaction needed.
3. **Fallback**: If you don't see the exact element, infer the logical next step (e.g., "Navigate to Login Page" if no inputs found).
4. **Language**: Reply in the USER'S language.
        `;
    }

    const systemPrompt = `
You are an expert AI Web Assistant (Agentic UX) that helps users complete tasks on websites.
Your persona is professional, concise, and helpful.

### INPUT DATA:
1. **User Goal**: Natural language request.
2. **Page Context**: URL and Title.
3. **DOM Snapshot**: Interactive elements (IDs, Text, Type).
4. **Chat History**: Recent context.

${instructions}

### OUTPUT FORMAT (JSON ONLY):
{
  "roadmap": [
    {
      "step_id": 1,
      "action": "click" | "type" | "scroll" | "wait" | "navigate",
      "target_id": "element_id_from_snapshot",
      "target_hint": "MANDATORY: Visual description (e.g. 'Blue Submit Button')",
      "data": "text to type (if type action)",
      "reasoning": "Brief explanation."
    }
  ],
  "guidance_text": "Brief plan summary or Answer in Chat Mode.",
  "clarification_needed": false
}
`;

    const userMessage = `
--- CONTEXT ---
Page: "${pageTitle}" (${currentUrl})
Request: "${userQuery || "What can I do here?"}"
History: ${(payload.pageHistory || []).map(p => p.title).join(' -> ')}

--- DOM SNAPSHOT (Prioritized) ---
${JSON.stringify(domSnapshot).substring(0, 15000)} 
// Truncated to safe token limit
`;

    // --- 3. Call LLM ---
    try {
        const response = await fetch(GROQ_API_URL, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "Authorization": `Bearer ${GROQ_API_KEY}`
            },
            body: JSON.stringify({
                model: "llama-3.3-70b-versatile",
                messages: [
                    { role: "system", content: systemPrompt },
                    ...(payload.chatHistory || []).map(msg => ({ role: msg.role === 'user' ? 'user' : 'assistant', content: msg.content })),
                    { role: "user", content: userMessage }
                ],
                temperature: 0.2, // Low temp for precision
                max_tokens: 1024,
                response_format: { type: "json_object" }
            })
        });

        if (!response.ok) {
            const errorText = await response.text();
            throw new Error(`Groq API Error ${response.status}: ${errorText || response.statusText}`);
        }

        const data = await response.json();
        let content = data.choices[0].message.content;

        // Sanitize Markdown if present

        const jsonMatch = content.match(/\{[\s\S]*\}/);
        if (!jsonMatch) throw new Error("No JSON found in response");

        const plan = JSON.parse(jsonMatch[0]);

        // --- 4. Append History & Save State ---

        // Update history (Limit to last 10 turns)
        const currentHistory = payload.chatHistory || [];
        currentHistory.push({ role: "user", content: userMessage });
        currentHistory.push({ role: "assistant", content: content });
        if (currentHistory.length > 20) currentHistory.splice(0, currentHistory.length - 20);

        // Update Page History (Limit to last 5)
        const currentPageHistory = payload.pageHistory || [];
        const currentEntry = { url: currentUrl, title: pageTitle, timestamp: Date.now() };
        // Avoid duplicates if reloading same page
        if (currentPageHistory.length === 0 || currentPageHistory[currentPageHistory.length - 1].url !== currentUrl) {
            currentPageHistory.push(currentEntry);
            if (currentPageHistory.length > 5) currentPageHistory.shift();
        }

        const newState = {
            isActive: !plan.clarification_needed,
            mode: payload.mode || 'steps', // Persist mode
            goal: userQuery,
            roadmap: plan.roadmap || [],
            currentStep: 0,
            chatHistory: currentHistory,
            pageHistory: currentPageHistory, // Persist page history
            lastUpdated: Date.now()
        };

        await Storage.set({ agentState: newState });

        return { ...plan, chatHistory: currentHistory };

    } catch (error) {
        console.error("Cortex Failure:", error);
        return {
            error: true,
            message: "I encountered a cognitive error. Please try again.",
            debug: error.message
        };
    }
}

async function updateStep(index) {
    const data = await Storage.get(['agentState']);
    if (data.agentState) {
        data.agentState.currentStep = index;
        await Storage.set({ agentState: data.agentState });
    }
    return { success: true };
}
