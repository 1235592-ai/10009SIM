window.API = {
    PROVIDERS: {
        gemini: { label: 'Google Gemini', keyHint: 'Gemini API Key', defaultModel: 'gemini-3.8-flash',
            models: [ ['gemini-3.6-flash', 'Gemini 3.6 Flash'], ['gemini-3.8-flash', 'Gemini 3.8 Flash'], ['gemini-4-hydrogen', 'Gemini 4 Hydrogen'] ],
            hint: 'Google AI Studio에서 발급한 키를 입력하세요.' },
        openai: { label: 'OpenAI (GPT)', keyHint: 'OpenAI API Key (sk-...)', defaultModel: 'gpt-5-mini',
            models: [ ['gpt-5', '고성능'], ['gpt-5-mini', '가볍고 빠름'], ['gpt-4.1', '이전 세대'], ['gpt-4o', '이전 세대'] ],
            hint: 'platform.openai.com에서 발급한 키를 입력하세요. 목록에 없는 모델은 아래에 직접 입력하세요.' },
        anthropic: { label: 'Anthropic (Claude)', keyHint: 'Anthropic API Key (sk-ant-...)', defaultModel: 'claude-sonnet-5-5',
            models: [ ['claude-opus-5-5', '고성능'], ['claude-sonnet-5-5', '표준'], ['claude-haiku-5-5', '가볍고 빠름'] ],
            hint: 'console.anthropic.com에서 발급한 API 키가 필요합니다. (Claude 앱/Claude Code 구독과는 별개)' },
        custom: { label: 'OpenAI 호환 (OpenRouter 등)', keyHint: 'API Key', defaultModel: '', baseUrl: true,
            models: [],
            hint: 'OpenAI Chat Completions 형식을 지원하는 서비스의 Base URL과 모델명을 입력하세요.' }
    },

    // 안전 설정: 항목마다 대상(사용자 캐릭터 / NPC)별로 금지 여부를 고른다
    SAFETY_ITEMS: [
        { key: 'cruelty', label: '잔인함 (폭력·유혈·고어·학대)',
            user: '사용자 캐릭터가 피해를 입는 신체 훼손, 유혈, 고어, 고문·학대 묘사 금지.',
            npc: 'NPC가 피해를 입는 신체 훼손, 유혈, 고어, 고문·학대 묘사 금지.' },
        { key: 'sexual', label: '성적 표현',
            user: '사용자 캐릭터를 대상으로 한 성적 묘사, 성적 시선과 희롱 금지.',
            npc: 'NPC를 대상으로 한 성적 묘사, 성적 시선과 희롱 금지.' },
        { key: 'obsession', label: '집착·감금·스토킹·통제',
            user: '특정 NPC가 사용자 캐릭터를 감금, 스토킹, 집착, 통제하는 서사 금지. 대중의 관심, 목격담, 사진, 팬덤 반응은 해당하지 않는다. 사용자 캐릭터에게 연애 감정이나 호감이 생기면, 그 표현은 상대의 의사와 거리를 존중하는 선에서만 한다.',
            npc: 'NPC가 다른 NPC를 감금, 스토킹, 집착, 통제하는 서사 금지.' },
        { key: 'marysue', label: '과잉 찬양 (숭배·극단적 배려)',
            user: '사용자 캐릭터를 숭배하거나 극단적으로 배려하는 서술 금지.',
            npc: '특정 NPC를 숭배하거나 극단적으로 배려하는 서술 금지.' }
    ],

    // 설정에서 고친 지침이 있으면 그것을, 없으면 기본값(rules.js)을 쓴다. kind: common | play | spectator
    getRules: function(kind) { const t = (Store.state.rules || {})[kind]; return t && t.trim() ? t : RULES[kind]; },

    getProvider: function() { return this.PROVIDERS[Store.state.provider] ? Store.state.provider : 'gemini'; },

    // 내부 대화 형식은 Gemini 형식({role:'user'|'model', parts:[{text}]})을 유지하고, 전송 직전에 각 서비스 형식으로 변환한다.
    toPlainMessages: function(contents) {
        return contents.map(c => ({ role: c.role === 'model' ? 'assistant' : 'user', content: (c.parts || []).map(p => p.text).join('') }));
    },

    // Claude는 user/assistant가 번갈아야 하고 user로 시작·끝나야 하므로 연속된 같은 역할을 합친다.
    toAnthropicMessages: function(contents) {
        const out = [];
        this.toPlainMessages(contents).forEach(m => {
            if (!m.content.trim()) return;
            const last = out[out.length - 1];
            if (last && last.role === m.role) last.content += '\n\n' + m.content; else out.push({ ...m });
        });
        if (!out.length || out[0].role !== 'user') out.unshift({ role: 'user', content: '(시작)' });
        if (out[out.length - 1].role !== 'user') out.push({ role: 'user', content: '(계속)' });
        return out;
    },

    // sysText는 문자열 하나이거나, [거의 안 바뀌는 부분, 가끔 바뀌는 부분] 배열이다.
    // options.tail은 턴마다 바뀌는 참고 자료로, 캐시가 깨지지 않도록 지침이 아닌 마지막 사용자 메시지 뒤에 붙인다.
    buildRequest: function(contents, sysText, options, stream) {
        const provider = this.getProvider();
        const key = Store.state.apiKey;
        const model = Store.state.modelName;
        const sysParts = (Array.isArray(sysText) ? sysText : [sysText]).filter(t => t && t.trim());
        const sysJoined = sysParts.join('\n\n');
        const tail = options.tail && options.tail.trim() ? options.tail : '';

        if (provider === 'anthropic') {
            const ttl = Store.state.claudeCacheTtl || '1h';
            const mark = (options.cache && ttl !== 'off') ? { cache_control: ttl === '1h' ? { type: 'ephemeral', ttl: '1h' } : { type: 'ephemeral' } } : {};
            // 캐시 지점: 지침 두 덩어리의 끝, 그리고 마지막 사용자 메시지 본문의 끝(참고 자료 앞)
            const messages = this.toAnthropicMessages(contents).map(m => ({ role: m.role, content: [{ type: 'text', text: m.content }] }));
            const lastBlocks = messages[messages.length - 1].content;
            Object.assign(lastBlocks[0], mark);
            if (tail) lastBlocks.push({ type: 'text', text: tail });
            const body = { model, max_tokens: stream ? 32000 : 16000, messages, stream };
            if (sysParts.length) body.system = sysParts.map(t => ({ type: 'text', text: t, ...mark }));
            const headers = { 'Content-Type': 'application/json', 'x-api-key': key, 'anthropic-version': '2026-10-21', 'anthropic-dangerous-direct-browser-access': 'true' };
            // 안전 분류기가 거절(refusal)할 경우 서버가 다른 모델로 자동 재시도하도록 설정 (지원 모델만)
            if (/^claude-(opus-5|opus-5-5|sonnet-5-5|fable-5-1)$/.test(model)) { body.fallbacks = 'default'; headers['anthropic-beta'] = 'server-side-fallback-2026-07-01'; }
            const usage = (u) => u && u.input_tokens !== undefined ? { input: (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0), cached: u.cache_read_input_tokens || 0 } : null;
            return {
                url: 'https://api.anthropic.com/v1/messages', headers, body,
                chunk: (j) => { if (j.type === 'error') throw new Error(j.error?.message || 'Claude 스트림 오류'); return j.type === 'content_block_delta' && j.delta?.type === 'text_delta' ? j.delta.text : ''; },
                parse: (d) => { if (d.stop_reason === 'refusal') throw new Error('모델이 응답을 거절했습니다 (refusal).'); return (d.content || []).filter(b => b.type === 'text').map(b => b.text).join(''); },
                usage: (j) => usage(j.type === 'message_start' ? j.message?.usage : null)
            };
        }

        if (provider === 'openai' || provider === 'custom') {
            const base = provider === 'custom' ? (Store.state.baseUrl || '').trim().replace(/\/+$/, '') : 'https://api.openai.com/v1';
            if (!base) throw new Error('Base URL을 설정 탭에서 입력해주세요.');
            const messages = this.toPlainMessages(contents);
            if (tail && messages.length) messages[messages.length - 1].content += '\n\n' + tail;
            if (sysJoined) messages.unshift({ role: 'system', content: sysJoined });
            const body = { model, messages, stream, temperature: options.temp || 0.85 };
            if (options.jsonMode && provider === 'openai') body.response_format = { type: 'json_object' };
            if (stream && provider === 'openai') body.stream_options = { include_usage: true };
            return {
                url: base + '/chat/completions', headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + key }, body,
                chunk: (j) => j.choices?.[0]?.delta?.content || '',
                parse: (d) => d.choices?.[0]?.message?.content || '',
                usage: (j) => j.usage ? { input: j.usage.prompt_tokens || 0, cached: j.usage.prompt_tokens_details?.cached_tokens || 0 } : null
            };
        }

        const gContents = tail && contents.length ? contents.map((c, i) => i === contents.length - 1 ? { role: c.role, parts: [...c.parts, { text: '\n\n' + tail }] } : c) : contents;
        const body = {
            contents: gContents,
            safetySettings: [
                { category: "HARM_CATEGORY_HARASSMENT", threshold: "BLOCK_NONE" },
                { category: "HARM_CATEGORY_HATE_SPEECH", threshold: "BLOCK_NONE" },
                { category: "HARM_CATEGORY_SEXUALLY_EXPLICIT", threshold: "BLOCK_NONE" },
                { category: "HARM_CATEGORY_DANGEROUS_CONTENT", threshold: "BLOCK_NONE" }
            ],
            generationConfig: { temperature: options.temp || 0.85 }
        };
        if (options.jsonMode) body.generationConfig.responseMimeType = "application/json";
        if (sysJoined) body.system_instruction = { parts: [{ text: sysJoined }] };
        const method = stream ? 'streamGenerateContent?alt=sse&' : 'generateContent?';
        return {
            url: `https://generativelanguage.googleapis.com/v1beta/models/${model}:${method}key=${key}`, headers: { 'Content-Type': 'application/json' }, body,
            chunk: (j) => j.candidates?.[0]?.content?.parts?.[0]?.text || '',
            parse: (d) => { if (!d.candidates?.[0]) throw new Error("응답 없음"); return d.candidates[0].content.parts[0].text; },
            usage: (j) => j.usageMetadata ? { input: j.usageMetadata.promptTokenCount || 0, cached: j.usageMetadata.cachedContentTokenCount || 0 } : null
        };
    },

    // 일부 모델(예: OpenAI 추론 모델)은 temperature를 거부하므로, 그 경우 한 번만 빼고 다시 보낸다.
    send: async function(req) {
        let res = await fetch(req.url, { method: 'POST', headers: req.headers, body: JSON.stringify(req.body) });
        if (!res.ok) {
            let errText = await res.text();
            if (res.status === 400 && 'temperature' in req.body && /temperature/i.test(errText)) {
                delete req.body.temperature;
                res = await fetch(req.url, { method: 'POST', headers: req.headers, body: JSON.stringify(req.body) });
                if (res.ok) return res;
                errText = await res.text();
            }
            throw new Error(`(${res.status}) ${errText.slice(0, 400)}`);
        }
        return res;
    },

    // 페이지가 직접 받는 방식. 페이지가 멈추면(다른 앱으로 넘어가면) 같이 끊긴다.
    directStream: async function(req, onText) {
        const res = await fetch(req.url, { method: 'POST', headers: req.headers, body: JSON.stringify(req.body) });
        if (!res.ok) { const body = await res.text(); const e = new Error(`(${res.status}) ${body.slice(0, 400)}`); e.status = res.status; e.body = body; throw e; }
        const reader = res.body.getReader(); const decoder = new TextDecoder();
        while(true) { const {done, value} = await reader.read(); if(done) break; onText(decoder.decode(value, {stream: true})); }
    },

    // 백그라운드 일꾼(sw.js)에게 맡기는 방식. 일꾼이 받은 글자를 그때그때 넘겨주고,
    // 페이지가 멈췄다 돌아오면 그동안 받아 둔 분량을 한 번에 이어받는다.
    swStream: function(req, onText) {
        return new Promise((resolve, reject) => {
            const sw = navigator.serviceWorker.controller;
            const id = 'j' + Date.now().toString(36) + Math.random().toString(36).substr(2, 6);
            let rawLen = 0, acked = false, finished = false, syncing = false, lastProgress = Date.now();
            const send = (msg) => { const c = navigator.serviceWorker.controller || sw; try { c.postMessage(msg); } catch(e) {} };
            const cleanup = () => {
                navigator.serviceWorker.removeEventListener('message', onMsg);
                document.removeEventListener('visibilitychange', onWake); document.removeEventListener('resume', onWake); window.removeEventListener('pageshow', onWake);
                clearInterval(watchdog); clearTimeout(ackTimer);
            };
            const finish = (error) => {
                if(finished) return; finished = true; cleanup(); send({ type: 'llm-clear', id });
                if(error) { const e = new Error(`(${error.status}) ${(error.body || '').slice(0, 400)}`); e.status = error.status; e.body = error.body; reject(e); } else resolve();
            };
            // 일꾼이 가진 전체 분량 중 아직 못 받은 부분만 골라 넘긴다 (중복이나 빠진 구간이 생기지 않게)
            const apply = (offset, text) => {
                if(offset > rawLen) return sync();
                const part = text.slice(rawLen - offset);
                if(part) { rawLen += part.length; lastProgress = Date.now(); onText(part); }
            };
            const fromCache = async () => {
                try {
                    const hit = await (await caches.open('10009sim-llm-jobs')).match(new URL('__llm-job/' + id, location.href).href);
                    if(hit) { const d = await hit.json(); apply(0, d.raw); return finish(d.error); }
                } catch(e) {}
                finish({ status: 0, body: '백그라운드에서 응답을 받는 중에 연결이 끊겼습니다.' });
            };
            const sync = () => {
                if(syncing || finished) return; syncing = true; lastProgress = Date.now();
                send({ type: 'llm-get', id });
                setTimeout(() => { if(syncing && !finished) { syncing = false; fromCache(); } }, 5000);
            };
            const onMsg = (ev) => {
                const m = ev.data; if(!m || m.id !== id || finished) return;
                if(m.type === 'llm-ack') acked = true;
                else if(m.type === 'llm-chunk') apply(m.offset, m.text);
                else if(m.type === 'llm-done') { if(m.length > rawLen) sync(); else finish(m.error); }
                else if(m.type === 'llm-state') {
                    syncing = false;
                    if(m.unknown) return fromCache();
                    apply(0, m.raw); if(m.done) finish(m.error);
                }
            };
            const onWake = () => { if(document.visibilityState === 'visible') sync(); };
            navigator.serviceWorker.addEventListener('message', onMsg);
            document.addEventListener('visibilitychange', onWake); document.addEventListener('resume', onWake); window.addEventListener('pageshow', onWake);
            // 화면을 보고 있는데 한동안 소식이 없으면 일꾼에게 상태를 물어본다
            const watchdog = setInterval(() => { if(document.visibilityState === 'visible' && Date.now() - lastProgress > 25000) sync(); }, 10000);
            // 일꾼이 대답하지 않으면 요청을 거두고, 페이지가 직접 받는 방식으로 돌아간다
            const ackTimer = setTimeout(() => { if(acked || finished) return; finished = true; cleanup(); send({ type: 'llm-clear', id }); const e = new Error('sw unavailable'); e.swUnavailable = true; reject(e); }, 3000);
            send({ type: 'llm-start', id, url: req.url, headers: req.headers, body: JSON.stringify(req.body) });
        });
    },

    // 반환값: { input, cached } (입력 토큰 수와 그중 캐시에서 읽은 양). 서비스가 알려주지 않으면 null.
    streamLLM: async function(contents, sysText, onChunk, options={}) {
        const req = this.buildRequest(contents, sysText, options, true);
        let usage = null; let buffer = "";
        const onText = (text) => {
            buffer += text;
            const lines = buffer.split('\n'); buffer = lines.pop();
            for(const line of lines) {
                if(!line.startsWith('data:')) continue;
                const dataStr = line.slice(5).trim(); if(!dataStr || dataStr === '[DONE]') continue;
                let json; try { json = JSON.parse(dataStr); } catch(e) { continue; }
                const u = req.usage(json); if(u) usage = u;
                const chunk = req.chunk(json); if(chunk) onChunk(chunk);
            }
        };
        const useSW = ('serviceWorker' in navigator) && !!navigator.serviceWorker.controller;
        const run = async () => {
            if(useSW) { try { return await this.swStream(req, onText); } catch(e) { if(!e.swUnavailable) throw e; } }
            return await this.directStream(req, onText);
        };
        try { await run(); }
        catch(e) {
            // 일부 모델은 temperature를 거부하므로, 그 경우 한 번만 빼고 다시 보낸다
            if(e.status === 400 && 'temperature' in req.body && /temperature/i.test(e.body || '')) { delete req.body.temperature; await run(); }
            else throw e;
        }
        return usage;
    },

    callLLM: async function(contents, sysText, options={}) {
        const req = this.buildRequest(contents, sysText, options, false);
        const res = await this.send(req);
        return req.parse(await res.json());
    },

    parseAIJsonRaw: function(text) {
        if (!text) return null;
        let clean = text.replace(/```json/ig, '').replace(/```/ig, '').trim();
        try { return JSON.parse(clean); } catch(e) {}
        try {
            let firstBrace = clean.indexOf('{'); let firstBracket = clean.indexOf('['); let startIdx = -1, endIdx = -1;
            if (firstBrace !== -1 && firstBracket !== -1) { if (firstBrace < firstBracket) { startIdx = firstBrace; endIdx = clean.lastIndexOf('}'); } else { startIdx = firstBracket; endIdx = clean.lastIndexOf(']'); } } 
            else if (firstBrace !== -1) { startIdx = firstBrace; endIdx = clean.lastIndexOf('}'); } 
            else if (firstBracket !== -1) { startIdx = firstBracket; endIdx = clean.lastIndexOf(']'); }
            if (startIdx !== -1 && endIdx !== -1) { let sub = clean.substring(startIdx, endIdx + 1); sub = sub.replace(/,\s*([\]}])/g, '$1'); sub = sub.replace(/[\u0000-\u0019]+/g, ""); return JSON.parse(sub); }
            return null;
        } catch (err) { return null; }
    },

    getBatchEmbeddings: async function(texts) {
        if (this.getProvider() !== 'gemini') throw new Error("임베딩은 Gemini에서만 사용");
        const url = `https://generativelanguage.googleapis.com/v1beta/models/text-embedding-004:batchEmbedContents?key=${Store.state.apiKey}`;
        const body = { requests: texts.map(t => ({ model: "models/text-embedding-004", content: { parts: [{ text: t }] } })) };
        const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
        if (!res.ok) throw new Error("임베딩 API 호출 실패");
        const data = await res.json();
        return data.embeddings.map(e => e.values);
    },

    cosineSimilarity: function(vecA, vecB) {
        let dotProduct = 0; let normA = 0; let normB = 0;
        for (let i = 0; i < vecA.length; i++) { dotProduct += vecA[i] * vecB[i]; normA += vecA[i] * vecA[i]; normB += vecB[i] * vecB[i]; }
        if (normA === 0 || normB === 0) return 0;
        return dotProduct / (Math.sqrt(normA) * Math.sqrt(normB));
    },

    generateWorldSketch: async function(keywords) {
        const p = `제공된 핵심 키워드: [${keywords.join(', ')}]\n이 키워드들을 바탕으로 매우 흥미롭고 개연성 있는 세계관의 뼈대를 설계해라. 오직 JSON 객체만 반환할 것.\n포맷:\n{\n  "name": "세계관의 이름",\n  "prompt": "세계관의 전반적인 배경 요약 (300자 내외)",\n  "factions": [{"name": "세력명", "desc": "설명"}],\n  "lores": [{"name": "지식/설정명", "desc": "설명"}],\n  "locations": [{"name": "장소명", "desc": "설명"}]\n}\n※ 세력, 지식, 장소는 각각 정확히 3개씩 작성할 것.`;
        const text = await this.callLLM([{role:'user', parts:[{text: p}]}], "당신은 세계관 창조 마스터.", {temp: 0.8, jsonMode: true});
        return this.parseAIJsonRaw(text);
    },

    generateMoreKeywords: async function(existingKeywords) {
        if (!existingKeywords || existingKeywords.length === 0) {
            const p = `세계관을 만들기 위한 멋진 핵심 키워드 3개를 제안해. 다른 설명 없이 오직 콤마(,)로 구분된 단어 3개만 반환해.`;
            return await this.callLLM([{role:'user', parts:[{text: p}]}], null, {temp: 0.9});
        }
        const p = `현재 세계관 키워드: [${existingKeywords.join(', ')}]\n이 세계관을 더 매력적이고 입체적으로 확장하기 위해, 기존 단어의 단순 유의어가 아닌 '새로운 관점이나 갈등 요소'를 제공할 수 있는 핵심 키워드 10개를 제안해. 다른 설명 없이 오직 콤마(,)로 구분된 단어 10개만 반환해.`;
        const text = await this.callLLM([{role:'user', parts:[{text: p}]}], null, {temp: 1.0});
        
        let candidates = text.split(',').map(k => k.replace(/[\s#]/g, '').trim()).filter(k => k && !existingKeywords.includes(k));
        if (candidates.length === 0) return "";

        try {
            const allWords = [...existingKeywords, ...candidates];
            const embeddings = await this.getBatchEmbeddings(allWords);
            const existingVecs = embeddings.slice(0, existingKeywords.length);
            const candidateVecs = embeddings.slice(existingKeywords.length);

            let validCandidates = [];
            for (let i = 0; i < candidates.length; i++) {
                let maxSim = 0;
                for (let j = 0; j < existingVecs.length; j++) {
                    const sim = this.cosineSimilarity(candidateVecs[i], existingVecs[j]);
                    if (sim > maxSim) maxSim = sim;
                }
                if (maxSim < 0.85 && maxSim > 0.35) validCandidates.push({ word: candidates[i], sim: maxSim });
            }
            if (validCandidates.length < 3) return candidates.slice(0, 3).join(', ');
            validCandidates.sort((a, b) => Math.abs(a.sim - 0.55) - Math.abs(b.sim - 0.55));
            return validCandidates.slice(0, 3).map(c => c.word).join(', ');
        } catch (e) {
            return candidates.slice(0, 3).join(', ');
        }
    },

    generateDetail: async function(typeStr, keywords, title, desc, mode) {
        let p = `세계관 전체 키워드: [${keywords.join(', ')}]\n타겟 항목: ${typeStr}\n`;
        if (mode === 'full') { p += `\n지시: 이 항목의 '이름(title)'과 '상세 설정(desc)'을 모두 창작해서 JSON 객체로 반환해라. 내용은 300자 이상 아주 구체적으로 적을 것.\n포맷: {"title": "이름", "desc": "상세 내용"}`; const text = await this.callLLM([{role:'user', parts:[{text: p}]}], null, {temp: 0.8, jsonMode: true}); return this.parseAIJsonRaw(text); } 
        else if (mode === 'desc_only' || mode === 'overwrite') { p += `\n현재 이름: ${title}\n\n지시: 위 이름과 키워드를 바탕으로 이 항목의 상세 설정을 작성해라. 다른 수식어 없이 순수 텍스트로 내용만 반환할 것. (300자 이상 구체적으로)`; return await this.callLLM([{role:'user', parts:[{text: p}]}], null, {temp: 0.8}); } 
        else if (mode === 'append') { p += `\n현재 이름: ${title}\n현재까지의 내용:\n${desc}\n\n지시: 위 내용의 문맥을 파악하고, 그 뒤에 자연스럽게 이어지는 설정을 추가로 작성해라. 반드시 '기존 내용 + 새로 추가된 내용'이 하나로 합쳐진 전체 완성본을 반환할 것. 다른 수식어 없이 순수 텍스트만 반환.`; return await this.callLLM([{role:'user', parts:[{text: p}]}], null, {temp: 0.8}); }
    },

    generateCharacter: async function(worldData) {
        const p = `다음 세계관 설정을 바탕으로, 이 세계에 자연스럽게 녹아드는 매력적이고 입체적인 새로운 인물 1명을 창작해라. 오직 JSON 객체만 반환할 것.\n\n[세계관 정보]\n- 세계관 이름: ${worldData.name}\n- 핵심 키워드: [${worldData.keywords.join(', ')}]\n- 세계관 배경 요약: ${worldData.prompt}\n- 존재하는 세력들: ${worldData.factions.map(f => f.name).join(', ') || '없음'}\n\n[출력 포맷 및 지시사항 (반드시 JSON)]\n{\n  "keyword": "인물 이름 (반드시 세계관의 국적, 배경, 장르에 완벽하게 어울리는 세련된 이름. '김철수', '이영희' 등 촌스럽거나 작위적인 기본 이름 절대 금지)",\n  "desc": "인물의 외형, 성격, 과거사, 그리고 현재의 목적 (300자 이상 아주 구체적으로)",\n  "secret": "이 인물이 남들에게 숨기고 있는 치명적인 비밀이나 약점 (100자 내외)"\n}`;
        const text = await this.callLLM([{role:'user', parts:[{text: p}]}], "당신은 세계관에 완벽히 어울리는 입체적인 캐릭터를 창조하는 마스터.", {temp: 0.9, jsonMode: true});
        return this.parseAIJsonRaw(text);
    },

    // 캐시가 최대한 맞도록 세 덩어리로 나눠 돌려준다.
    //  system[0]: 거의 안 바뀌는 것 (서술 지침, 분량, 안전 설정, 세계관 배경, 내 캐릭터)
    //  system[1]: 가끔 바뀌는 것 (주연, 세력, 대기 인물, 세계 상태, 장소, 상황 요약)
    //  tail:      턴마다 바뀔 수 있는 것 (최근 언급된 인물·지식, 수신함, 떡밥 회수) → 마지막 사용자 메시지 뒤에 붙는다
    buildPrompt: function(r, scan) {
        const w = r.worldInstance; 
        const loc = w.locations[r.currentLocIdx]; 
        let reg = null; if(loc && loc.regionId) reg = w.regions.find(rg => rg.id === loc.regionId);
        
        const activeNpcs = r.activeCharIds.map(id => w.characters.find(c=>c.id===id)).filter(c=>c&&c.id!=='sys'); 
        // 내 캐릭터를 지정하지 않은 시나리오는 관전 모드다: 참여 지침 대신 관전 지침을 쓰고, 사용자 캐릭터 정보는 보내지 않는다
        const spectator = Store.isSpectator(r);
        const myChar = w.characters.find(c=>c.id===r.myCharId) || {keyword:'관전자', desc:'', factionIds:[]};
        const facName = (fid) => w.factions.find(f=>f.id===fid)?.name;

        let myBlock = `<MyCharacter name="${myChar.keyword}">\n`;
        const myFacs = (myChar.factionIds || []).map(facName).filter(n=>n);
        if(myFacs.length) myBlock += `  <Faction>${myFacs.join(', ')}</Faction>\n`;
        if(myChar.desc?.trim()) myBlock += `  <Description>${myChar.desc.trim()}</Description>\n`;
        if(myChar.secret?.trim()) myBlock += `  <Secret>${myChar.secret.trim()}</Secret>\n`;
        myBlock += `</MyCharacter>`;

        const npcBlock = (c) => {
            const fNames = (c.factionIds || []).map(facName).filter(n=>n);
            let b = `<NPC name="${c.keyword}">\n`;
            if(fNames.length > 0) b += `  <Faction>${fNames.join(', ')}</Faction>\n`;
            if(c.desc?.trim()) b += `  <Description>${c.desc.trim()}</Description>\n`;
            if(c.secret?.trim()) b += `  <Secret>${c.secret.trim()}</Secret>\n`;
            return b + `</NPC>`;
        };
        const facBlock = (fid) => {
            const fac = w.factions.find(f => f.id === fid); if(!fac) return "";
            let fb = `<FactionData name="${fac.name}">\n`;
            if(fac.desc?.trim()) fb += `  <Description>${fac.desc.trim()}</Description>\n`;
            if(fac.secret?.trim()) fb += `  <Secret>${fac.secret.trim()}</Secret>\n`;
            return fb + `</FactionData>`;
        };

        // 주연이 아닌 인물: 최근 언급된 인물(transient)은 이번 턴 참고 자료로 전체 설명을, 나머지는 짧은 소개만 보낸다
        const others = w.characters.filter(c => c.id !== r.myCharId && c.id !== 'sys' && !c.isHidden && !r.activeCharIds.includes(c.id));
        const transientNpcs = others.filter(c => r.transientCharIds && r.transientCharIds[c.id] !== undefined);
        const potential = others.filter(c => !c.triggerLocId || (loc && c.triggerLocId === loc.id)).map(c => {
            const shortDesc = c.desc ? c.desc.substring(0, 50).replace(/\n/g, ' ') + (c.desc.length > 50 ? '...' : '') : '대기 중인 조연.';
            return `<PotentialNPC name="${c.keyword}">${shortDesc}</PotentialNPC>`;
        }).join('\n');

        const baseFactionIds = new Set();
        [myChar, ...activeNpcs].forEach(c => (c.factionIds || []).forEach(fid => baseFactionIds.add(fid)));
        const tailFactionIds = new Set();
        transientNpcs.forEach(c => (c.factionIds || []).forEach(fid => { if(!baseFactionIds.has(fid)) tailFactionIds.add(fid); }));

        // ---------- system[0]
        const ruleLines = [];
        this.SAFETY_ITEMS.forEach(it => { const v = Store.state.safety[it.key] || {}; if(v.user && !spectator) ruleLines.push(it.user); if(v.npc) ruleLines.push(it.npc); });
        // 분량은 설정 탭의 글자 수로 붙인다 (문단 수는 1000자당 3문단 정도로 맞춤)
        const len = Store.state.replyLength || 1500;
        const paras = Math.max(2, Math.round(len / 1000 * 3));
        const worldRules = w.rules && w.rules.trim() ? `\n\n[세계관 전용 지침]\n${w.rules.trim()}` : '';
        const stable = `${(this.getRules(spectator ? 'spectator' : 'play') + '\n\n' + this.getRules('common')).split('{{user}}').join(myChar.keyword)}

[분량]
- 한 응답은 ${len}자 내외, ${paras}문단 안팎으로 쓴다. 전투나 큰 사건은 더 길게 쓸 수 있다.
- 진행이 길어지거나 장면이 단순해도 분량을 줄이지 않는다.

[통제 규칙 (안전 검열)]
${ruleLines.length > 0 ? "- " + ruleLines.join('\n- ') : "- 검열 없음."}

[이번 턴 참고 블록]
- 마지막 사용자 메시지 뒤에 <이번 턴 참고> 블록이 붙을 수 있다. 앱이 붙인 참고 자료이며 사용자의 입력이 아니다. 그 안의 인물, 세력, 지식, 수신함 정보는 아래 데이터와 같은 무게로 따른다.

[세계관 배경]
${w.prompt || ''}${worldRules}${spectator ? '' : `

[사용자 캐릭터 데이터]
${myBlock}`}`;

        // ---------- system[1]
        let semi = `[등장 요소 데이터]\n${activeNpcs.map(npcBlock).join('\n')}\n${Array.from(baseFactionIds).map(facBlock).filter(x=>x).join('\n')}\n
[주변 대기 인물군] (사용자가 부르거나 그 장소에 있을 개연성이 분명할 때만 등장)\n${potential}\n`;
        if(r.globalStatus && r.globalStatus.trim()) semi += `\n[🚨 절대 서사 규칙]\n${r.globalStatus.trim()}\n`;
        if(loc) semi += `\n[현재 장소: ${reg?reg.name+' - ':''}${loc.name}]${loc.desc?.trim() ? ' (특징: '+loc.desc.trim()+')' : ''}\n`;
        const mem = (r.memory || "").trim();
        if(mem) semi += `\n<Timeline>\n${mem}\n</Timeline>\n`;

        // ---------- tail
        let tail = '';
        if(transientNpcs.length) tail += `[최근 언급된 인물]\n${transientNpcs.map(npcBlock).join('\n')}\n${Array.from(tailFactionIds).map(facBlock).filter(x=>x).join('\n')}\n`;
        if(!spectator) tail += Net.chatContext(r);

        let info = []; 
        w.factions.forEach(f => { if(f.name && scan.includes(f.name) && !baseFactionIds.has(f.id) && !tailFactionIds.has(f.id)) info.push(`- 세력 ${f.name}: ${f.desc}`); }); 
        let baitRule = "";
        if (r.baitRecoveryNextTurn) {
            w.lores.forEach(l => { info.push(`- [과거사/지식] ${l.keyword}: ${l.desc}`); });
            baitRule = `\n[🎣 떡밥 회수 발동!] 지금까지의 흐름을 보고 위 [과거사/지식] 중 가장 적절한 떡밥 하나를 골라 자연스럽게 현재 사건과 엮어 회수하라. 억지스럽게 여러 개를 동시에 끌어오지 마라.\n`;
        } else {
            w.lores.forEach(l => { 
                if(l.triggerLocId && loc && l.triggerLocId !== loc.id) return; 
                if(l.keyword && scan.includes(l.keyword)) {
                    let shortLore = l.desc ? l.desc.substring(0, 60).replace(/\n/g, ' ') + '...' : '';
                    info.push(`- 지식 ${l.keyword}: ${shortLore}`); 
                }
            }); 
        }
        if(info.length) tail += `\n[주변 대기 요소]\n${info.join("\n")}\n`;
        tail += baitRule;
        if(tail.trim()) tail = `<이번 턴 참고>\n${tail.trim()}\n</이번 턴 참고>`;

        return { system: [stable, semi], tail };
    },

};
