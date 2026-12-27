window.UI = {
    activeModal: null,
    lastFocusedWorldInput: null, 

    STREAM_DOTS: '<span class="typing-indicator inline"><span></span><span></span><span></span></span>',
    DRAG: '<span class="drag-handle" title="끌어서 순서 변경" onclick="event.preventDefault(); event.stopPropagation();">' + IC('grip-vertical') + '</span>',

    // 손잡이를 끌어 같은 묶음(같은 부모, 같은 data-sort-type) 안에서 순서를 바꾼다
    initSortable: function() {
        document.addEventListener('pointerdown', (e) => {
            const handle = e.target.closest('.drag-handle'); if(!handle) return;
            const item = handle.closest('[data-sort-type]'); if(!item) return;
            e.preventDefault();
            const type = item.dataset.sortType; const box = item.parentElement; const scroller = item.closest('.panel');
            const siblings = () => [...box.children].filter(el => el.dataset && el.dataset.sortType === type);
            const startOrder = siblings().map(el => el.dataset.sortId).join(',');
            let lastY = e.clientY;
            item.classList.add('sorting');
            const move = (ev) => {
                lastY = ev.clientY;
                const others = siblings().filter(el => el !== item);
                const target = others.find(el => { const rc = el.getBoundingClientRect(); return lastY < rc.top + rc.height / 2; });
                if(target) { if(item.nextElementSibling !== target) box.insertBefore(item, target); }
                else if(others.length) { const last = others[others.length - 1]; if(last.nextElementSibling !== item) last.after(item); }
            };
            let raf = null;
            const tick = () => {
                if(scroller) { const rc = scroller.getBoundingClientRect(); if(lastY < rc.top + 90) scroller.scrollTop -= 10; else if(lastY > rc.bottom - 60) scroller.scrollTop += 10; }
                raf = requestAnimationFrame(tick);
            };
            raf = requestAnimationFrame(tick);
            const up = () => {
                document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', up); document.removeEventListener('pointercancel', up);
                cancelAnimationFrame(raf); item.classList.remove('sorting');
                const ids = siblings().map(el => el.dataset.sortId);
                if(ids.join(',') !== startOrder) Store.reorder(type, ids);
            };
            document.addEventListener('pointermove', move); document.addEventListener('pointerup', up); document.addEventListener('pointercancel', up);
        });
    },

    fillNetExample: function(which, label) {
        const keys = ['community', 'darkweb', 'inbox'];
        if(keys.some(k => document.getElementById(`w-net-${k}`).value.trim()) && !confirm(`이미 적힌 내용을 ${label} 예시로 덮어쓰시겠습니까?`)) return;
        keys.forEach(k => { const el = document.getElementById(`w-net-${k}`); el.value = Net[which][k]; this.autoResize(el); });
        this.showToast("예시를 넣었습니다. [변경사항 저장]을 눌러야 저장됩니다.");
    },

    // 다른 템플릿의 스테이터스 틀이나 정보망 지침을 지금 편집 중인 세계관으로 가져온다.
    // 스테이터스 틀은 골라서 덧붙이고(같은 제목이면 덮어쓰되 같은 이름 항목의 수치는 유지), 정보망 지침은 통째로 바꾼다.
    tplImportKey: null,
    openTemplateImport: function(key) {
        const w = Store.getTargetWorld(); if(!w) return;
        this.tplImportKey = key;
        const inRoom = !!Store.state.activeRoomId;
        // 템플릿 편집 중이면 자기 자신은 목록에서 뺀다. 채팅방이면 원본 템플릿을 맨 위에 둔다.
        const list = Store.state.worlds.filter(x => inRoom || x.id !== w.id);
        if(!list.length) return alert("가져올 다른 템플릿이 없습니다.");
        const src = inRoom ? list.find(x => x.id === w.id) : null;
        const ordered = src ? [src, ...list.filter(x => x !== src)] : list;
        document.getElementById('tpl-import-title').innerHTML = IC(key === 'netRules' ? 'radio-tower' : 'table') + (key === 'netRules' ? ' 정보망 지침 가져오기' : ' 스테이터스 틀 가져오기');
        document.getElementById('tpl-import-sel').innerHTML = ordered.map(x => `<option value="${x.id}">${this.esc(x.name)}${x === src ? ' (이 채팅방의 원본)' : ''}</option>`).join('');
        this.renderTemplateImport();
        this.openModal('tpl-import-modal');
    },
    renderTemplateImport: function() {
        const src = Store.state.worlds.find(x => x.id === document.getElementById('tpl-import-sel').value);
        const body = document.getElementById('tpl-import-body'); if(!src) { body.innerHTML = ''; return; }
        if(this.tplImportKey === 'netRules') {
            const nr = src.netRules || {};
            const filled = ['community', 'darkweb', 'inbox'].filter(k => nr[k] && nr[k].trim());
            body.innerHTML = filled.length
                ? `<p class="hint">이 템플릿의 정보망 지침(${filled.map(k => ({ community: '커뮤니티', darkweb: '다크웹', inbox: '수신함' })[k]).join(', ')})으로 지금 내용을 통째로 바꿉니다.</p>`
                : '<p class="hint">이 템플릿에는 정보망 지침이 비어 있습니다.</p>';
            return;
        }
        const defs = src.statusDefs || [];
        body.innerHTML = defs.length
            ? `<p class="hint">가져올 틀을 고르세요. 같은 제목의 틀이 이미 있으면 그 틀을 덮어쓰고, 같은 이름의 항목은 채워진 수치를 유지합니다.</p>` +
              defs.map(d => `<label class="tpl-import-row"><input type="checkbox" value="${d.id}" checked> <span><b>${this.esc(d.title) || '새 스테이터스'}</b><br><span class="hint">${d.items.map(it => `${this.esc(it.name)}(${it.max})`).join(', ') || '항목 없음'}</span></span></label>`).join('')
            : '<p class="hint">이 템플릿에는 스테이터스 틀이 없습니다.</p>';
    },
    doTemplateImport: function() {
        const w = Store.getTargetWorld(); const src = Store.state.worlds.find(x => x.id === document.getElementById('tpl-import-sel').value);
        if(!w || !src) return;
        Store.syncOpenPanels();
        if(this.tplImportKey === 'netRules') {
            if(!confirm(`지금 정보망 지침을 [${src.name}]의 내용으로 바꾸시겠습니까?\n(지금 적힌 내용은 사라집니다)`)) return;
            w.netRules = JSON.parse(JSON.stringify(src.netRules || {}));
        } else {
            const picked = [...document.querySelectorAll('#tpl-import-body input[type=checkbox]:checked')].map(el => el.value);
            if(!picked.length) return alert("가져올 틀을 하나 이상 고르세요.");
            const defs = Status.defs(w);
            (src.statusDefs || []).filter(d => picked.includes(d.id)).forEach(d => {
                const copy = JSON.parse(JSON.stringify(d));
                const same = defs.find(x => (x.title || '').trim() && x.title.trim() === (copy.title || '').trim());
                if(same) {
                    // 같은 제목: 틀 id를 유지하고, 같은 이름 항목은 기존 항목 id를 써서 채워진 수치가 이어지게 한다
                    copy.id = same.id;
                    copy.items.forEach(it => { const old = same.items.find(o => o.name === it.name); it.id = old ? old.id : Status.uid('si'); });
                    defs[defs.indexOf(same)] = copy;
                } else {
                    copy.id = Status.uid('st'); copy.items.forEach(it => { it.id = Status.uid('si'); });
                    defs.push(copy);
                }
            });
        }
        Store.forceSave(); this.closeOverlay(); this.refreshOpenPanel();
        this.showToast(`[${src.name}]에서 가져왔습니다.`);
    },

    renderRules: function() {
        ['common', 'play', 'spectator'].forEach(k => { const el = document.getElementById(`set-rules-${k}`); if(el) el.value = API.getRules(k); });
        const b = Store.state.rulesBackup; const box = document.getElementById('rules-backup-box'); if(!box) return;
        box.style.display = b ? 'block' : 'none';
        if(b) document.getElementById('rules-backup').value = [b.global && `===== 이전 전체 서술 지침 =====\n${b.global}`, b.spectator && `===== 이전 관전 지침 =====\n${b.spectator}`].filter(x => x).join('\n\n');
    },

    applyTheme: function() {
        const theme = Store.state.theme === 'light' ? 'light' : 'dark';
        document.documentElement.dataset.theme = theme;
        try { localStorage.setItem('10009sim-theme', theme); } catch(e) {}
        const meta = document.querySelector('meta[name="theme-color"]'); if(meta) meta.content = theme === 'light' ? '#f5f0e6' : '#0b0b0f';
        const sel = document.getElementById('set-theme'); if(sel) sel.value = theme;
    },

    // 세력/지역 아이콘을 고르는 접이식 격자. type은 'f'(세력) 또는 'reg'(지역)
    iconPicker: function(type, item) {
        const cur = item.icon || ICON_CHOICES[type][0];
        return `<details class="icon-pick" id="det-ic-${type}-${item.id}">
            <summary>아이콘 바꾸기</summary>
            <div class="icon-grid">${ICON_CHOICES[type].map(n => `<button type="button" class="icon-opt ${n === cur ? 'on' : ''}" onclick="Store.setIcon('${type}', '${item.id}', '${n}')">${IC(n)}</button>`).join('')}</div>
        </details>`;
    },

    setBackground: function(url) { const bg = document.getElementById('app-bg'); if(bg) bg.style.backgroundImage = url ? `url('${url}')` : 'none'; },

    esc: function(s) { return s === undefined || s === null ? '' : s.toString().replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); },
    
    autoResize: function(el) { 
        if (!el) return; 
        el.style.height = '1px'; 
        // 입력칸은 화면 높이의 35%까지 늘어나고, 그보다 길어지면 칸 안에서 손가락으로 밀어 볼 수 있다
        const maxH = el.classList.contains('edit-area') ? Math.max(300, Math.round(window.innerHeight * 0.65)) : el.id === 'msg-input' ? Math.max(120, Math.round(window.innerHeight * 0.35)) : 300; 
        if (el.scrollHeight >= maxH) { el.style.height = maxH + 'px'; el.style.overflowY = 'auto'; } 
        else { el.style.height = el.scrollHeight + 'px'; el.style.overflowY = 'hidden'; }
    },

    scrollToBottom: function(instant = false) { const c = document.getElementById('chat-container'); if(instant) c.scrollTop = c.scrollHeight; else c.scrollTo({ top: c.scrollHeight, behavior: 'smooth' }); },
    
    showToast: function(msg) { 
        const t = document.getElementById('toast-noti'); 
        t.innerText = msg; 
        t.classList.add('show'); 
        setTimeout(() => t.classList.remove('show'), 3000); 
    },
    
    showAILoader: function(msg) { 
        const ld = document.getElementById('global-ai-loader'); 
        const txt = document.getElementById('loader-msg'); 
        if(ld) { 
            if(txt) txt.innerHTML = `${msg}<span class="anim-dots"></span>`; 
            ld.classList.add('show'); 
        } 
    },
    hideAILoader: function() { const ld = document.getElementById('global-ai-loader'); if(ld) ld.classList.remove('show'); },

    switchTab: function(id, e) { 
        document.querySelectorAll('.lobby-tab').forEach(t => t.classList.remove('active')); 
        document.querySelectorAll('.lobby-content').forEach(c => c.classList.remove('active')); 
        e.target.classList.add('active'); 
        document.getElementById(id).classList.add('active'); 
        if(id === 'tab-scenarios') this.renderScenarioList(); 
        if(id === 'tab-worlds') this.renderWorldTemplateList(); 
    },
    
    forceClosePanel: function() {
        if (App.isPanelOpen) {
            history.back(); 
            setTimeout(() => {
                if (App.isPanelOpen) {
                    App.isPanelOpen = false;
                    document.querySelectorAll('.panel').forEach(p => p.classList.remove('open'));
                    document.getElementById('overlay').classList.remove('active');
                }
            }, 100);
        }
    },

    openModal: function(id) { 
        this.activeModal = id;
        document.getElementById(id).style.display = 'block'; 
        document.getElementById('overlay').classList.add('active'); 
        history.pushState({ modal: id }, ""); 
    },
    closeModal: function(id) { 
        this.activeModal = null;
        document.getElementById(id).style.display = 'none'; 
        if(!document.querySelector('.panel.open')) { document.getElementById('overlay').classList.remove('active'); }
    },
    closeAllModals: function() { 
        this.activeModal = null;
        document.querySelectorAll('.modal-base').forEach(m => m.style.display = 'none'); 
        if(!document.querySelector('.panel.open')) { document.getElementById('overlay').classList.remove('active'); }
    },
    
    closeOverlay: function() {
        if(this.activeModal) { history.back(); } 
        else if (App.isPanelOpen) { this.forceClosePanel(); }
    },

    syncPanelsBeforeClose: function() { 
        const worldOpen = document.getElementById('world-panel').classList.contains('open');
        const charOpen = document.getElementById('char-panel').classList.contains('open');
        if(worldOpen) Store.syncWorldDOM(); 
        if(charOpen) { Store.syncCharDOM(); ['char-my-area', 'char-active-area', 'char-other-area'].forEach(id => { document.getElementById(id).innerHTML = ''; }); }
        if(worldOpen || charOpen) { Store.forceSave(); if(!Store.state.activeRoomId) this.renderWorldTemplateList(); }
    },

    refreshOpenPanel: function() {
        if(document.getElementById('world-panel').classList.contains('open')) this.renderWorld();
        if(document.getElementById('char-panel').classList.contains('open')) this.renderCharacters();
    },
    openDetails: function(ids) { ids.forEach(id => { const el = document.getElementById(id); if(el) el.open = true; }); },

    renderApiSettings: function() {
        const provider = API.getProvider(); const info = API.PROVIDERS[provider];
        const provSel = document.getElementById('set-provider');
        if(provSel) provSel.innerHTML = Object.entries(API.PROVIDERS).map(([k, p]) => `<option value="${k}" ${k===provider?'selected':''}>${this.esc(p.label)}</option>`).join('');
        const keyEl = document.getElementById('set-api-key'); if(keyEl) { keyEl.value = Store.state.apiKey || ''; keyEl.placeholder = info.keyHint; }
        const urlEl = document.getElementById('set-base-url'); if(urlEl) { urlEl.value = Store.state.baseUrl || ''; urlEl.style.display = info.baseUrl ? 'block' : 'none'; }
        const modEl = document.getElementById('set-model-name'); if(modEl) modEl.value = Store.state.modelName || '';
        const modSel = document.getElementById('model-preset-sel');
        if(modSel) {
            modSel.style.display = info.models.length ? 'block' : 'none';
            modSel.innerHTML = `<option value="">추천 모델 선택</option>` + info.models.map(([id, desc]) => `<option value="${id}">${id} (${desc})</option>`).join('');
            modSel.value = info.models.some(([id]) => id === Store.state.modelName) ? Store.state.modelName : '';
        }
        const limEl = document.getElementById('set-history-limit'); if(limEl) limEl.value = Store.state.historyLimit || 25;
        const ttlEl = document.getElementById('set-claude-cache'); if(ttlEl) ttlEl.value = Store.state.claudeCacheTtl || '1h';
        const ttlBox = document.getElementById('claude-cache-box'); if(ttlBox) ttlBox.style.display = provider === 'anthropic' ? 'block' : 'none';
        const lenEl = document.getElementById('set-reply-length'); if(lenEl) lenEl.value = Store.state.replyLength || 1500;
        const hintEl = document.getElementById('provider-hint'); if(hintEl) hintEl.innerText = `* ${info.hint}\n* API 키는 이 기기 브라우저에만 저장되며, 전체 백업 파일에는 포함됩니다.`;
    },
    
    togglePanel: function(id) {
        if(App.isGenerating) return; this.syncPanelsBeforeClose();
        const p = document.getElementById(id);
        
        if(p.classList.contains('open')) { 
            if(App.isPanelOpen) history.back(); 
        } else {
            if(!App.isPanelOpen) history.pushState({ panel: true }, "");
            App.isPanelOpen = true;
            
            document.querySelectorAll('.panel').forEach(el => el.classList.remove('open')); 
            
            p.querySelectorAll('details[open]').forEach(d => {
                if(d.id !== 'det-basic-settings') d.removeAttribute('open');
            });
            
            p.classList.add('open'); 
            document.getElementById('overlay').classList.add('active');
            
            if(id==='world-panel') { 
                if(Store.state.activeRoomId) { document.getElementById('world-panel-title').innerHTML = IC('map') + " 인게임 세계 설정"; document.getElementById('btn-free-roam').style.display = 'block'; } 
                else { document.getElementById('world-panel-title').innerHTML = IC('globe') + " 템플릿 원본 편집"; document.getElementById('btn-free-roam').style.display = 'none'; } 
                this.lastFocusedWorldInput = null;
                const mBtn = document.getElementById('magic-btn');
                if(mBtn) { mBtn.disabled = true; mBtn.style.opacity = '0.3'; mBtn.style.boxShadow = 'none'; }
                this.renderWorld(); 
            }
            if(id==='char-panel') { 
                const inRoom = !!Store.state.activeRoomId;
                document.getElementById('h3-my-char').style.display = inRoom ? 'flex' : 'none'; document.getElementById('h3-active-npc').style.display = inRoom ? 'flex' : 'none';
                document.getElementById('h3-other-char').innerHTML = IC('flag') + (inRoom ? ' 세력별 인물 (대기 중인 조연)' : ' 세력별 인물');
                this.lastFocusedWorldInput = null;
                const mBtn = document.getElementById('magic-btn-char');
                if(mBtn) { mBtn.disabled = true; mBtn.style.opacity = '0.3'; mBtn.style.boxShadow = 'none'; }
                this.renderCharacters(); 
            } 
            if(id==='sys-panel') { 
                const r = Store.getActiveRoom();
                const memInput = document.getElementById('room-memory-input'); memInput.value = r.memory || ''; 
                const statInput = document.getElementById('global-status-input'); statInput.value = r.globalStatus || ''; 
                Net.render(); Status.render(); 
                setTimeout(() => {this.autoResize(memInput); this.autoResize(statInput);}, 10); 
            } 
        }
    },

    renderSafetyUI: function() {
        const container = document.getElementById('safety-checks'); if(!container) return;
        container.innerHTML = API.SAFETY_ITEMS.map(it => {
            const v = Store.state.safety[it.key] || {};
            const box = (target, label) => `<label><input type="checkbox" ${v[target] ? 'checked' : ''} onchange="Store.setSafety('${it.key}', '${target}', this.checked)"> ${label}</label>`;
            return `<div class="safety-row"><div class="safety-label">${it.label}</div><div class="safety-opts">${box('user', '사용자 캐릭터 대상')}${box('npc', 'NPC 대상')}</div></div>`;
        }).join('');
    },

    renderScenarioList: function() {
        let filter = document.getElementById('lobby-room-filter').value || 'all'; 
        const sortedRooms = [...Store.state.rooms].sort((a,b) => (b.lastUpdated || 0) - (a.lastUpdated || 0));
        
        document.getElementById('scenario-list').innerHTML = sortedRooms.map((r, idx) => {
            if(filter !== 'all' && !r.tagIds.includes(filter)) return ''; 
            const isRecent = idx === 0 && r.lastUpdated;
            
            const tagsHtml = r.tagIds.map(tId => { 
                const tObj = Store.state.roomTags.find(x => x.id === tId); 
                return tObj ? `<span class="lobby-card-tag" style="background:${tObj.kind==='world'?'#047857':'#7c3aed'};">${tObj.kind==='world'?IC('globe')+' ':''}${this.esc(tObj.name)} <button type="button" onclick="App.removeRoomTag('${r.id}', '${tId}', event)">×</button></span>` : ''; 
            }).join('');
            
            const addTagSelect = `<select class="select-std tag-add-sel" onclick="event.stopPropagation()" onchange="App.addRoomTag('${r.id}', this, event)"><option value="">+ 태그</option>${Store.state.roomTags.filter(t => !r.tagIds.includes(t.id)).map(t => `<option value="${t.id}">${this.esc(t.name)}</option>`).join('')}<option value="__new">새 태그 만들기...</option></select>`;
            
            return `
            <div class="lobby-card ${isRecent ? 'recent' : ''}">
                ${isRecent ? '<span class="lobby-card-tag btn-solid" style="background:#dc2626;">이어하기</span>' : ''}
                <div class="lobby-card-title">${this.esc(r.name)}</div>
                <div class="lobby-card-meta">${this.esc(r.worldInstance.name)} · 턴 ${r.history.length}</div>
                <div class="lobby-card-tags">${tagsHtml}${addTagSelect}</div>
                <div class="card-btns">
                    <button class="btn-play btn-enter" onclick="App.enterRoom('${r.id}')">입장</button>
                    <button class="btn-icon" onclick="App.extractTemplate('${r.id}')" title="템플릿으로 추출">${IC('file-output')}</button>
                    <button class="btn-icon" onclick="App.editRoomInfo('${r.id}')" title="이름 수정">${IC('pencil')}</button>
                    <button class="btn-icon" onclick="App.cloneRoom('${r.id}')" title="새 회차로 복제">${IC('copy')}</button>
                    <button class="btn-icon danger" onclick="App.deleteRoom('${r.id}')" title="삭제">${IC('trash-2')}</button>
                </div>
            </div>`;
        }).join('');
        
        const filterSel = document.getElementById('lobby-room-filter'); 
        const cur = filterSel.value;
        const opt = t => `<option value="${t.id}" ${cur===t.id?'selected':''}>${this.esc(t.name)} (${Store.state.rooms.filter(r => r.tagIds.includes(t.id)).length})</option>`;
        const worldTags = Store.state.roomTags.filter(t => t.kind === 'world'); const userTags = Store.state.roomTags.filter(t => t.kind !== 'world');
        filterSel.innerHTML = `<option value="all">모든 시나리오 보기 (${Store.state.rooms.length})</option>`
            + (worldTags.length ? `<optgroup label="세계관별">${worldTags.map(opt).join('')}</optgroup>` : '')
            + (userTags.length ? `<optgroup label="태그별">${userTags.map(opt).join('')}</optgroup>` : '');
    },
    
    renderWorldTemplateList: function() { 
        document.getElementById('world-template-list').innerHTML = Store.state.worlds.map(w => `
        <div class="lobby-card world">
            <div class="lobby-card-title">${this.esc(w.name)}</div>
            <div class="lobby-card-meta">인물 ${w.characters.filter(c => c.id !== 'sys').length} · 지역 ${w.regions.length} · 장소 ${w.locations.length}</div>
            <div class="card-btns">
                <button class="btn-play btn-world" onclick="App.editWorldTemplate('${w.id}')">${IC('globe')} 세계관</button>
                <button class="btn-play" style="background:var(--surface-3); color:var(--text-strong);" onclick="App.editWorldChars('${w.id}')">${IC('users')} 세력</button>
                <button class="btn-icon danger" onclick="Store.deleteWorldTemplate('${w.id}')" title="템플릿 삭제">${IC('trash-2')}</button>
            </div>
        </div>`).join(''); 
    },
    
    renderKeywords: function() {
        const w = Store.getTargetWorld();
        const area = document.getElementById('w-keyword-list');
        if(!area || !w) return;
        if(!w.keywords) w.keywords = [];
        area.innerHTML = w.keywords.map(k => `<span class="k-chip">#${this.esc(k)} <button tabindex="-1" onclick="Store.removeKeyword('${k}')">×</button></span>`).join('');
    },

    renderWorld: function() {
        const w = Store.getTargetWorld(); if(!w) return;
        const panel = document.getElementById('world-panel');
        const st = panel ? panel.scrollTop : 0; 
        let openState = [];
        if (panel && panel.classList.contains('open')) { panel.querySelectorAll('details[open]').forEach(d => { if(d.id) openState.push(d.id); }); }

        this.renderKeywords();

        const wnEl = document.getElementById('w-n'); if(wnEl) wnEl.value = w.name || ''; 
        const wdEl = document.getElementById('w-d'); if(wdEl) wdEl.value = w.prompt || ''; 
        const wurlEl = document.getElementById('w-url'); if(wurlEl) wurlEl.value = w.bgUrl || '';
        const wrEl = document.getElementById('w-rules'); if(wrEl) { wrEl.value = w.rules || ''; setTimeout(() => this.autoResize(wrEl), 10); }
        Status.renderDefs(w);
        const nr = w.netRules || {};
        ['community', 'darkweb', 'inbox'].forEach(k => { const el = document.getElementById(`w-net-${k}`); if(el) { el.value = nr[k] || ''; setTimeout(() => this.autoResize(el), 10); } });
        
        const folderMap = { '': [] }; w.loreFolders.forEach(lf => folderMap[lf.id] = []); w.lores.forEach(l => { if(folderMap[l.folderId]) folderMap[l.folderId].push(l); else folderMap[''].push(l); });
        const locOptions = `<option value="">(장소 조건 없음)</option>` + w.locations.map(loc => `<option value="${loc.id}">${this.esc(loc.name)}에서만 활성화</option>`).join('');
        
        const renderLoreItem = (l) => `
            <div class="item-card" style="margin-bottom:8px;" data-sort-type="l" data-sort-id="${l.id}">
                <details id="det-l-${l.id}" ontoggle="if(this.open) this.querySelectorAll('textarea').forEach(el=>UI.autoResize(el))">
                    <summary style="color:var(--text-main);">${this.DRAG}${IC('file-text')} ${this.esc(l.keyword) || '새 지식'}</summary>
                    <div style="margin-top:10px;">
                        <select class="select-std" id="l-fld-${l.id}">
                            <option value="">(상위 분류 없음)</option>
                            ${w.loreFolders.map(lf=>`<option value="${lf.id}" ${l.folderId===lf.id?'selected':''}>분류: ${this.esc(lf.name)}</option>`).join('')}
                        </select>
                        <input type="text" class="input-std" id="l-n-${l.id}" value="${this.esc(l.keyword)}" placeholder="개념/키워드">
                        <select class="select-std" id="l-trig-${l.id}">${locOptions}</select>
                        <textarea class="area-std auto-resize" id="l-d-${l.id}" oninput="UI.autoResize(this);">${this.esc(l.desc)}</textarea>
                        <button class="btn-danger" onclick="Store.delWorldItem('l','${l.id}', event)">삭제</button>
                    </div>
                </details>
            </div>`;
        
        const lfList = document.getElementById('world-lore-folders-list');
        if(lfList) {
            lfList.innerHTML = w.loreFolders.map(lf => `
                <details class="folder-box" id="det-lf-${lf.id}" data-sort-type="lf" data-sort-id="${lf.id}">
                    <summary class="folder-title">
                        <h4 style="margin:0;">${this.DRAG}${IC('folder')} ${this.esc(lf.name) || '새 분류'}</h4>
                        <button class="mini-btn" title="분류 삭제" onclick="Store.delWorldItem('lf','${lf.id}', event)">${IC('trash-2')}</button>
                    </summary>
                    <div style="margin-top:10px;">
                        <input type="text" class="input-std" id="lf-n-${lf.id}" value="${this.esc(lf.name)}" placeholder="분류명">
                        <textarea class="area-std auto-resize" id="lf-d-${lf.id}" placeholder="설명" oninput="UI.autoResize(this);">${this.esc(lf.desc)}</textarea>
                        <div style="margin-top:10px; padding-top:10px; border-top:1px dashed var(--border-color);">
                            ${folderMap[lf.id].map(renderLoreItem).join('')}
                            <button class="btn-ghost" style="margin:0; padding:6px;" onclick="Store.addLore('${lf.id}')">+ 이 분류에 지식 추가</button>
                        </div>
                    </div>
                </details>`).join('');
            lfList.innerHTML += folderMap[''].length > 0 ? folderMap[''].map(renderLoreItem).join('') : '<p style="font-size:0.85rem; color:var(--text-muted);">미분류 지식이 없습니다.</p>';
        }

        const r = Store.state.activeRoomId ? Store.getActiveRoom() : null;
        const locMap = { '': [] }; w.regions.forEach(reg => locMap[reg.id] = []); w.locations.forEach(loc => { if(locMap[loc.regionId]) locMap[loc.regionId].push(loc); else locMap[''].push(loc); });
        
        const renderLocItem = (loc, realIdx) => `
            <div class="item-card" style="margin-bottom:8px;" data-sort-type="loc" data-sort-id="${loc.id}">
                <details id="det-loc-${loc.id}" ontoggle="if(this.open) this.querySelectorAll('textarea').forEach(el=>UI.autoResize(el))">
                    <summary>${this.DRAG}${IC('map-pin')} ${this.esc(loc.name) || '새 장소'}</summary>
                    <div style="margin-top:10px;">
                        <input type="text" class="input-std" id="loc-n-${loc.id}" value="${this.esc(loc.name)}" placeholder="장소명">
                        <select class="select-std" id="loc-r-${loc.id}" style="margin-bottom:5px;">
                            <option value="">(상위 지역 없음)</option>
                            ${w.regions.map(reg=>`<option value="${reg.id}" ${loc.regionId===reg.id?'selected':''}>지역: ${this.esc(reg.name)}</option>`).join('')}
                        </select>
                        <textarea class="area-std auto-resize" id="loc-d-${loc.id}" placeholder="장소 특징" oninput="UI.autoResize(this);">${this.esc(loc.desc)}</textarea>
                        ${r ? `<button class="btn-main" style="background:${r.currentLocIdx===realIdx?'#fbbf24':'var(--surface-3)'}; color:${r.currentLocIdx===realIdx?'#000':'var(--text-strong)'};" onclick="Store.setLoc(${realIdx})">${r.currentLocIdx===realIdx?'현재 위치':'여기로 이동'}</button>` : ''}
                        <button class="btn-danger" onclick="Store.delWorldItem('loc','${loc.id}', event)">삭제</button>
                    </div>
                </details>
            </div>`;
        
        const regList = document.getElementById('world-regions-list');
        if(regList) {
            regList.innerHTML = w.regions.map(reg => `
                <details class="folder-box" id="det-reg-${reg.id}" data-sort-type="reg" data-sort-id="${reg.id}">
                    <summary class="folder-title">
                        <h4 style="margin:0; color:var(--c-green);">${this.DRAG}${IC(reg.icon || 'land-plot')} ${this.esc(reg.name) || '새 지역'}</h4>
                        <button class="mini-btn" title="지역 삭제" onclick="Store.delWorldItem('reg','${reg.id}', event)">${IC('trash-2')}</button>
                    </summary>
                    <div style="margin-top:10px;">
                        <input type="text" class="input-std" id="reg-n-${reg.id}" value="${this.esc(reg.name)}" placeholder="지역명">
                        <textarea class="area-std auto-resize" id="reg-d-${reg.id}" placeholder="지역 특징" oninput="UI.autoResize(this);">${this.esc(reg.desc)}</textarea>
                        ${this.iconPicker('reg', reg)}
                        <div style="margin-top:10px; padding-top:10px; border-top:1px dashed var(--border-color);">
                            ${locMap[reg.id].map(loc=>renderLocItem(loc, w.locations.findIndex(x=>x.id===loc.id))).join('')}
                            <button class="btn-ghost" style="margin:0; padding:6px;" onclick="Store.addLocation('${reg.id}')">+ 이 지역에 장소 추가</button>
                        </div>
                    </div>
                </details>`).join('');
            regList.innerHTML += locMap[''].length > 0 ? locMap[''].map(loc=>renderLocItem(loc, w.locations.findIndex(x=>x.id===loc.id))).join('') : '<p style="font-size:0.85rem; color:var(--text-muted);">미분류 장소가 없습니다.</p>';
        }

        const hasContent = w.name || w.prompt || w.factions.length > 0 || w.lores.length > 0 || w.locations.length > 0;
        const sketchBtn = document.getElementById('btn-world-sketch');
        if(sketchBtn) {
            if(hasContent) {
                sketchBtn.innerHTML = '세계관 다시 스케치하기 (전체 덮어쓰기)';
                sketchBtn.style.background = '#b91c1c';
            } else {
                sketchBtn.innerHTML = '세계관 초안 스케치';
                sketchBtn.style.background = '#8b5cf6';
            }
        }

        openState.forEach(id => { const el = document.getElementById(id); if(el) { el.open = true; el.querySelectorAll('textarea').forEach(t => UI.autoResize(t)); } });
        if(panel) panel.scrollTop = st; 
    },

    // 인물 카드는 접힌 껍데기만 그리고, 펼칠 때 편집칸을 채운다.
    // 같은 인물이 여러 세력 묶음에 보여도 입력칸(id)은 항상 한 곳에만 존재하게 하기 위함.
    buildCharHTML: function(c, isMy, isNpc, w, key) {
        let roleTag = ''; 
        if(isMy) roleTag = '<span class="role-badge role-my">나의 캐릭터</span>'; 
        else if(isNpc) roleTag = '<span class="role-badge role-npc">주연 (항시 참여)</span>';
        const facNames = (c.factionIds || []).map(fid => w.factions.find(f => f.id === fid)?.name).filter(n => n);
        const multi = facNames.length > 1 ? `<span style="font-size:0.72rem; color:var(--text-muted); margin-left:6px;">${facNames.map(n => this.esc(n)).join(' · ')}</span>` : '';
        return `
        <details class="item-card card-char ${isMy?'my-char':''} ${isNpc?'active-npc':''} ${c.isHidden?'hidden':''}" id="det-c-${c.id}-${key}" data-cid="${c.id}" data-sort-type="c" data-sort-id="${c.id}" data-my="${isMy?1:0}" data-npc="${isNpc?1:0}" ontoggle="UI.onCharToggle(this)">
            <summary><div>${key === 'my' ? '' : this.DRAG}${this.esc(c.keyword) || '새 인물'} ${roleTag}${multi}</div></summary>
            <div class="char-body"></div>
        </details>`;
    },

    onCharToggle: function(el) {
        const cid = el.dataset.cid; const body = el.querySelector('.char-body');
        if(el.open) {
            Store.syncCharDOM();
            document.querySelectorAll(`.card-char[data-cid="${cid}"]`).forEach(other => {
                if(other === el) return;
                other.open = false; other.querySelector('.char-body').innerHTML = '';
            });
            const w = Store.getTargetWorld(); const c = w.characters.find(x => x.id === cid); if(!c) return;
            body.innerHTML = this.buildCharBody(c, el.dataset.my === '1', el.dataset.npc === '1', w);
            this.renderFacTags(cid);
            body.querySelectorAll('textarea').forEach(t => this.autoResize(t));
        } else if(body.innerHTML) {
            Store.syncCharDOM(); body.innerHTML = '';
        }
    },

    // 세력을 바꾼 뒤, 옮겨간 묶음에서 그 인물 카드를 다시 펼쳐 보여준다
    focusChar: function(cid, fid) {
        const sel = fid ? `#det-c-${cid}-${fid}` : `.card-char[data-cid="${cid}"]`;
        const el = document.querySelector(sel) || document.querySelector(`.card-char[data-cid="${cid}"]`); if(!el) return;
        const group = el.closest('.fac-group'); if(group) group.open = true;
        el.open = true; setTimeout(() => el.scrollIntoView({ block: 'start', behavior: 'smooth' }), 50);
    },

    buildCharBody: function(c, isMy, isNpc, w) {
        if(!c.stats) c.stats = []; if(!c.reputation) c.reputation = []; if(!c.factionIds) c.factionIds = [];
        const locOpts = `<option value="">(조건 없음)</option>` + w.locations.map(loc => `<option value="${loc.id}" ${c.triggerLocId===loc.id?'selected':''}>${this.esc(loc.name)} 등장</option>`).join('');
        const r = Store.state.activeRoomId ? Store.getActiveRoom() : null;

        return `
            <div style="margin-top:12px;">
                <div style="display:flex; justify-content:space-between; margin-bottom:10px;">
                    <div style="display:flex; gap:6px;">
                        ${r && !isMy ? `<button onclick="Store.setMyChar('${c.id}')" class="btn-ghost" style="margin:0; padding:4px 10px; font-size:0.75rem;">내 캐릭터 지정</button>` : ''}
                        ${r && isMy ? `<button onclick="Store.clearMyChar()" class="btn-ghost" style="margin:0; padding:4px 10px; font-size:0.75rem;">내 캐릭터 해제 (관전)</button>` : ''}
                        ${r && !isMy ? `<button onclick="Store.toggleActiveNpc('${c.id}')" class="btn-ghost" style="margin:0; padding:4px 10px; font-size:0.75rem; border-color:${isNpc?'var(--c-green)':'var(--border-strong)'}; color:${isNpc?'var(--c-green)':'var(--text-muted)'};">${isNpc?'주연 해제':'주연 추가'}</button>` : ''}
                    </div>
                    <label style="font-size:0.85rem; color:var(--text-muted); cursor:pointer;">
                        <input type="checkbox" ${c.isHidden?'checked':''} onchange="Store.toggleHidden('${c.id}')"> 숨김
                    </label>
                </div>
                
                <input type="text" class="input-std" id="c-n-${c.id}" value="${this.esc(c.keyword)}" placeholder="이름" ${c.id==='sys'?'readonly':''}>
                
                ${c.id!=='sys' ? `
                <div style="font-size:0.8rem; color:var(--text-muted); margin-bottom:4px;">소속 세력:</div>
                <div id="c-f-tags-${c.id}" class="tag-area"></div>
                <input type="hidden" id="c-f-hid-${c.id}" value="${c.factionIds.join(',')}">
                <select class="select-std" style="margin-bottom:8px;" onchange="Store.addFacTag('${c.id}', this)">
                    <option value="">+ 세력 추가...</option>
                    ${w.factions.map(fac=>`<option value="${fac.id}">${this.esc(fac.name)}</option>`).join('')}
                </select>
                <select class="select-std" id="c-trig-${c.id}">${locOpts}</select>` : ''}
                
                <textarea class="area-std auto-resize" id="c-d-${c.id}" placeholder="설명" oninput="UI.autoResize(this);">${this.esc(c.desc)}</textarea>
                <span class="secret-label">${IC('lock')} 인물 비밀</span>
                <textarea class="area-std auto-resize" id="c-s-${c.id}" oninput="UI.autoResize(this);">${this.esc(c.secret)}</textarea>
                
                ${c.id!=='sys' ? `<button class="btn-danger" style="margin-top:16px;" onclick="Store.delChar('${c.id}')">인물 완전 삭제</button>` : ''}
            </div>`;
    },
    
    renderCharacters: function() {
        const w = Store.getTargetWorld(); if(!w) return; const r = Store.state.activeRoomId ? Store.getActiveRoom() : null;
        const panel = document.getElementById('char-panel');
        const st = panel ? panel.scrollTop : 0; 

        let openState = [];
        if (panel && panel.classList.contains('open')) {
            panel.querySelectorAll('details[open]').forEach(d => { if(d.id) openState.push(d.id); });
        }
        Store.syncCharDOM();

        const others = w.characters.filter(c => c.id !== 'sys' && (!r || (c.id !== r.myCharId && !r.activeCharIds.includes(c.id))));
        if(r) {
            const my = w.characters.find(c=>c.id===r.myCharId); 
            const act = w.characters.filter(c=>r.activeCharIds.includes(c.id) && c.id!==r.myCharId && c.id!=='sys'); 
            document.getElementById('char-my-area').innerHTML = my ? this.buildCharHTML(my, true, false, w, 'my') : '<p class="hint">지정된 캐릭터가 없어 관전 모드입니다. 인물을 펼쳐 [내 캐릭터 지정]을 누르면 그 인물로 참여합니다.</p>'; 
            document.getElementById('char-active-area').innerHTML = act.length ? act.map(c=>this.buildCharHTML(c, false, true, w, 'act')).join('') : '<p class="hint">참여 중인 주연이 없습니다.</p>'; 
        } else {
            document.getElementById('char-my-area').innerHTML = ''; 
            document.getElementById('char-active-area').innerHTML = ''; 
        }

        const validF = new Set(w.factions.map(f => f.id));
        const empty = '<p class="hint" style="margin:6px 0 10px;">소속 인물이 없습니다.</p>';
        const groups = w.factions.map(f => {
            const members = others.filter(c => (c.factionIds || []).includes(f.id));
            return `
            <details class="folder-box fac-group" id="det-fg-${f.id}" data-sort-type="f" data-sort-id="${f.id}">
                <summary class="folder-title">
                    <h4 style="margin:0; color:var(--c-blue);">${this.DRAG}${IC(f.icon || 'flag')} ${this.esc(f.name) || '새 세력'} <span class="fac-count">${members.length}</span></h4>
                    <button class="mini-btn" title="세력 삭제" onclick="Store.delWorldItem('f','${f.id}', event)">${IC('trash-2')}</button>
                </summary>
                <div style="margin-top:10px;">
                    <details class="item-card card-faction" id="det-f-${f.id}" ontoggle="if(this.open) this.querySelectorAll('textarea').forEach(el=>UI.autoResize(el))">
                        <summary>${IC('notebook-pen')} 세력 정보</summary>
                        <div style="margin-top:10px;">
                            <input type="text" class="input-std" id="f-n-${f.id}" value="${this.esc(f.name)}" placeholder="세력명">
                            <textarea class="area-std auto-resize" id="f-d-${f.id}" placeholder="특징" oninput="UI.autoResize(this);">${this.esc(f.desc)}</textarea>
                            ${this.iconPicker('f', f)}
                            <span class="secret-label">${IC('lock')} 세력 비밀</span>
                            <textarea class="area-std auto-resize" id="f-s-${f.id}" oninput="UI.autoResize(this);">${this.esc(f.secret)}</textarea>
                        </div>
                    </details>
                    ${members.map(c => this.buildCharHTML(c, false, false, w, f.id)).join('') || empty}
                </div>
            </details>`;
        }).join('');
        const loners = others.filter(c => !(c.factionIds || []).some(fid => validF.has(fid)));
        const lonerGroup = `
            <details class="folder-box fac-group" id="det-fg-none">
                <summary class="folder-title"><h4 style="margin:0; color:var(--text-muted);">${IC('user')} 무소속 <span class="fac-count">${loners.length}</span></h4></summary>
                <div style="margin-top:10px;">${loners.map(c => this.buildCharHTML(c, false, false, w, 'none')).join('') || empty}</div>
            </details>`;
        document.getElementById('char-other-area').innerHTML = groups + lonerGroup;

        openState.forEach(id => { const el = document.getElementById(id); if(el) el.open = true; });
        if(panel) panel.scrollTop = st; 
    },
    
    renderFacTags: function(cId) { 
        const hid = document.getElementById(`c-f-hid-${cId}`); const area = document.getElementById(`c-f-tags-${cId}`); 
        if(!hid || !area) return; 
        const fIds = hid.value ? hid.value.split(',') : []; const w = Store.getTargetWorld(); 
        area.innerHTML = fIds.map(fId => { const fac = w.factions.find(f => f.id === fId); return fac ? `<span class="fac-tag">${this.esc(fac.name)} <button type="button" onclick="Store.removeFacTag('${cId}', '${fId}')">×</button></span>` : ''; }).join(''); 
    },

    openNewRoomModal: function() { 
        const nameEl = document.getElementById('new-room-name'); if(nameEl) nameEl.value = ''; 
        const opts = Store.state.worlds.map(w => `<option value="${w.id}">${this.esc(w.name)}</option>`).join('');
        const selEl = document.getElementById('new-room-world-sel'); if(selEl) selEl.innerHTML = opts || `<option value="" disabled selected>세계관 없음</option>`;
        this.openModal('new-room-modal'); 
    },
    openImportModal: function() { 
        document.getElementById('import-world-sel').innerHTML = `<option value="">세계관 원본 선택...</option>` + Store.state.worlds.map(w=>`<option value="${w.id}">${this.esc(w.name)}</option>`).join(''); 
        document.getElementById('import-char-list').innerHTML = ''; 
        this.openModal('import-modal'); 
    },
    renderImportChars: function() { 
        const wId = document.getElementById('import-world-sel').value; const list = document.getElementById('import-char-list'); 
        if(!wId) return list.innerHTML = ''; 
        const tr = Store.state.worlds.find(w=>w.id===wId); 
        list.innerHTML = tr.characters.filter(c=>c.id!=='sys').map(c => `
            <div style="background:var(--surface); padding:12px; border-radius:8px; margin-bottom:10px; display:flex; justify-content:space-between; align-items:center; border:1px solid var(--border-color);">
                <span style="font-weight:bold; font-size:0.95rem;">${this.esc(c.keyword)}</span>
                <button class="btn-ghost" style="padding:6px 12px; margin:0; width:auto; border-color:var(--c-sky); color:var(--c-sky);" onclick="App.importChar('${wId}', '${c.id}')">가져오기</button>
            </div>`).join(''); 
    },
    openTagModal: function() { this.renderTagManageList(); this.openModal('tag-manage-modal'); },
    renderTagManageList: function() { 
        const list = document.getElementById('tag-manage-list'); 
        if(Store.state.roomTags.length === 0) return list.innerHTML = '<p style="color:var(--text-muted); font-size:0.85rem;">생성된 태그가 없습니다.</p>'; 
        list.innerHTML = Store.state.roomTags.map(t => `
            <div style="background:var(--surface); padding:12px; border-radius:8px; margin-bottom:10px; display:flex; gap:8px; justify-content:space-between; align-items:center; border:1px solid var(--border-color);">
                <span title="${t.kind==='world'?'세계관 태그':'일반 태그'}">${IC(t.kind==='world'?'globe':'tag')}</span>
                <input type="text" class="input-std" style="margin:0; flex:1; padding:8px;" value="${this.esc(t.name)}" onchange="App.updateRoomTag('${t.id}', this.value)">
                <button class="btn-danger" style="margin:0; width:auto; padding:8px 14px;" onclick="App.deleteRoomTag('${t.id}')">삭제</button>
            </div>`).join(''); 
    },

    updateActionBtn: function() { 
        const val = document.getElementById('msg-input').value.trim(); const btn = document.getElementById('action-btn'); 
        if(val) { btn.innerText = "전송"; btn.style.background = "var(--accent-color)"; } 
        else { btn.innerText = "진행"; btn.style.background = "#10b981"; } 
    },
    
    appendMessageDOM: function(m, idx) {
        if(m.hidden) return null;   // 공유 메모 등 AI만 아는 기록은 화면에 그리지 않는다
        const r = Store.getActiveRoom(); const w = r.worldInstance; const container = document.getElementById('chat-container'); 
        const d = document.createElement('div'); d.className = `message ${m.role}`; d.setAttribute('data-idx', idx);
        
        if(m.role === 'user') { 
            const speaker = document.createElement('div'); speaker.className = 'speaker-name'; 
            const myC = w.characters.find(c=>c.id===r.myCharId); 
            speaker.innerText = myC ? myC.keyword : '관전자'; 
            d.appendChild(speaker); 
        }
        
        const t = document.createElement('div'); t.className = 'msg-text'; 
        t.innerHTML = this.formatMsg(m.variants[m.currentVariant], m.role); 
        d.appendChild(t);
        
        if(m.variants[m.currentVariant] !== "") d.appendChild(this.createCtrls(idx)); 
        container.appendChild(d); 
        return d;
    },
    
    formatMsg: function(t, role) { 
        const md = (x) => x.replace(/\*\*(.*?)\*\*/g, "<strong>$1</strong>").replace(/\*(.*?)\*/g, "<em>$1</em>");
        if(role === 'user' && Store.isSpectator(Store.getActiveRoom())) {
            // 관전 모드: 입력은 전부 지시이므로 평범한 글씨로, (명령어)만 회색으로 보여준다
            return t.split(/(\([^)]*\))/g).filter(seg => seg).map(seg => {
                const html = md(this.esc(seg)).replace(/\n/g, '<br>');
                return seg.startsWith('(') ? `<span class="u-ooc">${html}</span>` : `<span class="u-say">${html}</span>`;
            }).join('');
        }
        if(role === 'user') {
            // 서술(행동) / "대사" / (진행 밖 요청)으로 나눠 각각 다른 모양으로 보여준다
            return t.split(/(\([^)]*\)|"[^"]*"|“[^”]*”)/g).filter(seg => seg).map(seg => {
                const html = md(this.esc(seg)).replace(/\n/g, '<br>');
                if(seg.startsWith('(')) return `<span class="u-ooc">${html}</span>`;
                if(seg.startsWith('"') || seg.startsWith('“')) return `<span class="u-say">${html}</span>`;
                return `<span class="u-act">${html}</span>`;
            }).join('');
        }
        // AI 응답: 마크다운 표(| 로 나눈 줄 + |---| 구분 줄), # 제목, --- 구분선에 모양을 입힌다
        const cells = (line) => line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(c => md(this.esc(c.trim())));
        const isSep = (line) => line.includes('-') && /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(line);
        const lines = t.split('\n'); const out = [];
        for(let i = 0; i < lines.length; i++) {
            if(lines[i].includes('|') && i + 1 < lines.length && isSep(lines[i + 1])) {
                const head = cells(lines[i]); const rows = []; i += 2;
                while(i < lines.length && lines[i].includes('|') && lines[i].trim()) { rows.push(cells(lines[i])); i++; }
                i--;
                out.push({ html: `<div class="md-table-wrap"><table class="md-table"><thead><tr>${head.map(c => `<th>${c}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${head.map((_, k) => `<td>${r[k] || ''}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`, block: true });
            } else if(/^\s*([-*_])\1{2,}\s*$/.test(lines[i])) {
                out.push({ html: '<hr class="md-hr">', block: true });                       // --- 구분선
            } else if(/^#{1,3}\s+\S/.test(lines[i])) {
                const level = lines[i].match(/^#+/)[0].length;                               // # 제목
                out.push({ html: `<div class="md-h md-h${level}">${md(this.esc(lines[i].replace(/^#+\s+/, '')))}</div>`, block: true });
            } else out.push({ html: md(this.esc(lines[i])), block: false });
        }
        // 줄바꿈은 <br>로 잇되, 표 앞뒤에는 넣지 않는다 (표·제목·구분선에 붙은 빈 줄은 그쪽 여백과 겹치므로 뺀다)
        const kept = out.filter((o, i) => o.block || o.html !== '' || !((out[i - 1] && out[i - 1].block) || (out[i + 1] && out[i + 1].block)));
        return kept.map((o, i) => o.html + (i < kept.length - 1 && !o.block && !kept[i + 1].block ? '<br>' : '')).join('');
    },
    
    createCtrls: function(idx) {
        const r = Store.getActiveRoom(); const m = r.history[idx]; const c = document.createElement('div'); c.className = 'msg-controls'; 
        const isLastAi = idx === r.history.findLastIndex(msg => msg.role === 'ai');
        
        if(m.role==='ai') {
            if(isLastAi) { 
                const rb = document.createElement('button'); rb.innerHTML=IC('refresh-cw'); rb.title="재생성"; 
                rb.onclick=()=>App.runAI(true,idx); c.append(rb); 
            }
            // 바깥에는 재생성, 수정, 버전 넘기기만 두고 나머지(분기, 되감기, 삭제, 캐시 수치)는 더보기 안에 둔다
            const eb = document.createElement('button'); eb.innerHTML=IC('pencil'); eb.title="메시지 직접 수정"; eb.onclick=()=>this.enterEdit(idx); 
            c.append(eb);
            
            if(m.variants.length>1) { 
                const p = document.createElement('button'); p.innerHTML=IC('chevron-left'); p.title="이전 대화"; p.onclick=()=>{m.currentVariant=(m.currentVariant+m.variants.length-1)%m.variants.length; App.loadActiveRoom(true);}; 
                const n = document.createElement('button'); n.innerHTML=IC('chevron-right'); n.title="다음 대화"; n.onclick=()=>{m.currentVariant=(m.currentVariant+1)%m.variants.length; App.loadActiveRoom(true);}; 
                const s = document.createElement('span'); s.innerText=`${m.currentVariant+1}/${m.variants.length}`; 
                c.append(p, s, n); 
            }

            const moreBtn = document.createElement('button'); moreBtn.innerHTML=IC('ellipsis'); moreBtn.title="더보기";
            const moreMenu = document.createElement('span'); moreMenu.style.display="none"; moreMenu.style.gap="4px"; moreMenu.style.alignItems="center"; moreMenu.style.flexWrap="wrap";
            
            const bb = document.createElement('button'); bb.innerHTML=IC('git-branch'); bb.title="분기 생성"; bb.onclick=()=>App.branch(idx);
            const rw = document.createElement('button'); rw.className = "btn-rewind"; rw.innerHTML=IC('rewind'); rw.title="이후 대화 지우고 되감기"; rw.onclick=()=>App.rewindRoom(idx); 
            const db = document.createElement('button'); db.innerHTML=IC('trash-2'); db.title="메시지 삭제"; db.onclick=()=>{
                // 재생성한 버전이 여러 개면 지금 보고 있는 버전 하나만 지운다
                if(m.variants.length > 1) {
                    if(!confirm(`지금 보고 있는 버전(${m.currentVariant+1}/${m.variants.length})만 삭제하시겠습니까?`)) return;
                    m.variants.splice(m.currentVariant, 1); m.currentVariant = Math.min(m.currentVariant, m.variants.length - 1); delete m.usage;
                } else { if(!confirm("삭제하시겠습니까?")) return; r.history.splice(idx,1); }
                Store.forceSave(); App.loadActiveRoom(true);
            }; 
            
            moreBtn.onclick = () => { moreMenu.style.display = moreMenu.style.display==='none' ? 'inline-flex' : 'none'; };
            moreMenu.append(bb, rw, db);
            if(m.usage && m.usage.input) {
                // 이 응답을 만들 때 보낸 입력량과, 그중 캐시에서 읽어 싸게 처리된 비율
                const u = document.createElement('span'); u.className = 'usage-tag';
                u.title = `입력 ${m.usage.input.toLocaleString()} 토큰 중 ${m.usage.cached.toLocaleString()} 토큰을 캐시에서 읽음`;
                u.innerText = `입력 ${(m.usage.input / 1000).toFixed(1)}k · 캐시 ${Math.round(m.usage.cached / m.usage.input * 100)}%`;
                moreMenu.append(u);
            }
            c.append(moreBtn, moreMenu);
        } else {
            const eb = document.createElement('button'); eb.innerHTML=IC('pencil'); eb.title="수정"; eb.onclick=()=>this.enterEdit(idx); 
            const rw = document.createElement('button'); rw.className = "btn-rewind"; rw.innerHTML=IC('rewind'); rw.title="되감기"; rw.onclick=()=>App.rewindRoom(idx); 
            const db = document.createElement('button'); db.innerHTML=IC('trash-2'); db.title="삭제"; db.onclick=()=>{ if(!confirm("삭제하시겠습니까?")) return; r.history.splice(idx,1); Store.forceSave(); App.loadActiveRoom(true); }; 
            c.append(eb, rw, db);
        }
        return c;
    },
    
    enterEdit: function(idx) { 
        const r = Store.getActiveRoom(); const m = r.history[idx]; const msgDiv = document.querySelector(`.message[data-idx="${idx}"]`); if(!msgDiv) return;
        if(msgDiv.classList.contains('editing')) return;
        const textEl = msgDiv.querySelector('.msg-text'); const ctrlEl = msgDiv.querySelector('.msg-controls'); textEl.style.display = 'none'; if(ctrlEl) ctrlEl.style.display = 'none';
        msgDiv.classList.add('editing');
        
        const editArea = document.createElement('textarea'); editArea.className = 'edit-area auto-resize'; editArea.value = m.variants[m.currentVariant]; editArea.oninput = () => { this.autoResize(editArea); };
        
        const btnWrap = document.createElement('div'); btnWrap.className = 'edit-actions';
        const sBtn = document.createElement('button'); sBtn.className = 'btn-main'; sBtn.innerText = '저장';
        const cBtn = document.createElement('button'); cBtn.className = 'btn-ghost'; cBtn.innerText = '취소';
        
        sBtn.onclick = () => { if(!editArea.value.trim()) return alert("내용이 비어 있습니다."); m.variants[m.currentVariant] = editArea.value; Store.forceSave(); App.loadActiveRoom(true); UI.showToast("수정되었습니다."); };
        cBtn.onclick = () => { if(editArea.value !== m.variants[m.currentVariant] && !confirm("수정한 내용을 버리시겠습니까?")) return; App.loadActiveRoom(true); }; 
        btnWrap.append(sBtn, cBtn); msgDiv.append(editArea, btnWrap);
        setTimeout(() => { this.autoResize(editArea); editArea.focus(); editArea.setSelectionRange(0, 0); editArea.scrollTop = 0; msgDiv.scrollIntoView({ block: 'start', behavior: 'smooth' }); }, 10);
    },


};
