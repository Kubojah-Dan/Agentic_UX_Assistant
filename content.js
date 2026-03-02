// --- CONFIGURATION ---
// Load from env.js/.env or runtime global `__ENV__`.
const GROQ_API_KEY = (typeof __ENV__ !== 'undefined' && __ENV__.GROQ_API_KEY) ||
    (typeof window !== 'undefined' && window.__ENV__ && window.__ENV__.GROQ_API_KEY) ||
    (typeof self !== 'undefined' && self.__ENV__ && self.__ENV__.GROQ_API_KEY) || '';
const GROQ_API_URL = (typeof __ENV__ !== 'undefined' && __ENV__.GROQ_API_URL) ||
    (typeof window !== 'undefined' && window.__ENV__ && window.__ENV__.GROQ_API_URL) ||
    (typeof self !== 'undefined' && self.__ENV__ && self.__ENV__.GROQ_API_URL) || '';

// --- AGENT INTERFACE V4 (Elite UX) ---

class AgentSidebar {
    constructor() {
        this.host = null;
        this.shadow = null;
        this.sidebar = null;

        this.isTyping = false;
        this.demoMode = false;
        this.isPaused = false; // Automation Pause State

        this.mode = 'steps'; // steps | instructions | automation
        this.instanceId = Math.random().toString(36).substring(2, 8);
        this.buttonCounter = 0;

        this.chatHistory = [];
        this.pageHistory = [];

        this.currentRoadmap = null;
        this.currentStepIndex = 0;

        this.highlightTimeout = null;

        this.init();
    }

    // ---------------- INIT ----------------

    init() {
        this.createShadow();
        this.render();
        this.bindEvents();
        this.bindHotkeys();
        this.restoreState();
        this.initFormEngine();
    }

    createShadow() {
        this.host = document.createElement('div');
        this.host.id = 'agent-shadow-host';
        document.body.appendChild(this.host);
        this.shadow = this.host.attachShadow({ mode: 'open' });

        const css = document.createElement('link');
        css.rel = 'stylesheet';
        css.href = chrome.runtime.getURL('sidebar.css');
        this.shadow.appendChild(css);
    }

    // ---------------- RENDER ----------------

    // ---------------- RENDER ----------------

    render() {
        const container = document.createElement('div');
        container.className = 'sidebar-root collapsed';

        // Assemble Components
        container.innerHTML = `
            <div class="collapsed-icon">🤖</div>
            ${this.renderHeader()}
            ${this.renderChatStream()}
            ${this.renderFooter()}
            <div class="resize-handle nw" data-resize="nw"></div>
            <div class="resize-handle ne" data-resize="ne"></div>
        `;

        this.shadow.appendChild(container);
        this.sidebar = container;
    }

    renderHeader() {
        return `
            <div class="sidebar-header">
                <div class="header-left">
                    <div class="logo-icon">✨</div>
                    <div class="header-info">
                        <div class="agent-title">Agentic UX</div>
                        <div class="page-context">Analyzing Page...</div>
                    </div>
                </div>
                <div>
                     <div class="mode-selector">
                        <button class="mode-btn active" id="mode-steps">Steps</button>
                        <button class="mode-btn" id="mode-instructions">Guide</button>
                        <button class="mode-btn" id="mode-auto">Auto ⚡</button>
                        <button class="mode-btn" id="mode-chat">Chat</button>
                    </div>
                </div>
                <div>
                    <button id="toggle-btn" style="background:none; border:none; color:var(--text-muted); cursor:pointer;">✕</button>
                </div>
            </div>
        `;
    }

    renderChatStream() {
        return `
            <div class="sidebar-content" id="chat-stream">
                <div class="chat-card agent">
                    Ready to help. (Alt+S to scan)
                </div>
            </div>
        `;
    }

    renderFooter() {
        return `
            <div class="sidebar-footer">
                <button id="scan-trigger" class="scan-btn">👁</button>
                <div class="input-group">
                     <textarea id="agent-input" class="chat-input" rows="1" placeholder="Ask or Alt+S..."></textarea>
                     <div id="send-btn" class="send-icon">➤</div>
                </div>
            </div>
        `;
    }

    // ---------------- EVENTS ----------------

    bindEvents() {
        this.bindDragEvents(); // Make draggable
        this.bindResizeEvents(); // Make resizable
        const input = this.shadow.getElementById('agent-input');

        this.sidebar.addEventListener('click', (e) => {
            // Only toggle if we didn't just drag
            if (this.sidebar.classList.contains('dragging')) return;
            if (this.sidebar.classList.contains('resizing')) return; // Avoid toggle on resize

            // Allow toggle if collapsed and NOT part of a long-press drag interaction
            // (The drag class is removed on mouseup, but we can check a brief timeout or state if needed)
            // A simple way is to check if it's currently being dragged or just finished

            if (this.sidebar.classList.contains('collapsed')) {
                this.toggle(true);
            }
        });

        this.shadow.getElementById('toggle-btn').onclick = (e) => {
            e.stopPropagation();
            this.toggle(false);
        };

        this.shadow.getElementById('send-btn').onclick = () => this.handleInput();

        this.shadow.getElementById('scan-trigger').onclick = () =>
            this.scanAndAnalyze("Analyze this page and tell me what I can do here");

        input.addEventListener('input', () => {
            input.style.height = 'auto';
            input.style.height = Math.min(input.scrollHeight, 120) + 'px';
        });

        input.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                this.handleInput();
                input.style.height = 'auto';
            }
        });

        this.shadow.getElementById('mode-instructions').onclick = () => this.setMode('instructions');
        this.shadow.getElementById('mode-auto').onclick = () => this.setMode('automation');
        this.shadow.getElementById('mode-chat').onclick = () => this.setMode('chat');
    }

    bindResizeEvents() {
        let isResizing = false;
        let startX, startY;
        let startWidth, startHeight, startLeft, startTop;
        let currentHandle = null;

        const onMouseDown = (e) => {
            if (!e.target.classList.contains('resize-handle')) return;

            e.preventDefault(); // Prevent text selection
            e.stopPropagation(); // Stop drag event from firing

            isResizing = true;
            this.sidebar.classList.add('resizing');
            currentHandle = e.target.dataset.resize;

            startX = e.clientX;
            startY = e.clientY;

            const rect = this.sidebar.getBoundingClientRect();
            startWidth = rect.width;
            startHeight = rect.height;
            startLeft = rect.left;
            startTop = rect.top;

            // Ensure we are using fixed positioning for smooth resizing
            this.sidebar.style.right = 'auto';
            this.sidebar.style.bottom = 'auto';
            this.sidebar.style.left = startLeft + 'px';
            this.sidebar.style.top = startTop + 'px';
            this.sidebar.style.transition = 'none';
        };

        const onMouseMove = (e) => {
            if (!isResizing) return;

            e.preventDefault();
            const dx = e.clientX - startX;
            const dy = e.clientY - startY;

            let newWidth = startWidth;
            let newHeight = startHeight;
            let newLeft = startLeft;
            let newTop = startTop;

            if (currentHandle === 'nw') {
                // Top-Left: Grows left and up (decreases left/top, increases width/height)
                // Actually: dx is negative when moving left. 
                // We want width = startWidth - dx
                // We want height = startHeight - dy

                // Check min dimensions first
                if (startWidth - dx > 300) {
                    newWidth = startWidth - dx;
                    newLeft = startLeft + dx;
                }
                if (startHeight - dy > 400) {
                    newHeight = startHeight - dy;
                    newTop = startTop + dy;
                }

            } else if (currentHandle === 'ne') {
                // Top-Right: Grows right and up
                // Width = startWidth + dx
                // Height = startHeight - dy

                if (startWidth + dx > 300) {
                    newWidth = startWidth + dx;
                }
                if (startHeight - dy > 400) {
                    newHeight = startHeight - dy;
                    newTop = startTop + dy;
                }
            }

            this.sidebar.style.width = `${newWidth}px`;
            this.sidebar.style.height = `${newHeight}px`;
            this.sidebar.style.left = `${newLeft}px`;
            this.sidebar.style.top = `${newTop}px`;
        };

        const onMouseUp = () => {
            if (isResizing) {
                isResizing = false;
                this.sidebar.classList.remove('resizing');
                this.sidebar.style.transition = 'all 0.3s ease';
            }
        };

        this.shadow.addEventListener('mousedown', onMouseDown); // Bind to shadow root for handles
        window.addEventListener('mousemove', onMouseMove);
        window.addEventListener('mouseup', onMouseUp);
    }

    bindDragEvents() {
        let isDragging = false;
        let hasMoved = false;
        let startX, startY, initialLeft, initialTop;

        const onMouseDown = (e) => {
            // 0. Ignore if resizing
            if (e.target.classList.contains('resize-handle')) return;

            // 1. Ignore inputs/buttons/textareas
            if (['BUTTON', 'TEXTAREA', 'INPUT'].includes(e.target.tagName) || e.target.id === 'toggle-btn') {
                return;
            }

            // 2. Logic: If collapsed, drag anywhere. If expanded, drag from header OR if user holds background?
            // User requested "drag anywhere on the panel" without opening.
            // But if it IS open, dragging the text area would be annoying.
            // So: If open, restrict to Header or non-interactive areas.

            const isCollapsed = this.sidebar.classList.contains('collapsed');
            const isHeader = e.composedPath().some(el => el.classList && el.classList.contains('sidebar-header'));

            // If Expanded AND clicking content (not header), don't drag (let them select text)
            // Unless we strictly follow "drag anywhere". Let's try "Header Only" if expanded for usability, 
            // BUT user said "even without opening... drop that panel anywhere".
            // Let's allow dragging from the main container background too if it's not text.

            if (!isCollapsed && !isHeader) {
                // Check if clicking in chat stream txt
                if (e.target.classList.contains('chat-card')) return;
            }

            isDragging = true;
            hasMoved = false;
            startX = e.clientX;
            startY = e.clientY;

            const rect = this.sidebar.getBoundingClientRect();
            initialLeft = rect.left;
            initialTop = rect.top;

            // Switch to fixed positioning
            this.sidebar.style.right = 'auto';
            this.sidebar.style.bottom = 'auto';
            this.sidebar.style.left = initialLeft + 'px';
            this.sidebar.style.top = initialTop + 'px';
            this.sidebar.style.transition = 'none';
        };

        const onMouseMove = (e) => {
            if (!isDragging) return;

            const dx = e.clientX - startX;
            const dy = e.clientY - startY;

            // Threshold to mark as 'drag' vs 'click'
            if (Math.abs(dx) > 3 || Math.abs(dy) > 3) {
                hasMoved = true;
                e.preventDefault();
                this.sidebar.style.left = `${initialLeft + dx}px`;
                this.sidebar.style.top = `${initialTop + dy}px`;
            }
        };

        const onMouseUp = () => {
            if (isDragging) {
                isDragging = false;
                this.sidebar.style.transition = 'all 0.3s ease';

                // If we moved, set flag to prevent toggle
                if (hasMoved) {
                    this.isDragJustFinished = true;
                    // Reset flag quickly
                    setTimeout(() => { this.isDragJustFinished = false; }, 50);
                }
            }
        };

        this.sidebar.addEventListener('mousedown', onMouseDown);
        window.addEventListener('mousemove', onMouseMove);
        window.addEventListener('mouseup', onMouseUp);
    }

    bindHotkeys() {
        document.addEventListener('keydown', (e) => {
            if (e.altKey && e.key.toLowerCase() === 's') {
                e.preventDefault();
                this.toggle(true);
                this.scanAndAnalyze("Analyze this page and find productivity shortcuts");
            }

            if (e.key === 'Escape') {
                this.toggle(false);
                this.clearHighlight();
            }
        });
    }

    setMode(mode) {
        this.mode = mode;
        this.shadow.querySelectorAll('.mode-btn')
            .forEach(b => b.classList.remove('active'));

        const btnId = mode === 'automation' ? 'mode-auto' : `mode-${mode}`;
        const btn = this.shadow.getElementById(btnId);
        if (btn) btn.classList.add('active');

        this.addMessage('agent', `Mode switched to <b>${mode.toUpperCase()}</b>.`);

        // Trigger automation if switching to auto and we have a plan
        if (mode === 'automation' && this.currentRoadmap && this.currentStepIndex < this.currentRoadmap.length) {
            this.runAutomationLoop();
        }
    }

    toggle(open) {
        this.sidebar.classList.toggle('collapsed', !open);

        if (!open) {
            this.lastWidth = this.sidebar.style.width;
            this.lastHeight = this.sidebar.style.height;

            this.sidebar.style.width = '';
            this.sidebar.style.height = '';
        } else {
            // Restore Dimensions
            if (this.lastWidth) this.sidebar.style.width = this.lastWidth;
            if (this.lastHeight) this.sidebar.style.height = this.lastHeight;

            // --- OFF-SCREEN PROTECTION ---
            const rect = this.sidebar.getBoundingClientRect();
            const viewportWidth = window.innerWidth;
            const viewportHeight = window.innerHeight;

            // 1. Check Horizontal Overflow (Right edge)
            if (rect.right > viewportWidth) {
                this.sidebar.style.left = (viewportWidth - rect.width - 20) + 'px';
                this.sidebar.style.right = 'auto'; // Ensure left takes precedence
            }
            // 2. Check Horizontal Underflow (Left edge)
            if (rect.left < 0) {
                this.sidebar.style.left = '20px';
                this.sidebar.style.right = 'auto';
            }

            // 3. Check Vertical Overflow (Bottom edge)
            if (rect.bottom > viewportHeight) {
                this.sidebar.style.top = (viewportHeight - rect.height - 20) + 'px';
                this.sidebar.style.bottom = 'auto';
            }
            // 4. Check Vertical Underflow (Top edge)
            if (rect.top < 0) {
                this.sidebar.style.top = '20px';
                this.sidebar.style.bottom = 'auto';
            }

            // Auto focus input if opening
            setTimeout(() => {
                const inp = this.shadow.getElementById('agent-input');
                if (inp) inp.focus();
            }, 100);
        }
    }

    updateModeUI(activeBtn) {
        const buttons = this.shadow.querySelectorAll('.mode-btn');
        buttons.forEach(btn => btn.classList.remove('active'));
        if (activeBtn) activeBtn.classList.add('active');
    }

    // ---------------- MESSAGING ----------------

    addMessage(role, text, html = true) {
        const card = document.createElement('div');
        card.className = `chat-card ${role}`;

        if (html) {
            card.innerHTML = this.formatMessage(text);
        } else {
            card.innerText = text;
        }

        this.shadow.getElementById('chat-stream').appendChild(card);
        card.scrollIntoView({ behavior: 'smooth' });
    }

    setStatus(state) {
        // Optional visual indicator
        const headerInfo = this.shadow.querySelector('.page-context');
        if (state === 'scanning') {
            if (headerInfo) headerInfo.innerText = "Scanning...";
            // Add overlay spinner
            const existingOverlay = this.shadow.getElementById('scan-overlay');
            if (!existingOverlay) {
                const overlay = document.createElement('div');
                overlay.id = 'scan-overlay';
                overlay.style.cssText = 'position:absolute;top:0;left:0;right:0;bottom:0;background:rgba(255,255,255,0.7);backdrop-filter:blur(2px);display:flex;align-items:center;justify-content:center;z-index:100;flex-direction:column;gap:10px;animation:fadeIn 0.3s;';
                overlay.innerHTML = `<div style="font-size:30px;animation:spin 1s linear infinite;">⌛</div><div style="font-size:12px;color:var(--text-muted);">Analyzing...</div><style>@keyframes spin{to{transform:rotate(360deg)}}</style>`;
                this.shadow.querySelector('.sidebar-content').appendChild(overlay);
            }
        } else {
            if (headerInfo) headerInfo.innerText = document.title.substring(0, 25) + "...";
            const existingOverlay = this.shadow.getElementById('scan-overlay');
            if (existingOverlay) existingOverlay.remove();
        }
    }

    showToast(msg) {
        // Simple toast using addMessage for now
        this.addMessage('agent', `ℹ️ ${msg}`);
    }

    // ---------------- CORE LOGIC ----------------

    scanAndAnalyze(query) {
        this.setStatus('scanning');
        this.handleInput(query, getRichSnapshot());
    }

    handleInput(forceQuery = null, snapshot = null) {
        const input = this.shadow.getElementById('agent-input');
        const query = forceQuery || input.value.trim();
        if (!query) return;

        if (!forceQuery) {
            this.addMessage('user', query);
            input.value = '';
        }

        chrome.runtime.sendMessage({
            type: "ANALYZE_REQUEST",
            payload: {
                userQuery: query,
                domSnapshot: snapshot || getRichSnapshot(),
                mode: this.mode, // Context awareness
                context: {
                    url: location.href,
                    title: document.title,
                },
                chatHistory: this.chatHistory,
                pageHistory: this.pageHistory
            }
        }, (res) => {
            this.setStatus('ready');
            if (chrome.runtime.lastError || !res) {
                this.addMessage('agent', "Connection error. Please try again.");
                return;
            }
            this.handlePlanResponse(res);
        });
    }

    handlePlanResponse(plan) {
        if (plan.error) {
            this.addMessage('agent', plan.message || "I encountered an error.");
            if (plan.debug) console.warn("Debug:", plan.debug);
            return;
        }

        if (plan.clarification_needed) {
            this.addMessage('agent', plan.guidance_text);
            return;
        }

        // Mode Logic
        if (this.mode === 'chat') {
            // Chat Mode: Just show the answer/summary
            if (plan.guidance_text) {
                this.addMessage('agent', plan.guidance_text);
            } else {
                this.addMessage('agent', "I couldn't generate a response.");
            }
            return;
        }

        if (!plan.roadmap || !plan.roadmap.length) {
            this.addMessage('agent', plan.guidance_text || "I couldn't find actionable steps.");
            return;
        }

        // Store Plan
        this.currentRoadmap = plan.roadmap;
        this.currentStepIndex = 0;

        // Show Stats
        const stats = {
            buttons: document.querySelectorAll('button').length,
            inputs: document.querySelectorAll('input').length,
            links: document.querySelectorAll('a').length
        };
        this.showPerceptionPanel(stats);

        // Mode Logic
        if (this.mode === 'instructions') {
            this.showInstructionsMode(plan.roadmap);
        } else if (this.mode === 'automation') {
            this.addMessage('agent', `<b>Plan ready:</b> ${plan.roadmap.length} steps. Starting Automation... ⚡`);
            this.runAutomationLoop();
        } else {
            this.addMessage('agent', `<b>Plan ready:</b> ${plan.roadmap.length} steps.`);
            this.showCurrentStep();
        }
    }

    // ---------------- AUTOMATION ENGINE (PHASE 2 & 3) ----------------

    async runAutomationLoop() {
        if (this.mode !== 'automation') return;
        if (this.isPaused) return;

        if (!this.currentRoadmap || this.currentStepIndex >= this.currentRoadmap.length) {
            this.addMessage('agent', "✅ <b>Automation Complete</b>. All steps done.");
            return;
        }

        const step = this.currentRoadmap[this.currentStepIndex];
        console.log('⚡ DEBUG STEP:', step); // For debugging 'undefined' issues
        const stepHint = step.target_hint || step.description || `Element ${step.target_id}` || "Unknown Element";
        this.addMessage('agent', `⚡ Auto-Executing Step ${this.currentStepIndex + 1}: ${stepHint}`);

        // Check for Sensitive Data Fallback
        const isSensitive = this.isSensitiveStep(step);
        if (isSensitive) {
            this.pauseAutomation("Sensitive input detected (Password/Email). Please fill this manually and click Resume.");
            return;
        }

        // Execute Check
        const success = await this.executeCurrentAction(true);

        if (success) {
            // Wait specific amount based on action
            const delay = (step.action === 'navigate') ? 3000 : 1500;

            setTimeout(() => {
                if (this.mode === 'automation' && !this.isPaused) {
                    this.advanceStep();
                    this.runAutomationLoop(); // Recursion
                }
            }, delay);
        } else {
            // Failure is handled inside executeCurrentAction via Guided Discovery or internal error logic
            if (!this.isPaused) {
                // If it wasn't paused by discovery mode, pause it now with generic error
                this.pauseAutomation("Action failed. I cannot proceed automatically.");
            }
        }
    }

    pauseAutomation(reason) {
        this.isPaused = true;
        const html = `
            <div style="background:#fff7ed; border-left:4px solid orange; padding:10px; margin:5px 0; border-radius:4px;">
                <b>⏸️ Automation Paused</b><br>
                ${reason}
            </div>
            <button id="resume-btn-${this.buttonCounter}" class="action-btn">▶ Resume Automation</button>
        `;
        this.addMessage('agent', html, true);

        setTimeout(() => {
            const btn = this.shadow.getElementById(`resume-btn-${this.buttonCounter}`);
            if (btn) btn.onclick = () => {
                this.isPaused = false;
                this.runAutomationLoop();
            }
        }, 100);
    }

    isSensitiveStep(step) {
        const txt = (step.target_hint || "").toLowerCase();
        return txt.includes('password') || txt.includes('email') || txt.includes('card') || txt.includes('cvv');
    }

    async executeCurrentAction(isAuto = false) {
        if (!this.currentRoadmap || this.currentStepIndex >= this.currentRoadmap.length) return false;
        const step = this.currentRoadmap[this.currentStepIndex];

        // 1. Resolve Target with Confidence
        const { element, confidence } = await this.resolveTargetElement(step);

        // 2. Low Confidence Handling
        if (!element || confidence < 0.3) {
            this.enterGuidedDiscoveryMode(step); // Opens Compass
            return false;
        }

        // 3. Medium Confidence Handling (Auto Mode Pause)
        if (isAuto && confidence < 0.7) {
            this.pauseAutomation(`I found something similar to "${step.target_hint}", but I'm not confident (< ${Math.round(confidence * 100)}%). Please confirm.`);
            this.highlightElement(element, confidence); // Show them what we found
            return false;
        }

        // 4. Highlight & Execution
        this.highlightElement(element, confidence);

        // Visual delay
        await new Promise(r => setTimeout(r, 600));

        try {
            if (step.action === 'click' || step.action === 'select') {
                element.click();
                element.focus();
            } else if (step.action === 'type') {
                element.focus();
                // Try to clear if it's an input
                if (element.value !== undefined) element.value = '';

                // Mimic typing
                element.value = step.data || "";
                element.dispatchEvent(new Event('input', { bubbles: true }));
                element.dispatchEvent(new Event('change', { bubbles: true }));
                this.showToast(`Typed: "${step.data}"`);
            } else if (step.action === 'scroll') {
                element.scrollIntoView({ behavior: 'smooth', block: 'center' });
            } else if (step.action === 'navigate') {
                window.location.href = step.data;
                return true;
            }
            return true;
        } catch (e) {
            console.error("Execution Error:", e);
            return false;
        }
    }

    // --- PHASE 3: RISK HARDENING HELPERS ---

    async resolveTargetElement(step) {
        // 1. Direct ID Match (Confidence 1.0)
        if (step.target_id) {
            const el = document.querySelector(`[data-agent-id="${step.target_id}"]`);
            if (el) return { element: el, confidence: 1.0 };
        }

        // 2. Fallback Search (Confidence 0.5 - 0.9)
        if (step.target_hint) {
            const el = this.findElementByHint(step.target_hint);
            if (el) {
                // Heuristic confidence
                const text = (el.innerText || el.placeholder || el.value || "").trim().toLowerCase();
                const hint = step.target_hint.toLowerCase();

                // If hint is significantly detailed and matches text, high confidence
                if (text === hint) return { element: el, confidence: 0.95 };
                if (text.includes(hint)) return { element: el, confidence: 0.8 };
                return { element: el, confidence: 0.6 }; // Approximate
            }
        }

        // 3. Failed to find reliable match
        return { element: null, confidence: 0 };
    }

    enterGuidedDiscoveryMode(step) {
        this.isPaused = true;
        const html = `
            <div class="warning-card">
                <div style="font-size:20px;">🧭</div>
                <div>
                    <b>I couldn't find "${step.target_hint}".</b><br>
                    Try navigating or scrolling, then click "Resume".
                </div>
            </div>
            <button id="resume-guided-${this.buttonCounter}" class="action-btn">✅ I found it, Resume</button>
        `;
        this.addMessage('agent', html, true);

        setTimeout(() => {
            const btn = this.shadow.getElementById(`resume-guided-${this.buttonCounter}`);
            if (btn) btn.onclick = () => {
                this.isPaused = false;
                this.runAutomationLoop();
            }
        }, 100);
    }

    showPerceptionPanel(stats) {
        const pan = document.createElement('div');
        pan.className = 'perception-panel';
        pan.innerHTML = `
            <div style="font-weight:600; margin-bottom:6px;">👁️ Perception</div>
            <div>
                <span class="perception-stat">${stats.buttons || 0} Btns</span>
                <span class="perception-stat">${stats.inputs || 0} Inputs</span>
                <span class="perception-stat">${stats.links || 0} Links</span>
            </div>
            <div style="font-size:10px; color:#9ca3af; margin-top:4px;">Context: ${document.title.substring(0, 30)}...</div>
        `;
        const stream = this.shadow.getElementById('chat-stream');
        if (stream) stream.insertBefore(pan, stream.firstChild);
    }

    // ---------------- UI HELPERS ----------------

    formatMessage(text) {
        if (!text) return '';

        // 1. Safety: Escape HTML (but preserve markers if we used them, here we assume raw text)
        // Actually, since we are injecting HTML, we need to be careful. 
        // But for this simple implementation, we'll do a basic replace.

        let formatted = text;

        // 2. Code Blocks (```lang ... ```)
        formatted = formatted.replace(/```(\w+)?\n([\s\S]*?)```/g, (match, lang, code) => {
            return `<div class="code-block-wrapper">
                        <div class="code-header">${lang || 'code'}</div>
                        <pre><code class="language-${lang || 'plaintext'}">${code.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</code></pre>
                    </div>`;
        });

        // 3. Inline Code (`...`)
        formatted = formatted.replace(/`([^`]+)`/g, '<code class="inline-code">$1</code>');

        // 4. Line Breaks (outside of tags)
        // This is tricky if we just replaced blocks. 
        // A simple way is to convert \n to <br> only if not inside a pre tag. 
        // But we already processed blocks. The blocks are currently <div class=...>...</div> containing \n.
        // We can just replace \n with <br> globally, but that breaks code blocks format.
        // Better strategy: Split by code blocks, format text parts, then rejoin.

        // Revised Strategy:
        const parts = text.split(/(```[\s\S]*?```)/g);
        return parts.map(part => {
            if (part.startsWith('```')) {
                // It's a code block
                return part.replace(/```(\w+)?\n([\s\S]*?)```/g, (match, lang, code) => {
                    return `<div class="code-block-wrapper">
                                <div class="code-header">${lang || 'Code'}</div>
                                <pre><code class="language-${lang || 'text'}">${code.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</code></pre>
                             </div>`;
                });
            } else {
                // It's text
                // Detect inline code
                let p = part.replace(/`([^`]+)`/g, '<code class="inline-code">$1</code>');
                // Bold
                p = p.replace(/\*\*(.*?)\*\*/g, '<b>$1</b>');
                // Lists
                p = p.replace(/^\s*-\s+(.*)$/gm, '<li>$1</li>');
                // Wrap lists? Simple <br> for now.
                return p.replace(/\n/g, '<br>');
            }
        }).join('');
    }

    showInstructionsMode(roadmap) {
        let html = `<div class="plan-card"><b>Guide (${roadmap.length} Steps)</b><br>`;
        roadmap.forEach((s, i) => {
            // Unique ID for each show button
            const btnId = `show-step-${this.buttonCounter}-${i}`;
            html += `
                <div style="margin-top:8px; border-bottom:1px solid #eee; padding-bottom:4px;">
                    <b>${i + 1}.</b> ${s.target_hint} 
                    <i style="color:var(--text-muted); font-size:11px;">(${s.action})</i>
                    <button id="${btnId}" class="action-btn small" style="padding:2px 6px; font-size:10px; margin-left:5px;">👁 Show</button>
                    <div style="font-size:11px; color:#666;">${s.reasoning}</div>
                </div>
            `;
        });
        html += '</div>';
        this.addMessage('agent', html, true);

        // Bind events for "Show" buttons
        setTimeout(() => {
            roadmap.forEach((s, i) => {
                const btn = this.shadow.getElementById(`show-step-${this.buttonCounter}-${i}`);
                if (btn) {
                    btn.onclick = async () => {
                        const { element, confidence } = await this.resolveTargetElement(s);
                        if (element) {
                            this.highlightElement(element, confidence);
                        } else {
                            this.showToast(`Not visible: ${s.target_hint}`);
                        }
                    };
                }
            });

            // Auto-highlight first step if available
            if (roadmap.length > 0) {
                this.resolveTargetElement(roadmap[0]).then(({ element, confidence }) => {
                    if (element) this.highlightElement(element, confidence);
                });
            }
        }, 100);
    }

    showCurrentStep() {
        if (!this.currentRoadmap || this.currentStepIndex >= this.currentRoadmap.length) return;
        const step = this.currentRoadmap[this.currentStepIndex];

        this.buttonCounter++;
        const runId = `run-${this.buttonCounter}`;

        const html = `
            <div class="plan-card">
                <div class="plan-title">Step ${this.currentStepIndex + 1}</div>
                <div>${step.target_hint}</div>
                <div style="font-size:12px; color:var(--text-muted); margin-top:5px;"><i>${step.reasoning}</i></div>
                <button id="${runId}" class="action-btn">▶ Run This Step</button>
            </div>
        `;
        this.addMessage('agent', html, true);

        // Highlight logic
        this.guideNextStep();

        setTimeout(() => {
            const btn = this.shadow.getElementById(runId);
            if (btn) btn.onclick = async () => {
                btn.innerText = "Running...";
                const success = await this.executeCurrentAction(false);
                if (success) {
                    btn.innerText = "✓ Done";
                    btn.disabled = true;
                    this.advanceStep();
                } else {
                    btn.innerText = "❌ Failed";
                }
            };
        }, 50);
    }

    async guideNextStep() {
        if (!this.currentRoadmap) return;
        const step = this.currentRoadmap[this.currentStepIndex];
        const { element, confidence } = await this.resolveTargetElement(step);
        if (element) {
            this.highlightElement(element, confidence);
        }
    }

    advanceStep() {
        this.currentStepIndex++;
        if (this.currentStepIndex >= this.currentRoadmap.length) {
            this.addMessage('agent', "🎉 All steps completed!");
            this.clearHighlight();
        } else {
            if (this.mode === 'steps') this.showCurrentStep();
        }
    }

    highlightElement(element, confidence = 1.0) {
        const rect = element.getBoundingClientRect();

        let overlay = document.getElementById('agent-highlight-overlay');
        if (!overlay) {
            overlay = document.createElement('div');
            overlay.id = 'agent-highlight-overlay';
            Object.assign(overlay.style, {
                position: 'absolute',
                pointerEvents: 'none',
                zIndex: 2147483647,
                borderRadius: '4px',
                transition: 'all 0.3s ease'
            });
            document.body.appendChild(overlay);
        }

        const scrollTop = window.scrollY;
        const scrollLeft = window.scrollX;

        overlay.style.top = (rect.top + scrollTop) + 'px';
        overlay.style.left = (rect.left + scrollLeft) + 'px';
        overlay.style.width = rect.width + 'px';
        overlay.style.height = rect.height + 'px';

        // Clear classes
        overlay.className = '';

        // Use Phase 3 Classes if available, else inline styles
        if (confidence >= 0.9) {
            overlay.classList.add('confidence-high');
            overlay.style.border = '2px solid #C9A24D';
            overlay.style.background = 'rgba(201, 162, 77, 0.2)';
        } else if (confidence >= 0.6) {
            overlay.classList.add('confidence-med');
            overlay.style.border = '2px dashed #C9A24D';
            overlay.style.background = 'rgba(201, 162, 77, 0.1)';
        } else {
            overlay.classList.add('confidence-low');
            overlay.style.border = '2px dotted #dc2626';
            overlay.style.background = 'rgba(220, 38, 38, 0.1)';
        }

        if (this.highlightTimeout) clearTimeout(this.highlightTimeout);
        this.highlightTimeout = setTimeout(() => { if (overlay) overlay.remove(); }, 3000);
    }

    clearHighlight() {
        const o = document.getElementById('agent-highlight-overlay');
        if (o) o.remove();
    }

    findElementByHint(hint) {
        if (!hint) return null;
        hint = hint.toLowerCase();
        // Priority to interactive
        const selectors = 'a, button, input, select, textarea, [role="button"]';
        const els = document.querySelectorAll(selectors);

        let bestEl = null;
        let bestScore = 0;

        els.forEach(el => {
            // Visibility check
            if (el.offsetParent === null) return;

            const text = (el.innerText || el.placeholder || el.value || el.getAttribute('aria-label') || "").toLowerCase();
            let score = 0;
            if (text === hint) score = 100;
            else if (text.startsWith(hint)) score = 80;
            else if (text.includes(hint)) score = 50;

            if (score > bestScore) {
                bestScore = score;
                bestEl = el;
            }
        });

        return bestEl;
    }

    // ---------------- STATE ----------------

    restoreState() {
        chrome.runtime.sendMessage({ type: "GET_STATE" }, (state) => {
            if (chrome.runtime.lastError) return;
            if (state) {
                if (state.mode) this.setMode(state.mode);
                this.chatHistory = state.chatHistory || [];

                // VISUAL RESTORATION: Replay history
                if (this.chatHistory.length > 0) {
                    const stream = this.shadow.getElementById('chat-stream');
                    // Clear default welcome message if we have history
                    if (stream) stream.innerHTML = '';

                    this.chatHistory.forEach(msg => {
                        this.addMessage(msg.role === 'user' ? 'user' : 'agent', msg.content);
                    });
                }

                // Restore roadmap
                if (state.isActive && state.roadmap) {
                    // Don't re-announce, just set state
                    this.currentRoadmap = state.roadmap;
                    if (state.currentStep) this.currentStepIndex = state.currentStep;

                    // If in steps mode, show the current step card again
                    if (this.mode === 'steps') {
                        this.showCurrentStep();
                    }
                }
            }
        });
    }

    initFormEngine() {
        // Helpful focus listeners
        document.addEventListener('focus', (e) => {
            // Logic to assist form filling could go here
        }, true);
    }
}

// ---------------- UTIL ----------------

function getRichSnapshot() {
    const items = [];
    const idMap = new Map();

    document.querySelectorAll('*').forEach(el => {
        // Broad filter for efficiency
        if (!['A', 'BUTTON', 'INPUT', 'SELECT', 'TEXTAREA', 'H1', 'H2', 'H3'].includes(el.tagName) &&
            el.getAttribute('role') !== 'button') return;

        if (el.offsetParent === null) return; // Hidden

        let agentId = el.getAttribute('data-agent-id');
        if (!agentId) {
            agentId = Math.random().toString(36).substring(2, 9);
            el.setAttribute('data-agent-id', agentId);
        }

        const text = (el.innerText || el.placeholder || el.value || el.getAttribute('aria-label') || "").trim().slice(0, 100);

        if (text || el.tagName === 'INPUT') {
            items.push({
                id: agentId,
                tag: el.tagName,
                text: text,
                type: el.type || ''
            });
        }
    });

    return items.slice(0, 400); // Cap size
}

// ---------------- START ----------------

window.addEventListener('load', () => {
    new AgentSidebar();
});